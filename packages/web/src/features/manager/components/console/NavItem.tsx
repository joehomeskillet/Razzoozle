import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import type { ButtonHTMLAttributes } from "react"

export interface NavItemProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  /** Drawer icon, with the same stroke in every state. */
  icon: LucideIcon
  /** Visible label (already translated by the caller). */
  label: string
  /** Optional count badge (e.g. moderation-queue size). Hidden when 0/undefined. */
  count?: number
  /** Active = the currently shown tab/section. */
  active?: boolean
  /** Horizontal = desktop header. Vertical (default) = mobile drawer. */
  orientation?: "vertical" | "horizontal"
}

// Override the ghost button hover fill on the gear and profile too.
export const navItemState = (active: boolean) =>
  active
    ? "console-nav-current bg-surface-4 text-ink hover:bg-surface-4"
    : "text-ink-medium hover:bg-transparent not-disabled:not-aria-disabled:hover:text-ink"

/**
 * A single console-nav entry. Used by `ConsoleShell` inside a roving
 * `role="tablist"` — so it is a `role="tab"` and the parent owns arrow-key focus
 * management (this component only reflects state + fires onClick).
 *
 * Only the current destination gets a neutral surface. Hover darkens the ink.
 * Presentational only; all strings are passed in.
 */
const NavItem = ({
  icon: Icon,
  label,
  count,
  active = false,
  orientation = "vertical",
  className,
  ...buttonProps
}: NavItemProps) => {
  const hasBadge = typeof count === "number" && count > 0
  const isVertical = orientation === "vertical"

  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      // Roving tabindex: only the active item is in the tab order; the parent
      // tablist moves focus with arrow keys and passes its own tabIndex when no
      // item is active.
      tabIndex={active ? 0 : -1}
      className={clsx(
        "relative flex min-h-11 items-center gap-3 rounded-theme text-sm font-semibold transition-colors duration-150",
        "focus-visible:outline-brand-primary focus-visible:outline-2 focus-visible:-outline-offset-2",
        isVertical
          ? "w-full px-3 py-2.5 text-left"
          : "shrink-0 flex-col justify-center px-2.5 py-2 sm:flex-row",
        navItemState(active),
        className,
      )}
      {...buttonProps}
    >
      {/* Icons only on the vertical rail/drawer. The horizontal top strip is
          labels-only: seven icon+label tabs overflowed the 1280px header with
          German labels, and a text tab strip reads calmer in the header band.
          The Drawer keeps its icons for scanability. */}
      {isVertical && <Icon aria-hidden className="size-5 shrink-0" />}

      <span className={clsx("min-w-0 flex-1 truncate", !isVertical && "sm:flex-none")}>
        {label}
      </span>

      {/* aria-live so screen readers announce queue-count changes (spec §6).
          The region stays mounted permanently — when the count drops to 0 we
          hide the badge visually but keep the (now empty) live region so the
          transition to 0 is still announced; mounting/unmounting would not be. */}
      <span
        aria-live="polite"
        className={clsx(
          "inline-flex min-w-5 items-center justify-center rounded-full bg-surface-3 px-1.5 py-0.5 text-xs font-semibold text-ink-muted tabular-nums",
          !isVertical && hasBadge && "absolute -top-0.5 -right-0.5 sm:static",
          !hasBadge && "sr-only",
        )}
      >
        {hasBadge ? count : ""}
      </span>
    </button>
  )
}

export default NavItem
