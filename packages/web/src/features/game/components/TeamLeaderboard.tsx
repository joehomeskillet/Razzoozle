import type { TeamStanding } from "@razzoozle/common/types/game"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { teamColor } from "@razzoozle/web/features/game/utils/teams"
import { gameNumberFormat } from "@razzoozle/web/features/game/utils/score"
import { AnimatePresence, motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  standings: TeamStanding[]
}

const TeamLeaderboard = ({ standings }: Props) => {
  const { t, i18n } = useTranslation()
  const format = gameNumberFormat(i18n?.language)
  const reveal = useReveal()

  if (standings.length === 0) {
    return null
  }

  // Highest points for proportional bar width calculation.
  const maxPoints = Math.max(...standings.map(({ points }) => points))

  return (
    <div className="mb-6 w-full max-w-4xl" data-testid="team-leaderboard">
      <h3 className={`mb-3 text-2xl font-bold lg:mb-2 lg:text-stage-value lg:leading-tight ${standings[0].growthStage == null ? "text-game-fg" : "text-field-ink"}`}>
        {t("game:teams.teamLeaderboard")}
      </h3>
      <div className="flex flex-col gap-2">
        <AnimatePresence mode="popLayout">
          {standings.map((standing, rank) => {
            const delay = reveal.reduced ? 0 : rank * 0.06
            const colors = teamColor(standing.teamId)
            const barWidth =
              maxPoints > 0
                ? Math.round((standing.points / maxPoints) * 100)
                : 0

            return (
              <motion.div
                key={standing.teamId}
                layout={!reveal.reduced}
                // Set here, not inherited: behind AnimatePresence the variant of
                // a container never reached the rows, so they stayed invisible.
                variants={reveal.item(20)}
                initial="hidden"
                animate="visible"
                exit={
                  reveal.reduced
                    ? { opacity: 0 }
                    : { opacity: 0, y: 20 }
                }
                // Reorder is a lifecycle moment → snappy layout spring (or instant
                // when reduced). Enter/exit fades stay cheap via the tween.
                transition={{
                  layout: reveal.snap,
                  opacity: { ...reveal.tween(), delay },
                  y: { ...reveal.spring, delay },
                }}
                className={`flex items-center gap-3 overflow-hidden rounded-theme p-3 lg:py-1 ${colors.bg}`}
              >
                {/* Rank badge */}
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-full text-base font-bold tabular-nums lg:size-[1.4em] lg:text-stage-label ${colors.bar} ${colors.badgeText}`}
                >
                  {standing.rank ?? rank + 1}
                </span>

                {/* Team name */}
                <span
                  className={`min-w-[4.5rem] shrink-0 text-lg font-bold lg:text-stage-value lg:leading-tight ${colors.text}`}
                >
                  {t(`game:teams.${standing.teamId}`, {
                    defaultValue:
                      standing.teamId.charAt(0).toUpperCase() +
                      standing.teamId.slice(1),
                  })}
                </span>

                {/* Progress bar */}
                <div className="flex-1 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <motion.div
                    // Full width, pushed in from the left: no layout per frame.
                    className={`h-3 rounded-full ${colors.bar}`}
                    initial={reveal.reduced ? false : { x: "-100%" }}
                    animate={{ x: `${barWidth - 100}%` }}
                    transition={{ ...reveal.tween(0.6), delay }}
                  />
                </div>

                {/* Points + player count */}
                <div className="shrink-0 text-right whitespace-nowrap lg:leading-[1.1]">
                  <span
                    className={`block text-lg font-bold tabular-nums lg:text-stage-value lg:leading-[inherit] ${colors.text}`}
                  >
                    {format(standing.points)}
                  </span>
                  {standing.growthStage != null && (
                    <span className={`block text-xs font-medium ${colors.text} lg:text-stage-label`}>
                      {t("game:flowerBattlePlayerStatus.growthLabel")} {standing.growthStage}
                    </span>
                  )}
                  <span className={`block text-xs font-medium ${colors.text} lg:text-stage-label lg:leading-[inherit]`}>
                    {t("game:teamLeaderboard.players", {
                      defaultValue: "{{count}} Spieler",
                      count: standing.playerCount,
                    })}
                  </span>
                </div>
              </motion.div>
            )
          })}
        </AnimatePresence>
      </div>
    </div>
  )
}

/** The teams in one line below a ranking that needs the whole width of the big screen. */
export const TeamStrip = ({ standings }: Props) => {
  const { t } = useTranslation()

  if (standings.length === 0) return null

  return (
    <ul
      data-testid="team-strip"
      aria-label={t("game:teams.teamLeaderboard")}
      className="mt-2 grid w-full shrink-0 auto-cols-fr grid-flow-col gap-x-4 text-stage-label leading-tight font-bold max-lg:hidden"
    >
      {standings.map(({ teamId, points, rank }, index) => {
        const colors = teamColor(teamId)
        return (
          <li key={teamId} className={`flex min-w-0 items-center gap-2 rounded-theme px-3 py-1 ${colors.bg} ${colors.text}`}>
            <span className={`flex size-[1.25em] shrink-0 items-center justify-center rounded-full tabular-nums ${colors.bar} ${colors.badgeText}`}>
              {rank ?? index + 1}
            </span>
            <span className="min-w-0 flex-1 truncate">{t(`game:teams.${teamId}`, { defaultValue: teamId })}</span>
            <span className="shrink-0 tabular-nums">{points}</span>
          </li>
        )
      })}
    </ul>
  )
}

export default TeamLeaderboard
