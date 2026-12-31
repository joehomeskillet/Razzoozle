import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { ShapeIcon } from "@razzoozle/web/features/game/components/AnswerButton"
import {
  ANSWER_TILE_SURFACE,
  STAGE_TITLE,
  answerColor,
} from "@razzoozle/web/features/game/utils/answers"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import clsx from "clsx"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { useStageBoard } from "../stage/QuestionStage"
import StageBoard from "../stage/StageBoard"
import { useQuestionStore } from "../../stores/question"

interface Props {
  data: CommonStatusDataMap["SHOW_PREPARED"]
}

// Discrete-option types that preview as the answer-tile grid.
const TILE_TYPES = ["choice", "boolean", "multiple-select", "poll"]
const TEXT_TYPES = ["type-answer", "mathematik", "word-cloud", "brainstorm", "fill-blank"]
const CHIP_TYPES = ["sentence-builder", "wortarten", "matching"]

// Measured in em, so the whole preview grows with the letters of the stage.
const PREVIEW = "w-[15em] text-base lg:text-stage-label"
const MINI = `flex aspect-[5/2] ${PREVIEW} ${ANSWER_TILE_SURFACE}`

const Prepared = ({ data: { totalAnswers, questionNumber, type } }: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()
  const beamertafel = useStageBoard()
  const progress = useQuestionStore(s => s.questionStates)
  const heading = beamertafel && progress?.current === questionNumber && progress.total >= questionNumber
    ? t("game:hud.questionOf", { current: questionNumber, total: progress.total })
    : `${t("game:questionPrefix")} ${questionNumber}`
  const mini = beamertafel ? "flex w-[15em] max-w-full text-[length:max(1rem,1.91vw)]" : MINI

  const tileGrid = (n: number) => (
    <motion.div
      aria-hidden="true"
      className={beamertafel
        ? "flex min-h-0 flex-1 gap-[1.2vw] py-1"
        : clsx("grid grid-cols-2 gap-[1em] p-[1.25em]", PREVIEW, n > 2 && "aspect-square", ANSWER_TILE_SURFACE)}
      variants={reveal.pop(0.92)}
      transition={reveal.spring}
    >
      {Array.from({ length: Math.max(1, n) }).map((_, key) => (
        <div
          key={key}
          className={clsx(
            "flex items-center justify-center",
            beamertafel ? "w-[21vw] min-w-0" : "button aspect-square h-full w-full rounded-theme border-2 border-ink",
            answerColor(key),
          )}
        >
          <ShapeIcon colorIndex={key} className={beamertafel ? "size-[min(7vh,8vw)]" : "size-[2em]"} />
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
      className={`${mini} items-center ${beamertafel ? "grow" : "px-[1.5em]"}`}
    >
      <div className={clsx("relative h-[0.5em] w-full bg-surface-4", !beamertafel && "supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--surface-muted)]/25")}>
        <span className={clsx(
          "absolute top-1/2 left-1/2 size-[1.75em] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-hairline",
          beamertafel ? "bg-surface" : "bg-accent",
        )} />
      </div>
    </motion.div>
  )

  const textMini = (
    <motion.div
      aria-hidden="true"
      variants={reveal.pop(0.92)}
      transition={reveal.spring}
      className={`${mini} items-center gap-[0.5em] ${beamertafel ? "grow" : "px-[1.5em]"}`}
    >
      <span className={clsx("h-[0.75em] w-2/3 bg-surface-5", !beamertafel && "supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--surface-muted)]/30")} />
      <motion.span
        className={clsx("h-[1.75em] w-[0.125em] rounded", beamertafel ? "bg-surface" : "bg-accent")}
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
      className={`${mini} flex-wrap content-center items-center gap-[0.5em] ${beamertafel ? "grow" : "justify-center p-[1em]"}`}
    >
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={clsx(
            "h-[1.5em] rounded-theme border-2 border-hairline",
            i % 2 === 0 ? "w-[2.5em] bg-surface-2" : clsx("w-[3.5em]", beamertafel ? "bg-surface" : "bg-accent"),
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
      className={`${mini} flex-wrap content-center items-center gap-[0.5em] ${beamertafel ? "grow" : "justify-center p-[1em]"}`}
    >
      {[1, 2, 3, 4].map((n) => (
        <span
          key={n}
          className={clsx(
            "inline-flex size-[2.25em] items-center justify-center rounded-theme border-2 border-hairline bg-surface-2 font-bold tabular-nums text-field-ink",
            !beamertafel && "text-[0.875em] lg:text-[1em]",
          )}
        >
          {n}
        </span>
      ))}
    </motion.div>
  )

  // Types without a mini of their own show their type icon.
  const meta = type && TYPE_META_BY_ID[type]
  const TypeIcon = meta && meta.icon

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
          className={`${mini} items-center ${beamertafel ? "grow" : "justify-center text-field-ink"}`}
        >
          <TypeIcon className="size-[3.5em]" />
        </motion.div>
      )
    // Fallback when type is absent (older payloads): previous behaviour.
    return totalAnswers > 0 ? tileGrid(totalAnswers) : sliderMini
  }

  if (beamertafel) {
    return (
      <motion.section
        className="-mx-4 -mt-2 -mb-4 flex min-h-0 flex-1 flex-col [&>.stage-board]:before:hidden"
        variants={reveal.container()}
        initial="hidden"
        animate="visible"
      >
        <StageBoard
          bleed={false}
          tone="split"
          above={<h2 className="mt-auto text-stage-hero leading-tight font-extrabold">{heading}</h2>}
          below={<>
            {meta && <p className="text-[length:max(1rem,1.91vw)] font-semibold">{t(meta.labelKey)}</p>}
            {preview()}
          </>}
        />
      </motion.section>
    )
  }

  return (
    <motion.section
      className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      <motion.h2
        className={`mb-8 ${STAGE_TITLE}`}
        variants={reveal.item()}
        transition={reveal.spring}
      >
        {heading}
      </motion.h2>
      {preview()}
    </motion.section>
  )
}

export default Prepared
