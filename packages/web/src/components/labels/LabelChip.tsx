import clsx from "clsx"
import { X } from "lucide-react"
import type { MouseEventHandler } from "react"
import { useTranslation } from "react-i18next"
import { chipBase } from "../manager/Badge"
import { getLabelColor } from "./labelPalette"

export interface Label {
  id: number
  name: string
  color: string
}

interface LabelChipProps {
  label: Label
  onRemove?: MouseEventHandler<HTMLButtonElement>
  /** Shows the button as unavailable but keeps its focus. onRemove has to ignore the press. */
  busy?: boolean
}

export default function LabelChip({ label, onRemove, busy }: LabelChipProps) {
  const { t } = useTranslation()
  const colors = getLabelColor(label.color)

  return (
    <span
      className={clsx(
        chipBase,
        "gap-1.5 border-2 border-hairline text-ink",
        colors.bg,
      )}
    >
      {label.name}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-disabled={busy || undefined}
          aria-label={t("common:removeLabelNamed", { name: label.name })}
          className="relative ml-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-current before:absolute before:-inset-3 before:content-[''] hover:opacity-75 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
        >
          <X className="size-mark" aria-hidden />
        </button>
      )}
    </span>
  )
}
