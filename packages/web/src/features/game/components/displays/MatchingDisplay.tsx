import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  correctMatches?: string[]
  correctMatchPairs?: [left: string, right: string][]
  /** Legacy server pairs: "left → right", joined with " · ". */
  correctAnswer?: string
}

/**
 * Separator from rust `format_correct_answer` (`join(" · ")`).
 * Split only on this exact string. A label that itself contains it
 * changes the part count and must fall back to `correctMatches`.
 */
const MATCHING_PAIR_SEPARATOR = " · "

/**
 * Chips for the matching reveal. Legacy payloads can use the joined text
 * when the split count equals `correctMatches`.
 */
export function matchingRevealChips(
  correctAnswer: string | undefined,
  correctMatches: string[] | undefined,
  correctMatchPairs?: Props["correctMatchPairs"],
): string[] {
  if (correctMatchPairs) {
    return correctMatchPairs.map(([left, right]) => `${left} → ${right}`)
  }
  if (!correctMatches || correctMatches.length === 0) {
    return []
  }
  if (!correctAnswer) {
    return correctMatches
  }
  const pairs = correctAnswer.split(MATCHING_PAIR_SEPARATOR)
  return pairs.length === correctMatches.length ? pairs : correctMatches
}

/**
 * Displays correct matching pairs as green chips.
 * Renders nothing if there is nothing to show.
 */
export function MatchingDisplay({ correctMatches, correctMatchPairs, correctAnswer }: Props) {
  const { t } = useTranslation()
  const reveal = useReveal()
  const chips = matchingRevealChips(correctAnswer, correctMatches, correctMatchPairs)

  if (chips.length === 0) {
    return null
  }

  return (
    <motion.div
      className="w-full rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-white p-4 text-center shadow-[var(--shadow-flat)]"
      variants={reveal.item()}
      transition={reveal.spring}
    >
      <p className="mb-2 text-sm font-semibold text-[color:var(--game-fg)]">
        {t("game:matching.correctMatches")}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {chips.map((match, i) => (
          <span
            key={`${match}-${i}`}
            className="text-state-correct-text inline-flex min-h-11 max-w-full items-center wrap-anywhere rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--state-correct)] px-3 py-2 text-lg font-bold md:text-xl lg:text-[clamp(1.25rem,3vh,2.5rem)]"
          >
            {match}
          </span>
        ))}
      </div>
    </motion.div>
  )
}
