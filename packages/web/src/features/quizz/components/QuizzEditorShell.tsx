import Button from "@razzoozle/web/components/Button"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
import QuizzEditorHeader, {
  EditorFeedbackContext,
  validateEditorQuiz,
  type DraftSaveConfirmation,
  type EditorFieldIssue,
  type QuizzEditorHeaderProps,
  type UnconfirmedCreate,
} from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import QuizzEditorSidebar, { UndoLine } from "@razzoozle/web/features/quizz/components/QuizzEditorSidebar"
import { slideElementId } from "@razzoozle/web/features/quizz/components/QuizzEditorCard"
import { QUESTION_TEXT_ID } from "@razzoozle/web/features/quizz/components/QuestionEditor/editorParts"
import { useQuizzEditor, type QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  DRAFT_ID_KEY,
  clearUnstoredDraft,
  draftKey,
  findDrafts,
  formerDraftId,
  lockDraftId,
  readDraft,
  releaseDraft,
  removeDraft,
  removeUnchangedDraft,
  storeDraft,
  type StoredDraft,
} from "@razzoozle/web/features/quizz/drafts"
import { EditorPreview } from "@razzoozle/web/features/quizz/preview/EditorPreview"
import useScreenSize from "@razzoozle/web/hooks/useScreenSize"
import clsx from "clsx"
import {
  Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent,
} from "react"
import { useTranslation } from "react-i18next"
import toast from "react-hot-toast"
import { v7 as uuid } from "uuid"
// Side-effect: defines `--accent-tint` / `--accent-contrast`, the derived theme
// tokens the header band + active type pills consume. Shared with the console.
import "@razzoozle/web/features/manager/components/console/tokens.css"
import { DraftBar } from "./DraftBar"
import { issueTarget } from "./issueTarget"

interface QuizzEditorShellProps extends QuizzEditorHeaderProps {
  /** Take over this draft as a new quiz right away. */
  openDraft?: StoredDraft
}

/**
 * The editor frame: header on top, below it the question list, the open question
 * and its settings in three columns with a line between them. Each column
 * scrolls on its own.
 *
 *  - ≥ lg (1024px): 300px · free · 250px, 28px apart.
 *  - ≥ md (768px): 225px · free · 191px, 15px apart.
 *  - < md: the open question alone. The list is a page of its own, the settings
 *    fold out below the question (`QuestionEditorConfig`).
 */
