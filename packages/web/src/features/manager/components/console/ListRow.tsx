import Button from "@razzoozle/web/components/Button"
import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import SelectableRow, { type SelectableRowProps } from "./SelectableRow"
import {
  rowActionBase,
  rowActionGroupClass,
  rowBodyFocusState,
  rowDestructiveAction,
  rowDisabledState,
  rowHoverState,
  rowMetaClass,
  rowRestState,
  rowSelectedState,
  rowShellBase,
  rowShellPadding,
  rowTextClass,
  rowTitleClass,
} from "./rowStyles"

export interface ListRowAction {
  /** Stable key for React. */
  key: string
  icon: LucideIcon
  /** Required — icon-only buttons must be labelled (spec §6). */
  label: string
  /** `currentTarget` is the button to return the focus to: the clicked one, or the menu's own. */
  onClick: (event?: { currentTarget: EventTarget | null }) => void
  disabled?: boolean
  /** Optional tooltip; defaults to `label`. Use for disabled-reason hints. */
  title?: string
  /** Delete and the like: a grey icon that turns red on hover and keyboard focus. */
  destructive?: boolean
  /** Shows the label beside the icon, with a border instead of a fill. */
  showLabel?: boolean
  testId?: string
  className?: string
  "aria-expanded"?: boolean
}

export interface ListRowProps {
  /** Primary line. */
  title: ReactNode
  /** Optional secondary meta line. */
  meta?: ReactNode
  /** Decorative icon beside both text lines. */
  bodyIcon?: ReactNode
  /** Align the body with the section edge. */
  flush?: boolean
  /**
   * Optional selection control (e.g. a checkbox), rendered as the very first
   * item of the row. Pixel-neutral when unset.
   */
  selection?: ReactNode
  /** Roving workspace choice. Its actions remain siblings of the button. */
  choice?: Omit<SelectableRowProps, "title" | "meta" | "selected">
  /** No longer drawn. Still passed by StudentList, ConfigResults and ConfigCatalog. */
  leading?: ReactNode
  /** Trailing icon-button cluster (each gets aria-label + focus ring). */
  actions?: ListRowAction[]
  /** Optional trailing overflow-menu trigger, rendered as the last item of the action cluster (spec D27). */
  overflow?: ReactNode
  /** Makes the whole row activatable (e.g. open). When set, the row body is a button. */
  onClick?: () => void
  /** Used as the row body's accessible name when `onClick` is set. */
  bodyLabel?: string
  /** Id of the row body button, so a list can move the focus to it. */
  bodyId?: string
  /** Id of the text that describes the row body, for example its status line. */
  bodyDescribedBy?: string
  /** Optional full-width second line inside the row (labels/assign row, spec D22c). */
  footer?: ReactNode
  details?: ReactNode
  hoverable?: boolean
  selected?: boolean
  expanded?: boolean
  disabled?: boolean
  className?: string
}

/**
 * A uniform content row (spec §4.4) for the Quizze / Ergebnisse lists — ONE
 * height/padding for every tab (kills the per-tab drift). Title + meta on the
 * left, an icon-action cluster on the right. Every icon button carries an
 * `aria-label` and a focus ring; touch targets are 44px (`size-11`).
 *
 * Presentational; all handlers + strings are passed in.
 */
const ListRow = ({
  title,
  meta,
  bodyIcon,
  flush,
  selection,
  choice,
  actions,
  onClick,
  bodyLabel,
  bodyId,
  bodyDescribedBy,
  footer,
  details,
  overflow,
  hoverable = true,
  selected,
  expanded,
  disabled,
  className,
}: ListRowProps) => {
  const textHeight = meta ? "max-sm:min-h-14" : "max-sm:min-h-10"
  const body = (
    <span className={clsx(rowTextClass, !bodyIcon && textHeight)}>
      <span className={rowTitleClass}>{title}</span>
      {meta &&
        (typeof meta === "string" ? (
          <span className={clsx("truncate", rowMetaClass)}>{meta}</span>
        ) : (
          <span className={rowMetaClass}>{meta}</span>
        ))}
    </span>
  )
  const content = bodyIcon ? (
    <span className={clsx(rowTextClass, textHeight)}>
      <span className="flex items-start gap-3">
        <span aria-hidden="true" className="shrink-0">{bodyIcon}</span>
        {body}
      </span>
    </span>
  ) : body

  return (
    <div
      className={clsx(
        "flex flex-col",
        rowShellBase,
        flush ? "min-h-14 py-1.5" : rowShellPadding,
        disabled
          ? clsx(rowRestState, rowDisabledState)
          : selected
            ? rowSelectedState
            : rowRestState,
        className,
      )}
      data-state={expanded === undefined ? undefined : expanded ? "expanded" : "collapsed"}
    >
      {/* Below sm the body keeps a readable minimum width; if the actions do not
          fit beside it, they move to their own line (design.md D13). The gap must
          exceed the 6px the clickable body's -my-1.5 reaches below its line. */}
      <div className="flex min-h-11 items-center gap-3 max-sm:flex-wrap max-sm:gap-y-3">
        {selection}
        {choice ? (
          <SelectableRow title={title} meta={meta} selected={selected} {...choice} />
        ) : onClick ? (
          <button
            id={bodyId}
            type="button"
            onClick={onClick}
            aria-label={bodyLabel}
            aria-describedby={bodyDescribedBy}
            disabled={disabled}
            className={clsx(
              // Fills the height of the row. 1rem wider than the plain body: -mx-2/px-2 take it back.
              "-my-1.5 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-lg py-1.5 text-left transition-colors max-sm:min-w-40",
              !flush && "-mx-2 px-2",
              hoverable && !selected && rowHoverState,
              rowBodyFocusState,
            )}
          >
            {content}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:min-w-36">{content}</div>
        )}

        {((actions && actions.length > 0) || overflow) && (
          <div className={rowActionGroupClass}>
            {actions?.map(
              ({
                key,
                icon: Icon,
                label,
                onClick: act,
                disabled: actionDisabled,
                title,
                destructive,
                showLabel,
                testId,
                className: actionClassName,
                "aria-expanded": ariaExpanded,
              }) => (
                <Button
                  key={key}
                  variant={showLabel ? "secondary" : "ghost"}
                  size={showLabel ? "sm" : "icon"}
                  type="button"
                  onClick={act}
                  tabIndex={choice ? -1 : undefined}
                  disabled={actionDisabled}
                  aria-label={title ?? label}
                  aria-expanded={ariaExpanded}
                  title={title ?? label}
                  data-testid={testId}
                  className={clsx(
                    rowActionBase,
                    destructive && rowDestructiveAction,
                    actionClassName,
                  )}
                >
                  <Icon aria-hidden />
                  {showLabel && <span>{label}</span>}
                </Button>
              ),
            )}
            {overflow}
          </div>
        )}
      </div>

      {footer && <div className="mt-3 w-full">{footer}</div>}
      {details && <div className="mt-3 w-full">{details}</div>}
    </div>
  )
}

export default ListRow
