import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import clsx from "clsx"
import { Trophy, Award } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  projection: NonNullable<ExperienceTransition["resultsProjection"]>
  /** "private" keeps the public ranking off the player's screen, "top3" caps it. */
  endScreen?: CommonStatusDataMap["FINISHED"]["endScreen"]
  playerName?: string
}

export default function PlayerFinalResults({
  projection,
  endScreen = "full",
  playerName,
}: Props) {
  const { t } = useTranslation("game")
  const reveal = useReveal()

  if (!projection.displayResults || projection.displayResults.length === 0) {
    return null
  }

  const standings = endScreen === "full"
    ? projection.displayResults
    : projection.displayResults.slice(0, endScreen === "top3" ? 3 : 0)

  const ownRows = projection.displayResults.filter(
    (player) => player.rank === projection.playerRank &&
      (playerName === undefined || player.username === playerName),
  )
  const ownRow = ownRows.length === 1 ? ownRows[0] : undefined

  return (
    <motion.section
      data-testid="finale-container"
      className="mx-auto mt-6 w-full max-w-md shrink-0 px-4"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      {/* Personal rank display */}
      {projection.playerRank && (
        <motion.div
          className="border-primary text-field-ink mb-6 rounded-xl border-2 bg-[var(--surface)] px-4 py-4"
          variants={reveal.item()}
          transition={reveal.spring}
        >
          <p className="text-sm font-medium opacity-90">
            {t("finalResults.yourRank")}
          </p>
          <p className="text-2xl font-bold">
            {t("rank." + projection.playerRank, {
              rank: projection.playerRank,
              defaultValue: `#${projection.playerRank}`,
            })}
          </p>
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
            className="text-field-ink mb-2 text-lg font-bold"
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
                "text-field-ink flex min-h-11 items-center gap-3 rounded-lg bg-[var(--surface)] px-3 py-2",
                ownRow === player
                  ? "border-field-ink border-2"
                  : "border border-[var(--border-hairline)]",
              )}
              variants={reveal.item()}
              transition={reveal.spring}
            >
              {player.rank === 1 ? (
                <Trophy className="text-tier-gold size-5 shrink-0" />
              ) : (
                <Award className="size-5 shrink-0 opacity-70" />
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{player.username}</p>
                <p className="text-xs opacity-70">
                  {t("finalResults.points", { count: player.points })}
                </p>
              </div>

              <p className="shrink-0 text-sm font-bold">#{player.rank}</p>
            </motion.div>
          ))}
        </motion.div>
      )}
    </motion.section>
  )
}