const QuizzEditorShell = ({ openDraft, ...props }: QuizzEditorShellProps) => {
  const { isConnected } = useSocket()
  const { t, i18n } = useTranslation()
  const username = useManagerStore((state) => state.username)
  const {
    quizzId, updatedAt, createSnapshot, isDirty, currentIndex, currentQuestion, questions, subject, themeId, cover,
    setSubject, setThemeId, setCover, restoreQuestions, setCurrentIndex,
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
  const isPhone = useScreenSize().width < 768
  const [listRequested, setListOpen] = useState(false)
  const listOpen = isPhone && listRequested
  const [saveSlot, setSaveSlot] = useState<HTMLElement | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const listTrigger = useRef<HTMLButtonElement>(null)
  const unconfirmedCreate = useRef<UnconfirmedCreate | null>(null)
  const [draftVersion, setDraftVersion] = useState<string | null | undefined>(undefined)
  const baseVersion = draftVersion === undefined
    ? (props.templateMode ? props.templateMode.meta.etag ?? null : updatedAt)
    : draftVersion
  const [saveCount, setSaveCount] = useState(0)
  const discardCurrent = useRef<(() => void) | null>(null)
  const openedDraft = useRef(false)
  const [issue, setIssue] = useState<EditorFieldIssue | null>(null)
  const [submitted, setSubmitted] = useState(new Map<QuestionWithId, EditorFieldIssue>())
  const setIssues = (issues: Map<QuestionWithId, EditorFieldIssue>, focus: boolean) => {
    setSubmitted(issues)
    setIssue(focus ? issues.values().next().value ?? null : null)
    // The mistake is in the question or, without `focus`, in the title. The list of a phone hides both.
    if (!focus || issues.size) setListOpen(false)
    if (issues.size) setPreviewing(false)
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
  const addQuestionTrigger = useRef<HTMLButtonElement>(null)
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

  // A failed write counts until one succeeds: typing on does not store anything.
  const [lastWrite, setLastWrite] = useState<{ snapshot: string; stored: boolean } | null>(null)
  const draftState = lastWrite?.stored === false ? "failed" : lastWrite?.snapshot === snapshot ? "stored" : "pending"

  const removeOwnDraft = useCallback(() => {
    setLastWrite(null)
    if (readDraft(storageKey)?.instance === instance) removeDraft(storageKey)
  }, [storageKey, instance])

  const persistDraft = useCallback((open = true, saved?: DraftSaveConfirmation) => {
    const key = saved?.id ? draftKey(username, mode, saved.id, instance) : storageKey
    const stored = storeDraft(key, {
      ...JSON.parse(snapshot),
      cover,
      currentIndex,
      savedAt: Date.now(),
      updatedAt: mode === "quiz" ? (saved ? saved.updatedAt ?? updatedAt : baseVersion) : null,
      ...(mode === "template" && { templateEtag: saved ? saved.templateEtag ?? null : baseVersion }),
      instance: open ? instance : undefined,
      unconfirmedCreate: unconfirmedCreate.current,
    })
    if (stored && key !== storageKey && readDraft(storageKey)?.instance === instance) removeDraft(storageKey)
    setLastWrite({ snapshot, stored })
    return stored
  }, [snapshot, cover, currentIndex, storageKey, username, mode, updatedAt, baseVersion, instance])

  const clearDraft = (saved?: DraftSaveConfirmation) => {
    discardCurrent.current?.()
    if (saved) {
      setDraftVersion(saved.templateEtag)
      setSaveCount((count) => count + 1)
      if (!saved.unchanged) {
        persistDraft(true, saved)
        return
      }
    }
    removeOwnDraft()
  }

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
    if (draft.cover !== undefined) setCover(draft.cover)
    restoreQuestions(draft.questions, draft.currentIndex)
    setDraftVersion(mode === "template"
      ? (typeof draft.templateEtag === "string" && draft.templateEtag ? draft.templateEtag : null)
      : draft.updatedAt)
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

  const discardDraft = async (item: StoredDraft) => {
    const owner = readDraft(item.key)?.instance
    const removeOpen = () => { toast.error(t("quizz:draft.removeOpen")) }
    const removeUnchanged = () => {
      if (!removeUnchangedDraft(item, { instance: owner })) {
        toast.error(t("quizz:draft.removeChanged"))
        setOfferedDrafts(findDrafts(username, quizzId, mode))
        return
      }
      setOfferedDrafts((drafts) => drafts.filter(({ key }) => key !== item.key))
    }
    if (owner && navigator.locks && !(owner === instance && ownsInstance)) {
      // Where the browser refuses locks, the time of the last change has to do.
      await lockDraftId(owner, removeUnchanged, removeOpen).catch(removeUnchanged)
    } else {
      removeUnchanged()
    }
  }

  useEffect(() => {
    if (!openDraft || openedDraft.current) return
    openedDraft.current = true
    restoreDraft(openDraft)
    clearUnstoredDraft(openDraft.key)
  })

  useEffect(() => {
    const frame = questionFrame.current
    if (!activeIssue || !frame) return
    document.getElementById(slideElementId(activeIssue.questionId))
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
    const control = issueTarget(frame, activeIssue.path)
    if (!control) return
    const details = control.closest("details")
    if (details) details.open = true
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
  }, [activeIssue, issueId])

  // Back from the list on a phone. A question just added has the cursor in its text.
  const wasListOpen = useRef(false)
  useLayoutEffect(() => {
    if (wasListOpen.current && !listOpen && !questionFrame.current?.contains(document.activeElement)) {
      listTrigger.current?.focus()
    }
    wasListOpen.current = listOpen
  }, [listOpen])

  // Back from the preview the cursor stands in the question text, or a moment later at a mistake.
  const wasPreviewing = useRef(false)
  useLayoutEffect(() => {
    if (wasPreviewing.current && !previewing) document.getElementById(QUESTION_TEXT_ID)?.focus()
    wasPreviewing.current = previewing
  }, [previewing])

  useEffect(() => {
    if (draftOffered || previewing) return
    const openTypePicker = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.isComposing || event.repeat || (!event.ctrlKey && !event.metaKey) ||
        (event.target as HTMLElement | null)?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      event.preventDefault()
      event.stopPropagation()
      addQuestionTrigger.current?.click()
    }
    window.addEventListener("keydown", openTypePicker, true)
    return () => window.removeEventListener("keydown", openTypePicker, true)
  }, [draftOffered, previewing])

  // Older browsers ignore inert, and disabled fieldsets do not lock custom controls.
  const blockDraftInput = draftOffered ? (event: SyntheticEvent) => event.stopPropagation() : undefined

  return (
    <div className="relative flex h-svh flex-col overflow-clip">
      {/* .console-shell pins --accent-tint and related tokens for the Quiz
          Editor's derived theme colors.
          overflow-clip, not hidden: focusing a mistake must not scroll the header away. */}
      <div className="console-shell relative z-10 mx-auto flex min-h-0 w-full max-w-400 flex-1 flex-col overflow-clip bg-surface">
        <EditorFeedbackContext.Provider value={{ issue: activeIssue, setIssues, setIssue, clearDraft, persistDraft, draftState, draftVersion: baseVersion, draftOffered, unconfirmedCreate }}>
          <fieldset
            className={clsx("relative z-20 m-0 min-w-0 shrink-0 border-0 p-0", lockedStyle)}
            disabled={draftOffered}
            inert={draftOffered}
            onPointerDownCapture={blockDraftInput}
            onKeyDownCapture={blockDraftInput}
          >
            <QuizzEditorHeader
              {...props}
              saveSlot={listOpen ? saveSlot : undefined}
              previewing={previewing}
              onPreview={() => setPreviewing(true)}
            />
          </fieldset>
        {!isConnected && (
          <p className="shrink-0 bg-status-pending-bg px-3 py-1 text-sm text-status-pending-text sm:px-4">
            {/* While it is being written it keeps its room, so nothing moves with every key. */}
            {isDirty && draftState !== "failed" && (
              <strong className={clsx("mr-1 font-semibold", draftState !== "stored" && "invisible")}>
                {t("quizz:draft.offlineTitle")}
              </strong>
            )}
            <span role="status">{t("quizz:draft.offlineText")}</span>
          </p>
        )}
        <DraftBar
          drafts={offeredDrafts}
          saved={!!quizzId}
          canRestore={ownsInstance}
          onRestore={restoreDraft}
          onDiscard={(draft) => { void discardDraft(draft) }}
          onOpenSaved={continueWithoutDraft}
        />
        {previewing && (
          <EditorPreview
            questions={questions}
            index={currentIndex}
            onIndexChange={setCurrentIndex}
            onClose={() => setPreviewing(false)}
            backLabel={t("quizz:preview.back")}
          />
        )}
        {/* Only hidden meanwhile: open settings, selections and half typed numbers stay as they are. */}
        <fieldset
          className={clsx("m-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-0 p-0 md:flex-row md:pl-4", lockedStyle, previewing && "hidden")}
          disabled={draftOffered}
          inert={draftOffered}
          onPointerDownCapture={blockDraftInput}
          onKeyDownCapture={blockDraftInput}
        >
          <QuizzEditorSidebar
            addTriggerRef={addQuestionTrigger}
            errors={new Set(invalid.map(({ problem }) => problem.questionId))}
            open={listOpen}
            saveSlot={setSaveSlot}
            onClose={isPhone ? () => setListOpen(false) : undefined}
          />
          <div
            ref={questionFrame}
            className={clsx("flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-line md:ml-1.75 md:border-l lg:ml-3.5", listOpen && "hidden")}
            onChange={() => clearIssueOf(currentQuestion.id)}
          >
            {invalid.length > 0 && (
              <div role="alert" className="mx-3 mt-2 max-h-24 shrink-0 overflow-y-auto rounded-lg bg-status-offline-bg px-3 text-sm font-medium text-status-offline-text md:mr-4 md:ml-1.75 lg:ml-3.25">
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
              <p id={issueId} className="shrink-0 px-3 py-1 text-sm text-status-offline-text md:px-1.75 lg:px-3.25">
                {t("quizz:editor.slideError", { index: currentIndex + 1, message: activeIssue.message })}
              </p>
            )}
            <QuestionEditor
              lead={(
                <div className="flex items-center justify-between gap-2">
                  <p className="text-ink-muted tabular-nums" style={{ fontSize: 13 }}>
                    {t("quizz:canvas.counter", { index: currentIndex + 1, total: questions.length })}
                  </p>
                  {isPhone && (
                    <Button ref={listTrigger} variant="secondary" size="sm" onClick={() => setListOpen(true)}>
                      {t("quizz:list.open")}
                    </Button>
                  )}
                </div>
              )}
            />
          </div>
          {isPhone && !listOpen && (
            <div className="shrink-0 border-t border-line px-3 py-1">
              {/* Down here, an offer to undo moves nothing in the question. */}
              <UndoLine onUndo={() => listTrigger.current?.focus({ preventScroll: true })} />
              <div className="flex justify-between gap-2">
                <Button variant="ghost" size="sm" disabled={currentIndex === 0} onClick={() => setCurrentIndex(currentIndex - 1)}>
                  {t("quizz:canvas.previous")}
                </Button>
                <Button variant="ghost" size="sm" disabled={currentIndex >= questions.length - 1} onClick={() => setCurrentIndex(currentIndex + 1)}>
                  {t("quizz:canvas.next")}
                </Button>
              </div>
            </div>
          )}
        </fieldset>
        </EditorFeedbackContext.Provider>
      </div>
    </div>
  )
}

export default QuizzEditorShell
