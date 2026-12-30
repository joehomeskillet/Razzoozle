import { createContext, useContext, type ReactNode } from "react"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"

// The live clock is nested inside AnswersHud, the solo clock is a direct child.
// On the stage it means that the question needs the height.
export const CompactTimerContext = createContext(false)
/**
 * On the stage the clock and the count can stand left and right of a picture or a
 * short board instead of above it, at the lower end or in the middle of its row.
 */
export const HudBesideContext = createContext<"end" | "center" | false>(false)

export interface GameHudProps {
  timer?: ReactNode
  /** Number of the question, between the clock and the answers. Only for the stage. */
  progress?: string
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
  progress,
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
  const short = useContext(CompactTimerContext)
  const compactTimer = isCompact && short
  const hasStatus = submitted || sending
  const beside = useContext(HudBesideContext)
  const sideCell = beside && ["md:row-start-2", beside === "end" ? "md:self-end" : "md:self-center"]
  const labelClass = isCompact ? "text-sm text-scene-fg-muted" : "text-stage-label leading-tight"

  return (
    <div
      className={clsx(
        "mx-auto w-full max-w-7xl px-2 font-bold text-game-fg lg:max-w-[85vw]",
        isCompact
          ? "flex items-center justify-between gap-2 text-lg md:text-xl"
          // All labels start on one line, whatever stands below them. Each part keeps
          // its place when another one is missing.
          : "grid grid-cols-[1fr_auto_1fr] items-start gap-8 text-2xl md:text-3xl lg:text-stage-value",
        compactTimer && "max-sm:[@media(height<42rem)]:px-0",
        beside && "md:contents",
      )}
    >
      {/* Timer slot */}
      {timer && (
        <div className={clsx("flex shrink-0 flex-col items-center gap-2 justify-self-start", sideCell)}>
          <span className={clsx(labelClass, compactTimer && "max-sm:[@media(height<42rem)]:hidden phone-sideways:hidden",
            // A low projector needs the height for the question and the answers.
            !isCompact && (short ? "hidden" : "[@media(height<40rem)]:hidden"))}>
            {t("game:hud.time")}
          </span>
          <div className={compactTimer
            ? `max-sm:[@media(height<42rem)]:[&_[role=timer]]:max-w-12 max-sm:[@media(height<42rem)]:[&_[role=timer]]:max-h-12
               phone-sideways:[&_[role=timer]]:max-w-12 phone-sideways:[&_[role=timer]]:max-h-12`
            : isCompact ? undefined : clsx("[@media(height<40rem)]:[&_[role=timer]]:size-20!",
              short && "[@media(height>=40rem)]:[&_[role=timer]]:size-[max(6rem,12.5vh)]!")}>
            {timer}
          </div>
        </div>
      )}

      {progress && !beside && <span className={clsx(labelClass, "col-start-2 tabular-nums")}>{progress}</span>}

      <div className={isCompact
        ? hasStatus ? "flex min-w-0 flex-1 flex-col items-center gap-1" : "contents"
        : clsx("col-start-3 flex flex-col items-center gap-3 justify-self-end", sideCell)}>
        {progress && beside && <span className={clsx(labelClass, "text-center tabular-nums")}>{progress}</span>}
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
            ? clsx("flex text-sm font-semibold text-scene-fg-muted", hasStatus ? "flex-wrap justify-center gap-x-1" : "ml-auto flex-col items-end")
            : clsx(ANSWER_TILE_SURFACE, !beside && "-mt-2", "flex flex-col items-center px-4 py-2 text-field-ink")}>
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
