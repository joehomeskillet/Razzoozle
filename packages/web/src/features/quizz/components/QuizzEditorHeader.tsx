import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { useSocket, type SocketContextValue } from "@razzoozle/web/features/game/contexts/socket-context"
import Select from "@razzoozle/web/components/Select"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import { useAckQueue } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { tokensMatchSentence } from "@razzoozle/web/features/quizz/wortartenTokens"
import {
  createTemplate,
  formatTemplateApiError,
  updateTemplate,
  type TemplateMeta,
} from "@razzoozle/web/lib/templatesApi"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import {
  createContext, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type RefObject,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { CopyPlus, Play } from "lucide-react"
import { v7 as uuid } from "uuid"

const SUBJECT_INPUT_ID = "quizz-subject-input"
const SUBJECT_ERROR_ID = "quizz-subject-error"
/** For mistakes without a field to show them at. A new one replaces the last. */
const VALIDATION_TOAST = { id: "editor-validation" }
const SAVE_TIMEOUT_MS = 15_000
const QUIZ_CONFLICT = "errors:quizz.conflict"
const QUIZ_NOT_FOUND = "errors:quizz.notFound"
// The shared queue sees the first error argument. Socket.IO delivers onAny first.
const quizRefusalIds = new WeakMap<SocketContextValue["socket"], { requestId?: string }>()

export const useQuizRefusalRequestId = (socket: SocketContextValue["socket"]) => {
  useEffect(() => {
    if (quizRefusalIds.has(socket)) return
    const error: { requestId?: string } = {}
    quizRefusalIds.set(socket, error)
    socket.onAny((event, data: unknown, errorId: unknown) => {
      const requestId = event === EVENTS.QUIZZ.ERROR ? errorId
        : event === EVENTS.MANAGER.UNAUTHORIZED && data && typeof data === "object" && "requestId" in data
          ? data.requestId : undefined
      error.requestId = typeof requestId === "string" ? requestId : undefined
    })
  }, [socket])

  return () => quizRefusalIds.get(socket)?.requestId
}

export interface QuizzEditorHeaderProps {
  templateMode?: {
    templateId: string
    meta: TemplateMeta
  }
  onCreated?: (id: string) => void
  onReload?: () => void
  draftGuard?: RefObject<DraftGuard | null>
}

/**
 * Called when the session has ended: stops the open save and stores unsaved
 * edits. False if that failed, null if the reply belongs to another editor.
 */
export type DraftGuard = (requestId?: string) => boolean | null

export interface EditorFieldIssue {
  questionId: string
  path: PropertyKey[]
  message: string
}

/** A sent create whose result is still open. It outlives a reload in the local draft. */
export interface UnconfirmedCreate {
  requestId: string
  snapshot: string
}

export const EditorFeedbackContext = createContext<{
  issue: EditorFieldIssue | null
  setIssue: (issue: EditorFieldIssue | null) => void
  clearDraft: (saved?: boolean) => void
  persistDraft: () => boolean
  draftVersion: string | null | undefined
  draftOffered: boolean
  unconfirmedCreate: RefObject<UnconfirmedCreate | null>
}>({
  issue: null, setIssue: () => {}, clearDraft: () => {}, persistDraft: () => false,
  draftVersion: undefined, draftOffered: false, unconfirmedCreate: { current: null },
})

interface SaveRequest {
  kind: "create" | "update" | "template"
  id: string | null
  requestId: string
  subject: string
  snapshot: string
  timer?: number
  send: () => void
  proceed?: () => void
  interrupted?: boolean
  attempt?: object
  /** Frees the shared queue while the reply is still open. */
  abandon?: () => void
  acceptLegacyCreateReply?: boolean
}

interface SavedQuiz {
  id: string
  updatedAt?: string
  requestId?: string
}

// Older servers cannot correlate a reply to a repeated create.
const answers = (request: SaveRequest, requestId?: string) =>
  requestId === request.requestId ||
  (requestId === undefined && (request.kind === "update" || request.acceptLegacyCreateReply === true))

const QuizzEditorHeader = ({ templateMode, onCreated, onReload, draftGuard }: QuizzEditorHeaderProps) => {
  const {
    quizzId, updatedAt, subject, setSubject, themeId, setThemeId,
    questions, setCurrentIndex, updateQuestionById, isDirty, createSnapshot, markSaved,
  } = useQuizzEditor()
  const {
    setIssue, clearDraft, persistDraft, draftVersion, draftOffered, unconfirmedCreate,
  } = useContext(EditorFeedbackContext)
  const themeTemplates = useManagerStore((state) => state.config?.themeTemplates)
  const role = useManagerStore((state) => state.role)
  const { socket, isConnected } = useSocket()
  const getQuizRefusalRequestId = useQuizRefusalRequestId(socket)
  const navigate = useNavigate()
  const { t, i18n } = useTranslation("quizz")
  const { enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR)
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => isDirty && current.pathname !== next.pathname,
    enableBeforeUnload: isDirty,
    withResolver: true,
  })

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "unconfirmed" | "reconciling">("idle")
  // An object, so that the same mistake in a second save moves the focus again.
  const [subjectError, setSubjectError] = useState<{ message: string } | null>(null)
  const [dialog, setDialog] = useState<"conflict" | "deleted" | "test" | "template" | null>(null)
  const [deletedId, setDeletedId] = useState<string | null>(null)
  const pending = useRef<SaveRequest | null>(null)
  const latestSnapshot = useRef(createSnapshot)
  const latestPersistDraft = useRef(persistDraft)
  const savedSubject = useRef(subject)
  const saveButton = useRef<HTMLButtonElement>(null)
  const dialogOpener = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    latestSnapshot.current = createSnapshot
    latestPersistDraft.current = persistDraft
  }, [createSnapshot, persistDraft])

  const clearPending = useCallback(() => {
    const request = pending.current
    pending.current = null
    window.clearTimeout(request?.timer)
    request?.abandon?.()
  }, [])

  useEffect(() => clearPending, [clearPending])

  const failSave = (message: string) => {
    const request = pending.current
    clearPending()
    setSaveStatus("idle")
    blocker.reset?.()
    if (request?.kind === "create") {
      unconfirmedCreate.current = null
      if (isDirty) persistDraft()
    }
    if (message === QUIZ_CONFLICT) {
      setDialog("conflict")
    } else if (message === QUIZ_NOT_FOUND && request?.kind === "update") {
      setDeletedId(request.id)
      setDialog("deleted")
    } else {
      toast.error(t(i18n.exists(message) ? message : "quizz:editor.saveFailed"))
    }
  }

  const completeSave = (request: SaveRequest, data?: SavedQuiz) => {
    if (pending.current !== request) return
    const unchangedSinceSend = request.snapshot === latestSnapshot.current()
    clearPending()
    setSaveStatus("idle")
    if (request.kind === "create") {
      unconfirmedCreate.current = null
      setDeletedId(null)
    }
    clearDraft(true)
    savedSubject.current = request.subject
    markSaved({ id: data?.id, updatedAt: data?.updatedAt, snapshot: request.snapshot })
    toast.success(t({
      template: "manager:templates.saved",
      create: "quizz:quizzSaved",
      update: "quizz:quizzUpdated",
    }[request.kind]))

    if (request.proceed && unchangedSinceSend) {
      request.proceed()
    } else {
      blocker.reset?.()
      if (request.kind === "create" && data) onCreated?.(data.id)
    }
  }

  const markUnconfirmed = (request: SaveRequest) => {
    request.proceed = undefined
    blocker.reset?.()
    setSaveStatus("unconfirmed")
  }

  const settleSave = (request: SaveRequest, error: string | null, saved?: SavedQuiz) => {
    if (!error) completeSave(request, saved)
    else if (error === "errors:connection.timeout") markUnconfirmed(request)
    else if (error === "errors:connection.interrupted" || error === "errors:connection.offline") {
      request.interrupted = true
      request.proceed = undefined
      blocker.reset?.()
      setSaveStatus("reconciling")
    } else failSave(error)
  }
  const latestSettleSave = useRef(settleSave)
  useLayoutEffect(() => {
    latestSettleSave.current = settleSave
  })

  const transmit = (request: SaveRequest) => {
    request.interrupted = false
    setSaveStatus("saving")
    if (request.kind === "template") {
      request.timer = window.setTimeout(() => markUnconfirmed(request), SAVE_TIMEOUT_MS)
      request.send()
      return
    }

    const attempt = {}
    request.attempt = attempt
    let saved: SavedQuiz | undefined
    const settle = (error: string | null) => {
      if (pending.current !== request || request.attempt !== attempt) return
      // The route hears the same refusal and ends this save with its session.
      if (error === "errors:class.unauthorized") return
      latestSettleSave.current(request, error, saved)
    }
    const confirm = (data: SavedQuiz) => {
      if (!answers(request, data.requestId)) return false
      if (request.kind === "update" && data.id !== request.id) return false
      saved = data
      return true
    }
    enqueue([{
      requestId: request.requestId,
      timeoutMs: SAVE_TIMEOUT_MS,
      onLate: settle,
      send: ({ fail, abandon }) => {
        if (pending.current !== request) return fail("errors:connection.interrupted")
        request.abandon = abandon
        request.send()
      },
      replies: {
        ...(request.kind === "create" ? { [EVENTS.QUIZZ.SAVE_SUCCESS]: confirm } : { [EVENTS.QUIZZ.UPDATE_SUCCESS]: confirm }),
        [EVENTS.QUIZZ.ERROR]: (message) => answers(request, getQuizRefusalRequestId()) ? message : false,
      },
    }], ({ error }) => settle(error))
  }

  const handleSave = (proceed?: () => void, mode?: "overwrite" | "asNew") => {
    if (!isConnected || pending.current || draftOffered) return

    if (quizzId && quizzId === deletedId && mode !== "asNew") {
      blocker.reset?.()
      setDialog("deleted")
      return
    }

    setDialog(null)
    setSubjectError(null)
    setIssue(null)

    const updating = !!quizzId && mode !== "asNew"
    const resumed = templateMode || updating ? null : unconfirmedCreate.current
    // A resumed create repeats exactly what was sent.
    const entries = resumed ? [] : questions.map(adoptPendingEntry)
    const refusedIndex = entries.findIndex(({ issue }) => issue)
    const refused = entries[refusedIndex]?.issue
    if (refused) {
      blocker.reset?.()
      setCurrentIndex(refusedIndex)
      setIssue({ questionId: questions[refusedIndex].id, path: refused.path, message: t(refused.message) })
      return
    }
    const completed = entries.map(({ question }) => question)
    const snapshot = resumed?.snapshot ?? createSnapshot(completed)
    const clicked: { subject: string; themeId: string; questions: Question[] } =
      resumed ? JSON.parse(resumed.snapshot) : { subject, themeId, questions: completed }
    const staleWordsIndex = clicked.questions.findIndex((question) =>
      question.type === "wortarten" &&
      !tokensMatchSentence(question.sentence ?? "", question.tokens ?? []),
    )
    if (staleWordsIndex >= 0) {
      blocker.reset?.()
      const message = t("quizz:wortarten.tokensMismatch")
      if (resumed) toast.error(message, VALIDATION_TOAST)
      else {
        setCurrentIndex(staleWordsIndex)
        setIssue({ questionId: questions[staleWordsIndex].id, path: ["sentence"], message })
      }
      return
    }

    const trimmedQuestions = clicked.questions.map((question) =>
      dropEmptyAnswers(projectQuestionForSave(question)),
    )
    const result = quizzValidator.safeParse({ ...clicked, questions: trimmedQuestions })
    if (!result.success) {
      blocker.reset?.()
      const { path, message } = result.error.issues[0]
      const translated = t(i18n.exists(message) ? message : "quizz:editor.invalidField")
      if (path[0] === "subject") {
        setSubjectError({ message: translated })
      } else if (!resumed && path[0] === "questions" && typeof path[1] === "number") {
        const index = path[1]
        const question = questions[index]
        if ((question.type as string) === "vokabelliste") {
          setCurrentIndex(index)
          setIssue({ questionId: question.id, path: ["vokabel"], message: t("quizz:vokabel.createFirst") })
          return
        }
        const fieldPath = path.slice(2)
        if (!fieldPath.length) {
          const field = ({
            "errors:quizz.sliderMissing": question.min == null ? "min" : question.max == null ? "max" : "correct",
            "errors:quizz.sliderRange": "max",
            "errors:quizz.sliderCorrect": "correct",
            "errors:quizz.tooFewAnswers": "answers",
            "errors:quizz.noSolution": "solutions",
          } as Record<string, string>)[message] ?? "question"
          fieldPath.push(field)
        }
        if (fieldPath[0] === "answers" && fieldPath.length === 1) {
          const empty = question.answers?.findIndex((answer) => !answer.trim()) ?? -1
          if (empty >= 0) fieldPath.push(empty)
        } else if (fieldPath[0] === "answers" && typeof fieldPath[1] === "number") {
          const rawAnswers = question.answers ?? []
          const trimmedAnswers = trimmedQuestions[index].answers ?? []
          if (trimmedAnswers.length !== rawAnswers.length) {
            let nonEmptySeen = 0
            const mapped = rawAnswers.findIndex((answer) => {
              if (answer.trim() === "") return false
              return nonEmptySeen++ === fieldPath[1]
            })
            if (mapped >= 0) fieldPath[1] = mapped
          }
        }
        setCurrentIndex(index)
        setIssue({ questionId: question.id, path: fieldPath, message: translated })
      } else toast.error(translated, VALIDATION_TOAST)
      return
    }

    const requestId = resumed?.requestId ?? uuid()
    const payload = {
      subject: clicked.subject,
      questions: result.data.questions,
      ...(clicked.themeId ? { themeId: clicked.themeId } : {}),
      requestId,
    }
    const expectedUpdatedAt = draftVersion === undefined ? updatedAt : draftVersion
    const request: SaveRequest = {
      kind: templateMode ? "template" : updating ? "update" : "create",
      id: quizzId,
      requestId,
      subject: clicked.subject,
      snapshot,
      proceed,
      send: () => {
        if (templateMode) {
          const { category, description, tags } = templateMode.meta
          updateTemplate(templateMode.templateId, {
            name: clicked.subject, category, description, tags, questions: result.data.questions,
          })
            .then(() => completeSave(request))
            .catch(() => {
              if (pending.current === request) failSave("manager:templates.saveError")
            })
        } else if (updating) {
          const update = {
            ...payload,
            id: quizzId,
            ...(mode !== "overwrite" && expectedUpdatedAt ? { expectedUpdatedAt } : {}),
          }
          socket.emit(EVENTS.QUIZZ.UPDATE, update)
        } else {
          request.acceptLegacyCreateReply = unconfirmedCreate.current?.requestId !== requestId
          if (request.acceptLegacyCreateReply) {
            unconfirmedCreate.current = { requestId, snapshot }
            latestPersistDraft.current()
          }
          socket.emit(EVENTS.QUIZZ.SAVE, payload)
        }
      },
    }
    // The editor shows what is being saved.
    completed.forEach((question, index) => {
      if (question !== questions[index]) updateQuestionById(question.id, question)
    })
    pending.current = request
    transmit(request)
  }

  useImperativeHandle(draftGuard, () => (requestId) => {
    const request = pending.current
    if (requestId !== undefined && requestId !== request?.requestId) return null
    if (request?.kind === "create" && requestId === request.requestId) unconfirmedCreate.current = null
    clearPending()
    setSaveStatus("idle")
    blocker.reset?.()
    if (!request && !isDirty) return true
    const stored = persistDraft()
    toast.error(t(stored ? "quizz:editor.sessionExpired" : "quizz:editor.draftPersistFailed"))
    return stored || !isDirty
  })

  useEffect(() => {
    const request = pending.current
    if (isConnected && socket.connected && request?.interrupted) transmit(request)
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault()
        if (!dialog && blocker.status === "idle") handleSave()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  useEffect(() => {
    if (subjectError) document.getElementById(SUBJECT_INPUT_ID)?.focus()
  }, [subjectError])

  const handleExit = () => {
    void navigate({ to: "/manager/config/$tab", params: { tab: "quiz" } })
  }

  const openTestPlay = () => {
    if (quizzId) window.open(`/quizz/${encodeURIComponent(quizzId)}/solo`, "_blank", "noopener,noreferrer")
  }

  const handleTestPlay = () => {
    if (isDirty) setDialog("test")
    else openTestPlay()
  }

  const saveAsTemplate = async () => {
    if (!quizzId) return
    try {
      await createTemplate({
        name: savedSubject.current, category: "custom", description: "", tags: [],
        questions: [], fromQuizId: quizzId,
      })
      toast.success(t("manager:templates.saved"))
    } catch (error) {
      toast.error(formatTemplateApiError(error, t, "manager:templates.saveError"))
    }
  }

  const saveDisabled = !isConnected || saveStatus !== "idle" || draftOffered
  const isSaving = saveStatus === "saving"
  const actions: ListRowAction[] = []
  if (!templateMode && quizzId) {
    actions.push({ key: "editor-test-play", icon: Play, label: t("quizz:editor.testPlay"), onClick: handleTestPlay })
    if (role === "admin") actions.push({
      key: "editor-save-template-btn",
      icon: CopyPlus,
      label: t("manager:templates.saveAsTemplate"),
      onClick: () => isDirty ? setDialog("template") : void saveAsTemplate(),
      disabled: saveDisabled,
    })
  }
  const leaveOpen = blocker.status === "blocked" && !pending.current?.proceed
  const dialogOpen = leaveOpen || dialog !== null
  const [dialogTitle, dialogDescription] = {
    conflict: ["quizz:editor.conflictTitle", "quizz:editor.conflictDescription"],
    deleted: ["quizz:editor.deletedTitle", "quizz:editor.deletedDescription"],
    test: ["manager:editor.leaveTitle", "quizz:editor.testDirty"],
    template: ["manager:editor.leaveTitle", "quizz:editor.templateDirty"],
    leave: ["manager:editor.leaveTitle", "manager:editor.leaveDescription"],
  }[dialog ?? "leave"]

  return (
    <header className="z-20 flex shrink-0 flex-wrap items-start gap-2 border-b border-[var(--line)] bg-[var(--surface-2)] px-2 py-2 sm:gap-4 sm:px-4">
      <h1 className="sr-only">{subject || t("quizz:subjectInputLabel")}</h1>
      <div className="flex min-w-0 basis-full flex-col lg:flex-1 xl:flex-row xl:items-start xl:gap-4">
        <div className="min-w-0 xl:w-80">
          <Input
            id={SUBJECT_INPUT_ID}
            variant="sm"
            className="min-h-11 w-full lg:max-w-xs"
            value={subject}
            onChange={(event) => {
              setSubject(event.target.value)
              setSubjectError(null)
            }}
            placeholder={t("quizz:titleQuizzPlaceholder")}
            aria-label={t("quizz:subjectInputLabel")}
            aria-invalid={subjectError ? true : undefined}
            aria-describedby={subjectError ? SUBJECT_ERROR_ID : undefined}
          />
          {subjectError && (
            <span id={SUBJECT_ERROR_ID} className="mt-1 text-xs font-semibold text-status-offline-text">
              {subjectError.message}
            </span>
          )}
        </div>

        {!templateMode && (
          <label className="mt-1 flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-muted sm:flex-row sm:items-center xl:mt-0 xl:shrink-0">
            {t("quizz:themePicker.label")}
            <span className="w-full min-w-0 sm:w-auto sm:max-w-xs">
              <Select
                value={themeId}
                onChange={(event) => setThemeId(event.target.value)}
                className="w-full max-w-full truncate rounded-lg pl-2 pr-9 text-sm sm:w-full"
              >
                <option value="">{t("quizz:themePicker.global")}</option>
                {(themeTemplates ?? []).map((theme) => (
                  <option key={theme.id} value={theme.id}>{theme.name}</option>
                ))}
                {themeId && !themeTemplates?.some((theme) => theme.id === themeId) && (
                  <option value={themeId}>{themeId}</option>
                )}
              </Select>
            </span>
          </label>
        )}
      </div>

      <div className="flex min-w-0 basis-full items-center justify-end gap-1 sm:gap-2 lg:shrink-0 lg:basis-auto">
        <p role="status" className="min-w-0 flex-1 text-xs font-medium text-[var(--ink-muted)]">
          {isDirty && t("manager:editor.unsavedChanges")}
        </p>
        {actions.length > 0 && (
          <div className="lg:hidden">
            <OverflowMenu actions={actions} />
          </div>
        )}
        <div className="hidden gap-2 lg:flex">
          {actions.map(({ key, label, onClick, disabled }) => (
            <Button key={key} size="sm" variant="secondary" className="min-h-11" data-testid={key} onClick={onClick} disabled={disabled}>
              {label}
            </Button>
          ))}
        </div>
        <Button size="sm" variant="secondary" className="min-h-11 shrink-0" data-testid="editor-exit" onClick={handleExit}>
          {t("quizz:editor.close")}
        </Button>
        <Button
          ref={saveButton}
          size="sm"
          className="min-h-11 min-w-11 shrink-0"
          onClick={() => handleSave()}
          disabled={saveDisabled}
          aria-busy={isSaving}
        >
          {isSaving && <Loader className="size-4" />}
          {t("common:save")}
        </Button>
      </div>

      {saveStatus === "reconciling" && (
        <p role="status" className="basis-full rounded-lg bg-status-pending-bg px-2 py-1 text-xs text-status-pending-text">
          {t("quizz:editor.saveReconciling")}
        </p>
      )}

      {saveStatus === "unconfirmed" && (
        <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-status-pending-bg px-2 py-1 text-xs text-status-pending-text">
          <p role="status" className="min-w-0 flex-1">
            {t(templateMode ? "quizz:editor.saveTimeout" : "quizz:editor.saveRetryPending")}
          </p>
          <Button size="sm" variant="secondary" className="min-h-11" disabled={!templateMode && !isConnected} onClick={() => {
            if (isDirty && !persistDraft()) {
              toast.error(t("quizz:editor.draftPersistFailed"))
              if (templateMode) return
            }
            if (!templateMode) {
              if (pending.current && isConnected) transmit(pending.current)
              return
            }
            // A fresh connection keeps late replies from this save out of the next session.
            window.location.reload()
          }}>
            {t(templateMode ? "quizz:editor.reload" : "quizz:editor.retrySave")}
          </Button>
        </div>
      )}

      <RadixAlertDialog.Root
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            blocker.reset?.()
            setDialog(null)
          }
        }}
      >
        <RadixAlertDialog.Portal>
          <RadixAlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out fixed inset-0 z-50 bg-black/40" />
          <RadixAlertDialog.Content
            onOpenAutoFocus={() => { dialogOpener.current = document.activeElement as HTMLElement | null }}
            onCloseAutoFocus={(event) => {
              // Without a Radix trigger, the focus would get lost.
              event.preventDefault()
              // A mistake found by saving here has already moved it to its field.
              if (document.activeElement && document.activeElement !== document.body) return
              const opener = dialogOpener.current
              const target = opener?.isConnected && opener !== document.body
                ? opener
                : saveButton.current
              target?.focus()
            }}
            className="console-shell fixed dialog-center data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out z-50 max-h-dvh w-11/12 max-w-xl overflow-y-auto rounded-theme border border-hairline bg-surface p-6 shadow-[var(--shadow-flat)]"
          >
            <RadixAlertDialog.Title className="text-lg font-semibold text-[var(--ink)]">
              {t(dialogTitle)}
            </RadixAlertDialog.Title>
            <RadixAlertDialog.Description className="mt-2 max-w-lg text-ink-muted">
              {t(dialogDescription)}
            </RadixAlertDialog.Description>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <RadixAlertDialog.Cancel asChild>
                <Button variant="secondary">{t("common:cancel")}</Button>
              </RadixAlertDialog.Cancel>
              {dialog === "conflict" ? (
                <>
                  <Button variant="secondary" disabled={saveDisabled} onClick={() => {
                    clearDraft()
                    onReload?.()
                  }}>
                    {t("quizz:editor.reload")}
                  </Button>
                  <Button variant="danger" disabled={saveDisabled} onClick={() => handleSave(undefined, "overwrite")}>
                    {t("quizz:editor.overwrite")}
                  </Button>
                </>
              ) : dialog === "deleted" ? (
                <Button disabled={saveDisabled} onClick={() => handleSave(undefined, "asNew")}>
                  {t("quizz:editor.saveAsNew")}
                </Button>
              ) : (
                <>
                  {leaveOpen && (
                    <Button variant="danger" onClick={() => {
                      clearDraft()
                      blocker.proceed?.()
                    }}>
                      {t("manager:editor.discard")}
                    </Button>
                  )}
                  {(dialog === "test" || dialog === "template") && (
                    <Button variant="secondary" onClick={() => {
                      if (dialog === "test") openTestPlay()
                      else void saveAsTemplate()
                      setDialog(null)
                    }}>
                      {t(dialog === "test" ? "quizz:editor.playSaved" : "quizz:editor.templateFromSaved")}
                    </Button>
                  )}
                  {/* Enter still reaches this button while the dialog fades out. */}
                  <Button disabled={saveDisabled || !dialogOpen} onClick={() => handleSave(leaveOpen ? blocker.proceed : undefined)}>
                    {t("common:save")}
                  </Button>
                </>
              )}
            </div>
          </RadixAlertDialog.Content>
        </RadixAlertDialog.Portal>
      </RadixAlertDialog.Root>
    </header>
  )
}

export default QuizzEditorHeader
