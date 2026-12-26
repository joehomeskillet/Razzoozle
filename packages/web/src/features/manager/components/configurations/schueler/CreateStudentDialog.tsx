import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import DateInput from "@razzoozle/web/components/DateInput"
import Input from "@razzoozle/web/components/Input"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import type { StudentClassRef } from "./useSchuelerManager"

// Matches the server's UTC "not in the future" check (see class:createStudent).
const todayIso = new Date().toISOString().slice(0, 10)

interface CreateStudentDialogProps {
  open: boolean
  classes: StudentClassRef[]
  saving: boolean
  isConnected: boolean
  firstNameInvalid: boolean
  onEditFirstName: () => void
  onClose: () => void
  onCreate: (firstName: string, lastName?: string, classIds?: number[], birthdate?: string) => void
}

// CreateStudentDialog — firstName (required) + lastName (optional) + optional native date input (birthdate,
// ADDENDUM) + optional class checkboxes. The dialog stays open with its input
// until the parent closes it on STUDENT_CREATED, so a server error loses nothing.
const CreateStudentDialog = ({
  open,
  classes,
  saving,
  isConnected,
  firstNameInvalid,
  onEditFirstName,
  onClose,
  onCreate,
}: CreateStudentDialogProps) => {
  const { t } = useTranslation()
  const firstNameInput = useRef<HTMLInputElement>(null)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [birthdate, setBirthdate] = useState("")
  const [selectedClassIds, setSelectedClassIds] = useState<number[]>([])

  useEffect(() => {
    if (open && firstNameInvalid) firstNameInput.current?.focus()
  }, [open, firstNameInvalid])

  // Every opening starts empty, except for the classes: a whole class is entered
  // one student after the other. Not on close: the form is still fading out.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setFirstName("")
      setLastName("")
      setBirthdate("")
      setSelectedClassIds((prev) => prev.filter((id) => classes.some((c) => c.id === id)))
    }
  }

  const toggleClass = (classId: number) => {
    setSelectedClassIds((prev) =>
      prev.includes(classId)
        ? prev.filter((id) => id !== classId)
        : [...prev, classId],
    )
  }

  const submitDisabled = saving || !isConnected || firstNameInvalid || !firstName.trim()
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (submitDisabled) return
    onCreate(firstName, lastName || undefined, selectedClassIds.length > 0 ? selectedClassIds : undefined, birthdate || undefined)
  }

  return (
    <DialogPanel
      open={open}
      onOpenChange={onClose}
      titleId="create-student-dialog-title"
      title={t("manager:schueler.createTitle")}
      scrollable
    >
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <p className="text-sm text-[var(--ink-subtle)]">
              {t("manager:schueler.createDescription")}
            </p>

            <div>
              <label
                htmlFor="schueler-create-first-name"
                className="block text-sm font-medium text-[var(--ink-muted)]"
              >
                {t("manager:schueler.firstNamePlaceholder")}
              </label>
              <Input
                ref={firstNameInput}
                id="schueler-create-first-name"
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value)
                  onEditFirstName()
                }}
                disabled={saving}
                aria-invalid={firstNameInvalid || undefined}
                aria-describedby={firstNameInvalid ? "schueler-create-first-name-error" : undefined}
                placeholder={t("manager:schueler.firstNamePlaceholder")}
                className="mt-1 min-h-11 w-full rounded-[var(--radius-theme)]"
                autoFocus
              />
              {firstNameInvalid && (
                <p id="schueler-create-first-name-error" role="alert" className="mt-1 text-sm text-status-offline-text">
                  {t("manager:schueler.firstNameInvalid")}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="schueler-create-last-name"
                className="block text-sm font-medium text-[var(--ink-muted)]"
              >
                {t("manager:schueler.lastNamePlaceholder")}
              </label>
              <Input
                id="schueler-create-last-name"
                value={lastName}
                disabled={saving}
                onChange={(e) => setLastName(e.target.value)}
                placeholder={t("manager:schueler.lastNamePlaceholder")}
                className="mt-1 min-h-11 w-full rounded-[var(--radius-theme)]"
              />
            </div>

            <div>
              <label
                htmlFor="schueler-create-birthdate"
                className="block text-sm font-medium text-[var(--ink-muted)]"
              >
                {t("manager:schueler.birthdateLabel")}
              </label>
              <DateInput
                id="schueler-create-birthdate"
                value={birthdate}
                disabled={saving}
                max={todayIso}
                onChange={(e) => setBirthdate(e.target.value)}
                className="mt-1"
              />
            </div>

            <div>
              <p className="text-sm font-medium text-[var(--ink-muted)]">
                {t("manager:schueler.selectClasses")}
              </p>
              {classes.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--ink-subtle)]">
                  {t("manager:schueler.noClasses")}
                </p>
              ) : (
                <div className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-[var(--radius-theme)] border border-[var(--border-hairline)] p-2">
                  {classes.map((c) => (
                    <label
                      key={c.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm text-[var(--ink-muted)] hover:bg-[var(--surface-2)]"
                    >
                      <Checkbox
                        checked={selectedClassIds.includes(c.id)}
                        disabled={saving}
                        onChange={() => toggleClass(c.id)}
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={onClose}>
                {t("common:cancel")}
              </Button>
              <Button variant="primary" type="submit" disabled={submitDisabled}>
                {t("manager:schueler.create")}
              </Button>
            </div>
          </form>
    </DialogPanel>
  )
}

export default CreateStudentDialog
