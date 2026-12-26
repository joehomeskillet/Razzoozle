import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import CircularTimer from "@razzoozle/web/features/game/components/CircularTimer"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { motion } from "motion/react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { QuestionStage } from "../stage/QuestionStage"

interface Props {
  data: CommonStatusDataMap["SHOW_QUESTION"]
}

const Question = ({
  data: { question, media, cooldown, submittedBy },
}: Props) => {
  const sfxShow = useSfx(useSoundUrl("show"), 0.5)
  const { t } = useTranslation()
  const reveal = useReveal()

  // UI-only local countdown to drive the circular timer (this presenter view
  // gets no per-second COOLDOWN broadcast, only the initial `cooldown` total).
  // Purely cosmetic — scoring is server-authoritative and untouched.
  const [remaining, setRemaining] = useState(cooldown)

  useEffect(() => {
    setRemaining(cooldown)
    const id = setInterval(() => {
      setRemaining((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)

    return () => clearInterval(id)
  }, [cooldown])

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
      animateQuestion
      hud={
        <div className="flex justify-center">
          <CircularTimer
            seconds={remaining}
            total={cooldown}
            size={140}
            className="lg:size-[clamp(8.75rem,18vh,13.75rem)]!"
          />
        </div>
      }
    >
      {submittedBy && (
        <motion.p
          className="text-center text-sm font-medium text-field-ink/70 lg:text-stage-label lg:text-field-ink"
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
