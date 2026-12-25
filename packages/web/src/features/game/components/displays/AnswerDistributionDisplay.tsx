import { ShapeIcon } from "@razzoozle/web/features/game/components/AnswerButton"
import {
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
}: Props) {
  const reveal = useReveal()
  const { t } = useTranslation()

  return (
    <motion.div
      className={`mt-8 grid h-40 w-full max-w-3xl items-end gap-4 px-2 lg:h-[clamp(10rem,28vh,32rem)]`}
      style={{ gridTemplateColumns: `repeat(${answers.length}, 1fr)` }}
      variants={reveal.container(BAR_STAGGER)}
      initial="hidden"
      animate="visible"
    >
      {answers.map((_, key) => (
        <motion.div
          key={key}
          variants={reveal.item()}
          transition={reveal.spring}
          className="flex h-full flex-col justify-end gap-2"
        >
          {/* Answer shape + letter make each bar identifiable without relying
              on color alone (color-blind safe). The count sits next to them,
              outside the scaled bar, so short bars never clip it. */}
          <span className="flex shrink-0 flex-wrap items-center justify-center gap-1.5 text-center text-xl font-bold text-[color:var(--game-fg)] drop-shadow-md lg:gap-2 lg:text-[clamp(1.25rem,3vh,2.5rem)]">
            <ShapeIcon
              colorIndex={key}
              className="size-4 shrink-0 sm:size-5 lg:size-[clamp(1.125rem,2.6vh,2.25rem)]"
            />
            <span>{answerLabel(key)}</span>
            <motion.span
              className="text-field-ink rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-1.5 tabular-nums lg:px-2"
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
                <Check aria-hidden className="size-5 shrink-0 rounded-full bg-state-correct p-0.5 text-state-correct-text lg:size-7" />
              </span>
            )}
          </span>
          <motion.div
            data-testid={`distribution-bar-${key}`}
            className={clsx("origin-bottom rounded-md", answerColor(key),
              solutions?.length && !solutions.includes(key) && "opacity-55",
            )}
            style={{ height: percentages[key] }}
            initial={reveal.reduced ? false : { scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ ...reveal.tween(0.6), delay: key * BAR_STAGGER }}
          />
        </motion.div>
      ))}
    </motion.div>
  )
}
