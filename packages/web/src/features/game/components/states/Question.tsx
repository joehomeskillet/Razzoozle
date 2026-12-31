import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { TimeBar, useTimeBarClock } from "../display/TimeBar"
import { useQuestionStore } from "../../stores/question"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { motion } from "motion/react"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { QuestionStage, useStageBoard } from "../stage/QuestionStage"

interface Props {
  data: CommonStatusDataMap["SHOW_QUESTION"]
}

const Question = ({
  data: { question, media, cooldown, submittedBy },
}: Props) => {
  const sfxShow = useSfx(useSoundUrl("show"), 0.5)
  const { t } = useTranslation()
  const reveal = useReveal()
  const beamertafel = useStageBoard()

  const clock = useTimeBarClock(cooldown)
  const progress = useQuestionStore((s) => s.questionStates)

  useEffect(() => {
    sfxShow()
  }, [sfxShow])

  // Preload the CURRENT question image so it is already cached when the answer
  // screen (Answers.tsx) renders the same media. No next-question look-ahead —
  // the SHOW_QUESTION payload carries no hint about the upcoming question.
  const imageUrl =
    media?.type === MEDIA_TYPES.IMAGE ? media.url : undefined
  useEffect(() => {
    if (!imageUrl) return
    const img = new Image()
    img.src = imageUrl
  }, [imageUrl])

  const mediaNode =
    media?.type === MEDIA_TYPES.IMAGE ? (
      <QuestionMedia media={media} alt={question} reserveImageSpace />
    ) : undefined

  return (
    <QuestionStage
      question={question}
      media={mediaNode}
      mediaType={beamertafel ? media?.type : undefined}
      beamertafel={beamertafel}
      byline={beamertafel && submittedBy && t("game:submittedBy", { name: submittedBy })}
      animateQuestion
      timeBar={<TimeBar {...clock} placement={beamertafel ? "stage-header" : "stage"} label={progress && <span>{t("game:hud.questionOf", { current: progress.current, total: progress.total })}</span>} />}
    >
      {!beamertafel && submittedBy && (
        <motion.p
          className="text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label"
          initial={reveal.reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={reveal.spring}
        >
          {t("game:submittedBy", { name: submittedBy })}
        </motion.p>
      )}
    </QuestionStage>
  )
}

export default Question
