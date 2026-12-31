// Shared Radix Select content and items for label and class assignment.
// Items keep a visible focus ring and a 44px touch target.
// Select.Content portals out of .console-shell, so it re-pins the console tokens.
export const popoverContentClass =
  "console-shell rounded-theme border-2 border-hairline bg-surface"

export const popoverItemClass =
  "flex min-h-11 cursor-pointer items-center rounded-lg px-3 py-1.5 text-sm text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary hover:bg-surface-3 focus:bg-surface-3"
