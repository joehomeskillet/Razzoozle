import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzoozle/common/constants"
import type { Question, QuizzWithId } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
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
import {
  createTemplate,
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
import { ChevronDown, CopyPlus, Play } from "lucide-react"
import { v7 as uuid } from "uuid"

const SUBJECT_INPUT_ID = "quizz-subject-input"
const SUBJECT_ERROR_ID = "quizz-subject-error"
const SAVE_TIMEOUT_MS = 15_000
const REQUEST_ID_TTL_MS = 10 * 60_000
const QUIZ_INVALID_PAYLOAD = "errors:quizz.invalidPayload"
const QUIZ_CONFLICT = "errors:quizz.conflict"
const QUIZ_NOT_FOUND = "errors:quizz.notFound"
const REQUEST_ID_UNCONFIRMED = "quizz:editor.saveCreateUncertain"

// The shared queue sees the first error argument. Socket.IO delivers onAny first.
const quizErrorIds = new WeakMap<SocketContextValue["socket"], { requestId?: string }>()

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
  sentAt?: number
}

export const EditorFeedbackContext = createContext<{
  setIssue: (issue: EditorFieldIssue | null) => void
  clearDraft: (saved?: boolean) => void
  persistDraft: () => boolean
  draftVersion: string | null | undefined
  draftOffered: boolean
  unconfirmedCreate: RefObject<UnconfirmedCreate | null>
}>({
  setIssue: () => {}, clearDraft: () => {}, persistDraft: () => false,
  draftVersion: undefined, draftOffered: false, unconfirmedCreate: { current: null },
})

interface SaveRequest {
  kind: "create" | "update" | "template"
  id: string | null
  requestId: string
  subject: string
  snapshot: string
  /** The sent quiz in the form contentOf() gives a loaded one. */
  content: string
  timer?: number
  send: () => void
  proceed?: () => void
  interrupted?: boolean
  followUp?: string
  sent?: boolean
  sentAt?: number
  probeId?: string
  replayed?: boolean
  comparing?: boolean
  attempt?: object
}

interface SavedQuiz {
  id: string
  updatedAt?: string
  requestId?: string
}

// Servers without request IDs leave the field out; the event kind has to do then.
const answers = (request: SaveRequest, requestId?: string) =>
  requestId === undefined || requestId === request.requestId

// Parsing drops editor-only fields and gives both sides the same key order.
const contentOf = ({ subject, questions, themeId }: Pick<QuizzWithId, "subject" | "questions" | "themeId">) =>
  JSON.stringify(quizzValidator.safeParse({ subject, questions, themeId: themeId || undefined }).data)

