import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"

export interface GameHudProps {
  timer?: ReactNode
  answered?: number
  total?: number
  // The answer is on its way, not confirmed yet.
  sending?: boolean
  submitted?: boolean
  // Optional data-testid for the submitted pill, so callers that had a
  // pre-existing e2e selector on their own pill can keep it working.
  submittedTestId?: string
}

export function GameHud({
  timer,
  answered,
  total,
  sending,
  submitted,
  submittedTestId,
}: GameHudProps): ReactNode {
  const { t } = useTranslation()
  const audience = useGameAudience()

  // Audience-aware layout: presenter/display uses horizontal large digits,
  // player uses compact row layout.
  const isCompact = audience === "player"
  const labelClass = isCompact ? "text-sm text-field-ink/70" : "text-field-ink"
  const labelStyle = isCompact ? undefined : { fontSize: "clamp(1rem, 2.2vh, 1.75rem)" }

  return (
    <div
      className={`mx-auto w-full max-w-7xl px-2 lg:max-w-[85vw] ${
        isCompact
          ? "flex flex-wrap items-center justify-between gap-[var(--game-space-4)] text-lg font-bold text-[color:var(--game-fg)] md:text-xl"
          : "flex items-center justify-between gap-[var(--game-space-6)] text-2xl font-bold text-[color:var(--game-fg)] md:text-3xl lg:text-[clamp(1.5rem,3vh,2.5rem)]"
      }`}
    >
      {/* Timer slot */}
      {timer && (
        <div className="flex flex-col items-center gap-[var(--game-space-2)]">
          <span className={labelClass} style={labelStyle}>
            {t("game:hud.time")}
          </span>
          <div>
            {timer}
          </div>
        </div>
      )}

      {/* Answered/Total counter — visually coupled */}
      {typeof answered === "number" && typeof total === "number" && (
        <div className="flex flex-col items-center rounded-lg bg-white px-4 py-2 text-[color:var(--color-field-ink)] border border-[var(--border-hairline)] shadow-sm">
          <span className={labelClass} style={labelStyle}>
            {t("game:hud.answers")}
          </span>
          <span className="tabular-nums">{answered}/{total}</span>
        </div>
      )}

      {/* Answer status pill (appears after answer lock-in). Beside the timer and
          the counter it does not fit on a phone, so it has its own line there. */}
      <div
        role="status"
        aria-live="polite"
        data-testid={submitted ? submittedTestId : undefined}
        className={submitted || sending
          ? "flex basis-full items-center justify-center rounded-full bg-white sm:basis-auto px-4 py-2 text-sm font-bold text-[color:var(--color-field-ink)] border border-[var(--border-hairline)] shadow-sm"
          : "sr-only"}
      >
        {submitted ? t("game:hud.answerSaved") : sending ? t("game:sending") : ""}
      </div>
    </div>
  )
}
