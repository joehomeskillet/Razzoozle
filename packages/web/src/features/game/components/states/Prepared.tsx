import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { ShapeIcon } from "@razzoozle/web/features/game/components/AnswerButton"
import {
  ANSWER_TILE_SURFACE,
  answerColor,
} from "@razzoozle/web/features/game/utils/answers"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import clsx from "clsx"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  data: CommonStatusDataMap["SHOW_PREPARED"]
}

// Discrete-option types that preview as the answer-tile grid.
const TILE_TYPES = ["choice", "boolean", "multiple-select", "poll"]
const TEXT_TYPES = ["type-answer", "mathematik", "word-cloud", "brainstorm", "fill-blank"]
const CHIP_TYPES = ["sentence-builder", "wortarten", "matching"]

const Prepared = ({ data: { totalAnswers, questionNumber, type } }: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  const tileGrid = (n: number) => (
    <motion.div
      className={clsx("grid w-60 grid-cols-2 gap-4 p-5 md:w-60", n > 2 && "aspect-square", ANSWER_TILE_SURFACE)}
      variants={reveal.pop(0.92)}
      transition={reveal.spring}
    >
      {Array.from({ length: Math.max(1, n) }).map((_, key) => (
        <div
          key={key}
          className={clsx(
            "button flex aspect-square h-full w-full items-center justify-center rounded-2xl border border-[var(--border-hairline)]",
            answerColor(key),
          )}
        >
          <ShapeIcon colorIndex={key} className="size-8" />
        </div>
      ))}
    </motion.div>
  )

  const sliderMini = (
    <motion.div
      aria-hidden="true"
      data-testid="prepared-slider"
      variants={reveal.pop(0.92)}
      transition={reveal.spring}
      className={`flex aspect-[5/2] w-60 items-center px-6 ${ANSWER_TILE_SURFACE}`}
    >
      <div className="relative h-2 w-full rounded-full bg-surface-4 supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--surface-muted)]/25">
        <span className="absolute top-1/2 left-1/2 size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--border-hairline)] bg-[var(--color-accent)] shadow-[var(--shadow-flat)]" />
      </div>
    </motion.div>
  )

  const textMini = (
    <motion.div
      aria-hidden="true"
      variants={reveal.pop(0.92)}
      transition={reveal.spring}
      className={`flex aspect-[5/2] w-60 items-center gap-2 px-6 ${ANSWER_TILE_SURFACE}`}
    >
      <span className="h-3 w-2/3 rounded-full bg-surface-5 supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--surface-muted)]/30" />
      <motion.span
        className="h-7 w-0.5 rounded bg-[var(--color-accent)]"
        animate={reveal.reduced ? undefined : { opacity: [1, 0.2, 1] }}
        transition={{ duration: 1, repeat: Infinity }}
      />
    </motion.div>
  )

  const chipsMini = (
    <motion.div
      aria-hidden="true"
      variants={reveal.pop(0.92)}
      transition={reveal.spring}
      className={`flex aspect-[5/2] w-60 flex-wrap content-center items-center justify-center gap-2 p-4 ${ANSWER_TILE_SURFACE}`}
    >
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={clsx(
            "h-6 rounded-full border border-[var(--border-hairline)] shadow-[var(--shadow-flat)]",
            i % 2 === 0 ? "w-10 bg-white" : "w-14 bg-[var(--color-accent)]",
          )}
        />
      ))}
    </motion.div>
  )

  // Sequencing: numbered chip stack previews ordered items (1…n).
  const sequencingMini = (
    <motion.div
      aria-hidden="true"
      variants={reveal.pop(0.92)}
      transition={reveal.spring}
      className={`flex aspect-[5/2] w-60 flex-wrap content-center items-center justify-center gap-2 p-4 ${ANSWER_TILE_SURFACE}`}
    >
      {[1, 2, 3, 4].map((n) => (
        <span
          key={n}
          className="inline-flex h-8 min-w-8 items-center justify-center rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-white px-2 text-sm font-bold tabular-nums text-answer-text shadow-[var(--shadow-flat)]"
        >
          {n}
        </span>
      ))}
    </motion.div>
  )

  // Types without a mini of their own show their type icon.
  const TypeIcon = type && TYPE_META_BY_ID[type]?.icon

  const preview = () => {
    if (type === "slider") return sliderMini
    if (type && TEXT_TYPES.includes(type)) return textMini
    if (type && CHIP_TYPES.includes(type)) return chipsMini
    if (type === "sequencing") return sequencingMini
    if (type && TILE_TYPES.includes(type))
      return tileGrid(totalAnswers > 0 ? totalAnswers : 4)
    if (TypeIcon)
      return (
        <motion.div
          aria-hidden="true"
          variants={reveal.pop(0.92)}
          transition={reveal.spring}
          className={clsx("flex aspect-[5/2] w-60 items-center justify-center text-field-ink", ANSWER_TILE_SURFACE)}
        >
          <TypeIcon className="size-14" />
        </motion.div>
      )
    // Fallback when type is absent (older payloads): previous behaviour.
    return totalAnswers > 0 ? tileGrid(totalAnswers) : sliderMini
  }

  return (
    <motion.section
      className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      <motion.h2
        className="mb-[var(--game-space-6)] text-center text-3xl font-bold text-[color:var(--game-fg)] md:text-4xl lg:text-[clamp(2rem,4.5vh,5rem)]"
        variants={reveal.item()}
        transition={reveal.spring}
      >
        {`${t("game:questionPrefix")} ${questionNumber}`}
      </motion.h2>
      {preview()}
    </motion.section>
  )
}

export default Prepared
