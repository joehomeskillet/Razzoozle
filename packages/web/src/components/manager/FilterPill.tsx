import clsx from "clsx"
import type { ReactNode, Ref } from "react"
import { chipBase } from "./Badge"

interface FilterPillProps {
  ref?: Ref<HTMLButtonElement>
  active: boolean
  onClick: () => void
  children: ReactNode
  count?: number
  /** When set and active, replaces only the active color classes (bg/text). Border/base/focus always stay. */
  activeClassName?: string
}

const filterPillBase =
  "inline-flex min-h-11 min-w-11 items-center gap-2 rounded-sm border-2 px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"

const FilterPill = ({ active, onClick, children, count, activeClassName, ref }: FilterPillProps) => {
  const activeColors =
    activeClassName ?? "bg-accent-tint text-ink"

  const stateClasses = active
    ? clsx(activeColors, "border-ink")
    : "border-hairline bg-surface text-ink-medium hover:bg-surface-2"

  return (
    <button
      ref={ref}
      data-testid="filter-pill"
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(filterPillBase, stateClasses)}
    >
      {children}
      {count !== undefined && (
        <span
          className={clsx(
            chipBase,
            "justify-center bg-surface-3 text-ink tabular-nums",
          )}
        >
          {count}
        </span>
      )}
    </button>
  )
}

export default FilterPill
