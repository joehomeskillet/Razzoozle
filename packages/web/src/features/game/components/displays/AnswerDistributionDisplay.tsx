import { ShapeIcon } from "@razzoozle/web/features/game/components/AnswerButton"
import {
  RIGHT_MARK,
  answerColor,
  answerLabel,
} from "@razzoozle/web/features/game/utils/answers"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import clsx from "clsx"
import { Check } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  answers: string[]
  responses: Record<string, number>
  percentages: Record<string, string>
  solutions?: number[]
  stage?: boolean
}

// Bars follow each other by this much, the count appears while its bar grows.
const BAR_STAGGER = 0.08
const COUNT_DELAY = 0.3

/**
 * Displays answer distribution as a bar chart with motion animation.
 * Each bar height corresponds to answer frequency percentage.
 */
export function AnswerDistributionDisplay({
  answers,
  responses,
  percentages,
  solutions,
  stage,
}: Props) {
  const reveal = useReveal()
  const { t } = useTranslation()

  return (
    <motion.div
      // The bars shrink before an answer below them leaves the projector.
      className={clsx("grid w-full items-end", stage
        ? "min-h-[max(calc(10.4vh-4px),calc(1.5em+24px))] flex-1 gap-2 text-stage-label"
        : "mt-8 h-40 max-w-3xl gap-4 px-2 md:mt-0 md:h-auto md:max-h-[clamp(10rem,28vh,32rem)] md:min-h-16 md:flex-1 [@media(height<40rem)]:md:min-h-14 lg:max-w-[max(48rem,56vw)]")}
      style={{ gridTemplateColumns: `repeat(${answers.length}, ${stage ? "minmax(0, 1fr)" : "1fr"})` }}
      variants={reveal.container(BAR_STAGGER)}
      initial="hidden"
      animate="visible"
    >
      {answers.map((_, key) => (
        <motion.div
          key={key}
          variants={reveal.item()}
          transition={reveal.spring}
          className={clsx("flex h-full flex-col justify-end", stage ? "gap-1" : "gap-2")}
        >
          {/* The answer shape makes each bar identifiable without relying
              on color alone (color-blind safe). The count sits next to them,
              outside the scaled bar, so short bars never clip it. */}
          <span className={clsx("flex shrink-0 items-center justify-center gap-1.5 text-center font-bold text-game-fg", stage
            ? "h-[1.5em] whitespace-nowrap leading-tight"
            : "flex-wrap text-xl lg:flex-nowrap lg:gap-2 lg:text-stage-label lg:leading-tight")}>
            <span role="img" aria-label={answerLabel(key)}
              className={stage ? "size-[0.8em] shrink-0" : "size-4 shrink-0 sm:size-5 lg:size-[clamp(1.125rem,2.6vh,2.25rem)]"}>
              <ShapeIcon colorIndex={key} className="size-full" />
            </span>
            <motion.span
              className={clsx("tabular-nums", stage ? "font-extrabold" : "rounded-lg border-2 border-hairline bg-surface px-1.25 text-field-ink lg:px-1.75")}
              initial={reveal.reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{
                ...reveal.tween(),
                delay: key * BAR_STAGGER + COUNT_DELAY,
              }}
            >
              {responses[key] || 0}
            </motion.span>
            {solutions?.includes(key) && (
              <span role="img" aria-label={t("game:reveal.correctAnswer")}>
                <Check aria-hidden className={stage ? "size-[1em] text-ink" : RIGHT_MARK} />
              </span>
            )}
          </span>
          <motion.div
            data-testid={`distribution-bar-${key}`}
            // A border, because iOS 16.0 draws outlines without the rounded corners.
            className={clsx("origin-bottom", !stage && "rounded-lg", answerColor(key),
              solutions?.length && (solutions.includes(key) ? !stage && "border-2 border-ink" : "opacity-34"),
            )}
            style={{ height: stage
              ? `calc((100% - 1.5em - 4px) * ${(Number.parseFloat(percentages[key]) || 0) / 100})`
              : percentages[key] }}
            initial={reveal.reduced ? false : { scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ ...reveal.tween(0.6), delay: key * BAR_STAGGER }}
          />
        </motion.div>
      ))}
    </motion.div>
  )
}
