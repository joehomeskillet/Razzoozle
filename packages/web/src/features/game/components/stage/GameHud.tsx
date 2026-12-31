import { createContext, useContext, type ReactNode } from "react"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"

/**
 * On the stage the count can stand beside a picture or a short board,
 * at the lower end or in the middle of its row.
 */
export const HudBesideContext = createContext<"end" | "center" | false>(false)

export interface GameHudProps {
  answered?: number
  total?: number
  // The answer is on its way, not confirmed yet.
  sending?: boolean
  submitted?: boolean
  // Optional data-testid for the submitted pill, so callers that had a
  // pre-existing e2e selector on their own pill can keep it working.
  submittedTestId?: string
  inHeader?: boolean
}

export function GameHud({
  answered,
  total,
  sending,
  submitted,
  submittedTestId,
  inHeader,
}: GameHudProps): ReactNode {
  const { t } = useTranslation()
  const audience = useGameAudience()

  const isCompact = audience === "player"
  const hasStatus = submitted || sending
  const beside = useContext(HudBesideContext)
  const sideCell = beside && ["md:row-start-2", beside === "end" ? "md:self-end" : "md:self-center"]
  const labelClass = isCompact ? "text-sm text-scene-fg-muted" : "text-stage-label leading-tight"

  if (inHeader && !isCompact) {
    return typeof answered === "number" && typeof total === "number" ? (
      <div className="ml-auto flex items-baseline gap-stage-counter whitespace-nowrap leading-tight">
        <span>{t("game:hud.answers")}</span>
        <span className="text-stage-value font-extrabold tabular-nums">{answered}/{total}</span>
      </div>
    ) : null
  }

  return (
    <div
      className={clsx(
        "mx-auto w-full max-w-7xl px-2 font-bold text-game-fg lg:max-w-[85vw]",
        isCompact
          ? "flex items-center justify-between gap-2 text-lg md:text-xl"
          // All labels start on one line, whatever stands below them. Each part keeps
          // its place when another one is missing.
          : "grid grid-cols-[1fr_auto_1fr] items-start gap-8 text-2xl md:text-3xl lg:text-stage-value",
        beside && "md:contents",
      )}
    >
      <div className={isCompact
        ? hasStatus ? "flex min-w-0 flex-1 flex-col items-center gap-1" : "contents"
        : clsx("col-start-3 flex flex-col items-center gap-3 justify-self-end", sideCell)}>
        {/* Keep the live region mounted. Only an acknowledgement confirms storage. */}
        <div
          role="status"
          aria-live="polite"
          data-testid={submitted ? submittedTestId : undefined}
          className={hasStatus
            ? "max-w-full rounded-sm border-2 border-hairline bg-surface px-2.75 py-0.75 text-center text-base font-bold wrap-anywhere text-field-ink"
            : "sr-only"}
        >
          {submitted ? t("game:hud.answerSaved") : sending ? t("game:sending") : ""}
        </div>
        {typeof answered === "number" && typeof total === "number" && (
          <div className={isCompact
            ? clsx("flex text-sm font-semibold text-scene-fg-muted", hasStatus ? "flex-wrap justify-center gap-x-1" : "ml-auto flex-col items-end")
            : clsx(ANSWER_TILE_SURFACE, !beside && "-mt-2", "flex flex-col items-center px-4 py-2 text-field-ink [@media(height<40rem)]:py-1")}>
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
