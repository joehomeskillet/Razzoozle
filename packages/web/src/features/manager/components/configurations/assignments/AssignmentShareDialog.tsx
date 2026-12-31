import type { AssignmentSummary } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import QRCode from "@razzoozle/web/components/QRCode"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { formatDeadline } from "@razzoozle/web/features/manager/utils/deadline"
import clsx from "clsx"
import { useEffect, useId, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface AssignmentShareDialogProps {
  assignment: AssignmentSummary
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function AssignmentShareDialog({ assignment, open, onOpenChange }: AssignmentShareDialogProps) {
  const { t, i18n } = useTranslation()
  const titleId = useId()
  const contentId = `${titleId}-share`
  const printDialog = `body[data-print-assignment] > [id="${contentId}"]`
  const path = `/quizz/${encodeURIComponent(assignment.quizzId)}/assignment/${encodeURIComponent(assignment.id)}`
  const link = typeof window === "undefined" ? path : `${window.location.origin}${path}`
  const heading = t("manager:assignments.quizAndClass", { quiz: assignment.quizSubject, className: assignment.className })
  const due = assignment.deadline === null
    ? t("manager:assignments.noDeadline")
    : t("manager:assignments.dueBy", { date: formatDeadline(assignment.deadline, i18n.resolvedLanguage ?? i18n.language) })

  // null until the code has been drawn or has failed to load.
  const [drawn, setDrawn] = useState<boolean | null>(null)

  useEffect(() => {
    if (!open) return
    document.body.setAttribute("data-print-assignment", "")
    return () => {
      document.body.removeAttribute("data-print-assignment")
      setDrawn(null)
    }
  }, [open])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success(t("manager:assignments.linkCopied"))
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  return (
    <DialogPanel
      open={open}
      onOpenChange={onOpenChange}
      titleId={titleId}
      contentId={contentId}
      title={t("manager:assignments.shareTitle")}
      footer={
        <>
          <Button type="button" variant="secondary" className="aria-disabled:opacity-60" aria-disabled={drawn === null} onClick={() => { if (drawn !== null) window.print() }}>{t("manager:assignments.print")}</Button>
          <Button type="button" variant="secondary" onClick={() => void copy()}>{t("manager:assignments.copyLink")}</Button>
          <Button type="button" onClick={() => onOpenChange(false)}>{t("manager:assignments.done")}</Button>
        </>
      }
    >
      <style>{`@media print {
        body[data-print-assignment] > :not([id="${contentId}"]),
        ${printDialog} > :not([data-assignment-handout]) { display: none !important; }
        ${printDialog} {
          display: block !important; position: static; translate: none; transform: none;
          width: auto; max-width: none; max-height: none; overflow: visible;
          animation: none; border: 0; box-shadow: none;
        }
      }`}</style>
      <div className="mt-4 print:text-center" data-assignment-handout data-testid="assignment-print">
        <p className="font-semibold text-ink">{heading}</p>
        <p className="text-sm text-ink-muted">{due}</p>
        <div role="img" aria-label={t("manager:assignments.qrCode")} className={clsx("my-4 flex justify-center", !drawn && "print:hidden")}>
          <QRCode value={link} size={176} onDraw={setDrawn} />
        </div>
        <p className="select-text wrap-anywhere text-sm text-ink">{link}</p>
      </div>
      <p className="mt-4 text-sm text-ink-subtle">{t("manager:assignments.shareHint")}</p>
    </DialogPanel>
  )
}
