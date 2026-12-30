import type { Question, Quizz } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
import QuizzEditorHeader, {
  EditorFeedbackContext,
  validateEditorQuiz,
  type EditorFieldIssue,
  type QuizzEditorHeaderProps,
  type UnconfirmedCreate,
} from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import QuizzEditorSidebar from "@razzoozle/web/features/quizz/components/QuizzEditorSidebar"
import { slideElementId } from "@razzoozle/web/features/quizz/components/QuizzEditorCard"
import { useQuizzEditor, type QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import clsx from "clsx"
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type SyntheticEvent } from "react"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"
// Side-effect: defines `--accent-tint` / `--accent-contrast`, the derived theme
// tokens the header band + active type pills consume. Shared with the console.
import "@razzoozle/web/features/manager/components/console/tokens.css"

interface EditorDraft {
  savedAt: number
  updatedAt: string | null
  subject: string
  themeId: string
  questions: Question[]
  /** The open editor this entry belongs to. Missing once that editor is closed. */
  instance?: string
  unconfirmedCreate?: UnconfirmedCreate | null
}

export interface StoredDraft {
  key: string
  draft: EditorDraft
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    aiQuizDraftKey?: string
  }
}

interface QuizzEditorShellProps extends QuizzEditorHeaderProps {
  /** Take over this draft as a new quiz right away. */
  openDraft?: StoredDraft
}

// `draftId` keeps the drafts of several tabs apart, also of the same quiz.
// Entries from before it existed end after the quiz id.
const draftKey = (username: string | null, mode: "quiz" | "template", quizzId: string | null, draftId?: string) =>
  JSON.stringify(["razzoozle:editor-draft", username, mode, quizzId, ...(draftId ? [draftId] : [])])

const readDraft = (key: string): EditorDraft | null => {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const draft: EditorDraft = JSON.parse(raw)
    if (Number.isFinite(draft.savedAt) && typeof draft.subject === "string" &&
      typeof draft.themeId === "string" && Array.isArray(draft.questions) &&
      (draft.questions.length > 0 || draft.subject.trim() !== "") &&
      draft.questions.every((item) => typeof item?.question === "string")) {
      return draft
    }
  } catch {
    // Storage may be blocked or the local entry may be damaged.
  }
  return null
}

