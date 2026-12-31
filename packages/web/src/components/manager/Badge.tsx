import clsx from "clsx"
import type { ReactNode } from "react"

interface BadgeProps {
  children: ReactNode
  tone?: BadgeTone
  className?: string
}

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "danger"

// Structural shell shared by Badge, StatusBadge, filter counts and LabelChip.
// Callers layer color/tone on top via `className` — never redefine padding,
// radius, or type scale locally (that duplication is what caused the drift
// this primitive fixes).
export const chipBase =
  "inline-flex min-h-6 items-center rounded-sm px-2 text-xs font-semibold"

// Tone-Klassen für Badge-Komponente (SDD manager-row-system §7, R8)
const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-3 text-ink-muted in-[.bg-accent-tint]:bg-surface",
  primary: "bg-accent-tint text-accent-contrast",
  success: "bg-status-online-bg text-status-online-text",
  warning: "bg-status-pending-bg text-status-pending-text",
  danger: "bg-status-offline-bg text-status-offline-text",
}

// Uniform "assign" trigger optics — one dedicated 24px mark for opening the
// label/class assignment control everywhere it appears.
// The row gap reserves the expanded hit area only when chips wrap.
export const assignTriggerClass =
  `${chipBase} relative min-w-11 gap-1 border-2 border-hairline py-0.5 text-ink-medium disabled:cursor-not-allowed disabled:opacity-60 hover:bg-accent-tint hover:text-accent-contrast before:absolute before:-inset-x-0.5 before:-inset-y-3 before:content-['']`

const Badge = ({ children, tone, className }: BadgeProps) => {
  return (
    <span data-testid="badge" className={clsx(chipBase, tone ? TONES[tone] : (className ? undefined : TONES.neutral), className)}>
      {children}
    </span>
  )
}

export default Badge
