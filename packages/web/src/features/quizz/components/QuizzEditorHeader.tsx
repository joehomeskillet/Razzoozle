import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzoozle/common/constants"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import Select from "@razzoozle/web/components/Select"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import { useAckQueue } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  createTemplate,
  formatTemplateApiError,
  updateTemplate,
  type TemplateMeta,
} from "@razzoozle/web/lib/templatesApi"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { useReducedMotion } from "motion/react"
import { ChevronDown, CopyPlus, LogOut, Play } from "lucide-react"

const SUBJECT_INPUT_ID = "quizz-subject-input"
const SUBJECT_ERROR_ID = "quizz-subject-error"
const SAVE_TIMEOUT_MS = 15_000

/** The editor's own wording for errors of the request queue. */
const EDITOR_MESSAGES: Record<string, string> = {
  "errors:connection.interrupted": "quizz:editor.saveInterrupted",
  "errors:class.unauthorized": "quizz:editor.saveUnauthorized",
}

export interface QuizzEditorHeaderProps {
  templateMode?: {
    templateId: string
    meta: TemplateMeta
  }
  onCreated?: (id: string) => void
  onReload?: () => void
}

export interface EditorFieldIssue {
  questionId: string
  path: PropertyKey[]
  message: string
}

export const EditorFeedbackContext = createContext<{
  setIssue: (issue: EditorFieldIssue | null) => void
  clearDraft: (saved?: boolean) => void
  persistDraft: () => boolean
  draftVersion: string | null | undefined
  draftOffered: boolean
}>({ setIssue: () => {}, clearDraft: () => {}, persistDraft: () => false, draftVersion: undefined, draftOffered: false })

interface SaveRequest {
  kind: "create" | "update" | "template"
  id: string | null
  subject: string
  snapshot: string
  /** Only for templates. The request queue times the socket requests. */
  timer?: number
  proceed?: () => void
}

interface SavedQuiz {
  id: string
  updatedAt?: string
}

