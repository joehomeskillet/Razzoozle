/**
 * Row Shell & State Classes — Unified Row System
 *
 * Centralized Tailwind class constants for all Manager console rows (ListRow, SelectableRow, SubmissionCard).
 * A list is one surface: rowListClass draws the lines, the rows have no card of their own.
 * Each component applies its own flex direction & alignment:
 *   - ListRow: flex flex-col
 *   - SelectableRow: flex w-full items-center gap-3 text-left
 *
 * **State-Farben EXKLUSIV branchen:** Tailwind v4 ordert base-Utilities im Build unabhängig von clsx-Reihenfolge.
 * Daher nie additiv stacken: `selected ? rowSelectedState : rowRestState` (nicht beide gleichzeitig).
 * ADR: rowstyles-zustandsfarben-exklusiv-statt-additiv
 *
 * Ref: SDD docs/specs/manager-row-system.md §3.1 (R13)
 */

// Use the row borders alone when a section heading or the previous list already draws a line.
export const rowDividersClass = "*:border-b *:border-line"
// Lines above, between and below the rows. The last line belongs to the last row, because
// the list itself may be taller. Margin and line put the first row 2px below the SelectionBar.
export const rowListClass = `mt-px border-t border-line ${rowDividersClass}`
export const rowShellBase = "transition-colors"
export const rowShellPadding = "min-h-14 px-4 py-1.5"
export const rowRestState = "bg-surface"
export const rowHoverState = "enabled:not-aria-disabled:hover:bg-surface-2"
// The 4px ink bar lies on the row's padding, so the content stays in place.
export const rowSelectedState = "relative bg-accent-tint before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-ink"
export const rowDisabledState = "opacity-60"
export const rowFocusState = "focus-visible:outline-2 focus-visible:outline-brand-primary focus-visible:outline-offset-2"
export const rowBodyFocusState = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary"
// Below sm two similar names must stay distinguishable (design.md D13): wrap to two lines, truncate from sm.
export const rowTitleClass = "min-w-0 max-sm:line-clamp-2 max-sm:break-words sm:truncate text-sm font-semibold text-ink"
// Title and meta stay together. Below sm the block reserves two title lines (min-h-10, with a meta
// line min-h-14), so the row height does not depend on the title length.
export const rowTextClass = "flex min-w-0 flex-1 flex-col justify-center"
export const rowMetaClass = "text-xs font-normal text-ink-subtle"
export const rowActionGroupClass = "flex shrink-0 items-center gap-2 max-sm:ml-auto"
export const rowActionBase = "shrink-0 text-ink-muted"
// A quiet icon like its neighbours. Red only under the pointer or the keyboard focus.
export const rowDestructiveAction =
  "hover:bg-status-offline-bg hover:text-status-offline-text focus-visible:bg-status-offline-bg focus-visible:text-status-offline-text active:bg-danger-pressed"
