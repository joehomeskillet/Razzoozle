import type { TeamStanding } from "@razzoozle/common/types/game"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { teamColor, TeamHead } from "@razzoozle/web/features/game/utils/teams"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import { gameNumberFormat, gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import clsx from "clsx"
import { AnimatePresence, motion } from "motion/react"
import { useLayoutEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  standings: TeamStanding[]
}

/** What still counts as a bar, in rem. */
const SHORTEST_BAR = 1.5

/** The largest picture that leaves every row its bar. Phones show none. */
function useTeamPictures(shown: boolean) {
  const list = useRef<HTMLDivElement>(null)
  const measure = () => {
    const rows = list.current
    if (!rows || !shown) return
    const shortest = SHORTEST_BAR * parseFloat(getComputedStyle(document.documentElement).fontSize)
    for (const pictures of ["winner", "head", "none"]) {
      rows.dataset.pictures = pictures
      if ([...rows.querySelectorAll<HTMLElement>("[data-team-bar]")].every((bar) => bar.offsetWidth >= shortest)) break
    }
  }
  useLayoutEffect(measure)
  useLayoutEffect(() => {
    if (!list.current || !shown) return
    const observer = new ResizeObserver(measure)
    observer.observe(list.current)
    void document.fonts.ready.then(measure)
    return () => observer.disconnect()
  }, [shown])
  return list
}

const TeamLeaderboard = ({ standings, stage = false, winnerCrest }: Props & {
  stage?: boolean
  /** The finale can give a sole winner a larger team animal. */
  winnerCrest?: boolean
}) => {
  const { t, i18n } = useTranslation()
  const format = (stage ? gameValueFormat : gameNumberFormat)(i18n?.language)
  const reveal = useReveal()
  const pictures = useCharacters("moment") !== "off"
  const list = useTeamPictures(!stage && pictures && standings.length > 0)

  if (standings.length === 0) {
    return null
  }

  // The server sends the list in descending order; equal points share a place.
  const places = competitionRanks(standings)
  // Highest points for proportional bar width calculation.
  const maxPoints = Math.max(...standings.map(({ points }) => points))
  // Flower Battle sends the rank, elsewhere the points decide.
  const leaders = standings.filter(({ rank, points, growthStage }) =>
    (rank === undefined ? points === maxPoints : rank === 1) && (points > 0 || (growthStage ?? 0) > 0))
  const winner = winnerCrest && leaders.length === 1 ? leaders[0].teamId : undefined

  return (
    <div className={stage ? "flex w-full flex-col" : "mb-6 w-full max-w-4xl"} data-testid="team-leaderboard">
      <h3 className={stage ? "sr-only" : `mb-3 text-2xl font-bold lg:mb-2 lg:text-stage-value lg:leading-tight ${standings[0].growthStage == null ? "text-game-fg" : "text-field-ink"}`}>
        {t("game:teams.teamLeaderboard")}
      </h3>
      {/* useTeamPictures changes the attribute. */}
      <div ref={list} data-pictures={stage && pictures ? "winner" : "none"} className={clsx("group/teams flex flex-col", stage ? "flex-1" : "gap-2")}>
        <AnimatePresence mode="popLayout">
          {standings.map((standing, rank) => {
            const delay = reveal.reduced ? 0 : rank * 0.06
            const colors = teamColor(standing.teamId)
            const barWidth =
              maxPoints > 0
                ? Math.round((standing.points / maxPoints) * 100)
                : 0
            const name = t(`game:teams.${standing.teamId}`, {
              defaultValue: standing.teamId.charAt(0).toUpperCase() + standing.teamId.slice(1),
            })
            const count = t("game:teamLeaderboard.players", {
              defaultValue: "{{count}} Spieler",
              count: standing.playerCount,
            })
            const isWinner = winner === standing.teamId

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
                className={clsx("relative flex items-center overflow-hidden",
                  stage ? clsx("stage-ranking-band min-h-min flex-1 gap-2 px-3 pt-1 pb-2 text-stage-ranking leading-none",
                    winnerCrest && "max-xl:px-2", colors.bar, colors.badgeText)
                    : clsx("gap-3 rounded-theme p-3 lg:py-1", colors.bg))}
              >
                {/* Rank */}
                <span
                  className={clsx("shrink-0 font-bold tabular-nums", stage
                    ? winnerCrest && "sr-only xl:not-sr-only"
                    : clsx("flex size-8 items-center justify-center text-base lg:size-[1.4em] lg:text-stage-label", colors.text))}
                >
                  {standing.rank ?? places[rank]}
                </span>

                {/* Its clear edge reaches into the padding, so the row keeps its height. */}
                {pictures && isWinner && (
                  <span data-testid="winning-team-animal" className={clsx("hidden shrink-0", colors.bar,
                    stage ? "border-2 border-ink group-data-[pictures=winner]/teams:block" : "lg:group-data-[pictures=winner]/teams:block")}>
                    <TeamHead team={standing.teamId} className={stage ? "size-16 xl:size-24" : "size-24"} />
                  </span>
                )}
                {pictures && (
                  <TeamHead
                    team={standing.teamId}
                    className={clsx(
                      "size-12 shrink-0 group-data-[pictures=none]/teams:hidden",
                      stage ? "size-[1.85em]" : "-mx-1 -my-2 max-lg:hidden lg:size-[max(3rem,1.5em)] lg:text-stage-value",
                      isWinner && "group-data-[pictures=winner]/teams:hidden",
                    )}
                  />
                )}

                {/* Team name */}
                <div className={stage ? "min-w-0 flex-1" : "min-w-[4.5rem] shrink-0"}>
                  <span className={clsx("block font-bold", stage ? "leading-none lg:leading-tight" : clsx("text-lg lg:text-stage-value lg:leading-tight", colors.text))}>{name}</span>
                  {stage && <span className="block font-medium leading-none wrap-anywhere lg:leading-tight">{count}</span>}
                </div>

                {/* Progress bar */}
                <div data-team-bar className={clsx("overflow-hidden", stage ? "absolute inset-x-0 bottom-0" : "flex-1 bg-[var(--surface-muted)]")}>
                  <motion.div
                    // Full width, pushed in from the left: no layout per frame.
                    className={stage ? "h-[0.25em] bg-surface" : `h-3 ${colors.bar}`}
                    initial={reveal.reduced ? false : { x: "-100%" }}
                    animate={{ x: `${barWidth - 100}%` }}
                    transition={{ ...reveal.tween(0.6), delay }}
                  />
                </div>

                {/* Points + player count */}
                <div className="shrink-0 text-right whitespace-nowrap lg:leading-[1.1]">
                  <span
                    className={clsx("block font-bold tabular-nums", stage ? (winnerCrest ? "text-stage-rank-value" : "text-stage-team-points")
                      : clsx("text-lg lg:text-stage-value lg:leading-[inherit]", colors.text))}
                  >
                    {format(standing.points)}
                  </span>
                  {standing.growthStage != null && (
                    <span className={clsx("block font-medium", !stage && clsx("text-xs lg:text-stage-label", colors.text))}>
                      {t("game:flowerBattlePlayerStatus.growthLabel")} {standing.growthStage}
                    </span>
                  )}
                  {!stage && <span className={`block text-xs font-medium ${colors.text} lg:text-stage-label lg:leading-[inherit]`}>{count}</span>}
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
export const TeamStrip = ({ standings, stage }: Props & { stage?: boolean }) => {
  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  const places = competitionRanks(standings)

  if (standings.length === 0) return null

  return (
    <ul
      data-testid="team-strip"
      aria-label={t("game:teams.teamLeaderboard")}
      className={clsx("grid w-full shrink-0 auto-cols-fr grid-flow-col leading-tight font-bold", stage ? "text-stage-ranking" : "mt-2 gap-x-4 text-stage-label max-lg:hidden")}
    >
      {standings.map(({ teamId, points, rank }, index) => {
        const colors = teamColor(teamId)
        return (
          <li key={teamId} className={clsx("flex min-w-0 items-center gap-2 px-3 py-1", stage ? clsx(colors.bar, colors.badgeText) : clsx("rounded-theme", colors.bg, colors.text))}>
            <span className={clsx("shrink-0 tabular-nums", !stage && "flex size-[1.25em] items-center justify-center")}>
              {rank ?? places[index]}
            </span>
            <span className="min-w-0 flex-1 truncate">{t(`game:teams.${teamId}`, { defaultValue: teamId })}</span>
            <span className="shrink-0 tabular-nums">{stage ? format(points) : points}</span>
          </li>
        )
      })}
    </ul>
  )
}

export default TeamLeaderboard
