import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import Input from "@razzoozle/web/components/Input"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import type { AllStudent } from "./useClassManager"

interface StudentPickerProps {
  open: boolean
  classId: number | null
  className: string
  allStudents: AllStudent[]
  onClose: () => void
  onSelect: (studentId: number, classId: number) => void
}

// Format a "YYYY-MM-DD" birthdate to a locale-friendly display string —
// duplicated-per-file convention already used elsewhere in this codebase
// (SoloLeaderboard, ConfigResults, MediaInfoDialog) rather than a shared util.
const formatBirthdate = (birthdate: string, locale?: string): string => {
  try {
    return new Date(`${birthdate}T00:00:00`).toLocaleDateString(locale, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    })
  } catch {
    return birthdate
  }
}

// StudentPicker — replaces the old free-text "add student" dialog. Lists the
// manager's whole roster (ALL_STUDENTS_DATA), greys out students already in
// this class, and adds a click on any other student via MOVE_STUDENT.
// Creating brand-new students no longer happens here (only in the
// Schülerverwaltung tab).
const StudentPicker = ({
  open,
  classId,
  className,
  allStudents,
  onClose,
  onSelect,
}: StudentPickerProps) => {
  const { t, i18n } = useTranslation()
  const [search, setSearch] = useState("")

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (query.length === 0) {
      return allStudents
    }
    return allStudents.filter((s) =>
      s.displayName.toLowerCase().includes(query),
    )
  }, [allStudents, search])

  if (classId === null) {
    return null
  }

  return (
    <DialogPanel
      open={open}
      onOpenChange={(next) => { if (!next) onClose() }}
      titleId="student-picker-title"
      title={t("manager:classes.pickerTitle")}
      subtitle={t("manager:classes.pickerHint", { className })}
      scrollable
      footer={<Button onClick={onClose}>{t("common:close")}</Button>}
    >
      {allStudents.length > 0 && (
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t("manager:classes.pickerSearchPlaceholder")}
          placeholder={t("manager:classes.pickerSearchPlaceholder")}
          className="mt-4 min-h-11 w-full shrink-0 rounded-[var(--radius-theme)]"
        />
      )}

      <div className="mt-4 max-h-96 space-y-1 overflow-y-auto">
        {allStudents.length === 0 ? (
          <p className="p-4 text-center text-sm text-[var(--ink-subtle)]">
            {t("manager:classes.pickerEmpty")}
          </p>
        ) : filtered.length === 0 ? (
          <p className="p-4 text-center text-sm text-[var(--ink-subtle)]">
            {t("manager:classes.pickerNoResults")}
          </p>
        ) : (
          filtered.map((student) => {
            const alreadyIn = student.classes.some((c) => c.id === classId)
            return (
              <Button
                key={student.id}
                variant="secondary"
                size="md"
                disabled={alreadyIn}
                onClick={() => onSelect(student.id, classId)}
                className="w-full justify-between text-left text-sm px-3 py-2"
              >
                <span className="min-w-0 truncate text-[var(--ink)]">
                  {student.displayName}
                  {student.birthdate && (
                    <span className="ml-2 text-xs font-normal text-ink-medium">
                      {formatBirthdate(student.birthdate, i18n?.language)}
                    </span>
                  )}
                </span>
                {alreadyIn && (
                  <span className="shrink-0 text-xs text-ink-medium">
                    {t("manager:classes.pickerAlreadyIn")}
                  </span>
                )}
              </Button>
            )
          })
        )}
      </div>
    </DialogPanel>
  )
}

export default StudentPicker
