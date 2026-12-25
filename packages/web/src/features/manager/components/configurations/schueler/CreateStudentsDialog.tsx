import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Select from "@razzoozle/web/components/Select"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { type FormEvent, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  getComposedStudentName,
  type SchuelerStudent,
  type StudentClassRef,
  type StudentName,
} from "./useSchuelerManager"

const MAX_NAMES = 40

/** One name per line. The first word is the first name, the rest the last name. */
const parseNames = (text: string): StudentName[] =>
  text.split(/[\r\n]+/).flatMap((line) => {
    const [firstName, ...rest] = line.trim().split(/\s+/)
    return firstName ? [{ firstName, lastName: rest.join(" ") }] : []
  })

const fullName = ({ firstName, lastName }: StudentName) =>
  [firstName, lastName].filter(Boolean).join(" ")

interface CreateStudentsDialogProps {
  open: boolean
  classes: StudentClassRef[]
  students: SchuelerStudent[]
  disabled: boolean
  onClose: () => void
  /** Creates the names in order and resolves with the ids created before the first failure. */
  onCreate: (names: StudentName[], classId: number) => Promise<number[]>
  onPrint: (classId: number, studentIds: number[]) => void
}

/** Creates a whole class from a list of names. The codes come on the printed sheets. */
const CreateStudentsDialog = ({
  open,
  classes,
  students,
  disabled,
  onClose,
  onCreate,
  onPrint,
}: CreateStudentsDialogProps) => {
  const { t } = useTranslation()
  const [text, setText] = useState("")
  const [chosenClass, setChosenClass] = useState<StudentClassRef | null>(null)
  const [createdIds, setCreatedIds] = useState<number[]>([])
  // Sent without an answer. The server may have stored this student already.
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const names = parseNames(text)
  // Some names of a sent list are still missing. Printing or closing in between
  // must not lose them: the list goes only when it is done or discarded.
  const unfinished = names.length > 0 && (createdIds.length > 0 || unconfirmed !== null)

  const startOver = () => {
    setText("")
    setCreatedIds([])
    setUnconfirmed(null)
    setChosenClass((prev) => classes.find((c) => c.id === prev?.id) ?? null)
  }

  // Not on close: the form is still fading out.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open && !unfinished) startOver()
  }

  // A chosen class stays the target, even when it is no longer offered: the rest of
  // a list must never go to another class.
  const targetClass = chosenClass ?? (classes.length === 1 ? classes[0] : undefined)
  const targetGone = targetClass !== undefined && !classes.some((c) => c.id === targetClass.id)
  const tooMany = names.length > MAX_NAMES
  const done = createdIds.length > 0 && names.length === 0 && !saving

  const inClass = new Set(
    students
      .filter((s) => s.classes.some((c) => c.id === targetClass?.id))
      .map((s) => getComposedStudentName(s).toLowerCase()),
  )
  const seen = new Set<string>()
  const preview = names.map((name) => {
    const label = fullName(name)
    const key = label.toLowerCase()
    const repeated = seen.has(key)
    seen.add(key)
    const note = inClass.has(key) && key !== unconfirmed
      ? t("manager:schueler.createManyExisting")
      : repeated
        ? t("manager:schueler.createManyRepeated")
        : undefined
    return { label, note }
  })
  const duplicates = preview.filter(({ note }) => note).length

  const submitDisabled =
    disabled || saving || !targetClass || targetGone || names.length === 0 || tooMany
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitDisabled || !targetClass) return
    setChosenClass(targetClass)
    setSaving(true)
    const ids = await onCreate(names, targetClass.id)
    setSaving(false)
    setCreatedIds((prev) => [...prev, ...ids])
    // What was not created stays in the field for the next attempt.
    const rest = names.slice(ids.length).map(fullName)
    setText(rest.join("\n"))
    setUnconfirmed(rest[0]?.toLowerCase() ?? null)
  }

  return (
    <DialogPanel
      open={open}
      onOpenChange={() => {
        if (!saving) onClose()
      }}
      titleId="create-students-dialog-title"
      title={t("manager:schueler.createMany")}
      contentId="create-students-dialog"
      scrollable
    >
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        {createdIds.length > 0 && (
          <p role="status" className="text-sm font-medium text-ink">
            {t("manager:schueler.createManyDone", { count: createdIds.length })}
            {!done && !saving && <> {t("manager:schueler.createManyRest")}</>}
          </p>
        )}

        {!done && (
          <>
            <div>
              <label
                htmlFor="schueler-create-many-class"
                className="block text-sm font-medium text-ink-muted"
              >
                {t("manager:selectQuizz.selectClass")}
              </label>
              <Select
                id="schueler-create-many-class"
                data-testid="schueler-create-many-class"
                value={targetClass ? String(targetClass.id) : ""}
                // The sheets are printed for one class.
                disabled={saving || createdIds.length > 0}
                onChange={(e) =>
                  setChosenClass(classes.find((c) => String(c.id) === e.target.value) ?? null)}
                aria-describedby={targetGone ? "schueler-create-many-class-gone" : undefined}
                className="mt-1 sm:w-72"
              >
                <option value="">—</option>
                {targetGone && <option value={targetClass.id}>{targetClass.name}</option>}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {targetGone && (
                <p
                  id="schueler-create-many-class-gone"
                  role="alert"
                  className="mt-1 text-sm text-status-offline-text"
                >
                  {t("manager:schueler.createManyClassGone", { name: targetClass.name })}
                </p>
              )}
              {classes.length === 0 && !targetGone && (
                <p className="mt-1 text-sm text-ink-subtle">
                  {t("manager:schueler.noClasses")}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="schueler-create-many-names"
                className="block text-sm font-medium text-ink-muted"
              >
                {t("manager:schueler.createManyNames")}
              </label>
              <textarea
                id="schueler-create-many-names"
                data-testid="schueler-create-many-names"
                rows={6}
                value={text}
                disabled={saving}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setText(e.target.value)}
                aria-invalid={tooMany || undefined}
                aria-describedby={
                  tooMany ? "schueler-create-many-error" : "schueler-create-many-hint"
                }
                className="mt-1 w-full resize-y rounded-[var(--radius-theme)] border border-hairline bg-surface px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              />
              {tooMany ? (
                <p
                  id="schueler-create-many-error"
                  role="alert"
                  className="mt-1 text-sm text-status-offline-text"
                >
                  {t("manager:schueler.createManyTooMany", { max: MAX_NAMES, count: names.length })}
                </p>
              ) : (
                <p id="schueler-create-many-hint" className="mt-1 text-sm text-ink-subtle">
                  {t("manager:schueler.createManyHint", { max: MAX_NAMES })}
                </p>
              )}
            </div>

            {names.length > 0 && !tooMany && !saving && (
              <div>
                <p className="text-sm font-medium text-ink-muted">
                  {t("manager:schueler.createManyPreview", { count: names.length })}
                </p>
                {duplicates > 0 && (
                  <p role="status" className="mt-1 text-sm text-ink">
                    {t("manager:schueler.createManyDuplicates", { count: duplicates })}
                  </p>
                )}
                <ol className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-[var(--radius-theme)] border border-hairline p-3 text-sm text-ink">
                  {preview.map(({ label, note }, i) => (
                    <li key={i} className="wrap-anywhere">
                      {label}
                      {note && <strong className="font-semibold"> ({note})</strong>}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-4">
          {unfinished && !saving && (
            <Button
              type="button"
              variant="ghost"
              id="schueler-create-many-discard"
              data-testid="schueler-create-many-discard"
              onClick={() => setConfirmingDiscard(true)}
            >
              {t("manager:schueler.createManyDiscard")}
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>
            {t(createdIds.length > 0 ? "common:close" : "common:cancel")}
          </Button>
          {createdIds.length > 0 && !saving && targetClass && (
            <Button
              type="button"
              variant={done ? "primary" : "secondary"}
              data-testid="schueler-create-many-print"
              onClick={() => onPrint(targetClass.id, createdIds)}
            >
              {t("manager:schueler.printCredentials")}
            </Button>
          )}
          {!done && (
            <Button
              type="submit"
              variant="primary"
              data-testid="schueler-create-many-submit"
              disabled={submitDisabled}
              aria-busy={saving}
            >
              {t(saving ? "manager:schueler.createManySaving" : "manager:schueler.createMany")}
            </Button>
          )}
        </div>
      </form>

      <AlertDialog
        open={confirmingDiscard}
        onOpenChange={setConfirmingDiscard}
        title={t("manager:schueler.createManyDiscardTitle")}
        description={t("manager:schueler.createManyDiscardDescription", { count: names.length })}
        confirmLabel={t("manager:editor.discard")}
        onConfirm={() => {
          setConfirmingDiscard(false)
          startOver()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          // After discarding, the button that opened it is gone.
          const target = document.getElementById("schueler-create-many-discard") ??
            document.getElementById("schueler-create-many-names")
          target?.focus()
        }}
      />
    </DialogPanel>
  )
}

export default CreateStudentsDialog
