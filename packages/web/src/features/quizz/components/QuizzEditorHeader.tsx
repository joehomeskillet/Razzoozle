import { EVENTS, SUBJECT_MAX_CHARS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { sharesOptions } from "@razzoozle/web/features/quizz/pairs"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import { Brand } from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { useSocket, type SocketContextValue } from "@razzoozle/web/features/game/contexts/socket-context"
import { useAckQueue } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import TemplateSaveDialog from "@razzoozle/web/features/manager/components/templates/TemplateSaveDialog"
import { quizCoverUrl } from "@razzoozle/web/features/characters/art/cover"
import { MediaDialog } from "./MediaDialog"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizzEditor, type QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import { EditorDialog, QuizOptionsDialog, type EditorAnswer } from "@razzoozle/web/features/quizz/components/EditorDialogs"
import { saveState } from "@razzoozle/web/features/quizz/components/saveState"
import { canPreview } from "@razzoozle/web/features/quizz/preview/protocol"
import { tokensMatchSentence } from "@razzoozle/web/features/quizz/wortartenTokens"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import {
  TemplateApiError,
  updateTemplate,
  type TemplateMeta,
} from "@razzoozle/web/lib/templatesApi"
import { splitGraphemes } from "@razzoozle/web/utils/splitGraphemes"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import {
  createContext, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

const SUBJECT_INPUT_ID = "quizz-subject-input"
const SUBJECT_ERROR_ID = "quizz-subject-error"
/** For mistakes without a field to show them at. A new one replaces the last. */
const VALIDATION_TOAST = { id: "editor-validation" }
/** While one of these is open, saving would store the quiz behind it without what is entered there. */
export const OPEN_LAYER = ':is([role="dialog"], [role="alertdialog"], [role="menu"]):not([data-state="closed"])'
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
    meta: TemplateMeta & { etag?: string }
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

type FieldError = { path: PropertyKey[]; message: string; label?: string }

// Map compacted answer indices back to the slots the author sees.
const editorField = (question: Question, { path, message }: FieldError, compacted: boolean): FieldError => {
  if ((question.type as string) === "vokabelliste") {
    return { path: ["vokabel"], message: "quizz:vokabel.createFirst" }
  }
  if (path[0] === "leftItems" && typeof path[1] === "number" && path[2] !== "label") {
    const items = question.leftItems ?? []
    const missing = items.findIndex(item => !item.options[item.correctIndex]?.trim())
    if (missing >= 0) {
      return { path: ["leftItems", missing, "correctIndex"], message: "quizz:matching.matchRequired" }
    }
    if (message === "errors:quizz.slotTooFewOptions" && items.length === 1) {
      return { path: ["leftItems", 0, "correctIndex"], message: "quizz:matching.needSecond" }
    }
    // The validator reports a shared option on the first row, even when another term owns it.
    const shared = sharesOptions(items)
    const pair = path[3] === undefined ? path[1] : items.findIndex((item, i) =>
      item.correctIndex === path[3] && (shared || i === path[1]))
    if (pair >= 0) return { path: ["leftItems", pair, "correctIndex"], message }
  }
  // Not chosen yet, as in a pair that took over its options.
  if (message === "errors:quizz.slotCorrectIndex") return { path, message: "errors:quizz.noSolution" }
  if (!path.length) {
    path.push(({
      "errors:quizz.sliderMissing": question.min == null ? "min" : question.max == null ? "max" : "correct",
      "errors:quizz.sliderRange": "max",
      "errors:quizz.sliderCorrect": "correct",
      "errors:quizz.tooFewAnswers": "answers",
      "errors:quizz.noSolution": "solutions",
    } as Record<string, string>)[message] ?? "question")
  }
  const answers = question.answers ?? []
  if ((path[0] === "solutions" || path[0] === "answers") && question.type !== "wortarten") {
    const marked = question.solutions?.find((i) => answers[i]?.trim() === "")
    if (marked !== undefined) {
      return { path: ["answers", marked], message: "quizz:editor.emptyMarkedAnswer", label: ANSWERS_LABELS[marked] }
    }
  }
  if (path[0] === "answers" && (path.length === 1 || compacted)) {
    const slot = path.length === 1
      ? answers.findIndex((answer) => !answer.trim())
      : answers.flatMap((answer, i) => answer.trim() ? [i] : [])[Number(path[1])]
    if (slot >= 0) path[1] = slot
  }
  return { path, message }
}

// Use the same projection for saving and for rechecking edited cards. Pending
// entries and stale tokens have more specific errors than the wire schema.
export const validateEditorQuiz = <T extends Question>(
  quiz: { subject: string; themeId: string; cover?: string; questions: T[] }, replay = false,
) => {
  const errors = new Map<number, FieldError>()
  const completed = quiz.questions.map((original, index) => {
    const { question, issue } = replay ? { question: original } : adoptPendingEntry(original)
    if (issue) errors.set(index, issue)
    else if (question.type === "wortarten" && !tokensMatchSentence(question.sentence ?? "", question.tokens ?? [])) {
      errors.set(index, { path: ["sentence"], message: "quizz:wortarten.tokensMismatch" })
    }
    return question
  })
  const trimmed = completed.map((question) => dropEmptyAnswers(projectQuestionForSave(question)))
  const result = quizzValidator.safeParse({ ...quiz, questions: trimmed })
  for (const { path, message } of result.error?.issues ?? []) {
    const index = path[1]
    if (path[0] === "questions" && typeof index === "number" && !errors.has(index)) {
      const original = quiz.questions[index]
      const compacted = trimmed[index].answers?.length !== original.answers?.length
      errors.set(index, editorField(original, { path: path.slice(2), message }, compacted))
    }
  }
  return { result, completed, errors }
}

/** Shortens the title by whole characters until the translated suffix fits. The limit counts code points. */
export const copyTitle = (title: string, t: (key: string, options: { title: string }) => string) => {
  const name = (short: string) => t("quizz:conflict.copyTitle", { title: short })
  let room = SUBJECT_MAX_CHARS - (Array.from(name("x")).length - 1)
  const characters = splitGraphemes(title)
  const cut = characters.findIndex((character) => (room -= Array.from(character).length) < 0)
  return name(cut < 0 ? title : characters.slice(0, cut).join("").trimEnd())
}

/** A sent create whose result is still open. It outlives a reload in the local draft. */
export interface UnconfirmedCreate {
  requestId: string
  snapshot: string
  questionIds?: readonly string[]
}

export interface DraftSaveConfirmation {
  unchanged: boolean
  id?: string
  updatedAt?: string
  templateEtag?: string | null
}

export const EditorFeedbackContext = createContext<{
  issue: EditorFieldIssue | null
  setIssues: (issues: Map<QuestionWithId, EditorFieldIssue>, focus: boolean) => void
  /** A form may name the exact field behind a general issue. */
  setIssue: (issue: EditorFieldIssue | null) => void
  clearDraft: (saved?: DraftSaveConfirmation) => void
  persistDraft: () => boolean
  /** Whether the browser holds the version on screen. */
  draftState: "stored" | "pending" | "failed"
  draftVersion: string | null | undefined
  draftOffered: boolean
  unconfirmedCreate: RefObject<UnconfirmedCreate | null>
}>({
  issue: null, setIssues: () => {}, setIssue: () => {}, clearDraft: () => {}, persistDraft: () => false,
  draftState: "pending", draftVersion: undefined, draftOffered: false, unconfirmedCreate: { current: null },
})

interface SaveRequest {
  kind: "create" | "update" | "template"
  id: string | null
  requestId: string
  subject: string
  /** Title of the quiz that this request copies. */
  copyOf?: string
  snapshot: string
  questionIds?: readonly string[]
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

const QuizzEditorHeader = ({ templateMode, onCreated, onReload, draftGuard, saveSlot, previewing, onPreview }: QuizzEditorHeaderProps & {
  /** Set while the question list of a phone covers the header: the place for the save button in it. */
  saveSlot?: HTMLElement | null
  /** «Ansehen» stands in the place of the question. */
  previewing: boolean
  onPreview: () => void
}) => {
  const {
    quizzId, updatedAt, subject, setSubject, themeId, cover, isManager,
    questions, currentQuestion, setCurrentIndex, updateQuestionById, isDirty, createSnapshot, markSaved, undo,
  } = useQuizzEditor()
  const {
    setIssues, clearDraft, persistDraft, draftState, draftVersion, draftOffered, unconfirmedCreate,
  } = useContext(EditorFeedbackContext)
  const theme = useThemeStore((state) => state.theme)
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
  // Another version is stored, until one of mine gets saved.
  const [conflict, setConflict] = useState(false)
  // An object, so that the same mistake in a second save moves the focus again.
  const [subjectError, setSubjectError] = useState<{ message: string } | null>(null)
  const [dialog, setDialog] = useState<"conflict" | "deleted" | null>(null)
  const [panel, setPanel] = useState<"options" | "template" | "cover" | null>(null)
  const [templateQuestions, setTemplateQuestions] = useState<Question[]>([])
  const [deletedId, setDeletedId] = useState<string | null>(null)
  const pending = useRef<SaveRequest | null>(null)
  const latestSnapshot = useRef(createSnapshot)
  const latestPersistDraft = useRef(persistDraft)
  const latestClearDraft = useRef(clearDraft)
  const saveButton = useRef<HTMLButtonElement>(null)
  const optionsButton = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    latestSnapshot.current = createSnapshot
    latestPersistDraft.current = persistDraft
    latestClearDraft.current = clearDraft
  }, [createSnapshot, persistDraft, clearDraft])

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
      // The editor still holds the original, unless its title was changed since.
      if (request.copyOf !== undefined && subject === request.subject) setSubject(request.copyOf)
    }
    if (message === QUIZ_CONFLICT) {
      setConflict(true)
      setDialog("conflict")
    } else if (message === QUIZ_NOT_FOUND && request?.kind === "update") {
      setDeletedId(request.id)
      setDialog("deleted")
    } else {
      toast.error(t(i18n.exists(message) ? message : "quizz:editor.saveFailed"))
    }
  }

  const completeSave = (request: SaveRequest, data?: SavedQuiz, templateEtag?: string | null) => {
    if (pending.current !== request) return
    const unchangedSinceSend = request.snapshot === latestSnapshot.current()
    clearPending()
    setSaveStatus("idle")
    if (request.kind === "create") {
      unconfirmedCreate.current = null
      setDeletedId(null)
    }
    setConflict(false)
    latestClearDraft.current({
      unchanged: unchangedSinceSend, id: data?.id, updatedAt: data?.updatedAt, templateEtag,
    })
    markSaved({ id: data?.id, updatedAt: data?.updatedAt, snapshot: request.snapshot, questionIds: request.questionIds })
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

  const cancelFollowUp = (request: SaveRequest) => {
    request.proceed = undefined
    blocker.reset?.()
  }

  const markUnconfirmed = (request: SaveRequest) => {
    cancelFollowUp(request)
    setSaveStatus("unconfirmed")
  }

  const settleSave = (request: SaveRequest, error: string | null, saved?: SavedQuiz) => {
    if (!error) completeSave(request, saved)
    else if (error === "errors:connection.timeout") markUnconfirmed(request)
    else if (error === "errors:connection.interrupted" || error === "errors:connection.offline") {
      request.interrupted = true
      cancelFollowUp(request)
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

  /** The quiz ready for the server, or null after leading to its first mistake. */
  const checkQuiz = (
    quiz: { subject: string; themeId: string; cover?: string; questions: QuestionWithId[] }, resumed = false,
  ) => {
    setSubjectError(null)
    const { result, completed, errors } = validateEditorQuiz(quiz, resumed)
    const issues = new Map<QuestionWithId, EditorFieldIssue>()
    const translate = (message: string, label?: string) =>
      t(i18n.exists(message) ? message : "quizz:editor.invalidField", { label })
    if (!resumed) {
      questions.forEach((question, index) => {
        const error = errors.get(index)
        if (error) issues.set(question, {
          questionId: question.id, path: error.path, message: translate(error.message, error.label),
        })
      })
    }
    const subjectIssue = result.error?.issues.find(({ path }) => path[0] === "subject")
    setIssues(issues, !subjectIssue)
    if (result.success && !errors.size) return { completed, questions: result.data.questions }

    const first = issues.keys().next().value
    if (subjectIssue && !resumed) setSubjectError({ message: translate(subjectIssue.message) })
    else if (first) setCurrentIndex(questions.indexOf(first))
    else {
      const message = errors.values().next().value?.message ?? result.error?.issues[0]?.message
      toast.error(translate(message ?? "quizz:editor.invalidField"), VALIDATION_TOAST)
    }
    return null
  }

  const handleSave = (proceed?: () => void, mode?: "overwrite" | "asNew", title = subject) => {
    if (!isConnected || pending.current || draftOffered) return

    if (quizzId && quizzId === deletedId && mode !== "asNew") {
      blocker.reset?.()
      setDialog("deleted")
      return
    }

    setDialog(null)
    const updating = !!quizzId && mode !== "asNew"
    const resumed = templateMode || updating ? null : unconfirmedCreate.current
    // A resumed create repeats exactly what was sent, never the current draft.
    const clicked: { subject: string; themeId: string; cover?: string; questions: QuestionWithId[] } =
      resumed ? JSON.parse(resumed.snapshot) : { subject: title, themeId, questions, cover: cover ?? undefined }
    const checked = checkQuiz(clicked, !!resumed)
    if (!checked) {
      blocker.reset?.()
      return
    }
    const { completed } = checked
    const snapshot = resumed?.snapshot ?? createSnapshot(completed, title)
    const questionIds = resumed ? resumed.questionIds : completed.map(({ id }) => id)

    const requestId = resumed?.requestId ?? uuid()
    const payload = {
      subject: clicked.subject,
      questions: checked.questions,
      ...(clicked.themeId ? { themeId: clicked.themeId } : {}),
      ...(clicked.cover ? { cover: clicked.cover } : {}),
      requestId,
    }
    const baseVersion = draftVersion === undefined ? updatedAt : draftVersion
    const request: SaveRequest = {
      kind: templateMode ? "template" : updating ? "update" : "create",
      id: quizzId,
      requestId,
      subject: clicked.subject,
      copyOf: resumed || title === subject ? undefined : subject,
      snapshot,
      questionIds,
      proceed,
      send: () => {
        if (templateMode) {
          const { category, description, tags } = templateMode.meta
          updateTemplate(templateMode.templateId, {
            name: clicked.subject, category, description, tags, questions: checked.questions,
            cover,
          }, mode === "overwrite" ? "" : baseVersion ?? null)
            .then((saved) => completeSave(request, undefined, saved?.etag ?? null))
            .catch((error: unknown) => {
              if (pending.current === request) {
                failSave(error instanceof TemplateApiError && error.key === QUIZ_CONFLICT
                  ? QUIZ_CONFLICT
                  : "manager:templates.saveError")
              }
            })
        } else if (updating) {
          const update = {
            ...payload,
            ...(cover === null ? { cover: null } : {}),
            id: quizzId,
            ...(mode !== "overwrite" && baseVersion ? { expectedUpdatedAt: baseVersion } : {}),
          }
          socket.emit(EVENTS.QUIZZ.UPDATE, update)
        } else {
          request.acceptLegacyCreateReply = unconfirmedCreate.current?.requestId !== requestId
          if (request.acceptLegacyCreateReply) {
            unconfirmedCreate.current = { requestId, snapshot, questionIds }
            latestPersistDraft.current()
          }
          socket.emit(EVENTS.QUIZZ.SAVE, payload)
        }
      },
    }
    // The editor shows what is being saved.
    if (!resumed) {
      completed.forEach((question, index) => {
        if (question !== questions[index]) updateQuestionById(question.id, question)
      })
      if (title !== subject) setSubject(title)
    }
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

  const saveDisabled = !isConnected || saveStatus !== "idle" || draftOffered
  const canSave = isDirty && !saveDisabled

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      const key = event.key.toLowerCase()
      if (key === "s") {
        event.preventDefault()
        if (canSave && !dialog && !panel && blocker.status === "idle" && !document.querySelector(OPEN_LAYER)) handleSave()
      } else if (key === "z" && !event.shiftKey && !event.altKey && !event.defaultPrevented) {
        const target = event.target as HTMLElement | null
        if (target?.isContentEditable || target?.tagName === "TEXTAREA") return
        if (target?.tagName === "INPUT" && !target.matches?.('[type="radio"], [type="checkbox"], [type="range"], [type="file"]')) return
        // Native undo can still change a text field after focus has left it.
        event.preventDefault()
        if (draftOffered || previewing || dialog || panel || blocker.status !== "idle") return
        if (!target?.closest?.('[role="dialog"], [role="alertdialog"]')) undo("list")
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  useEffect(() => {
    if (subjectError) document.getElementById(SUBJECT_INPUT_ID)?.focus()
  }, [subjectError])

  const handleExit = () => {
    void navigate({ to: "/manager/config/$tab", params: { tab: "play" } })
  }

  const openTemplateDialog = () => {
    const checked = checkQuiz({ subject, themeId, questions, cover: cover ?? undefined })
    if (checked) setTemplateQuestions(checked.questions)
    setPanel(checked ? "template" : null)
  }

  const isSaving = saveStatus === "saving"
  const leaveOpen = blocker.status === "blocked" && !pending.current?.proceed
  const state = saveState({ dirty: isDirty, connected: isConnected, status: saveStatus, conflict, draft: draftState })

  const answerDialog = (answer: EditorAnswer) => {
    switch (answer) {
      case "save":
        handleSave(leaveOpen ? blocker.proceed : undefined)
        break
      // Only a draft of the version on screen lets go of the editor. Without one
      // the dialog stays open and says so.
      case "keepDraft":
        if (persistDraft()) blocker.proceed?.()
        break
      case "viewSaved":
        if (persistDraft()) onReload?.()
        break
      case "removeDraft":
        clearDraft()
        blocker.proceed?.()
        break
      case "copy":
        handleSave(undefined, "asNew", copyTitle(subject, t))
        break
      case "overwrite":
        handleSave(undefined, "overwrite")
        break
      case "saveAsNew":
        handleSave(undefined, "asNew")
    }
  }

  /** Leaves a focus alone that a mistake or another dialog has taken meanwhile. */
  const restoreFocus = (target?: HTMLElement | null) => {
    if (subjectError) document.getElementById(SUBJECT_INPUT_ID)?.focus()
    else if (!document.activeElement || document.activeElement === document.body) target?.focus()
  }

  const covered = saveSlot !== undefined
  const saveAction = (
    <Button
      ref={saveButton}
      size="sm"
      // While looking, the way back is the main action.
      variant={isDirty && !previewing ? "primary" : "secondary"}
      className="shrink-0"
      onClick={() => handleSave()}
      disabled={!canSave}
      aria-busy={isSaving}
    >
      {isSaving && <Loader className="size-4" />}
      {t("common:save")}
    </Button>
  )

  return (
    <>
      <header className={clsx("flex min-h-14.5 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-3 sm:px-4", covered && "hidden")}>
        <div className="flex max-w-2/5 min-w-0 shrink-0 items-center gap-3 text-ink">
          <Brand theme={theme} compact />
          <span className="hidden border-l border-line pl-3 text-ink-muted sm:inline">{t("quizz:editor.heading")}</span>
        </div>
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <p
            role="status"
            // Typing and its backups change this every few seconds. Read out, that would be noise.
            aria-live={state === "unsaved" || state === "draft" ? "off" : undefined}
            data-testid="editor-save-state"
            className={clsx(
              "min-w-0 text-right text-sm leading-tight font-medium",
              ["offline", "conflict", "draftFailed", "unconfirmed"].includes(state) ? "text-status-offline-text" : "text-ink-muted",
            )}
          >
            {t(`quizz:status.${state}`)}
          </p>
          <Button size="sm" variant="ghost" className="shrink-0" data-testid="editor-exit" onClick={handleExit}>
            {t("quizz:editor.close")}
          </Button>
        </div>
      </header>

      <div className={clsx("flex shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b border-line px-3 pt-1 sm:px-4", covered && "hidden")}>
        <h1 className="sr-only">{subject || t("quizz:subjectInputLabel")}</h1>
        <div className="flex min-w-0 basis-full items-start gap-2 lg:flex-1 lg:basis-0">
          {isManager && (
            <button
              type="button"
              id="quiz-cover-trigger"
              aria-haspopup="dialog"
              aria-label={t("quizz:cover.change")}
              title={t("quizz:cover.change")}
              className="size-11 shrink-0 overflow-hidden rounded-theme border-2 border-ink-subtle bg-surface-2 hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:w-18"
              onClick={() => setPanel("cover")}
            >
              <img className="size-full object-cover" alt="" src={quizCoverUrl(quizzId ?? "", cover ?? undefined)} />
            </button>
          )}
          <div className="relative min-w-0 flex-1">
            <Input
              id={SUBJECT_INPUT_ID}
              className={clsx("w-full px-2 py-1 text-2xl text-ellipsis sm:px-3", subjectError && "border-status-offline-text")}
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
            {/* The mistake takes the place of the count, so nothing moves. */}
            {subjectError ? (
              <p id={SUBJECT_ERROR_ID} className="mt-0.5 text-sm/4 font-medium text-status-offline-text">{subjectError.message}</p>
            ) : (
              <p className="mt-0.5 text-sm/4 text-ink-subtle">{t("manager:templates.questionCount", { count: questions.length })}</p>
            )}
          </div>
        </div>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 sm:gap-2">
          {!templateMode && (
            <Button
              ref={optionsButton}
              // TemplateSaveDialog gives the focus back to this ID.
              id="template-save-dialog-trigger"
              size="sm"
              variant="ghost"
              className="px-2 sm:px-3"
              onClick={() => setPanel("options")}
            >
              {t("quizz:canvas.options")}
            </Button>
          )}
          <Button size="sm" variant="secondary" data-testid="editor-preview" onClick={onPreview}
            disabled={draftOffered || previewing || !canPreview(currentQuestion)}>
            {t("quizz:preview.open")}
          </Button>
          {saveSlot ? createPortal(saveAction, saveSlot) : saveAction}
        </div>
      </div>

      {saveStatus === "reconciling" && (
        <p role="status" className="shrink-0 bg-status-pending-bg px-3 py-1 text-xs text-status-pending-text sm:px-4">
          {t("quizz:editor.saveReconciling")}
        </p>
      )}

      {saveStatus === "unconfirmed" && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 bg-status-pending-bg px-3 py-1 text-xs text-status-pending-text sm:px-4">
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

      {panel === "cover" && (
        <MediaDialog quizCover open onOpenChange={(open) => { if (!open) setPanel(null) }} />
      )}
      {!templateMode && (
        <QuizOptionsDialog
          open={panel === "options"}
          onClose={() => setPanel(null)}
          onSaveAsTemplate={role === "admin" ? openTemplateDialog : undefined}
          onRestoreFocus={() => restoreFocus(optionsButton.current)}
        />
      )}
      {!templateMode && role === "admin" && (
        <TemplateSaveDialog
          open={panel === "template"}
          onOpenChange={(open) => { if (!open) setPanel(null) }}
          name={subject}
          cover={cover ?? undefined}
          questions={templateQuestions}
        />
      )}
      <EditorDialog
        question={dialog ?? (leaveOpen ? "leave" : null)}
        isTemplate={!!templateMode}
        draftFailed={draftState === "failed"}
        saveDisabled={saveDisabled}
        onAnswer={answerDialog}
        onClose={() => {
          blocker.reset?.()
          setDialog(null)
        }}
        onRestoreFocus={(opener) =>
          restoreFocus(opener?.isConnected && opener !== document.body ? opener : saveButton.current)}
      />
    </>
  )
}

export default QuizzEditorHeader
