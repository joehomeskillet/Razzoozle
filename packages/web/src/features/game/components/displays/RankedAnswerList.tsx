import { RichText } from "@razzoozle/web/components/RichText"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import { RIGHT_MARK, STAGE_RIGHT_MARK } from "@razzoozle/web/features/game/utils/answers"
import { rankTextResponses } from "@razzoozle/web/features/game/utils/score"
import clsx from "clsx"
import { Check } from "lucide-react"
import { motion } from "motion/react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  textResponses: Record<string, number> | undefined
  isRight?: (text: string) => boolean
  authoredSolutions?: readonly string[]
  stage?: boolean
}

/**
 * Written answers, the most frequent first: as many whole rows as fit, and below
 * them how many are missing. The parent is a flex column that sets the height.
 */
export function RankedAnswerList({ textResponses, isRight, authoredSolutions, stage }: Props) {
  const reveal = useReveal()
  const { t } = useTranslation()
  const isDisplay = useGameAudience() === "display"
  const rows = useMemo(() => rankTextResponses(textResponses), [textResponses])
  const ideas = stage && !isRight
  const grouped = ideas && rows.length > 4
  const { viewport, list, hint, onScroll, visibleRows, overflows, remaining } = useWholeRankingRows(rows, true, 0, ideas)
  // One very long answer may be taller than its room. Its beginning is better than nothing.
  const shown = Math.max(1, visibleRows)
  const missing = remaining > 0 ? rows.length - shown : 0
  const fillsField = stage && rows.length > 0 && !overflows

  return (
    <>
      <div
        ref={viewport}
        onScroll={onScroll}
        className={clsx(stage ? "min-h-0" : "max-h-[40vh] lg:max-h-none lg:min-h-0",
          (fillsField || ideas) && "flex-1", isDisplay ? "overflow-hidden" : "overflow-y-auto")}
      >
        <motion.div
          ref={list}
          // The hook keeps a pixel in reserve, the padding gives it to the last row.
          className={clsx("relative pb-1", ideas ? "flex min-h-full flex-wrap" : fillsField ? "grid min-h-full auto-rows-fr" : "flex flex-col",
            !stage && "gap-2")}
          variants={reveal.container()}
          initial="hidden"
          animate="visible"
        >
          {rows.map(([text, count], index) => {
            const right = isRight?.(text)

            return (
              <motion.div
                key={text}
                data-ranking-row
                variants={reveal.item()}
                transition={reveal.spring}
                className={clsx(
                  "flex items-center", !grouped && "justify-between",
                  ideas ? ["flex-auto border-b-(length:--stage-line) border-ink py-1 leading-tight", grouped ? "min-w-0 max-w-full px-3" : "w-full px-(--stage-pad)"]
                  : stage
                    ? clsx("border-b-(length:--stage-line) border-ink px-(--stage-pad) leading-tight", rows.length <= 4 && text.length <= 30
                      ? "py-[2vh] text-stage-row [@media(height<40rem)]:py-[1vh] [@media(height<40rem)]:text-stage-value"
                      : "py-[1.3vh] text-stage-value")
                    : "rounded-theme border px-5 py-3 text-lg md:px-6 md:py-4 md:text-2xl lg:py-[1.3vh] lg:text-stage-value lg:leading-tight",
                  right
                    ? [!stage && "border-board-right", "bg-board-right text-board-right-fg"]
                    : [!stage && "border-hairline", "bg-surface", isRight ? (stage ? "text-ink-subtle" : "text-field-ink/70") : "text-field-ink"],
                  index >= shown && (stage || isDisplay ? "invisible" : "lg:invisible"),
                )}
              >
                <span className="min-w-0 font-semibold wrap-anywhere">
                  {authoredSolutions?.includes(text) ? <RichText text={text} /> : text}
                </span>
                <span className={clsx("flex shrink-0 items-center gap-2 font-bold tabular-nums", grouped ? "ml-2 text-stage-label" : "ml-4", !stage && "lg:text-stage-label")}>
                  {grouped ? `(${count})` : count}
                  {right && <Check aria-hidden className={stage ? STAGE_RIGHT_MARK : RIGHT_MARK} />}
                </span>
              </motion.div>
            )
          })}
        </motion.div>
      </div>
      <p
        ref={hint}
        className={clsx(
          "h-12 shrink-0 pt-2 leading-none font-medium",
          stage ? "px-(--stage-pad) text-stage-label text-ink" : "text-center text-xl whitespace-nowrap text-game-fg lg:text-stage-label",
          // Takes no room as long as no answer is missing, and keeps it when the host scrolls.
          (!overflows || rows.length === 1) && "-mt-12",
          // A small window of the host shows every row and scrolls.
          !stage && !isDisplay && "max-lg:hidden",
          missing === 0 && "invisible",
        )}
      >
        {missing > 0 && t("game:reveal.andMore", { count: missing })}
      </p>
    </>
  )
}
