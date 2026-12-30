import clsx from "clsx"
import type { ReactNode } from "react"

export interface SectionCardProps {
  /** Retained for existing callers. */
  icon?: ReactNode
  /** Section title (already translated). */
  title: string
  /** Optional one-line description under the title. */
  description?: string
  /** Optional right-aligned header slot (buttons, toggles, …). */
  actions?: ReactNode
  children: ReactNode
  className?: string
}

/** A titled settings section with optional description and header actions. */
const SectionCard = ({
  title,
  description,
  actions,
  children,
  className,
}: SectionCardProps) => (
  <section className={clsx("space-y-4", className)}>
    <div className="flex items-start gap-2 border-b border-line pb-2">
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
