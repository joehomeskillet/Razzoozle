import clsx from "clsx"
import type { ReactNode } from "react"

interface BadgeProps {
  children: ReactNode
  tone?: BadgeTone
  className?: string
}

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "danger"

// Structural shell shared by every chip-style pill (Badge itself + LabelChip).
// Callers layer color/tone on top via `className` — never redefine padding,
// radius, or type scale locally (that duplication is what caused the drift
// this primitive fixes).
export const chipBase =
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"

// Tone-Klassen für Badge-Komponente (SDD manager-row-system §7, R8)
const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-4 text-ink-muted",
  primary: "bg-accent-tint text-accent-contrast",
  success: "bg-status-online-bg text-status-online-text",
  warning: "bg-status-pending-bg text-status-pending-text",
  danger: "bg-status-offline-bg text-status-offline-text",
}

// Uniform "assign" trigger optics — one dedicated pill style for opening the
// label/class assignment control everywhere it appears. Kompakte Pill ~24px,
// Reserve the expanded hit area vertically so it cannot overlap adjacent chips.
export const assignTriggerClass =
  "relative my-3 inline-flex min-w-11 items-center gap-1 rounded-full border border-hairline px-2 py-0.5 text-xs font-medium text-ink-medium hover:bg-accent-tint hover:text-accent-contrast before:absolute before:-inset-x-px before:-inset-y-3 before:content-['']"

const Badge = ({ children, tone, className }: BadgeProps) => {
  return (
    <span className={clsx(chipBase, tone ? TONES[tone] : (className ? undefined : TONES.neutral), className)}>
      {children}
    </span>
  )
}

export default Badge