const QuizzEditorHeader = ({ templateMode, onCreated, onReload }: QuizzEditorHeaderProps) => {
  const {
    quizzId, updatedAt, subject, setSubject, themeId, setThemeId,
    questions, setCurrentIndex, isDirty, createSnapshot, markSaved,
  } = useQuizzEditor()
  const { setIssue, clearDraft, persistDraft, draftVersion, draftOffered } = useContext(EditorFeedbackContext)
  const themeTemplates = useManagerStore((state) => state.config?.themeTemplates)
  const role = useManagerStore((state) => state.role)
  const { socket, isConnected } = useSocket()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation("quizz")
  const { enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR)
  const shouldReduceMotion = useReducedMotion()
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => isDirty && current.pathname !== next.pathname,
    enableBeforeUnload: isDirty,
    withResolver: true,
  })

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "unconfirmed">("idle")
  const [subjectError, setSubjectError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<"conflict" | "test" | "template" | null>(null)
  const pending = useRef<SaveRequest | null>(null)
  const latestSnapshot = useRef(createSnapshot)
  const savedSubject = useRef(subject)

  useLayoutEffect(() => {
    latestSnapshot.current = createSnapshot
  }, [createSnapshot])

  const clearPending = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])

  useEffect(() => clearPending, [clearPending])

  const failSave = (message: string) => {
    clearPending()
    setSaveStatus("idle")
    blocker.reset?.()
    if (message === "errors:quizz.conflict") {
      setDialog("conflict")
    } else {
      toast.error(t(i18n.exists(message) ? message : "quizz:editor.saveFailed"))
    }
  }

  const completeSave = (request: SaveRequest, data?: SavedQuiz) => {
    if (pending.current !== request) return
    const unchangedSinceSend = request.snapshot === latestSnapshot.current()
    clearPending()
    setSaveStatus("idle")
    clearDraft(true)
    savedSubject.current = request.subject
    markSaved({ ...data, snapshot: request.snapshot })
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

  // Runs again when a timed-out save is answered after all.
  const settleSave = (request: SaveRequest, error: string | null, saved?: SavedQuiz) => {
    if (pending.current !== request) return
    if (!error) completeSave(request, saved)
    else if (error === "errors:connection.timeout") markUnconfirmed(request)
    else failSave(EDITOR_MESSAGES[error] ?? error)
  }
  const latestSettleSave = useRef(settleSave)
  useLayoutEffect(() => {
    latestSettleSave.current = settleSave
  })

  const handleSave = (proceed?: () => void, overwrite = false) => {
    if (!isConnected || pending.current || draftOffered) return

    setDialog(null)
    setSubjectError(null)
    setIssue(null)

    const trimmedQuestions = questions.map((question) =>
      dropEmptyAnswers(projectQuestionForSave(question)),
    )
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

    const request: SaveRequest = {
      kind: templateMode ? "template" : quizzId ? "update" : "create",
      id: quizzId,
      subject,
      snapshot: createSnapshot(),
      proceed,
    }
    pending.current = request
    setSaveStatus("saving")

    if (templateMode) {
      request.timer = window.setTimeout(() => markUnconfirmed(request), SAVE_TIMEOUT_MS)
      const { category, description, tags } = templateMode.meta
      updateTemplate(templateMode.templateId, {
        name: subject, category, description, tags, questions: result.data.questions,
      })
        .then(() => completeSave(request))
        .catch(() => {
          if (pending.current === request) failSave("manager:templates.saveError")
        })
      return
    }

    const payload = { subject, questions: result.data.questions, ...(themeId ? { themeId } : {}) }
    const expectedUpdatedAt = draftVersion === undefined ? updatedAt : draftVersion
    let saved: SavedQuiz | undefined
    const settle = (error: string | null) => latestSettleSave.current(request, error, saved)
    enqueue(
      [{
        send: () => {
          if (quizzId) {
            socket.emit(EVENTS.QUIZZ.UPDATE, {
              ...payload,
              id: quizzId,
              ...(!overwrite && expectedUpdatedAt ? { expectedUpdatedAt } : {}),
            })
          } else {
            socket.emit(EVENTS.QUIZZ.SAVE, payload)
          }
        },
        replies: quizzId
          ? {
              [EVENTS.QUIZZ.UPDATE_SUCCESS]: (data) => {
                saved = data
                return data.id === quizzId
              },
            }
          : {
              [EVENTS.QUIZZ.SAVE_SUCCESS]: (data) => {
                saved = data
                return true
              },
            },
        timeoutMs: SAVE_TIMEOUT_MS,
        onLate: settle,
      }],
      ({ error }) => settle(error),
    )
  }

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
  actions.push({ key: "editor-exit", icon: LogOut, label: t("common:exit"), onClick: handleExit })
  const leaveOpen = blocker.status === "blocked" && !pending.current?.proceed

  return (
    <header className="z-20 flex shrink-0 flex-wrap items-start gap-2 border-b border-[var(--line)] bg-[var(--surface-2)] px-2 py-2 sm:gap-4 sm:px-4">
      <div className="flex min-w-0 flex-1 flex-col">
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

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <div className="lg:hidden">
          <OverflowMenu actions={actions} />
        </div>
        <div className="hidden gap-2 lg:flex">
          {actions.map(({ key, label, onClick, disabled }) => (
            <Button key={key} size="sm" variant="secondary" className="min-h-11" data-testid={key} onClick={onClick} disabled={disabled}>
              {label}
            </Button>
          ))}
        </div>
        <Button
          size="sm"
          className="relative min-h-11 min-w-11"
          onClick={() => handleSave()}
          disabled={saveDisabled}
          aria-busy={isSaving}
        >
          {isSaving && <Loader className="size-4" />}
          {t("common:save")}
          {isDirty && (
            <span
              role="status"
              aria-label={t("manager:editor.unsavedChanges")}
              title={t("manager:editor.unsavedChanges")}
              className={clsx("absolute -top-1 -right-1 size-3 rounded-full bg-status-pending-text", !shouldReduceMotion && "animate-pulse")}
            />
          )}
        </Button>
      </div>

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
          <RadixAlertDialog.Content className="console-shell fixed top-1/2 left-1/2 z-50 w-11/12 max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-theme)] bg-[var(--surface)] p-5 shadow-xl">
            <RadixAlertDialog.Title className="text-lg font-semibold text-[var(--ink)]">
              {t(dialog === "conflict" ? "quizz:editor.conflictTitle" : "manager:editor.leaveTitle")}
            </RadixAlertDialog.Title>
            <RadixAlertDialog.Description className="mt-2 text-[var(--ink-muted)]">
              {t(dialog === "conflict" ? "quizz:editor.conflictDescription" :
                dialog === "test" ? "quizz:editor.testDirty" :
                dialog === "template" ? "quizz:editor.templateDirty" : "manager:editor.leaveDescription")}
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
                  <Button disabled={saveDisabled} onClick={() => handleSave(undefined, true)}>
                    {t("quizz:editor.overwrite")}
                  </Button>
                </>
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
