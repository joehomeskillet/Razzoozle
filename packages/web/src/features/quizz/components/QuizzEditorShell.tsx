import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
import QuizzEditorHeader, {
  EditorFeedbackContext,
  type EditorFieldIssue,
  type QuizzEditorHeaderProps,
  type UnconfirmedCreate,
} from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import QuizzEditorSidebar from "@razzoozle/web/features/quizz/components/QuizzEditorSidebar"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import {
  useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type RefObject,
} from "react"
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
  /** The editor mount and browser tab that wrote the entry. Older entries have neither. */
  instance?: string
  tab?: string
  unconfirmedCreate?: UnconfirmedCreate | null
}

export interface StoredDraft {
  key: string
  draft: EditorDraft
}

interface QuizzEditorShellProps extends QuizzEditorHeaderProps {
  /** Take over this draft as a new quiz right away. */
  openDraft?: StoredDraft
  /** Stores unsaved edits before a forced navigation; false if that failed. */
  draftGuard?: RefObject<(() => boolean) | null>
}

const TAB_KEY = "razzoozle:editor-tab"

// `draftId` keeps the drafts of several new quizzes apart. Entries from before
// it existed end after the null quiz id.
const draftKey = (username: string | null, mode: "quiz" | "template", quizzId: string | null, draftId?: string) =>
  JSON.stringify(["razzoozle:editor-draft", username, mode, quizzId, ...(draftId ? [draftId] : [])])

const readTabId = () => {
  try {
    const stored = sessionStorage.getItem(TAB_KEY)
    if (stored) return stored
    const created = uuid()
    sessionStorage.setItem(TAB_KEY, created)
    return created
  } catch {
    return undefined
  }
}

