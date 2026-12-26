/**
 * SoloLeaderboard — shows the final solo-play results sorted by score.
 * Highlights the current player's entry.
 */
import type { SoloScoreEntry } from "@razzoozle/common/types/game"
import Avatar from "@razzoozle/web/components/Avatar"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import clsx from "clsx"
import { Trophy } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { competitionRanks } from "../utils/rank"

interface Props {
  leaderboard: SoloScoreEntry[]
  playerName: string
  totalPoints: number
  /** The score is still on its way, so an empty list says nothing yet. */
  loading?: boolean
}

// Format date to a readable locale string (just date portion).
const formatDate = (iso: string, language: string): string => {
  try {
    return new Date(iso).toLocaleDateString(language, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    })
  } catch {
    return iso
  }
}

// Top-3 medal colours (gold / silver / bronze) for the rank badge.
const MEDAL_COLORS = [
  "bg-tier-gold text-field-ink", // 1st
  "bg-tier-silver text-field-ink", // 2nd
  "bg-tier-bronze text-white", // 3rd
]

const SoloLeaderboard = ({ leaderboard, playerName, totalPoints, loading = false }: Props) => {
  const { t, i18n } = useTranslation()
  const reveal = useReveal()

  // Sort descending by score (the server should return them sorted, but be safe).
  const sorted = [...leaderboard].sort((a, b) => b.score - a.score)
  const ranks = competitionRanks(sorted.map(({ score }) => ({ points: score })))

  // Find the best-match index for the current player.
  // On a tie (same name + score) we want the LAST matching entry, which
  // corresponds to the most-recently submitted run (server appends, sort is
  // stable, so the newest entry comes last before the sort reversal — we pick
  // the last after sort to stay consistent with "most recent wins").
  const myIndex = sorted.reduce<number>(
    (found, e, i) =>
      e.playerName === playerName && e.score === totalPoints ? i : found,
    -1,
  )

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex items-center justify-center gap-2 text-xl font-bold text-game-fg">
        <Trophy className="size-6 text-tier-gold-ink" aria-hidden />
        {t("game:solo.soloLeaderboard")}
      </div>

      {sorted.length === 0 ? (
        <p role={loading ? "status" : undefined} className="text-center text-[color:var(--game-fg)]/70">
          {loading ? t("common:loading") : t("game:solo.noScores", "—")}
        </p>
      ) : (
        <motion.ol
          className="flex flex-col gap-2"
          variants={reveal.container(undefined, undefined, sorted.length)}
          initial="hidden"
          animate="visible"
        >
          {sorted.map((entry, i) => {
            const isMe = i === myIndex
            const rank = ranks[i]
            const isMedal = rank <= MEDAL_COLORS.length
            return (
              <motion.li
                key={`${entry.playerName}-${entry.answeredAt}-${i}`}
                value={rank}
                variants={reveal.item()}
                transition={reveal.spring}
                className={clsx(
                  "flex items-center gap-3 rounded-theme bg-surface px-4 py-3 text-field-ink",
                  // Same ink border as the own row in the live results.
                  isMe ? "border-2 border-field-ink" : "border border-hairline",
                )}
                aria-current={isMe ? "true" : undefined}
              >
                {/* Rank */}
                <span
                  className={clsx(
                    "shrink-0 text-center font-bold tabular-nums slashed-zero",
                    isMedal
                      ? "flex size-8 items-center justify-center rounded-full text-base"
                      : "w-8 text-xl text-ink-medium",
                    isMedal && MEDAL_COLORS[rank - 1],
                  )}
                >
                  {rank}{isMedal ? "" : "."}
                </span>

                {/* Avatar */}
                <Avatar name={entry.playerName} size={36} />

                {/* Name + date */}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{entry.playerName}</p>
                  <p className="text-xs text-ink-medium">{formatDate(entry.answeredAt, i18n.language)}</p>
                </div>

                {/* Score. Not on ink/5: Chrome 100 and iOS 16.0 paint it solid. */}
                <span className="shrink-0 rounded-lg bg-field-cream supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/5 px-3 py-1 text-lg font-bold tabular-nums slashed-zero text-field-ink">
                  {entry.score}
                </span>
              </motion.li>
            )
          })}
        </motion.ol>
      )}
    </div>
  )
}

export default SoloLeaderboard
