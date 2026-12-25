import clsx from "clsx"
import type { ReactNode, Ref } from "react"

interface FilterPillProps {
  ref?: Ref<HTMLButtonElement>
  active: boolean
  onClick: () => void
  children: ReactNode
  count?: number
  /** When set and active, replaces only the active color classes (bg/text). Outline/base/focus always stay. */
  activeClassName?: string
}

const filterPillBase =
  "inline-flex min-h-9 max-sm:min-h-11 max-sm:min-w-11 items-center gap-2 rounded-full px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]" // token-ok: toolbar-density-36

const FilterPill = ({ active, onClick, children, count, activeClassName, ref }: FilterPillProps) => {
  const activeColors =
    activeClassName ?? "bg-accent-tint text-accent-contrast"

  const stateClasses = active
    ? clsx(activeColors, "outline-2 -outline-offset-2 outline-[var(--color-primary)]")
    : "bg-[var(--surface-3)] text-[var(--ink-medium)] hover:bg-[var(--surface-4)]"

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(filterPillBase, stateClasses)}
    >
      {children}
      {count !== undefined && (
        <span
          className={clsx(
            "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums",
            active ? "bg-surface supports-[color:color-mix(in_oklab,black,white)]:bg-ink/10 text-ink" : "bg-[var(--surface-4)] text-[var(--ink-medium)]",
          )}
        >
          {count}
        </span>
      )}
    </button>
  )
}

export default FilterPill
