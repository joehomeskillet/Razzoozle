import { dialogActions } from "../../console/formStyles"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { splitGraphemes } from "@razzoozle/web/utils/splitGraphemes"
import { RefreshCw } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { PinView } from "./useSchuelerManager"

interface PinDialogProps {
  data: PinView | null
  onClose: () => void
  regenOpen: boolean
  onRegenOpenChange: (studentId: number | null) => void
  onConfirmRegen: () => void
}

// PinDialog — read-only display of a student's 4-emoji login code (the pin
// string is the 4 emoji joined; server labels are used as a fallback). Shown
// right after creating a student and whenever a teacher clicks "PIN" on an
// existing row. Never rendered inside a list row — only here, on demand.
const PinDialog = ({ data, onClose, regenOpen, onRegenOpenChange, onConfirmRegen }: PinDialogProps) => {
  const { t } = useTranslation()

  if (!data) {
    return null
  }

  // Prefer the server-provided grapheme-safe `symbols` array (index-aligned
  // with `labels`); fall back to splitting `pin` client-side when the server
  // doesn't send it yet.
  const emojis = data.symbols ?? splitGraphemes(data.pin)

  return (
    <DialogPanel
      open={!!data}
      onOpenChange={onClose}
      titleId="pin-dialog-title"
      title={t("manager:schueler.pinTitle")}
      subtitle={data.studentName}
    >
      <p className="mt-2 text-sm text-ink-subtle">
        {t("manager:schueler.pinHint")}
      </p>

      <div className="mt-6 grid grid-cols-4 gap-3">
        {emojis.map((emoji, i) => {
          const label = t(`join:emojiPin.names.${emoji}`, { defaultValue: data.labels[i] || emoji })
          return (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <div
                role="img"
                aria-label={label}
                className="flex size-16 items-center justify-center rounded-theme border-2 border-hairline bg-surface text-5xl text-ink"
              >
                {emoji}
              </div>
              <span className="text-center text-xs font-medium text-ink-subtle">
                {label}
              </span>
            </div>
          )
        })}
      </div>

      <div className={dialogActions}>
        <AlertDialog
          open={regenOpen}
          onOpenChange={(open) => onRegenOpenChange(open ? data.studentId : null)}
          title={t("manager:schueler.regenPin")}
          description={t("manager:schueler.regenConfirm")}
          confirmLabel={t("manager:schueler.regenPin")}
          onConfirm={onConfirmRegen}
          trigger={
            <Button variant="secondary">
              <RefreshCw />
              {t("manager:schueler.regenPin")}
            </Button>
          }
        />
        <Button variant="primary" onClick={onClose}>
          {t("common:close")}
        </Button>
      </div>
    </DialogPanel>
  )
}

export default PinDialog
