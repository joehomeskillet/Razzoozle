import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import Button from "@razzoozle/web/components/Button"

export interface EmptyStateProps {
  /** No longer drawn, like `hint`. The types stay until their callers are cleaned up. */
  icon?: LucideIcon
  /** The one sentence (already translated). */
  headline: string
  hint?: string
  /** The one button that leads on. Never filled: the footer holds the page's primary action. */
  action?: {
    label: string
    onClick: () => void
  }
  className?: string
}

/**
 * The single empty-list placeholder (spec §4.6): one sentence and at most one
 * button. Centered, generous padding. Presentational; all strings/handlers are
 * passed in.
 */
const EmptyState = ({ headline, action, className }: EmptyStateProps) => (
  <div
    className={clsx(
      "flex flex-col items-center justify-center gap-3 px-6 py-10 text-center",
      className,
    )}
  >
    <p className="text-base font-semibold wrap-anywhere hyphens-auto text-balance text-ink">{headline}</p>
    {action && (
      <Button
        variant="secondary"
        size="md"
        onClick={action.onClick}
        className="mt-1"
      >
        {action.label}
      </Button>
    )}
  </div>
)

export default EmptyState
