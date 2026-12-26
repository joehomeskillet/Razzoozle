import type { AssignmentSummary } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import { managerAssignmentsApi } from "@razzoozle/web/features/manager/api/assignments"
import { useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import AssignmentFields, { type FieldError, settingsErrors, useAssignmentForm } from "./AssignmentFields"

interface AssignmentEditDialogProps {
  assignment: AssignmentSummary
  onClose: () => void
  onSaved: (summary: AssignmentSummary) => void
}

const formId = "edit-assignment-form"
const errors: Partial<Record<string, FieldError>> = settingsErrors

export default function AssignmentEditDialog({ assignment, onClose, onSaved }: AssignmentEditDialogProps) {
  const { t } = useTranslation()
  const form = useAssignmentForm(formId, assignment)
  const [pending, setPending] = useState(false)
  const closed = assignment.state === "closed" || (assignment.deadline !== null && assignment.deadline <= Date.now())

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (pending) return
    const settings = form.readSettings()
    if (!settings) return
    setPending(true)
    form.setError(null)
    try {
      onSaved(await managerAssignmentsApi.patch(assignment.id, {
        ...settings,
        deadline: form.unchanged ? undefined : settings.deadline,
      }))
    } catch (failure) {
      const error = failure instanceof AssignmentApiError && errors[failure.body.error]
      form.setError(error || { field: "form", message: "errors:assignments.saveFailed" })
      setPending(false)
    }
  }

  return (
    <DialogPanel
      open
      onOpenChange={(open) => { if (!open && !pending) onClose() }}
      titleId="edit-assignment-title"
      title={t("manager:assignments.edit")}
      subtitle={t("manager:assignments.quizAndClass", { quiz: assignment.quizSubject, className: assignment.className })}
      footer={
        <>
          <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>{t("manager:assignments.cancel")}</Button>
          <Button type="submit" form={formId} disabled={pending}>{t("manager:assignments.save")}</Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="mt-4">
        <fieldset disabled={pending} className="grid min-w-0 gap-4">
          <AssignmentFields form={form} />
          {closed && form.reopens && (
            <p role="status" className="rounded-lg bg-status-pending-bg p-3 text-sm text-status-pending-text">
              {t("manager:assignments.reopenWarning")}
            </p>
          )}
          {form.errorMessage("form")}
        </fieldset>
      </form>
    </DialogPanel>
  )
}
