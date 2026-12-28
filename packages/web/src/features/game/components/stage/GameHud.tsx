import { createContext, useContext, type ReactNode } from "react"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"

// The live clock is nested inside AnswersHud, the solo clock is a direct child.
export const CompactTimerContext = createContext(false)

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
  const compactTimer = useContext(CompactTimerContext)
  const hasStatus = submitted || sending
  const labelClass = isCompact ? "text-sm text-field-ink/70" : "text-stage-label leading-tight text-field-ink"

  return (
    <div
      className={clsx(
        "mx-auto flex w-full max-w-7xl justify-between px-2 font-bold text-field-ink lg:max-w-[85vw]",
        isCompact
          ? "items-center gap-2 text-lg md:text-xl"
          // Both labels start on one line, whatever stands below them.
          : "items-start gap-8 text-2xl md:text-3xl lg:text-stage-value",
        compactTimer && "max-sm:[@media(height<42rem)]:px-0",
      )}
    >
      {/* Timer slot */}
      {timer && (
        <div className="flex shrink-0 flex-col items-center gap-2">
          <span className={clsx(labelClass, compactTimer && "max-sm:[@media(height<42rem)]:hidden phone-sideways:hidden",
            // A low projector needs the height for the question and the answers.
            !isCompact && "[@media(height<40rem)]:hidden")}>
            {t("game:hud.time")}
          </span>
          <div className={compactTimer
            ? `max-sm:[@media(height<42rem)]:[&_[role=timer]]:max-w-12 max-sm:[@media(height<42rem)]:[&_[role=timer]]:max-h-12
               phone-sideways:[&_[role=timer]]:max-w-12 phone-sideways:[&_[role=timer]]:max-h-12`
            : isCompact ? undefined : "[@media(height<40rem)]:[&_[role=timer]]:size-20!"}>
            {timer}
          </div>
        </div>
      )}

      <div className={isCompact && hasStatus ? "flex min-w-0 flex-1 flex-col items-center gap-1" : "contents"}>
        {/* Keep the live region mounted. Only an acknowledgement confirms storage. */}
        <div
          role="status"
          aria-live="polite"
          data-testid={submitted ? submittedTestId : undefined}
          className={hasStatus
            ? "max-w-full rounded-full border border-hairline bg-surface px-3 py-1 text-center text-base font-bold wrap-anywhere text-field-ink"
            : "sr-only"}
        >
          {submitted ? t("game:hud.answerSaved") : sending ? t("game:sending") : ""}
        </div>
        {typeof answered === "number" && typeof total === "number" && (
          <div className={isCompact
            ? clsx("flex text-sm font-semibold text-field-ink/75", hasStatus ? "flex-wrap justify-center gap-x-1" : "flex-col items-end")
            : clsx(ANSWER_TILE_SURFACE, "-mt-2 flex flex-col items-center px-4 py-2")}>
            <span className={labelClass}>
              {t("game:hud.answers")}
            </span>
            <span className="tabular-nums">{answered}/{total}</span>
          </div>
        )}
      </div>
    </div>
  )
}
