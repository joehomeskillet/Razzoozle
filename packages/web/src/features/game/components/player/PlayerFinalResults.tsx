import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { rankKeyFor } from "@razzoozle/web/features/game/utils/rank"
import { gameNumberFormat } from "@razzoozle/web/features/game/utils/score"
import clsx from "clsx"
import { Trophy } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  projection: NonNullable<ExperienceTransition["resultsProjection"]>
  /** "private" keeps the public ranking off the player's screen, "top3" caps it. */
  endScreen?: CommonStatusDataMap["FINISHED"]["endScreen"]
  ownRow?: Props["projection"]["displayResults"][number]
}

const trophyColors: Record<number, string> = {
  1: "text-tier-gold",
  2: "text-tier-silver",
  3: "text-tier-bronze",
}

export function ownFinalResult(projection: Props["projection"], playerName?: string) {
  if (!playerName || !projection.playerRank) return
  const matches = projection.displayResults?.filter(
    (row) => row.rank === projection.playerRank && row.username === playerName,
  )
  return matches?.length === 1 ? matches[0] : undefined
}

export default function PlayerFinalResults({
  projection,
  endScreen = "full",
  ownRow,
}: Props) {
  const { t, i18n } = useTranslation("game", { useSuspense: false })
  const format = gameNumberFormat(i18n?.language)
  const points = (count: number) => t("finalResults.points", { count, replace: { count: format(count) } })
  const reveal = useReveal()

  if (!projection.displayResults || projection.displayResults.length === 0) {
    return null
  }

  const standings = endScreen === "full"
    ? projection.displayResults
    : projection.displayResults.slice(0, endScreen === "top3" ? 3 : 0)

  const winners = endScreen === "private" ? [] : (projection.winnerTeamIds ?? []).map((team) =>
    t(`teams.${team}`, { defaultValue: team }),
  )

  return (
    <motion.section
      data-testid="finale-container"
      className="mx-auto mt-6 w-full max-w-md shrink-0 px-4"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      {winners.length > 0 && (
        <p className="mb-2 text-center font-bold text-scene-fg">
          {winners.length === 1
            ? t("flowerBattle.winner.singular", { team: winners[0] })
            : t("flowerBattle.winner.plural", { teams: winners.join(", "), count: winners.length })}
        </p>
      )}
      {/* Personal rank display */}
      {projection.playerRank && (
        <motion.div
          className="mb-6 flex flex-col items-center gap-1 rounded-theme border-2 border-field-ink bg-surface px-4 py-5 text-center text-field-ink"
          variants={reveal.pop()}
          transition={reveal.spring}
        >
          {trophyColors[projection.playerRank] && (
            <Trophy className={clsx("size-10", trophyColors[projection.playerRank])} aria-hidden />
          )}
          <p className="text-sm font-medium opacity-90">
            {t("finalResults.yourRank")}
          </p>
          <p className="text-5xl font-extrabold tabular-nums">
            {t(rankKeyFor(projection.playerRank), { rank: projection.playerRank })}
          </p>
          {ownRow && (
            <p className="text-lg font-bold tabular-nums">
              {points(ownRow.points)}
            </p>
          )}
        </motion.div>
      )}

      {/* Results list */}
      {standings.length > 0 && (
        <motion.div
          className="flex flex-col gap-2"
          variants={reveal.container(undefined, undefined, standings.length)}
          initial="hidden"
          animate="visible"
        >
          <motion.h3
            className="text-scene-fg mb-2 text-lg font-bold"
            variants={reveal.item()}
            transition={reveal.spring}
          >
            {t("finalResults.standings")}
          </motion.h3>

          {standings.map((player) => (
            <motion.div
              key={`${player.rank}-${player.username}`}
              aria-current={ownRow === player || undefined}
              // The primary fill is themeable and may be light, so the own row
              // stands out by an ink border instead of white text on a fill.
              className={clsx(
                "text-field-ink flex min-h-11 items-center gap-3 rounded-lg bg-surface px-3 py-2",
                ownRow === player
                  ? "border-field-ink border-2"
                  : "border border-hairline",
              )}
              variants={reveal.item()}
              transition={reveal.spring}
            >
              {trophyColors[player.rank] ? (
                <Trophy className={clsx("size-5 shrink-0", trophyColors[player.rank])} aria-hidden />
              ) : (
                <span className="size-5 shrink-0" aria-hidden />
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{player.username}</p>
                <p className="text-xs opacity-70">
                  {points(player.points)}
                </p>
              </div>

              <p className="shrink-0 text-sm font-bold tabular-nums">{player.rank}.</p>
            </motion.div>
          ))}
        </motion.div>
      )}
    </motion.section>
  )
}