const storeDraft = (key: string, draft: EditorDraft) => {
  try {
    localStorage.setItem(key, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

// Keep the handoff usable when the browser blocks local storage.
let unstoredDraft: StoredDraft | undefined

export const stageGeneratedQuizDraft = (quizz: Quizz) => {
  const { username } = useManagerStore.getState()
  const key = draftKey(username, "quiz", null, uuid())
  const draft: EditorDraft = {
    subject: quizz.subject,
    themeId: quizz.themeId ?? "",
    questions: quizz.questions,
    savedAt: Date.now(),
    updatedAt: null,
  }
  unstoredDraft = storeDraft(key, draft) ? undefined : { key, draft }
  return key
}

export const readGeneratedQuizDraft = (username: string | null, key: string): StoredDraft | undefined => {
  if (!key.startsWith(draftKey(username, "quiz", null).slice(0, -1))) return
  const draft = readDraft(key)
  if (draft) return { key, draft }
  if (unstoredDraft?.key === key) return unstoredDraft
}

/** Gives up the entry of a closed editor, so that restoring may move it. */
const releaseDraft = (key: string, instance: string) => {
  const draft = readDraft(key)
  if (draft?.instance === instance) storeDraft(key, { ...draft, instance: undefined })
}

const DRAFT_ID_KEY = "razzoozle:editor-draft-id"

// Reload and crash keep the draft ID of a tab, but duplicating the tab copies it.
// Only Web Locks tell the two apart; without them every editor gets a new ID.
const formerDraftId = () => {
  try {
    return navigator.locks ? sessionStorage.getItem(DRAFT_ID_KEY) : null
  } catch {
    return null
  }
}

/** Calls `onFree` unless an open editor holds this draft ID. The browser frees it even after a crash. */
const lockDraftId = (id: string, onFree: () => Promise<void> | void, onHeld?: () => void) =>
  navigator.locks.request(`razzoozle:editor:${id}`, { ifAvailable: true }, (lock) => lock ? onFree() : onHeld?.())

const removeDraft = (key: string) => {
  try {
    localStorage.removeItem(key)
  } catch {
    // The editor remains usable when storage is blocked.
  }
}

/** Every draft of a quiz, or of new quizzes without an id. Newest first. */
export const findDrafts = (username: string | null, quizzId: string | null, mode: "quiz" | "template" = "quiz"): StoredDraft[] => {
  const key = draftKey(username, mode, quizzId)
  let keys: string[]
  try {
    keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "")
      .filter((item) => item.startsWith(key.slice(0, -1)))
  } catch {
    return []
  }
  return keys
    .flatMap((item) => {
      const draft = readDraft(item)
      return draft ? [{ key: item, draft }] : []
    })
    .sort((a, b) => b.draft.savedAt - a.draft.savedAt)
}

/**
 * The editor frame: a solid white app surface holding header · sidebar ·
 * canvas · config. The page background is the single body cream gradient,
 * which shows through around the surface.
 *
 * Responsive (mobile-first):
 *  - < md (768px): everything STACKS — the slide sidebar is a horizontal
 *    scroller above the canvas, and the per-question config flows full-width
 *    below it (handled inside `QuestionEditor`).
 *  - ≥ md: the slide rail sits to the left of the canvas.
 *  - ≥ xl: the config rail moves to a third column beside the canvas.
 *
 * Never puts gray/dark text directly on the page — all content lives on the
 * white surface; the cream body only frames it (matches /submit + the console).
 */
const QuizzEditorShell = ({ openDraft, ...props }: QuizzEditorShellProps) => {
  const { isConnected } = useSocket()
  const { t, i18n } = useTranslation()
  const username = useManagerStore((state) => state.username)
  const {
    quizzId, updatedAt, createSnapshot, isDirty, currentIndex, currentQuestion, questions, subject, themeId,
    setSubject, setThemeId, restoreQuestions, setCurrentIndex, undoKind, undoIndex = 0, undo,
  } = useQuizzEditor()
  const mode = props.templateMode ? "template" : "quiz"
  const [instance, setInstance] = useState(() => (!openDraft && formerDraftId()) || uuid())
  const [lockedId, setLockedId] = useState<string | null>(null)
  const ownsInstance = !navigator.locks || lockedId === instance
  const storageKey = draftKey(username, mode, quizzId, instance)
  const [offeredDrafts, setOfferedDrafts] = useState(() => openDraft ? [] : findDrafts(username, quizzId, mode))
  const draftOffered = offeredDrafts.length > 0
  const lockedStyle = draftOffered && (
    typeof HTMLElement !== "undefined" && !("inert" in HTMLElement.prototype)
      ? "invisible opacity-50"
      : "pointer-events-none opacity-50"
  )
  const [draftToDiscard, setDraftToDiscard] = useState<StoredDraft | null>(null)
  const draftControls = useRef<HTMLDivElement>(null)
  const discardTrigger = useRef<HTMLButtonElement | null>(null)
  const unconfirmedCreate = useRef<UnconfirmedCreate | null>(null)
  const [draftVersion, setDraftVersion] = useState<string | null | undefined>(undefined)
  const [saveCount, setSaveCount] = useState(0)
  const discardCurrent = useRef<(() => void) | null>(null)
  const openedDraft = useRef(false)
  const [issue, setIssue] = useState<EditorFieldIssue | null>(null)
  const [submitted, setSubmitted] = useState(new Map<QuestionWithId, EditorFieldIssue>())
  const setIssues = (issues: Map<QuestionWithId, EditorFieldIssue>, focus: boolean) => {
    setSubmitted(issues)
    setIssue(focus ? issues.values().next().value ?? null : null)
  }
  const invalid = useMemo(() => {
    const failedIds = new Set(Array.from(submitted.keys(), (q) => q.id))
    const changed = questions.filter((q) => failedIds.has(q.id) && !submitted.has(q))
    const errors = changed.length ? validateEditorQuiz({ subject, themeId, questions: changed }).errors : null
    const updated = new Map(changed.map((q, i) => [q, errors?.get(i)]))
    return questions.flatMap((q, index) => {
      const error = updated.get(q)
      const problem = error ? {
        questionId: q.id, path: error.path,
        message: t(i18n.exists(error.message) ? error.message : "quizz:editor.invalidField", { label: error.label }),
      } : submitted.get(q)
      return problem ? [{ index, problem }] : []
    })
  }, [submitted, questions, subject, themeId, t, i18n])
  const jumpTo = ({ index, problem }: typeof invalid[number]) => {
    setCurrentIndex(index)
    setIssue({ ...problem })
  }
  const questionFrame = useRef<HTMLDivElement>(null)
  const issueId = useId()
  const activeIssue = issue?.questionId === currentQuestion.id ? issue : null
  const snapshot = createSnapshot()

  // A change on one slide leaves the issue of another one in place.
  const clearIssueOf = useCallback((questionId: string) => {
    setIssue((current) => current?.questionId === questionId ? null : current)
  }, [])

  // Button-driven edits (for example marking an answer) do not fire onChange.
  const lastQuestion = useRef(currentQuestion)
  useEffect(() => {
    const previous = lastQuestion.current
    lastQuestion.current = currentQuestion
    if (previous.id === currentQuestion.id && previous !== currentQuestion) clearIssueOf(previous.id)
  }, [currentQuestion, clearIssueOf])

  useEffect(() => {
    if (!navigator.locks) return
    let closed = false
    let release = () => {}
    const own = () => {
      if (closed) return
      try {
        sessionStorage.setItem(DRAFT_ID_KEY, instance)
      } catch {
        // The next page then starts with a new ID.
      }
      setLockedId(instance)
      return new Promise<void>((resolve) => { release = resolve })
    }
    // A duplicated tab continues with an ID of its own.
    lockDraftId(instance, own, () => { if (!closed) setInstance(uuid()) })
      .catch(() => { if (!closed) setLockedId(instance) })
    return () => {
      closed = true
      release()
    }
  }, [instance])

  // A crashed editor could not release its entry.
  useEffect(() => {
    if (!navigator.locks) return
    for (const { key, draft: { instance: owner } } of offeredDrafts) {
      if (owner && owner !== instance) lockDraftId(owner, () => releaseDraft(key, owner)).catch(() => {})
    }
  }, [offeredDrafts, instance])

  const removeOwnDraft = useCallback(() => {
    if (readDraft(storageKey)?.instance === instance) removeDraft(storageKey)
  }, [storageKey, instance])

  const clearDraft = (saved = false) => {
    discardCurrent.current?.()
    removeOwnDraft()
    if (saved) {
      setDraftVersion(undefined)
      setSaveCount((count) => count + 1)
    }
  }

  const persistDraft = useCallback((open = true) => storeDraft(storageKey, {
    ...JSON.parse(snapshot),
    savedAt: Date.now(),
    updatedAt: draftVersion === undefined ? updatedAt : draftVersion,
    instance: open ? instance : undefined,
    unconfirmedCreate: unconfirmedCreate.current,
  }), [snapshot, storageKey, updatedAt, draftVersion, instance])

  useEffect(() => {
    if (ownsInstance) return () => releaseDraft(storageKey, instance)
  }, [storageKey, instance, ownsInstance])

  useEffect(() => {
    if (draftOffered || !ownsInstance) return
    if (!isDirty) {
      removeOwnDraft()
      return
    }

    const claim = () => { persistDraft() }
    const release = () => { persistDraft(false) }
    const timer = window.setTimeout(claim, 400)
    const cancel = () => {
      window.clearTimeout(timer)
      window.removeEventListener("pagehide", release)
      window.removeEventListener("pageshow", claim)
    }
    discardCurrent.current = cancel
    window.addEventListener("pagehide", release)
    // The browser may bring the page back from its cache.
    window.addEventListener("pageshow", claim)
    return cancel
  }, [isDirty, draftOffered, ownsInstance, persistDraft, removeOwnDraft, saveCount])

  const restoreDraft = ({ key, draft: offered }: StoredDraft) => {
    // Its editor may have changed or closed since the draft was offered.
    const draft = readDraft(key) ?? offered
    const copied = !!draft.instance && draft.instance !== instance
    // An entry that is offered under this editor's own ID stays where it is.
    const id = key === storageKey ? instance : uuid()
    const target = draftKey(username, mode, quizzId, id)
    setSubject(draft.subject)
    setThemeId(draft.themeId)
    restoreQuestions(draft.questions)
    setDraftVersion(draft.updatedAt)
    // Only the original may repeat its create. A copy becomes a quiz of its own.
    unconfirmedCreate.current = copied ? null : draft.unconfirmedCreate ?? null
    setOfferedDrafts([])
    setInstance(id)
    // Move the entry, but leave the original to an editor that is still open.
    const moved = storeDraft(target, { ...draft, instance: id, unconfirmedCreate: unconfirmedCreate.current })
    if (moved && key !== target && !copied) removeDraft(key)
  }

  const continueWithoutDraft = () => {
    // The own ID may belong to one of the offered drafts, which stay stored.
    setInstance(uuid())
    setOfferedDrafts([])
  }

  const discardDraft = ({ key }: StoredDraft) => {
    removeDraft(key)
    setOfferedDrafts((drafts) => drafts.filter((item) => item.key !== key))
  }

  useEffect(() => {
    if (!openDraft || openedDraft.current) return
    openedDraft.current = true
    restoreDraft(openDraft)
    if (unstoredDraft?.key === openDraft.key) unstoredDraft = undefined
  })

  // Use the existing controls' labels while the question components retain
  // their public API for the shared submission editor.
  useEffect(() => {
    const frame = questionFrame.current
    if (!activeIssue || !frame) return
    document.getElementById(slideElementId(activeIssue.questionId))
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
    const [field, position] = activeIssue.path
    const index = typeof position === "number" ? position : 0
    const labelled = (name: string) => Array.from(frame.querySelectorAll<HTMLElement>("[aria-label]"))
      .find((item) => item.getAttribute("aria-label") === name)
    const byPlaceholder = (key: string) => Array.from(frame.querySelectorAll<HTMLInputElement>("input[placeholder]"))
      .filter((item) => item.placeholder === t(key))[index]

    const byTestId = (id: string) => frame.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? undefined
    let control: HTMLElement | undefined
    if (field === "answers") {
      control = byTestId(`answer-input-${index}`)
    } else if (field === "solutions") {
      control = byTestId(`wortarten-editor-pos-${index}`)
      if (!control && position === undefined) control = frame.querySelector<HTMLElement>("button[data-field-message]") ?? undefined
      control ??= labelled(t("quizz:markAnswerCorrectLabel", { label: ANSWERS_LABELS[index] }))
    } else if (field === "cooldown" || field === "time") {
      control = frame.querySelectorAll<HTMLInputElement>("aside input[type=number]")[field === "time" ? 1 : 0]
    } else if (field === "vokabel") {
      const create = byTestId("vokabel-create")
      control = create?.hasAttribute("disabled") ? labelled(t("quizz:vokabel.wordPlaceholder")) : create
    } else if (field === "tolerance" || field === "decimals") {
      control = byTestId(`mathe-${field}`)
    } else if (field === "min" || field === "max" || field === "correct" || field === "step" || field === "unit") {
      control = (field === "correct" ? byTestId("mathe-correct") : undefined) ?? Array.from(frame.querySelectorAll<HTMLLabelElement>("aside label"))
        .find((item) => item.querySelector("span")?.textContent === t(`quizz:slider.${field}`))
        ?.querySelector("input") ?? undefined
    } else if (field === "acceptedAnswers") {
      control = byPlaceholder("quizz:typeAnswer.acceptedAnswerPlaceholder") ?? labelled(t("quizz:typeAnswer.addAcceptedAnswer"))
    } else if (field === "sentence") {
      control = Array.from(frame.querySelectorAll("textarea"))
        .find((item) => item.getAttribute("placeholder") === t("quizz:wortarten.sentencePlaceholder"))
    } else if (field === "slots" || field === "leftItems") {
      const prefix = field === "slots" ? `fillblank-slot-${index}` : `matching-item-${index}`
      const option = activeIssue.path[3]
      control = field === "leftItems" && (activeIssue.path[2] === "label" || position === undefined)
        ? byTestId(`matching-label-${index}`)
        : activeIssue.path[2] === "options" && typeof option === "number"
          ? byTestId(`${prefix}-opt-${option}`)
          : byTestId(`${prefix}-correct-0`)
      control ??= byTestId(field === "slots" ? "fillblank-add-slot" : `matching-label-${index}`) ??
        byTestId("matching-add-item")
    } else if (field === "segments" || field === "hotspots") {
      control = field === "segments"
        ? byTestId(`fillblank-segment-${index}`) ?? byTestId("fillblank-segment-trailing")
        : byTestId(`droppin-${String(activeIssue.path[2] ?? "x")}-${index}`) ?? byTestId("droppin-add-zone")
    } else if (field === "sequencingDraft" || field === "sentenceDraft") {
      control = byTestId(field === "sequencingDraft" ? "sequencing-new-item" : "sentence-builder-sentence")
    } else if (field === "chunks" || field === "items" || field === "correctOrder") {
      const placeholder = {
        chunks: "quizz:sentenceBuilder.chunkPlaceholder", items: "quizz:sequencing.itemPlaceholder",
        correctOrder: "quizz:sequencing.itemPlaceholder",
      }[field]
      control = (field === "items" ? byTestId(`sequencing-item-${index}`) : undefined) ??
        byPlaceholder(placeholder) ??
        (field === "chunks"
          ? labelled(t("quizz:sentenceBuilder.addChunk"))
          : byPlaceholder("quizz:sequencing.newItemPlaceholder"))
    } else if (field === "media") {
      control = byTestId("media-url-input") ?? byTestId("media-upload")
      const details = control?.closest("details")
      if (details) details.open = true
    } else {
      control = labelled(t("quizz:question.inputLabel"))
    }
    // The upload input is hidden and cannot take the focus.
    control ??= Array.from(frame.querySelectorAll<HTMLInputElement>("input")).find((item) => item.type !== "file")
    if (!control) return
    const descriptions = control.getAttribute("aria-describedby")?.split(/\s+/) ?? []
    // Reuse the field message only when it describes this save error.
    const fieldMessageId = [control.getAttribute("data-field-message"), ...descriptions].find((id) =>
      id && document.getElementById(id)?.textContent === activeIssue.message,
    )
    const messageId = fieldMessageId ?? issueId
    const summary = document.getElementById(issueId)
    if (summary) summary.hidden = !!fieldMessageId
    const focus = window.requestAnimationFrame(() => {
      if (fieldMessageId) document.getElementById(fieldMessageId)?.scrollIntoView?.({ block: "center" })
      control.focus()
    })
    let ownInvalid = control.getAttribute("aria-invalid")
    const ownsDescription = !descriptions.includes(messageId)
    if (ownInvalid === "true" && !ownsDescription) return () => window.cancelAnimationFrame(focus)
    control.setAttribute("aria-invalid", "true")
    if (ownsDescription) control.setAttribute("aria-describedby", [...descriptions, messageId].join(" "))
    // React updates the field's own error on the same attributes in the meantime.
    const readOwnInvalid = () => { ownInvalid = control.getAttribute("aria-invalid") }
    const observer = new MutationObserver(readOwnInvalid)
    observer.observe(control, { attributeFilter: ["aria-invalid"] })
    return () => {
      window.cancelAnimationFrame(focus)
      if (observer.takeRecords().length > 0) readOwnInvalid()
      observer.disconnect()
      if (ownInvalid === null) control.removeAttribute("aria-invalid")
      else control.setAttribute("aria-invalid", ownInvalid)
      if (!ownsDescription) return
      const description = control.getAttribute("aria-describedby")?.split(" ").filter((id) => id !== messageId).join(" ")
      if (description) control.setAttribute("aria-describedby", description)
      else control.removeAttribute("aria-describedby")
    }
  }, [activeIssue, issueId, t])

  // Older browsers ignore inert, and disabled fieldsets do not lock custom controls.
  const blockDraftInput = draftOffered ? (event: SyntheticEvent) => event.stopPropagation() : undefined

  return (
    <div className="relative flex h-svh flex-col overflow-clip p-2 sm:p-3">
      {/* Solid app surface — content sits here, never on the page background.
          .console-shell pins --accent-tint and related tokens for the Quiz
          Editor's derived theme colors (active type selector, header band).
          overflow-clip, not hidden: focusing a mistake must not scroll the header away. */}
      <div className="console-shell relative z-10 flex min-h-0 flex-1 flex-col overflow-clip rounded-theme bg-surface-2 shadow-flat 2xl:mx-auto 2xl:w-full 2xl:max-w-440">
        <EditorFeedbackContext.Provider value={{ issue: activeIssue, setIssues, setIssue, clearDraft, persistDraft, draftVersion, draftOffered, unconfirmedCreate }}>
          <fieldset
            className={clsx("relative z-20 m-0 min-w-0 shrink-0 border-0 p-0", lockedStyle)}
            disabled={draftOffered}
            inert={draftOffered}
            onPointerDownCapture={blockDraftInput}
            onKeyDownCapture={blockDraftInput}
          >
            <QuizzEditorHeader {...props} />
          </fieldset>
        {!isConnected && (
          <p role="status" className="shrink-0 bg-status-pending-bg px-3 py-1 text-sm text-status-pending-text">
            {t("quizz:editor.offline")}
          </p>
        )}
        {draftOffered && (
          <div ref={draftControls} className="flex max-h-60 shrink-0 flex-col items-start gap-2 overflow-y-auto border-b border-line bg-surface px-3 py-2">
            <p role="status" className="text-sm font-medium text-ink">{t("quizz:editor.draftLocked")}</p>
            {offeredDrafts.map((item, index) => {
              const textId = `${issueId}-draft-${index}`
              return (
                <div key={item.key} className="flex flex-wrap items-center gap-2">
                  <p id={textId} role="status" className="text-sm text-ink-muted">
                    {!quizzId && item.draft.subject && <strong className="mr-2 text-ink">{item.draft.subject}</strong>}
                    {t("quizz:editor.draftFound", { date: new Date(item.draft.savedAt).toLocaleString(i18n.language) })}
                  </p>
                  <Button size="sm" variant="secondary" className="min-h-11" aria-describedby={textId} disabled={!ownsInstance} onClick={() => restoreDraft(item)}>{t("quizz:editor.restoreDraft")}</Button>
                  <Button size="sm" variant="secondary" className="min-h-11" aria-describedby={textId} onClick={(event) => {
                    discardTrigger.current = event.currentTarget
                    setDraftToDiscard(item)
                  }}>{t("manager:editor.discard")}</Button>
                </div>
              )
            })}
            <Button size="sm" variant="secondary" className="min-h-11" onClick={continueWithoutDraft}>
              {t(quizzId ? "quizz:editor.continueSaved" : "quizz:editor.startBlank")}
            </Button>
          </div>
        )}
        <AlertDialog
          open={draftToDiscard !== null}
          onOpenChange={(open) => { if (!open) setDraftToDiscard(null) }}
          title={t("quizz:editor.discardDraftTitle")}
          description={t("quizz:editor.discardDraftDescription")}
          confirmLabel={t("quizz:editor.discardDraftConfirm")}
          onConfirm={() => {
            if (!draftToDiscard) return
            discardDraft(draftToDiscard)
            setDraftToDiscard(null)
          }}
          onCloseAutoFocus={(event) => {
            const target = discardTrigger.current?.isConnected
              ? discardTrigger.current
              : draftControls.current?.querySelector<HTMLElement>("button:not(:disabled)") ??
                questionFrame.current?.querySelector<HTMLElement>("textarea, input")
            discardTrigger.current = null
            if (target) {
              event.preventDefault()
              target.focus()
            }
          }}
        />
        <fieldset
          className={clsx("m-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-0 p-0 md:flex-row", lockedStyle)}
          disabled={draftOffered}
          inert={draftOffered}
          onPointerDownCapture={blockDraftInput}
          onKeyDownCapture={blockDraftInput}
        >
          <QuizzEditorSidebar errors={new Set(invalid.map(({ problem }) => problem.questionId))} />
          <div ref={questionFrame} className="flex min-h-0 flex-1 flex-col overflow-hidden" onChange={() => clearIssueOf(currentQuestion.id)}>
            {undoKind && (
              <div role="status" className="mx-4 mt-2 flex shrink-0 items-center justify-between gap-2 rounded-lg bg-surface pl-3 text-sm text-ink sm:mx-6">
                {{
                  type: t("quizz:editor.slideError", { index: undoIndex + 1, message: t("quizz:editor.typeChanged") }),
                  delete: t("quizz:editor.questionDeleted"),
                  deleteMany: t("quizz:editor.questionsDeleted"),
                  move: t("quizz:reorderSlide.moved", { index: undoIndex + 1 }),
                  duplicate: t("quizz:editor.questionDuplicated"),
                }[undoKind]}
                <Button size="sm" variant="secondary" onClick={() => {
                  undo()
                  window.requestAnimationFrame(() => {
                    document.querySelector<HTMLElement>('[id^="slide-"][aria-current="true"]')?.focus()
                  })
                }}>{t("quizz:editor.undo")}</Button>
              </div>
            )}
            {invalid.length > 0 && (
              <div role="alert" className="mx-4 mt-2 max-h-24 shrink-0 overflow-y-auto rounded-lg bg-status-offline-bg px-3 text-sm font-medium text-status-offline-text sm:mx-6 xl:mr-84">
                {t("quizz:editor.incompleteQuestions", { count: invalid.length, numbers: "" })}
                {invalid.map((entry, i) => (
                  <Fragment key={entry.problem.questionId}>
                    {i > 0 && ", "}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-w-11"
                      aria-label={t("quizz:slideLabel", { index: entry.index + 1 })}
                      onClick={() => jumpTo(entry)}
                    >
                      <span className="tabular-nums underline">{entry.index + 1}</span>
                    </Button>
                  </Fragment>
                ))}
              </div>
            )}
            {activeIssue && (
              <p id={issueId} className="shrink-0 px-4 py-1 text-sm text-status-offline-text sm:px-6">
                {t("quizz:editor.slideError", { index: currentIndex + 1, message: activeIssue.message })}
              </p>
            )}
            <QuestionEditor />
          </div>
        </fieldset>
        </EditorFeedbackContext.Provider>
      </div>
    </div>
  )
}

export default QuizzEditorShell
