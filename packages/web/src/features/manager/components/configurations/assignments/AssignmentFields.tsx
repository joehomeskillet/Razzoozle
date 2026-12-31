import type { AssignmentSummary } from "@razzoozle/common/validators/assignment"
import DateInput from "@razzoozle/web/components/DateInput"
import Input from "@razzoozle/web/components/Input"
import { RadioGroup } from "@razzoozle/web/components/Radio"
import Select from "@razzoozle/web/components/Select"
import { ToggleField } from "@razzoozle/web/components/ui"
import { deadlineFields, defaultDeadline, parseDeadline } from "@razzoozle/web/features/manager/utils/deadline"
import { useState } from "react"
import { useTranslation } from "react-i18next"

type Field = "quiz" | "class" | "deadline" | "attempts" | "form"
export type FieldError = { field: Field; message: string }

export const settingsErrors = {
  deadline_in_past: { field: "deadline", message: "errors:assignments.deadline_in_past" },
  attempts_out_of_range: { field: "attempts", message: "errors:assignments.attempts_out_of_range" },
  unauthorized: { field: "form", message: "errors:assignments.unauthorized" },
  not_found: { field: "form", message: "errors:assignments.not_found" },
} satisfies Record<string, FieldError>

const fieldLabel = "block text-sm font-medium text-ink-muted"

export function useAssignmentForm(formId: string, assignment?: AssignmentSummary) {
  const { t } = useTranslation()
  const original = assignment?.deadline == null ? null : deadlineFields(assignment.deadline)
  const [hasDeadline, setHasDeadline] = useState(assignment?.deadline !== null)
  const [deadline, setDeadline] = useState(() => original ?? defaultDeadline())
  const [maxAttempts, setMaxAttempts] = useState<number | null>(assignment ? assignment.maxAttempts : 1)
  const [showSolutions, setShowSolutions] = useState(assignment?.showSolutions ?? true)
  const [error, setError] = useState<FieldError | null>(null)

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

  const timestamp = hasDeadline ? parseDeadline(deadline.date, deadline.time) : null
  // A closed assignment can be edited without resubmitting its past deadline.
  const unchanged = hasDeadline && original?.date === deadline.date && original.time === deadline.time
  const readSettings = () => {
    if (!unchanged && hasDeadline && timestamp === null) {
      setError({ field: "deadline", message: "errors:assignments.invalidTime" })
      return null
    }
    if (!unchanged && timestamp !== null && timestamp <= Date.now()) {
      setError(settingsErrors.deadline_in_past)
      return null
    }
    return { deadline: timestamp, maxAttempts, showSolutions }
  }

  return {
    formId, hasDeadline, setHasDeadline, deadline, setDeadline, maxAttempts, setMaxAttempts,
    showSolutions, setShowSolutions, setError, fieldError, errorMessage, clearError, readSettings,
    unchanged, reopens: !unchanged && (!hasDeadline || (timestamp !== null && timestamp > Date.now())),
    initialLimit: assignment?.maxAttempts,
  }
}

export default function AssignmentFields({ form }: { form: ReturnType<typeof useAssignmentForm> }) {
  const { t } = useTranslation()
  const {
    formId, hasDeadline, setHasDeadline, deadline, setDeadline, initialLimit, maxAttempts, setMaxAttempts,
    showSolutions, setShowSolutions, fieldError, errorMessage, clearError,
  } = form
  const limits = [1, 2, 3, 5]
  if (initialLimit && !limits.includes(initialLimit)) limits.push(initialLimit)

  return (
    <>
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
          className="mt-1 sm:w-full"
        >
          {limits.map((value) => <option key={value} value={value}>{value}</option>)}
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
    </>
  )
}
