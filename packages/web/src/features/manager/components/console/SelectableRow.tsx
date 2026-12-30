import clsx from "clsx"
import { Check } from "lucide-react"
import type { ButtonHTMLAttributes, ReactNode } from "react"
import {
  rowShellBase,
  rowRestState,
  rowShellPadding,
  rowHoverState,
  rowSelectedState,
  rowBodyFocusState,
  rowTextClass,
  rowTitleClass,
  rowMetaClass,
} from "./rowStyles"

export interface SelectableRowProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "title" | "children"
  > {
  /** Primary line. */
  title: ReactNode
  /** Optional secondary meta line (e.g. "15 Fragen"). */
  meta?: ReactNode
  /** Selected state. */
  selected?: boolean
}

/**
 * A single-choice list row (spec §4.3) — e.g. picking which quiz to start.
 * `role="radio"`; the caller wraps the set in a `role="radiogroup"`.
 *
 * Selected = tinted bg + ink bar + filled check indicator. Unselected = hollow
 * ring. Min-height 56px, focus ring inside the row because the rows touch.
 * Presentational; selection state is owned by the caller.
 *
 * Shell/state classes from rowStyles (spec §3.1 S4): exclusive state branching
 * so selected replaces rest/hover rather than stacking additively.
 */
const SelectableRow = ({
  title,
  meta,
  selected = false,
  className,
  ...buttonProps
}: SelectableRowProps) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    className={clsx(
      "flex w-full items-center gap-3 text-left",
      rowShellBase,
      rowShellPadding,
      selected ? rowSelectedState : clsx(rowRestState, rowHoverState),
      rowBodyFocusState,
      className,
    )}
    {...buttonProps}
  >
    <span className={clsx(rowTextClass, meta ? "max-sm:min-h-14" : "max-sm:min-h-10")}>
      <span className={rowTitleClass}>{title}</span>
      {meta && <span className={clsx("truncate", rowMetaClass)}>{meta}</span>}
    </span>

    {/* Radio indicator: filled accent disc + check when selected, hollow ring
        otherwise. Decorative — state is on aria-checked. */}
    <span
      aria-hidden
      className={clsx(
        "flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
        selected
          ? "border-[var(--accent-contrast)] bg-[var(--accent-contrast)] text-white" // token-ok: white-on-accent-contrast, AA per tokens.css §design.md
          : "border-line bg-surface",
      )}
    >
      {selected && <Check className="size-4" strokeWidth={3} />}
    </span>
  </button>
)

export default SelectableRow
