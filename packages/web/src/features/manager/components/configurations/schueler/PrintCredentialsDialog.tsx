import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { popoverContentClass, popoverItemClass } from "@razzoozle/web/components/manager/popover"
import Button from "@razzoozle/web/components/Button"
import Radio from "@razzoozle/web/components/Radio"
import { useTranslation } from "react-i18next"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { SchuelerStudent, StudentClassRef } from "./useSchuelerManager"
import * as Select from "@radix-ui/react-select"
import { Check, ChevronDown, Users } from "lucide-react"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { EVENTS } from "@razzoozle/common/constants"
import toast from "react-hot-toast"
import PrintSheets from "./PrintSheets"
import PrintSummary from "./PrintSummary"

type PrintPinEntry = {
  studentId: number
  pin: string
  active: boolean
}

type PrintPinsData = { classId: number; pins: PrintPinEntry[] }

const PRINT_PINS_TIMEOUT_MS = 15_000

interface PrintCredentialsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  students: SchuelerStudent[]
  classes: StudentClassRef[]
  /** Rows ticked in the student list. */
  selectedIds?: Set<number>
  initialScope?: "active" | "selected"
}

const NONE = new Set<number>()

const PrintCredentialsDialog = ({
  open,
  onOpenChange,
  students,
  classes,
  selectedIds = NONE,
  initialScope = "active",
}: PrintCredentialsDialogProps) => {
  const { t } = useTranslation()
  const { socket, isConnected } = useSocket()
  const classSelectId = useId()

  const [selectedClassId, setSelectedClassId] = useState<string>("")
  const [scope, setScope] = useState<"active" | "all" | "selected">(initialScope)
  const [format, setFormat] = useState<"sheets" | "summary">("sheets")
  // What the print click asked for. A later reply (a finished bulk action clears
  // the selection) must not change the print-out.
  const [printJob, setPrintJob] = useState<{
    students: SchuelerStudent[]
    pins: Map<number, PrintPinEntry>
    className: string
    format: "sheets" | "summary"
  } | null>(null)
  const isPrinting = printJob !== null
  const cancelPrintRef = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelPrintRef.current?.(), [])

  // Local pin store for print dialog only — unicast PINS_DATA, not global STUDENT_PIN_DATA
  const [printPinData, setPrintPinData] = useState<PrintPinsData | null>(null)
  const [isLoadingPins, setIsLoadingPins] = useState(false)
  const pinsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clearPinsTimeout = useCallback(() => {
    if (pinsTimeoutRef.current !== null) {
      clearTimeout(pinsTimeoutRef.current)
      pinsTimeoutRef.current = null
    }
  }, [])

  // Classes with students
  const classesWithStudents = useMemo(() => {
    return classes.filter(c => {
      const classStudents = students.filter(s => s.classes.some(cls => cls.id === c.id))
      return classStudents.length > 0
    })
  }, [classes, students])

  const selectedClass = classesWithStudents.find(c => c.id === Number(selectedClassId)) ?? classesWithStudents[0]
  const classId = selectedClass?.id

  // Batch pins response (unicast). Isolated from PinDialog's STUDENT_PIN_DATA listener.
  useEvent(
    EVENTS.CLASS.PINS_DATA,
    useCallback((data: PrintPinsData) => {
      if (open && data.classId === classId) {
        clearPinsTimeout()
        setPrintPinData(data)
        setIsLoadingPins(false)
      }
    }, [open, classId, clearPinsTimeout]),
  )

  // Loading ends on the matching reply, on disconnect, or after 15s.
  // A CLASS.ERROR from another action is not a reply to this request.
  useEffect(() => {
    setPrintPinData(null)
    clearPinsTimeout()
    if (!open || classId === undefined || !isConnected) {
      setIsLoadingPins(false)
      return
    }
    setIsLoadingPins(true)
    socket.emit(EVENTS.CLASS.GET_PINS, { classId })
    pinsTimeoutRef.current = setTimeout(() => {
      pinsTimeoutRef.current = null
      setIsLoadingPins(false)
      toast.error(t("errors:connection.timeout"))
    }, PRINT_PINS_TIMEOUT_MS)
    return () => clearPinsTimeout()
  }, [open, classId, isConnected, socket, t, clearPinsTimeout])

  const pinMap = useMemo(() => {
    const pins = printPinData?.classId === classId ? printPinData?.pins : undefined
    return new Map(pins?.map(pin => [pin.studentId, pin]))
  }, [classId, printPinData])

  const selectedCount = students.filter(
    student => selectedIds.has(student.id) && student.classes.some(cls => cls.id === classId),
  ).length
  // The selected students may leave the class while the dialog is open. The scope
  // then stays and prints nobody: only the teacher may widen it to other PINs.
  const selectionEmpty = scope === "selected" && selectedCount === 0
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open && selectionEmpty) setScope(initialScope)
  }

  const filteredStudents = useMemo(() => {
    return students
      .filter(student => student.classes.some(cls => cls.id === classId))
      .map(student => ({ ...student, active: student.active ?? pinMap.get(student.id)?.active }))
      .filter(student =>
        scope === "selected"
          ? selectedIds.has(student.id)
          : scope === "all" || student.active !== false)
  }, [classId, students, pinMap, scope, selectedIds])

  const sheet = printJob ?? {
    students: filteredStudents,
    pins: pinMap,
    className: selectedClass?.name ?? "",
    format,
  }

  const handlePrint = useCallback(() => {
    if (cancelPrintRef.current) return
    setPrintJob({
      students: filteredStudents,
      pins: pinMap,
      className: selectedClass?.name ?? "",
      format,
    })

    const cleanup = () => {
      clearTimeout(timer)
      window.removeEventListener("afterprint", finishPrint)
      document.body.removeAttribute("data-print-credentials")
      cancelPrintRef.current = null
    }
    const finishPrint = () => {
      cleanup()
      setPrintJob(null)
      onOpenChange(false)
    }

    // Use window.print() after render
    const timer = setTimeout(() => {
      document.body.setAttribute("data-print-credentials", "")
      window.addEventListener("afterprint", finishPrint, { once: true })
      try {
        window.print()
      } catch {
        cleanup()
        setPrintJob(null)
        toast.error(t("errors:generic.description"))
      }
    }, 100)
    cancelPrintRef.current = cleanup
  }, [filteredStudents, pinMap, selectedClass, format, onOpenChange, t])

  return (
    <>
      <DialogPanel
        open={open && !isPrinting}
        onOpenChange={onOpenChange}
        titleId="print-credentials-dialog-title"
        title={t("manager:schueler.printDialogTitle")}
      >
        {classesWithStudents.length === 0 ? (
          <EmptyState icon={Users} headline={t("manager:schueler.printNoClass")} />
        ) : (
        <div className="space-y-4">
          {/* Class Selection */}
          <div>
            <label htmlFor={classSelectId} className="block text-sm font-medium mb-2">
              {t("manager:selectQuizz.selectClass")}
            </label>
            <Select.Root
              value={selectedClass ? String(selectedClass.id) : ""}
              onValueChange={setSelectedClassId}
              disabled={!selectedClass}
            >
              <Select.Trigger
                id={classSelectId}
                data-testid="print-dialog-class-select"
                className="inline-flex min-h-11 w-full min-w-11 items-center justify-between gap-2 sm:w-72 rounded-lg border border-(--border-hairline) bg-(--surface) px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
              >
                <Select.Value />
                <ChevronDown className="size-4" />
              </Select.Trigger>
              <Select.Portal>
                <Select.Content
                  position="popper"
                  className={`z-50 min-w-40 overflow-hidden ${popoverContentClass}`}
                >
                  <Select.Viewport className="p-1">
                    {classesWithStudents.map(c => (
                      <Select.Item
                        key={c.id}
                        value={String(c.id)}
                        className={`gap-2 ${popoverItemClass}`}
                      >
                        <Select.ItemText>{c.name}</Select.ItemText>
                        <Select.ItemIndicator className="ml-auto">
                          <Check className="size-4" />
                        </Select.ItemIndicator>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          </div>

          {/* Scope */}
          <fieldset>
            <legend className="block text-sm font-medium mb-2">{t("manager:schueler.printScope")}</legend>
            <div className="space-y-2">
              <Radio
                name="scope"
                value="active"
                checked={scope === "active"}
                onChange={(e) => setScope(e.target.value as "active")}
                data-testid="print-scope-active"
                label={t("manager:schueler.printScopeActiveOnly")}
              />
              <Radio
                name="scope"
                value="all"
                checked={scope === "all"}
                onChange={(e) => setScope(e.target.value as "all")}
                data-testid="print-scope-all"
                label={t("manager:schueler.printScopeAll")}
              />
              <Radio
                name="scope"
                value="selected"
                checked={scope === "selected"}
                onChange={(e) => setScope(e.target.value as "selected")}
                data-testid="print-scope-selected"
                disabled={selectedCount === 0 && !selectionEmpty}
                label={`${t("manager:schueler.printScopeSelected")} (${selectedCount})`}
              />
            </div>
            {selectionEmpty && (
              <p role="status" className="mt-1 text-sm text-ink">
                {t("manager:schueler.printSelectionEmpty")}
              </p>
            )}
          </fieldset>

          {/* Format */}
          <fieldset>
            <legend className="block text-sm font-medium mb-2">{t("manager:schueler.printFormat")}</legend>
            <div className="space-y-2">
              <Radio
                name="format"
                value="sheets"
                checked={format === "sheets"}
                onChange={(e) => setFormat(e.target.value as "sheets")}
                data-testid="print-format-sheets"
                label={t("manager:schueler.printFormatSheets")}
              />
              <Radio
                name="format"
                value="summary"
                checked={format === "summary"}
                onChange={(e) => setFormat(e.target.value as "summary")}
                data-testid="print-format-summary"
                label={t("manager:schueler.printFormatSummary")}
              />
            </div>
          </fieldset>

          {isLoadingPins && (
            <p className="text-sm text-[var(--ink-subtle)]">{t("common:loading")}</p>
          )}
        </div>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("common:cancel")}
          </Button>
          {classesWithStudents.length > 0 && (
            <Button
              variant="primary"
              onClick={handlePrint}
              disabled={
                filteredStudents.length === 0 ||
                isPrinting ||
                isLoadingPins ||
                printPinData?.classId !== classId
              }
            >
              {t("manager:schueler.printCredentials")}
            </Button>
          )}
        </div>
      </DialogPanel>

      {/* Hidden print container — portaled to <body> so the console-shell's
          @media-print display:none cannot swallow it (structural, not CSS).
          Only while needed: a second closed dialog would print its sheets too. */}
      {(open || isPrinting) && createPortal(
        <div className="print-only credential-print" style={{ display: "none" }}>
          {sheet.format === "sheets" ? (
            <PrintSheets students={sheet.students} pins={sheet.pins} className={sheet.className} loginUrl={window.location.origin} />
          ) : (
            <PrintSummary
              students={sheet.students}
              pins={sheet.pins}
              className={sheet.className}
            />
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

export default PrintCredentialsDialog
