import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  correctMatches?: string[]
  correctMatchPairs?: [left: string, right: string][]
  /** Legacy server pairs: "left → right", joined with " · ". */
  correctAnswer?: string
  stage?: boolean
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
export function MatchingDisplay({ correctMatches, correctMatchPairs, correctAnswer, stage }: Props) {
  const { t } = useTranslation()
  const reveal = useReveal()
  const chips = matchingRevealChips(correctAnswer, correctMatches, correctMatchPairs)

  if (chips.length === 0) {
    return null
  }

  return (
    <motion.div
      className="w-full"
      variants={reveal.item()}
      transition={reveal.spring}
    >
      <AnswerRevealPanel stage={stage} variant="chips" title={t("game:matching.correctMatches")} chips={chips} />
    </motion.div>
  )
}