const QuizzEditorHeader = ({ templateMode, onCreated, onReload, draftGuard }: QuizzEditorHeaderProps) => {
  const {
    quizzId, updatedAt, subject, setSubject, themeId, setThemeId,
    questions, setCurrentIndex, isDirty, createSnapshot, markSaved,
  } = useQuizzEditor()
  const {
    setIssue, clearDraft, persistDraft, draftVersion, draftOffered, unconfirmedCreate,
  } = useContext(EditorFeedbackContext)
  const themeTemplates = useManagerStore((state) => state.config?.themeTemplates)
  const role = useManagerStore((state) => state.role)
  const { socket, isConnected } = useSocket()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation("quizz")
  const { enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR)
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => isDirty && current.pathname !== next.pathname,
    enableBeforeUnload: isDirty,
    withResolver: true,
  })

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "unconfirmed" | "reconciling" | "uncertainCreate">("idle")
  const [subjectError, setSubjectError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<"conflict" | "deleted" | "test" | "template" | null>(null)
  const [deletedId, setDeletedId] = useState<string | null>(null)
  const pending = useRef<SaveRequest | null>(null)
  const saveAgain = useRef<{ id: string; snapshot: string; proceed?: () => void } | null>(null)
  const latestSnapshot = useRef(createSnapshot)
  const latestPersistDraft = useRef(persistDraft)
  const savedSubject = useRef(subject)
  const saveButton = useRef<HTMLButtonElement>(null)
  const dialogOpener = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    latestSnapshot.current = createSnapshot
    latestPersistDraft.current = persistDraft
  }, [createSnapshot, persistDraft])

  useEffect(() => {
    if (quizErrorIds.has(socket)) return
    const error: { requestId?: string } = {}
    quizErrorIds.set(socket, error)
    socket.onAny((event, _message: unknown, requestId: unknown) => {
      error.requestId = event === EVENTS.QUIZZ.ERROR && typeof requestId === "string" ? requestId : undefined
    })
  }, [socket])

  const clearPending = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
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
    if (request.followUp && data) {
      saveAgain.current = { id: data.id, snapshot: request.followUp, proceed: request.proceed }
      onCreated?.(data.id)
      return
    }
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
    else if (error === REQUEST_ID_UNCONFIRMED) {
      markUnconfirmed(request)
      setSaveStatus("uncertainCreate")
    } else if (error === "errors:connection.interrupted" || error === "errors:connection.offline") {
      request.interrupted = true
      request.proceed = undefined
      blocker.reset?.()
      setSaveStatus("reconciling")
    } else failSave(error)
  }
  const latestSettleSave = useRef(settleSave)
  const latestTransmit = useRef<(request: SaveRequest, listenOnly?: boolean) => void>(() => {})
  useLayoutEffect(() => {
    latestSettleSave.current = settleSave
    latestTransmit.current = transmit
  })

  const transmit = (request: SaveRequest, listenOnly = false) => {
    request.interrupted = false
    setSaveStatus("saving")
    if (request.kind === "template") {
      request.timer = window.setTimeout(() => markUnconfirmed(request), SAVE_TIMEOUT_MS)
      request.send()
      return
    }

    const attempt = { started: false, timedOut: false }
    request.attempt = attempt
    let signal: AbortSignal
    let saved: SavedQuiz | undefined
    const canReplayCreate = () => request.sentAt !== undefined &&
      Date.now() >= request.sentAt && Date.now() - request.sentAt < REQUEST_ID_TTL_MS
    const settle = (error: string | null) => {
      const isCurrent = () => pending.current === request && request.attempt === attempt
      if (!isCurrent()) return
      if (error === "errors:class.unauthorized") {
        // The queue ends all jobs on this event. The route handles matching
        // refusals. A foreign one leaves this save waiting for its own answer.
        queueMicrotask(() => {
          if (isCurrent() && !attempt.timedOut) latestTransmit.current(request, attempt.started)
        })
        return
      }
      attempt.timedOut = error === "errors:connection.timeout"
      latestSettleSave.current(request, error, saved)
    }
    const confirm = (data: SavedQuiz) => {
      if (request.probeId || request.comparing || !answers(request, data.requestId)) return false
      if (request.kind === "create" && request.replayed && data.requestId !== request.requestId) return false
      if (request.kind === "update" && data.id !== request.id) return false
      saved = data
      return true
    }
    enqueue([{
      timeoutMs: SAVE_TIMEOUT_MS,
      onLate: settle,
      send: ({ signal: active, fail }) => {
        signal = active
        if (pending.current !== request) return fail("errors:connection.interrupted")
        attempt.started = true
        if (listenOnly) return
        request.probeId = undefined
        request.comparing = false
        if (request.kind === "create" && request.sent) {
          if (!canReplayCreate()) return fail(REQUEST_ID_UNCONFIRMED)
          // An update with no quiz ID or content cannot write on either server.
          // A V-13 server echoes its probe ID on the validation error.
          request.probeId = uuid()
          const probe = { id: "", subject: "", questions: [], requestId: request.probeId }
          socket.emit(EVENTS.QUIZZ.UPDATE, probe)
        } else request.send()
      },
      replies: {
        ...(request.kind === "create" ? { [EVENTS.QUIZZ.SAVE_SUCCESS]: confirm } : { [EVENTS.QUIZZ.UPDATE_SUCCESS]: confirm }),
        [EVENTS.QUIZZ.ERROR]: (message) => {
          const requestId = quizErrorIds.get(socket)?.requestId
          if (request.probeId) {
            if (requestId !== undefined && requestId !== request.probeId) return false
            const supported = requestId === request.probeId && message === QUIZ_INVALID_PAYLOAD
            if (!supported || !canReplayCreate() || signal.aborted) return REQUEST_ID_UNCONFIRMED
            request.probeId = undefined
            request.replayed = true
            request.send()
            return false
          }
          if (!answers(request, requestId)) return false
          if (request.kind === "create" && request.replayed && requestId === undefined) return false
          if (request.comparing) return message === QUIZ_NOT_FOUND ? message : QUIZ_CONFLICT
          if (message === QUIZ_CONFLICT && request.kind === "update" && request.id && requestId === undefined && !signal.aborted) {
            // A legacy server may have stored an update whose reply was lost.
            request.comparing = true
            socket.emit(EVENTS.QUIZZ.GET, request.id)
            return false
          }
          return message
        },
        [EVENTS.QUIZZ.DATA]: (data: QuizzWithId & { updatedAt?: string }) => {
          if (!request.comparing || data.id !== request.id) return false
          if (contentOf(data) !== request.content) return QUIZ_CONFLICT
          saved = data
          return true
        },
      },
    }], ({ error }) => settle(error))
  }

  const handleSave = (proceed?: () => void, mode?: "overwrite" | "asNew", fixedSnapshot?: string) => {
    if (!isConnected || pending.current || draftOffered) return

    if (quizzId && quizzId === deletedId && mode !== "asNew") {
      blocker.reset?.()
      setDialog("deleted")
      return
    }

    setDialog(null)
    setSubjectError(null)
    setIssue(null)

    const current = fixedSnapshot ?? createSnapshot()
    const clicked: { subject: string; themeId: string; questions: Question[] } =
      fixedSnapshot ? JSON.parse(fixedSnapshot) : { subject, themeId, questions }
    const trimmedQuestions = clicked.questions.map(dropEmptyAnswers)
    const result = quizzValidator.safeParse({ ...clicked, questions: trimmedQuestions })
    if (!result.success) {
      blocker.reset?.()
      const { path, message } = result.error.issues[0]
      const translated = t(i18n.exists(message) ? message : "quizz:editor.invalidField")
      if (path[0] === "subject") {
        setSubjectError(translated)
      } else if (path[0] === "questions" && typeof path[1] === "number") {
        const index = path[1]
        const question = questions[index]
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
        }
        setCurrentIndex(index)
        setIssue({ questionId: question.id, path: fieldPath, message: translated })
      }
      toast.error(translated)
      return
    }

    const updating = !!quizzId && mode !== "asNew"
    // The server may already hold an unconfirmed create. Repeat exactly that one,
    // otherwise its remembered reply would pass for a save of the newer edits.
    const resumed = templateMode || updating ? null : unconfirmedCreate.current
    const sent: { subject: string; themeId: string; questions: Question[] } =
      resumed ? JSON.parse(resumed.snapshot) : clicked
    const requestId = resumed?.requestId ?? uuid()
    const payload = {
      subject: sent.subject,
      questions: sent.questions.map(dropEmptyAnswers),
      ...(sent.themeId ? { themeId: sent.themeId } : {}),
      requestId,
    }
    const expectedUpdatedAt = draftVersion === undefined ? updatedAt : draftVersion
    const request: SaveRequest = {
      kind: templateMode ? "template" : updating ? "update" : "create",
      id: quizzId,
      requestId,
      subject: sent.subject,
      snapshot: resumed?.snapshot ?? current,
      content: contentOf(payload),
      proceed,
      followUp: resumed && resumed.snapshot !== current ? current : undefined,
      sent: !!resumed,
      sentAt: resumed?.sentAt,
      send: () => {
        if (templateMode) {
          const { category, description, tags } = templateMode.meta
          updateTemplate(templateMode.templateId, {
            name: clicked.subject, category, description, tags, questions: trimmedQuestions,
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
          if (!request.sent) {
            request.sent = true
            request.sentAt = Date.now()
            unconfirmedCreate.current = { requestId, snapshot: request.snapshot, sentAt: request.sentAt }
            latestPersistDraft.current()
          }
          socket.emit(EVENTS.QUIZZ.SAVE, payload)
        }
      },
    }
    pending.current = request
    transmit(request)
  }

  useImperativeHandle(draftGuard, () => (requestId) => {
    const request = pending.current
    if (requestId !== undefined && requestId !== request?.requestId && requestId !== request?.probeId) return null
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
    const next = saveAgain.current
    if (!isConnected || !next || next.id !== quizzId) return
    saveAgain.current = null
    handleSave(next.proceed, undefined, next.snapshot)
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
    } catch {
      toast.error(t("manager:templates.saveError"))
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
  const [dialogTitle, dialogDescription] = {
    conflict: ["quizz:editor.conflictTitle", "quizz:editor.conflictDescription"],
    deleted: ["quizz:editor.deletedTitle", "quizz:editor.deletedDescription"],
    test: ["manager:editor.leaveTitle", "quizz:editor.testDirty"],
    template: ["manager:editor.leaveTitle", "quizz:editor.templateDirty"],
    leave: ["manager:editor.leaveTitle", "manager:editor.leaveDescription"],
  }[dialog ?? "leave"]

  return (
    <header className="z-20 flex shrink-0 flex-wrap items-start gap-2 border-b border-[var(--line)] bg-[var(--surface-2)] px-2 py-2 sm:gap-4 sm:px-4">
      <div className="flex min-w-0 basis-full flex-col sm:flex-1">
        <Input
          id={SUBJECT_INPUT_ID}
          variant="sm"
          className="min-h-11 w-full max-w-xs"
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
          <span id={SUBJECT_ERROR_ID} className="text-xs font-semibold text-state-wrong">
            {subjectError}
          </span>
        )}

        {!templateMode && (
          <label className="mt-1 flex min-w-0 flex-col gap-1 text-xs font-medium text-[var(--ink-muted)] sm:flex-row sm:items-center">
            {t("quizz:themePicker.label")}
            <span className="relative w-full min-w-0 max-w-xs sm:w-auto">
              <Select
                value={themeId}
                onChange={(event) => setThemeId(event.target.value)}
                className="w-full max-w-full appearance-none truncate rounded-lg pl-2 pr-9 text-sm sm:w-full"
              >
                <option value="">{t("quizz:themePicker.global")}</option>
                {(themeTemplates ?? []).map((theme) => (
                  <option key={theme.id} value={theme.id}>{theme.name}</option>
                ))}
                {themeId && !themeTemplates?.some((theme) => theme.id === themeId) && (
                  <option value={themeId}>{themeId}</option>
                )}
              </Select>
              <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2" />
            </span>
          </label>
        )}
      </div>

      <div className="flex min-w-0 basis-full items-center justify-end gap-1 sm:shrink-0 sm:basis-auto sm:gap-2">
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
          {t("common:exit")}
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

      {(saveStatus === "unconfirmed" || saveStatus === "uncertainCreate") && (
        <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-status-pending-bg px-2 py-1 text-xs text-status-pending-text">
          <p role="status" className="min-w-0 flex-1">
            {t(templateMode ? "quizz:editor.saveTimeout" : saveStatus === "uncertainCreate"
              ? "quizz:editor.saveCreateUncertain" : "quizz:editor.saveRetryPending")}
          </p>
          <Button size="sm" variant="secondary" className="min-h-11" disabled={!templateMode && !isConnected} onClick={() => {
            if (isDirty && !persistDraft()) {
              toast.error(t("quizz:editor.draftPersistFailed"))
              return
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
        open={leaveOpen || dialog !== null}
        onOpenChange={(open) => {
          if (!open) {
            blocker.reset?.()
            setDialog(null)
          }
        }}
      >
        <RadixAlertDialog.Portal>
          <RadixAlertDialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <RadixAlertDialog.Content
            onOpenAutoFocus={() => { dialogOpener.current = document.activeElement as HTMLElement | null }}
            onCloseAutoFocus={(event) => {
              // Without a Radix trigger, the focus would get lost.
              event.preventDefault()
              const opener = dialogOpener.current
              const target = opener?.isConnected && opener !== document.body
                ? opener
                : saveButton.current
              target?.focus()
            }}
            className="console-shell fixed top-1/2 left-1/2 z-50 w-11/12 max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-theme)] bg-surface-4 p-5 shadow-xl"
          >
            <RadixAlertDialog.Title className="text-lg font-semibold text-[var(--ink)]">
              {t(dialogTitle)}
            </RadixAlertDialog.Title>
            <RadixAlertDialog.Description className="mt-2 text-[var(--ink-muted)]">
              {t(dialogDescription)}
            </RadixAlertDialog.Description>

            <div className="mt-6 flex flex-wrap justify-end gap-2">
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
                  <Button disabled={saveDisabled} onClick={() => handleSave(undefined, "overwrite")}>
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
                      {t("quizz:editor.useSaved")}
                    </Button>
                  )}
                  <Button disabled={saveDisabled} onClick={() => handleSave(leaveOpen ? blocker.proceed : undefined)}>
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
