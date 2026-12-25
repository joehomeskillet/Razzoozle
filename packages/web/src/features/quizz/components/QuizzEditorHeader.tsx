import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzoozle/common/constants"
import type { Question, QuizzWithId } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import Select from "@razzoozle/web/components/Select"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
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
  /** Quizzes that already had this title when the create was sent. */
  knownIds: string[]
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
  timer: number
  send: () => void
  proceed?: () => void
  /** The connection dropped after sending; the same request goes out again. */
  interrupted?: boolean
  /** An earlier create is repeated first; the current state follows as an update. */
  followUp?: boolean
  /** Sent before without a reply, so the server may already have stored it. */
  repeated?: boolean
  /** Repeated creates only: the quiz list has been requested. */
  listing?: boolean
  /** Repeated creates only: listed quizzes that may be the stored result. */
  candidates?: string[]
  /** The ID of the quiz requested to compare it with the sent content. */
  comparing?: string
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
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => isDirty && current.pathname !== next.pathname,
    enableBeforeUnload: isDirty,
    withResolver: true,
  })

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "unconfirmed" | "reconciling">("idle")
  const [subjectError, setSubjectError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<"conflict" | "deleted" | "test" | "template" | null>(null)
  const [deletedId, setDeletedId] = useState<string | null>(null)
  const pending = useRef<SaveRequest | null>(null)
  const saveAgain = useRef<{ id: string; proceed?: () => void } | null>(null)
  const latestSnapshot = useRef(createSnapshot)
  const savedSubject = useRef(subject)
  const saveButton = useRef<HTMLButtonElement>(null)
  const dialogOpener = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    latestSnapshot.current = createSnapshot
  }, [createSnapshot])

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
    if (message === "errors:quizz.conflict") {
      setDialog("conflict")
    } else if (message === "errors:quizz.notFound" && request?.kind === "update") {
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
      saveAgain.current = { id: data.id, proceed: request.proceed }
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

  const transmit = (request: SaveRequest) => {
    request.interrupted = false
    request.comparing = undefined
    request.listing = request.kind === "create" && request.repeated
    request.timer = window.setTimeout(() => {
      request.proceed = undefined
      blocker.reset?.()
      setSaveStatus("unconfirmed")
    }, SAVE_TIMEOUT_MS)
    setSaveStatus("saving")
    // A server without request IDs would store a repeated create a second time.
    if (request.listing) socket.emit(EVENTS.MANAGER.GET_CONFIG)
    else request.send()
  }

  const compareNext = (request: SaveRequest) => {
    request.comparing = request.candidates?.shift()
    if (request.comparing) socket.emit(EVENTS.QUIZZ.GET, request.comparing)
    else request.send()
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

    const trimmedQuestions = questions.map(dropEmptyAnswers)
    const result = quizzValidator.safeParse({ subject, questions: trimmedQuestions, themeId })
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

    const current = createSnapshot()
    const updating = !!quizzId && mode !== "asNew"
    // The server may already hold an unconfirmed create. Repeat exactly that one,
    // otherwise its remembered reply would pass for a save of the newer edits.
    const resumed = templateMode || updating ? null : unconfirmedCreate.current
    const sent: { subject: string; themeId: string; questions: Question[] } =
      resumed ? JSON.parse(resumed.snapshot) : { subject, themeId, questions }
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
      timer: 0,
      proceed,
      repeated: !!resumed,
      followUp: !!resumed && resumed.snapshot !== current,
      send: () => {
        if (templateMode) {
          const { category, description, tags } = templateMode.meta
          updateTemplate(templateMode.templateId, {
            name: subject, category, description, tags, questions: trimmedQuestions,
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
          socket.emit(EVENTS.QUIZZ.SAVE, payload)
        }
      },
    }
    pending.current = request
    if (request.kind === "create") {
      const listed = useManagerStore.getState().config?.quizz ?? []
      unconfirmedCreate.current = resumed ?? {
        requestId,
        snapshot: request.snapshot,
        knownIds: listed.filter((quiz) => quiz.subject === request.subject).map((quiz) => quiz.id),
      }
      persistDraft()
    }
    transmit(request)
  }

  useEvent(EVENTS.QUIZZ.SAVE_SUCCESS, (data: SavedQuiz) => {
    const request = pending.current
    if (request?.kind === "create" && answers(request, data.requestId)) completeSave(request, data)
  })
  useEvent(EVENTS.QUIZZ.UPDATE_SUCCESS, (data: SavedQuiz) => {
    const request = pending.current
    if (request?.kind === "update" && data.id === request.id && answers(request, data.requestId)) {
      completeSave(request, data)
    }
  })
  useEvent(EVENTS.QUIZZ.ERROR, (message: string, requestId?: string) => {
    const request = pending.current
    if (!request || request.kind === "template" || request.listing || !answers(request, requestId)) return
    if (request.comparing) {
      // Unless the quiz is gone, a failed comparison leaves the reported conflict.
      if (request.kind === "create") compareNext(request)
      else failSave(message === "errors:quizz.notFound" ? message : "errors:quizz.conflict")
    } else if (message === "errors:quizz.conflict" && request.kind === "update" && request.id) {
      // An earlier attempt may have been stored although its reply got lost.
      request.comparing = request.id
      socket.emit(EVENTS.QUIZZ.GET, request.id)
    } else {
      failSave(message)
    }
  })
  useEvent(EVENTS.QUIZZ.DATA, (data: QuizzWithId & { updatedAt?: string }) => {
    const request = pending.current
    if (!request?.comparing || data.id !== request.comparing) return
    if (contentOf(data) === request.content) completeSave(request, { id: data.id, updatedAt: data.updatedAt })
    else if (request.kind === "create") compareNext(request)
    else failSave("errors:quizz.conflict")
  })
  useEvent(EVENTS.MANAGER.CONFIG, ({ quizz: listed }) => {
    const request = pending.current
    if (!request?.listing) return
    request.listing = false
    const known = unconfirmedCreate.current?.knownIds ?? []
    request.candidates = (listed ?? [])
      .filter((quiz) => quiz.subject === request.subject && !known.includes(quiz.id))
      .map((quiz) => quiz.id)
    compareNext(request)
  })

  useImperativeHandle(draftGuard, () => (requestId) => {
    const request = pending.current
    if (requestId !== undefined && requestId !== request?.requestId) return null
    clearPending()
    setSaveStatus("idle")
    blocker.reset?.()
    if (!request && !isDirty) return true
    const stored = persistDraft()
    toast.error(t(stored ? "quizz:editor.sessionExpired" : "quizz:editor.draftPersistFailed"))
    return stored || !isDirty
  })

  const interrupt = (request: SaveRequest) => {
    window.clearTimeout(request.timer)
    request.interrupted = true
    request.repeated = true
    request.listing = false
    request.proceed = undefined
    blocker.reset?.()
    setSaveStatus("reconciling")
  }

  // A lost connection leaves the result open: once connected again, look for a
  // stored result or repeat the same request with its request ID.
  useEffect(() => {
    const request = pending.current
    if (!request || request.kind === "template") return
    if (isConnected) {
      if (request.interrupted) transmit(request)
    } else if (!request.interrupted) {
      interrupt(request)
    }
  })

  useEffect(() => {
    const next = saveAgain.current
    if (!next || next.id !== quizzId) return
    saveAgain.current = null
    handleSave(next.proceed)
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

      {saveStatus === "unconfirmed" && (
        <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-status-pending-bg px-2 py-1 text-xs text-status-pending-text">
          <p role="status" className="min-w-0 flex-1">
            {t("quizz:editor.saveTimeout")}
            {pending.current?.kind === "create" && <> {t("quizz:editor.saveTimeoutCreate")}</>}
          </p>
          <Button size="sm" variant="secondary" className="min-h-11" onClick={() => {
            if (isDirty && !persistDraft()) {
              toast.error(t("quizz:editor.draftPersistFailed"))
              return
            }
            // A fresh connection keeps late replies from this save out of the next session.
            window.location.reload()
          }}>
            {t("quizz:editor.reload")}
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
            className="fixed top-1/2 left-1/2 z-50 w-11/12 max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-theme)] bg-[var(--surface)] p-5 shadow-xl"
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
