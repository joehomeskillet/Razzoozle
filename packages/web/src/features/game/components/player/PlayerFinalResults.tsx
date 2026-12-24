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
}

const STANDINGS_LIMIT = { full: 5, top3: 3, private: 0 } as const

export default function PlayerFinalResults({
  projection,
  endScreen = "full",
}: Props) {
  const { t } = useTranslation("game")
  const reveal = useReveal()

  if (!projection.displayResults || projection.displayResults.length === 0) {
    return null
  }

  const standings = projection.displayResults.slice(
    0,
    STANDINGS_LIMIT[endScreen],
  )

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
          className="bg-primary mb-6 rounded-xl px-4 py-4 text-white"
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
          variants={reveal.container()}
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
              className={clsx(
                "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2",
                projection.playerRank === player.rank
                  ? "bg-primary text-white"
                  : "text-field-ink border border-[var(--border-hairline)] bg-white",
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
                <p
                  className={clsx(
                    "truncate font-medium",
                    projection.playerRank === player.rank
                      ? "text-white"
                      : "text-field-ink",
                  )}
                >
                  {player.username}
                </p>
                <p
                  className={clsx(
                    "text-xs",
                    projection.playerRank === player.rank
                      ? "opacity-90"
                      : "opacity-70",
                  )}
                >
                  {t("finalResults.points", { count: player.points })}
                </p>
              </div>

              <p
                className={clsx(
                  "shrink-0 text-sm font-bold",
                  projection.playerRank === player.rank
                    ? "text-white"
                    : "text-field-ink",
                )}
              >
                #{player.rank}
              </p>
            </motion.div>
          ))}
        </motion.div>
      )}
    </motion.section>
  )
}
