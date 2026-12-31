import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import Button from "@razzoozle/web/components/Button"
import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { duoRatio } from "@razzoozle/web/features/characters/art/duo"

export interface EmptyStateProps {
  /** No longer drawn, like `hint`. The types stay until their callers are cleaned up. */
  icon?: LucideIcon
  /** The one sentence (already translated). */
  headline: string
  /** Optional decorative Raz and Zoo illustration. */
  figure?: string
  hint?: string
  /** The one button that leads on. Filled only where the page has no other main action. */
  action?: {
    label: string
    onClick: () => void
    primary?: boolean
  }
  className?: string
}

/**
 * The single empty-list placeholder (spec §4.6): one sentence and at most one
 * button. Centered, generous padding. Presentational; all strings/handlers are
 * passed in.
 */
const EmptyState = ({ headline, figure, action, className }: EmptyStateProps) => (
  <div
    className={clsx(
      "flex flex-col items-center justify-center gap-3 px-6 py-10 text-center",
      className,
    )}
  >
    {figure && <CharacterArt src={figure} ratio={duoRatio} className="w-40 max-w-full object-contain" />}
    <p className="text-base font-semibold wrap-anywhere hyphens-auto text-balance text-ink">{headline}</p>
    {action && (
      <Button
        variant={action.primary ? "primary" : "secondary"}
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
