import type { ReactNode } from "react"

interface FilterGroupProps {
  /** Visible group label (left on sm+, top on mobile). */
  label: string
  children: ReactNode
  /** Optional a11y name; defaults to `label`. */
  ariaLabel?: string
}

/**
 * Labeled filter-pill group: role=group + visible text-xs label.
 * Responsive: column on mobile, row on sm+.
 */
const FilterGroup = ({ label, children, ariaLabel }: FilterGroupProps) => (
  <div
    role="group"
    aria-label={ariaLabel ?? label}
    className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3"
  >
    {/* whitespace-nowrap (not w-min): w-min forced multi-word labels like
        "Nach Status filtern" to wrap one word per line next to the pills. */}
    <span className="shrink-0 text-xs font-medium whitespace-nowrap text-[var(--ink-subtle)]">
      {label}
    </span>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
)

export default FilterGroup
