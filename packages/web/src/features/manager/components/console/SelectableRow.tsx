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
  "data-testid"?: string
  /** Primary line. */
  title: ReactNode
  /** Optional secondary meta line (e.g. "15 Fragen"). */
  meta?: ReactNode
  /** Selected state. */
  selected?: boolean
  /** An avatar instead of a picture. The mark stays beside the name, also on a phone. */
  person?: boolean
  /** The ListRow shell supplies padding and selection colour in a workspace. */
  workspace?: { cover?: ReactNode; mark?: ReactNode; multiple?: boolean; wrapTitle?: boolean; unselectedMark?: ReactNode }
}

/**
 * A single-choice list row (spec §4.3) — e.g. picking which quiz to start.
 * `role="radio"`; the caller wraps the set in a `role="radiogroup"`.
 *
 * Selected = tinted bg + ink bar + check. Unselected keeps the same space.
 * Min-height 56px, focus ring inside the row because the rows touch.
 * Presentational; selection state is owned by the caller.
 *
 * Shell/state classes from rowStyles (spec §3.1 S4): exclusive state branching
 * so selected replaces rest/hover rather than stacking additively.
 */
const SelectableRow = ({
  title,
  meta,
  selected = false,
  person,
  workspace,
  className,
  ...buttonProps
}: SelectableRowProps) => {
  if (workspace) {
    return (
      <button
        type="button"
        role={workspace.multiple ? "checkbox" : undefined}
        aria-checked={workspace.multiple ? selected : undefined}
        aria-pressed={workspace.multiple ? undefined : selected}
        className={clsx(
          "-my-1.5 flex min-w-0 flex-1 items-center gap-2 self-stretch py-2 text-left sm:gap-3",
          rowShellBase, !selected && rowHoverState, rowBodyFocusState, className,
        )}
        {...buttonProps}
      >
        {workspace.cover && <span className={clsx("shrink-0", person ? "w-10" : "w-14 sm:w-24")}>{workspace.cover}</span>}
        <span className={clsx("flex min-w-0 flex-1", person ? "items-center gap-3" : "flex-col gap-1 sm:flex-row sm:items-center sm:gap-3")}>
          <span className={clsx(rowTextClass, "gap-1 wrap-anywhere")}>
            <span className={clsx("line-clamp-2 text-base font-semibold text-ink", workspace.wrapTitle && "max-sm:line-clamp-none")}>{title}</span>
            {meta && <span className="text-sm text-ink-subtle">{meta}</span>}
          </span>
          {workspace.mark && <span className="min-w-0">{workspace.mark}</span>}
        </span>
        <span aria-hidden className={clsx("flex size-5 shrink-0 items-center justify-center text-ink", workspace.multiple && "rounded-sm border-2 border-ink")}>
          {selected ? <Check className="size-4" strokeWidth={4} /> : workspace.unselectedMark}
        </span>
      </button>
    )
  }
  return (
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

    {/* Decorative radio indicator — state is on aria-checked. */}
    <span aria-hidden className="flex size-6 shrink-0 items-center justify-center text-ink">
      {selected && <Check className="size-mark" />}
    </span>
  </button>
  )
}

export default SelectableRow
