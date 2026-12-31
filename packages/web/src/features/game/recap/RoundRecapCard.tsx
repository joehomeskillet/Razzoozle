/**
 * RoundRecapCard — one compact award card for the per-round recap strip.
 * A smaller sibling of the end-game `RecapSequence` card:
 * same surface, award mark, ink labels and value pill in a compact row.
 *
 * Motion: this card is a `motion.div` ONLY so it can own an optional re-emphasis
 * pulse via `highlight`. First-appearance reveal is owned by the parent Strip
 * (which wraps each card in its own `motion.div variants={reveal.item()}`), so
 * we intentionally do NOT use `reveal.pop()` here. When `highlight && !reduced`
 * the card plays a one-shot `scale: [1, 1.06, 1]` re-emphasis; otherwise it is
 * static (no `animate`). Reduced motion → no pulse (gated on `reveal.reduced`).
 *
 * Pure presentation: labels from i18n (`game:roundRecap.<key>`, du-form German
 * fallbacks, no exclamation marks), emoji mapped locally in formatRoundRecap.
 */

import type { RoundRecapAward, RoundRecapKey } from "@razzoozle/common/types/game"
import Avatar from "@razzoozle/web/components/Avatar"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { GameMark } from "@razzoozle/web/features/game/components/player/GameMark"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import {
  ROUND_RECAP_EMOJI,
  formatRoundRecapValue,
  roundRecapLabelKey,
} from "./formatRoundRecap"

interface Props {
  award: RoundRecapAward
  /** Re-emphasis pulse on an already-visible card (scale only, reduced-safe). */
  highlight?: boolean
}

// German fallbacks (du-form, no exclamation marks).
const LABEL_FALLBACK: Record<RoundRecapKey, string> = {
  fastest_finger: "Schnellster Finger",
  first_correct: "Erste richtige Antwort",
  streak: "Serie",
  highest_round_score: "Beste Rundenpunkte",
  rank_climber: "Grösster Aufsteiger",
  achievement_unlock: "Bonus freigeschaltet",
  slowest_player: "Langsamster",
  most_wrong: "Meisten falschen Antworten",
}

const RoundRecapCard = ({ award, highlight = false }: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  const value = formatRoundRecapValue(award.key, award.value)
  const pulse = highlight && !reveal.reduced

  return (
    <motion.div
      animate={pulse ? { scale: [1, 1.06, 1] } : undefined}
      transition={pulse ? reveal.tween() : undefined}
      className="flex w-full items-center gap-2 rounded-lg border-2 border-hairline bg-surface p-1.75 text-field-ink"
    >
      {award.key === "streak" ? (
        <GameMark kind="streak" className="size-9" />
      ) : (
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-sm border-2 border-hairline bg-surface-2 text-xl"
          aria-hidden
        >
          {ROUND_RECAP_EMOJI[award.key]}
        </span>
      )}

      <Avatar src={award.winnerAvatar} name={award.winnerName} size={32} />
      <div className="min-w-0 flex-1 wrap-anywhere text-left text-sm">
        <p className="font-semibold">
          {t(roundRecapLabelKey(award.key), { defaultValue: LABEL_FALLBACK[award.key] })}
        </p>
        <p>{award.winnerName}</p>
      </div>

      {value && (
        <p className="shrink-0 rounded-sm bg-surface-2 px-2 py-1 text-sm font-semibold tabular-nums">
          {value}
        </p>
      )}
    </motion.div>
  )
}

export default RoundRecapCard
