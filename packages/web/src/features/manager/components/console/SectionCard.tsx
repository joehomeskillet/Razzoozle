import clsx from "clsx"
import type { ReactNode } from "react"

export interface SectionCardProps {
  /** Leading glyph, rendered inside an accent-tinted chip. */
  icon: ReactNode
  /** Section title (already translated). */
  title: string
  /** Optional one-line description under the title. */
  description?: string
  /** Optional right-aligned header slot (buttons, toggles, …). */
  actions?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * A titled section card (spec §A1) — white panel, gray outline, header
 * (accent icon-chip + title + optional description + optional right-side
 * actions). Sunken `bg-surface-2` surfaces live inside via {@link SubGroup}.
 * Presentational; all strings/handlers are passed in.
 */
const SectionCard = ({
  icon,
  title,
  description,
  actions,
  children,
  className,
}: SectionCardProps) => (
  <section
    className={clsx(
      "space-y-4 rounded-theme bg-surface p-4 outline-1 -outline-offset-1 outline-line",
      className,
    )}
  >
    <div className="flex items-start gap-2.5">
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-tint text-accent-contrast"
        aria-hidden
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold wrap-anywhere hyphens-auto text-balance text-ink">{title}</h2>
        {description && <p className="mt-1 text-sm text-ink-subtle">{description}</p>}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
    {children}
  </section>
)

export default SectionCard
