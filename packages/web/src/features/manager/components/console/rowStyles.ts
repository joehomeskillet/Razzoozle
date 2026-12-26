/**
 * Row Shell & State Classes — Unified Row System
 *
 * Centralized Tailwind class constants for all Manager console rows (ListRow, SelectableRow, SubmissionCard).
 * rowShellBase carries only Chrome (radius, outline, transition), not layout axis.
 * Each component applies its own flex direction & alignment:
 *   - ListRow: flex flex-col
 *   - SelectableRow: flex min-h-11 w-full items-center gap-3 text-left
 *
 * **State-Farben EXKLUSIV branchen:** Tailwind v4 ordert base-Utilities im Build unabhängig von clsx-Reihenfolge.
 * Daher nie additiv stacken: `selected ? rowSelectedState : rowRestState` (nicht beide gleichzeitig).
 * ADR: rowstyles-zustandsfarben-exklusiv-statt-additiv
 *
 * Ref: SDD docs/specs/manager-row-system.md §3.1 (R13)
 */

export type ListRowDensity = "compact" | "default"

// Keep 2px for the focus outline without insetting the rows from the search field.
export const rowListClass = "-mx-0.5 space-y-3 p-0.5"
export const rowShellBase = "rounded-theme transition-colors"
export const rowRestState = "bg-surface outline-1 -outline-offset-1 outline-line"
export const rowShellDensity: Record<ListRowDensity, string> = { default: "p-4", compact: "px-4 py-2" }
export const rowHoverState = "enabled:not-aria-disabled:hover:bg-surface-2"
export const rowSelectedState = "bg-accent-tint outline-2 -outline-offset-2 outline-brand-primary"
export const rowDisabledState = "opacity-60"
export const rowFocusState = "focus-visible:outline-2 focus-visible:outline-brand-primary focus-visible:outline-offset-2"
export const rowBodyFocusState = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary"
// Below sm two similar names must stay distinguishable (design.md D13): wrap to two lines, truncate from sm.
export const rowTitleClass = "min-w-0 max-sm:line-clamp-2 max-sm:break-words sm:truncate text-sm font-semibold text-ink"
// Title and meta stay together. Below sm the block reserves two title lines (min-h-10, with a meta
// line min-h-14), so the row height does not depend on the title length.
export const rowTextClass = "flex min-w-0 flex-1 flex-col justify-center"
export const rowMetaClass = "text-xs font-normal text-ink-subtle"
export const rowLeadingClass = "flex shrink-0 items-center text-ink-muted"
export const rowActionGroupClass = "flex shrink-0 items-center gap-2 max-sm:ml-auto"
export const rowActionBase = "shrink-0 text-ink-muted"
