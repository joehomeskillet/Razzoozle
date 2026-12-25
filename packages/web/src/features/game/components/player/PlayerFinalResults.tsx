import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import clsx from "clsx"
import { Trophy, Award } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  projection: NonNullable<ExperienceTransition["resultsProjection"]>
}

export default function PlayerFinalResults({ projection }: Props) {
  const { t } = useTranslation("game")
  const reveal = useReveal()

  if (!projection.displayResults || projection.displayResults.length === 0) {
    return null
  }

  return (
    <motion.section
      data-testid="finale-container"
      className="mt-6 w-full max-w-sm"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      {/* Personal rank display */}
      {projection.playerRank && (
        <motion.div
          className="mb-6 rounded-xl bg-brand-primary px-4 py-4 text-white"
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
      <motion.div
        className="flex flex-col gap-2"
        variants={reveal.container()}
        initial="hidden"
        animate="visible"
      >
        <motion.h3
          className="mb-2 text-lg font-bold text-ink"
          variants={reveal.item()}
          transition={reveal.spring}
        >
          {t("finalResults.standings")}
        </motion.h3>

        {projection.displayResults.slice(0, 5).map((player) => (
          <motion.div
            key={`${player.rank}-${player.username}`}
            className={clsx(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2",
              projection.playerRank === player.rank
                ? "bg-brand-primary text-white"
                : "bg-surface-2 text-ink",
            )}
            variants={reveal.item()}
            transition={reveal.spring}
          >
            {player.rank === 1 ? (
              <Trophy
                className={clsx(
                  "size-5 shrink-0",
                  projection.playerRank !== player.rank && "text-brand-accent",
                )}
              />
            ) : (
              <Award
                className={clsx(
                  "size-5 shrink-0",
                  projection.playerRank !== player.rank && "text-ink-subtle",
                )}
              />
            )}

            <div className="flex-1 min-w-0">
              <p
                className={clsx(
                  "truncate font-medium",
                  projection.playerRank === player.rank
                    ? "text-white"
                    : "text-ink",
                )}
              >
                {player.username}
              </p>
              <p
                className={clsx(
                  "text-xs",
                  projection.playerRank === player.rank
                    ? "opacity-90"
                    : "text-ink-subtle",
                )}
              >
                {t("finalResults.points", { count: player.points })}
              </p>
            </div>

            <p
              className={clsx(
                "text-sm font-bold shrink-0",
                projection.playerRank === player.rank
                  ? "text-white"
                  : "text-ink",
              )}
            >
              #{player.rank}
            </p>
          </motion.div>
        ))}
      </motion.div>
    </motion.section>
  )
}
