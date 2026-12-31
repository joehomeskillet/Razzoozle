import { TimeBar } from "@razzoozle/web/features/game/components/display/TimeBar"
import type { CSSProperties, ReactNode } from "react"

export interface CountdownDisplayProps {
  /** Seconds remaining. Non-finite / negative values clamp to 0 — 0 always renders as "0", never NaN/undefined. */
  seconds: number
  total?: number
  endsAt?: number
  label?: ReactNode
  /**
   * Structural content guard (WP-KIT-05): question/answer/player payloads
   * are `never` here, so TypeScript rejects them at compile time. Declared
   * inline per HUD primitive (no shared types file) to keep the module
   * count at exactly 7.
   */
  readonly question?: never
  readonly questions?: never
  readonly answer?: never
  readonly answers?: never
  readonly player?: never
  readonly players?: never
  readonly playerData?: never
}

export const CountdownDisplay = ({ seconds, total, endsAt, label }: CountdownDisplayProps) => {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return (
    <div data-testid="hud-countdown-display" className="w-full min-w-0 rounded-sm bg-surface px-4 py-1.5 text-field-ink **:rounded-none"
      style={{
        "--game-fg": "var(--color-field-ink)",
        // Flatter than on the question stage: the game world is the picture here.
        "--text-stage-time": "max(1.625rem, min(4.5vh, 2.6vw))",
        "--spacing-stage-time-track": "max(0.5rem, min(1.4vh, 0.8vw))",
      } as CSSProperties}>
      <TimeBar seconds={safeSeconds} total={total ?? Math.max(1, safeSeconds)} endsAt={endsAt} label={label}
        placement="stage" />
    </div>
  )
}