const readDraft = (key: string): EditorDraft | null => {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const draft: EditorDraft = JSON.parse(raw)
    if (Number.isFinite(draft.savedAt) && typeof draft.subject === "string" &&
      typeof draft.themeId === "string" && Array.isArray(draft.questions) &&
      draft.questions.length && draft.questions.every((item) => typeof item?.question === "string")) {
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

const removeDraft = (key: string) => {
  try {
    localStorage.removeItem(key)
  } catch {
    // The editor remains usable when storage is blocked.
  }
}

/** The draft of a quiz, or every draft of a new quiz (newest first) without an id. */
export const findDrafts = (username: string | null, quizzId: string | null, mode: "quiz" | "template" = "quiz"): StoredDraft[] => {
  const key = draftKey(username, mode, quizzId)
  let keys = [key]
  if (!quizzId) {
    try {
      keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "")
        .filter((item) => item.startsWith(key.slice(0, -1)))
    } catch {
      return []
    }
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
const QuizzEditorShell = ({ openDraft, draftGuard, ...props }: QuizzEditorShellProps) => {
  const { isConnected } = useSocket()
  const { t, i18n } = useTranslation()
  const username = useManagerStore((state) => state.username)
  const {
    quizzId, updatedAt, createSnapshot, isDirty, currentQuestion, questions,
    setSubject, setThemeId, insertQuestions, removeQuestions, setCurrentIndex,
  } = useQuizzEditor()
  const mode = props.templateMode ? "template" : "quiz"
  const [instance] = useState(() => uuid())
  const [tab] = useState(readTabId)
  const storageKey = draftKey(username, mode, quizzId, quizzId ? undefined : instance)
  const [offeredDrafts, setOfferedDrafts] = useState(() => openDraft ? [] : findDrafts(username, quizzId, mode))
  const draftOffered = offeredDrafts.length > 0
  const unconfirmedCreate = useRef<UnconfirmedCreate | null>(null)
  const [draftVersion, setDraftVersion] = useState<string | null | undefined>(undefined)
  const [saveCount, setSaveCount] = useState(0)
  const discardCurrent = useRef<(() => void) | null>(null)
  const openedDraft = useRef(false)
  const [issue, setIssue] = useState<EditorFieldIssue | null>(null)
  const questionFrame = useRef<HTMLDivElement>(null)
  const issueId = useId()
  const activeIssue = issue?.questionId === currentQuestion.id ? issue : null
  const snapshot = createSnapshot()

  // Another tab may keep its own draft of the same quiz under this key.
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

  const persistDraft = useCallback(() => storeDraft(storageKey, {
    ...JSON.parse(snapshot),
    savedAt: Date.now(),
    updatedAt: draftVersion === undefined ? updatedAt : draftVersion,
    instance,
    tab,
    unconfirmedCreate: unconfirmedCreate.current,
  }), [snapshot, storageKey, updatedAt, draftVersion, instance, tab])

  useImperativeHandle(draftGuard, () => () => !isDirty || persistDraft(), [isDirty, persistDraft])

  useEffect(() => {
    if (draftOffered) return
    if (!isDirty) {
      removeOwnDraft()
      return
    }

    const timer = window.setTimeout(persistDraft, 400)
    const cancel = () => {
      window.clearTimeout(timer)
      window.removeEventListener("pagehide", persistDraft)
    }
    discardCurrent.current = cancel
    window.addEventListener("pagehide", persistDraft)
    return cancel
  }, [isDirty, draftOffered, persistDraft, removeOwnDraft, saveCount])

  const restoreDraft = ({ key, draft }: StoredDraft) => {
    setSubject(draft.subject)
    setThemeId(draft.themeId)
    insertQuestions(0, draft.questions)
    removeQuestions(questions.map((_, index) => draft.questions.length + index))
    setCurrentIndex(0)
    setDraftVersion(draft.updatedAt)
    unconfirmedCreate.current = draft.unconfirmedCreate ?? null
    setOfferedDrafts([])
    // Move the entry, but leave the original to another tab that may still use it.
    const moved = storeDraft(storageKey, { ...draft, instance, tab })
    if (moved && key !== storageKey && (!draft.instance || draft.tab === tab)) removeDraft(key)
  }

  const discardDraft = ({ key }: StoredDraft) => {
    removeDraft(key)
    setOfferedDrafts((drafts) => drafts.filter((item) => item.key !== key))
  }

  useEffect(() => {
    if (!openDraft || openedDraft.current) return
    openedDraft.current = true
    restoreDraft(openDraft)
  })

  // Use the existing controls' labels while the question components retain
  // their public API for the shared submission editor.
  useEffect(() => {
    const frame = questionFrame.current
    if (!activeIssue || !frame) return
    const [field, position] = activeIssue.path
    const index = typeof position === "number" ? position : 0
    const answerLabel = ANSWERS_LABELS[index]
    const label = field === "solutions" ? t("quizz:markAnswerCorrectLabel", { label: answerLabel }) :
      t("quizz:question.inputLabel")
    const labelled = (name: string) => Array.from(frame.querySelectorAll<HTMLElement>("[aria-label]"))
      .find((item) => item.getAttribute("aria-label") === name)
    const byPlaceholder = (key: string) => Array.from(frame.querySelectorAll<HTMLInputElement>("input[placeholder]"))
      .filter((item) => item.placeholder === t(key))[index]

    const byTestId = (id: string) => frame.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? undefined
    let control: HTMLElement | undefined
    if (field === "answers") {
      control = byTestId(`answer-input-${index}`)
    } else if (field === "cooldown" || field === "time") {
      control = frame.querySelectorAll<HTMLInputElement>("aside input[type=number]")[field === "time" ? 1 : 0]
    } else if (field === "min" || field === "max" || field === "correct" || field === "step" || field === "unit") {
      control = Array.from(frame.querySelectorAll<HTMLLabelElement>("aside label"))
        .find((item) => item.querySelector("span")?.textContent === t(`quizz:slider.${field}`))
        ?.querySelector("input") ?? undefined
    } else if (field === "acceptedAnswers") {
      control = byPlaceholder("quizz:typeAnswer.acceptedAnswerPlaceholder") ?? labelled(t("quizz:typeAnswer.addAcceptedAnswer"))
    } else if (field === "slots" || field === "leftItems") {
      const prefix = field === "slots" ? `fillblank-slot-${index}` : `matching-item-${index}`
      const option = activeIssue.path[3]
      control = activeIssue.path[2] === "options" && typeof option === "number"
        ? byTestId(`${prefix}-opt-${option}`)
        : byTestId(`${prefix}-correct-0`)
      control ??= byTestId(field === "slots" ? "fillblank-add-slot" : `matching-label-${index}`) ??
        byTestId("matching-add-item")
    } else if (field === "segments" || field === "hotspots") {
      control = field === "segments"
        ? byTestId(`fillblank-segment-${index}`) ?? byTestId("fillblank-segment-trailing")
        : byTestId(`droppin-${String(activeIssue.path[2] ?? "x")}-${index}`) ?? byTestId("droppin-add-zone")
    } else if (field === "chunks" || field === "items" || field === "correctOrder") {
      const placeholder = {
        chunks: "quizz:sentenceBuilder.chunkPlaceholder", items: "quizz:sequencing.itemPlaceholder",
        correctOrder: "quizz:sequencing.itemPlaceholder",
      }[field]
      control = byPlaceholder(placeholder) ?? (field === "chunks"
        ? labelled(t("quizz:sentenceBuilder.addChunk"))
        : byPlaceholder("quizz:sequencing.newItemPlaceholder"))
    } else {
      control = labelled(label)
    }
    control ??= frame.querySelector<HTMLElement>("input") ?? undefined
    if (!control) return
    const previousInvalid = control.getAttribute("aria-invalid")
    const previousDescription = control.getAttribute("aria-describedby")
    control.setAttribute("aria-invalid", "true")
    control.setAttribute("aria-describedby", [previousDescription, issueId].filter(Boolean).join(" "))
    const focus = window.requestAnimationFrame(() => control.focus())
    return () => {
      window.cancelAnimationFrame(focus)
      if (previousInvalid === null) control.removeAttribute("aria-invalid")
      else control.setAttribute("aria-invalid", previousInvalid)
      if (previousDescription === null) control.removeAttribute("aria-describedby")
      else control.setAttribute("aria-describedby", previousDescription)
    }
  }, [activeIssue, issueId, t])

  return (
    <div className="relative flex h-svh flex-col overflow-hidden">
      {/* Solid app surface — content sits here, never on the page background.
          .console-shell pins --accent-tint and related tokens for the Quiz
          Editor's derived theme colors (active type selector, header band). */}
      <div className="console-shell relative z-10 m-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-theme)] bg-[var(--surface-2)] shadow-lg sm:m-3 2xl:mx-auto 2xl:w-full 2xl:max-w-[110rem]">
        <EditorFeedbackContext.Provider value={{ setIssue, clearDraft, persistDraft, draftVersion, draftOffered, unconfirmedCreate }}>
          <div className="relative z-20 shrink-0" inert={draftOffered}>
            <QuizzEditorHeader {...props} />
          </div>
        </EditorFeedbackContext.Provider>
        {!isConnected && (
          <p role="status" className="shrink-0 bg-status-pending-bg px-3 py-1 text-sm text-status-pending-text">
            {t("quizz:editor.offline")}
          </p>
        )}
        {draftOffered && (
          <div className="flex max-h-60 shrink-0 flex-col items-start gap-2 overflow-y-auto border-b border-[var(--line)] bg-[var(--surface)] px-3 py-2">
            {offeredDrafts.map((item, index) => {
              const textId = `${issueId}-draft-${index}`
              return (
                <div key={item.key} className="flex flex-wrap items-center gap-2">
                  <p id={textId} role="status" className="text-sm text-[var(--ink-muted)]">
                    {!quizzId && item.draft.subject && <strong className="mr-2 text-[var(--ink)]">{item.draft.subject}</strong>}
                    {t("quizz:editor.draftFound", { date: new Date(item.draft.savedAt).toLocaleString(i18n.language) })}
                  </p>
                  <Button size="sm" variant="secondary" className="min-h-11" aria-describedby={textId} onClick={() => restoreDraft(item)}>{t("quizz:editor.restoreDraft")}</Button>
                  <Button size="sm" variant="secondary" className="min-h-11" aria-describedby={textId} onClick={() => discardDraft(item)}>{t("manager:editor.discard")}</Button>
                </div>
              )
            })}
            {!quizzId && (
              <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setOfferedDrafts([])}>{t("quizz:editor.startBlank")}</Button>
            )}
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row" inert={draftOffered}>
          <QuizzEditorSidebar />
          <div ref={questionFrame} className="flex min-h-0 flex-1 flex-col overflow-hidden" onChange={() => setIssue(null)}>
            {activeIssue && <p id={issueId} className="shrink-0 px-3 py-1 text-sm text-state-wrong">{activeIssue.message}</p>}
            <QuestionEditor />
          </div>
        </div>
      </div>
    </div>
  )
}

export default QuizzEditorShell
