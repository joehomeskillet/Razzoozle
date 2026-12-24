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

export const rowShellBase = "rounded-[var(--radius-theme)] outline-2 -outline-offset-2 transition-colors"
export const rowRestState = "bg-[var(--surface)] outline-[var(--line)]"
export const rowShellDensity: Record<ListRowDensity, string> = { default: "p-4", compact: "px-4 py-2" }
export const rowHoverState = "hover:bg-accent-tint hover:outline-[var(--color-primary)]"
export const rowSelectedState = "bg-accent-tint outline-[var(--color-primary)]"
export const rowDisabledState = "opacity-60"
export const rowFocusState = "focus-visible:outline-[var(--color-primary)] focus-visible:outline-offset-2"
export const rowBodyFocusState = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]"
// Below sm two similar names must stay distinguishable (design.md D13): wrap to two lines, truncate from sm.
export const rowTitleClass = "min-w-0 max-sm:line-clamp-2 max-sm:break-words sm:truncate text-sm leading-5 font-semibold text-[var(--ink)]"
// Below sm every row reserves both title lines, so its height does not depend on the title length.
export const rowTitleSlotClass = "flex min-w-0 flex-col justify-center max-sm:min-h-10"
export const rowMetaClass = "text-xs leading-4 font-normal text-[var(--ink-subtle)]"
export const rowLeadingClass = "flex shrink-0 items-center text-[var(--ink-muted)]"
export const rowActionGroupClass = "flex shrink-0 items-center gap-1 max-sm:ml-auto"
export const rowActionBase = "shrink-0 text-[var(--ink-faint)]"
export const rowActionHover = "hover:bg-accent-tint hover:text-accent-contrast"
export const rowActionDestructiveHover = "hover:bg-[var(--state-wrong-soft)] hover:text-[var(--state-wrong)]"
