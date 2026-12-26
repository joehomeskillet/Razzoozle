import { EVENTS, isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { QuizzWithId } from "@razzoozle/common/types/game"
import type { AllStudentsData } from "@razzoozle/common/types/game/socket"
import type { AssignmentCreateRequest, AssignmentSummary } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import DateInput from "@razzoozle/web/components/DateInput"
import Input from "@razzoozle/web/components/Input"
import { RadioGroup } from "@razzoozle/web/components/Radio"
import Select from "@razzoozle/web/components/Select"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { ToggleField } from "@razzoozle/web/components/ui"
import { AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { managerAssignmentsApi } from "@razzoozle/web/features/manager/api/assignments"
import { defaultDeadline, parseDeadline } from "@razzoozle/web/features/manager/utils/deadline"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import AssignmentShareDialog from "./AssignmentShareDialog"

interface AssignmentCreateDialogProps {
  quiz: Pick<QuizzWithId, "id" | "subject">
  classes: ReadonlyArray<{ id: number; name: string; active?: boolean }>
  onClose: () => void
}

type Field = "quiz" | "class" | "deadline" | "attempts" | "form"
type FieldError = { field: Field; message: string }

const requestErrors = {
  class_empty: { field: "class", message: "errors:assignments.class_empty" },
  class_inactive: { field: "class", message: "errors:assignments.class_inactive" },
  class_not_found: { field: "class", message: "errors:assignments.class_not_found" },
  deadline_in_past: { field: "deadline", message: "errors:assignments.deadline_in_past" },
  attempts_out_of_range: { field: "attempts", message: "errors:assignments.attempts_out_of_range" },
  quiz_not_found: { field: "quiz", message: "errors:assignments.quiz_not_found" },
  id_conflict: { field: "form", message: "errors:assignments.id_conflict" },
  unauthorized: { field: "form", message: "errors:assignments.unauthorized" },
  not_found: { field: "form", message: "errors:assignments.not_found" },
} satisfies Record<string, FieldError>
const createFailed: FieldError = { field: "form", message: "errors:assignments.createFailed" }

const formId = "play-assignment-form"
const panelId = "play-assignment-panel"
const fieldLabel = "block text-sm font-medium text-ink-muted"
const helpText = "text-sm text-ink-subtle"

export default function AssignmentCreateDialog({ quiz, classes, onClose }: AssignmentCreateDialogProps) {
  const { t } = useTranslation()
  const { socket, isConnected } = useSocket()
  const [id] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  )
  const [classId, setClassId] = useState("")
  const [hasDeadline, setHasDeadline] = useState(true)
  const [deadline, setDeadline] = useState(defaultDeadline)
  const [maxAttempts, setMaxAttempts] = useState<number | null>(1)
  const [showSolutions, setShowSolutions] = useState(true)
  const [error, setError] = useState<FieldError | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const [retry, setRetry] = useState<AssignmentCreateRequest | null>(null)
  const [assignment, setAssignment] = useState<AssignmentSummary | null>(null)
  const [questions, setQuestions] = useState<QuizzWithId["questions"] | null>(null)
  const [students, setStudents] = useState<AllStudentsData["students"] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const loading = questions === null || students === null

  useEvent(EVENTS.QUIZZ.DATA, (data) => {
    if (data.id === quiz.id) setQuestions(data.questions)
  })
  useEvent(EVENTS.QUIZZ.ERROR, (message) => {
    if (questions === null) setLoadError(message)
  })
  useEvent(EVENTS.CLASS.ALL_STUDENTS_DATA, (data) => setStudents(data.students))
  useEffect(() => {
    if (!isConnected || assignment) return
    socket.emit(EVENTS.QUIZZ.GET, quiz.id)
    socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
  }, [assignment, isConnected, loadAttempt, quiz.id, socket])
  useEffect(() => {
    if (!isConnected || !loading || loadError) return
    const timer = setTimeout(() => setLoadError("errors:connection.timeout"), 15_000)
    return () => clearTimeout(timer)
  }, [isConnected, loading, loadAttempt, loadError])

  const activeClasses = classes.filter((entry) => entry.active !== false)
  const selectedClass = classes.find((entry) => String(entry.id) === classId)
  const roster = students?.filter((student) =>
    student.active && student.classes.some((entry) => entry.id === selectedClass?.id),
  ) ?? []
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const { displayName } of roster) {
    if (seen.has(displayName)) duplicates.add(displayName)
    seen.add(displayName)
  }
  const unscored = questions?.filter((question) => question.practice || isUnscoredQuestionType(question.type)) ?? []

  const fieldError = (field: Field) => error?.field === field ? {
    "aria-invalid": true,
    "aria-describedby": `${formId}-${field}-error`,
  } : {}
  const errorMessage = (field: Field) => error?.field === field && (
    <p id={`${formId}-${field}-error`} role="alert" className="mt-1 rounded-lg bg-status-offline-bg p-2 text-sm text-status-offline-text">
      {t(error.message)}
    </p>
  )
  const clearError = (field: Field) => {
    if (error?.field === field) setError(null)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy.current || (!retry && (loading || loadError || !isConnected))) return

    let request = retry
    if (!request) {
      if (!classId) return setError({ field: "class", message: "errors:assignments.classRequired" })
      if (!selectedClass) return setError(requestErrors.class_not_found)
      if (selectedClass.active === false) return setError(requestErrors.class_inactive)
      if (!roster.length) return setError(requestErrors.class_empty)

      const timestamp = hasDeadline ? parseDeadline(deadline.date, deadline.time) : null
      if (hasDeadline && timestamp === null) return setError({ field: "deadline", message: "errors:assignments.invalidTime" })
      if (timestamp !== null && timestamp <= Date.now()) return setError(requestErrors.deadline_in_past)
      request = { id, quizzId: quiz.id, classId: selectedClass.id, deadline: timestamp, maxAttempts, showSolutions }
    }

    busy.current = true
    setPending(true)
    setError(null)
    try {
      setAssignment(await managerAssignmentsApi.create(request))
    } catch (failure) {
      if (failure instanceof AssignmentApiError && failure.status < 500) {
        setRetry(null)
        const errorsByCode: Partial<Record<string, FieldError>> = requestErrors
        setError(errorsByCode[failure.body.error] ?? createFailed)
      } else {
        setRetry(request)
        setError(createFailed)
      }
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  if (assignment) {
    return <AssignmentShareDialog assignment={assignment} open onOpenChange={(open) => { if (!open) onClose() }} />
  }

  return (
    <DialogPanel
      open
      onOpenChange={(open) => { if (!open && !busy.current) onClose() }}
      titleId={`${panelId}-title`}
      contentId={panelId}
      title={t("manager:assignments.createTitle")}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
            {t("manager:assignments.cancel")}
          </Button>
          <Button type="submit" form={formId} disabled={pending || (!retry && (loading || !!loadError || !isConnected || !activeClasses.length))}>
            {t(retry ? "manager:assignments.retry" : "manager:assignments.create")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="mt-4">
        <fieldset disabled={pending || retry !== null} className="grid min-w-0 gap-4">
          <div>
            <p className={fieldLabel}>{t("manager:assignments.quiz")}</p>
            <p className="font-semibold text-ink">
              {questions === null ? quiz.subject : t("manager:assignments.quizQuestionCount", { quiz: quiz.subject, count: questions.length })}
            </p>
            {unscored.length > 0 && (
              <div className={helpText}>
                <p>{t(unscored.length === questions?.length ? "manager:assignments.noScoredQuestions"
                  : unscored.length === 1 ? "manager:assignments.unscoredQuestion"
                    : "manager:assignments.unscoredQuestions", { count: unscored.length })}</p>
                <ul className="list-disc ps-5">
                  {unscored.map((question, index) => <li key={index}>{question.question}</li>)}
                </ul>
              </div>
            )}
            {errorMessage("quiz")}
          </div>
          <div>
            <label htmlFor={`${formId}-class`} className={fieldLabel}>{t("manager:assignments.class")}</label>
            <Select
              id={`${formId}-class`}
              value={classId}
              onChange={(event) => { setClassId(event.target.value); clearError("class") }}
              required
              aria-describedby={!activeClasses.length ? `${formId}-class-empty` : undefined}
              {...fieldError("class")}
              className="mt-1 w-full"
            >
              <option value="">{t("manager:assignments.chooseClass")}</option>
              {activeClasses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </Select>
            {!activeClasses.length && <p id={`${formId}-class-empty`} className={helpText}>{t("manager:assignments.noClasses")}</p>}
            {errorMessage("class")}
            {duplicates.size > 0 && (
              <p role="status" className="mt-1 rounded-lg bg-status-pending-bg p-2 text-sm text-status-pending-text">
                {t("manager:assignments.duplicateNames", { names: Array.from(duplicates).join(", ") })}
              </p>
            )}
          </div>
          <div>
            <p id={`${formId}-deadline`} className={fieldLabel}>{t("manager:assignments.deadline")}</p>
            <RadioGroup
              aria-labelledby={`${formId}-deadline`}
              name={`${formId}-has-deadline`}
              value={hasDeadline ? "until" : "none"}
              onChange={(value) => { setHasDeadline(value === "until"); clearError("deadline") }}
              options={[
                { value: "none", label: t("manager:assignments.noDeadlineOption") },
                { value: "until", label: t("manager:assignments.until") },
              ]}
              className="flex-row flex-wrap gap-x-4"
            />
            {hasDeadline && (
              <div className="grid grid-cols-2 gap-2">
                <label className={fieldLabel}>
                  {t("manager:assignments.date")}
                  <DateInput value={deadline.date} onChange={(event) => { setDeadline({ ...deadline, date: event.target.value }); clearError("deadline") }}
                    {...fieldError("deadline")} required className="mt-1 min-w-0" />
                </label>
                <label className={fieldLabel}>
                  {t("manager:assignments.time")}
                  <Input type="time" value={deadline.time} onChange={(event) => { setDeadline({ ...deadline, time: event.target.value }); clearError("deadline") }}
                    {...fieldError("deadline")} required className="mt-1 w-full min-w-0" />
                </label>
              </div>
            )}
            {errorMessage("deadline")}
          </div>
          <div>
            <label htmlFor={`${formId}-attempts`} className={fieldLabel}>{t("manager:assignments.attemptsPerChild")}</label>
            <Select
              id={`${formId}-attempts`}
              value={maxAttempts ?? ""}
              onChange={(event) => { setMaxAttempts(event.target.value ? Number(event.target.value) : null); clearError("attempts") }}
              {...fieldError("attempts")}
              className="mt-1 w-full"
            >
              {[1, 2, 3, 5].map((value) => <option key={value} value={value}>{value}</option>)}
              <option value="">{t("manager:assignments.unlimited")}</option>
            </Select>
            {errorMessage("attempts")}
          </div>
          <ToggleField
            label={t("manager:assignments.showSolutions")}
            description={t(showSolutions
              ? hasDeadline ? "manager:assignments.showSolutionsHint" : "manager:assignments.showOnClose"
              : "manager:assignments.neverShowSolutions")}
            checked={showSolutions}
            onChange={setShowSolutions}
          />
          <p className={helpText}>{t("manager:assignments.snapshotHint")}</p>
        </fieldset>
        {!retry && (loadError || !isConnected) && (
          <div className="mt-4">
            <p role="alert" className={helpText}>{t(loadError ?? "errors:connection.interrupted")}</p>
            {isConnected && <Button type="button" variant="secondary" onClick={() => { setLoadError(null); setLoadAttempt(loadAttempt + 1) }}>
              {t("manager:assignments.retry")}
            </Button>}
          </div>
        )}
        {!retry && loading && isConnected && !loadError && (
          <p role="status" className={`mt-4 ${helpText}`}>{t("common:loading")}</p>
        )}
        {errorMessage("form")}
      </form>
    </DialogPanel>
  )
}
