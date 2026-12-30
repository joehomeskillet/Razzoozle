import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import Markdown from "@razzoozle/web/components/Markdown"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { useEffect, useState, type JSX } from "react"
import { useTranslation } from "react-i18next"
import { AnswerRing } from "../AnswerRing"
import { Board } from "../Board"
import { FitText } from "../FitText"
import { PhoneHead } from "../PhoneHead"
import { AnswerBoard, PhoneQuestionBoard } from "../PhoneQuestionBoard"

type ReadData = CommonStatusDataMap["SHOW_QUESTION"] | CommonStatusDataMap["SHOW_PREPARED"]

function isQuestion(data: ReadData): data is CommonStatusDataMap["SHOW_QUESTION"] {
  return "question" in data
}

/**
 * Reading time. The clock is the reading cooldown and runs even when the
 * later answer has no time limit. SHOW_PREPARED has no question yet.
 * The lower band is primary: Board has no split tone for that.
 */
export function PhoneRead({ data }: { data: ReadData }): JSX.Element {
  const { t } = useTranslation()
  const question = isQuestion(data) ? data : null
  const cooldown = question?.cooldown
  const [seconds, setSeconds] = useState(cooldown ?? 0)
  const progress = useQuestionStore((s) => s.questionStates)
  const current = progress?.current
  const total = progress?.total
  const numbered = current !== undefined && total !== undefined
  // Sound and video wait for the answers, as in Question.
  const picture = question?.media?.type === MEDIA_TYPES.IMAGE ? question.media : undefined
  const clock = { seconds, total: cooldown ?? 0, endsAt: undefined }

  useEffect(() => {
    if (cooldown === undefined) return
    setSeconds(cooldown)
    const id = setInterval(() => setSeconds((left) => (left > 0 ? left - 1 : 0)), 1000)
    return () => clearInterval(id)
  }, [cooldown])

  const reading = question !== null
  const show = useSfx(useSoundUrl("show"), 0.5)
  useEffect(() => { if (reading) show() }, [reading, show])

  const below = (
    <div className="phone-bleed flex flex-col justify-end gap-3 bg-brand-primary px-5 py-5 text-primary-contrast-text">
      <p className="phone-word">{t("game:phone.read.title")}</p>
      <p className="phone-text">
        {t("game:phone.read.soon")}
        {question?.bonus ? ` ${t("game:phone.read.bonus")}` : ""}
        {question?.practice ? ` ${t("game:phone.read.practice")}` : ""}
      </p>
      {question?.submittedBy && <p className="text-base">{t("game:submittedBy", { name: question.submittedBy })}</p>}
    </div>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PhoneHead current={numbered ? current : undefined} total={numbered ? total : undefined} />
      {question && picture ? (
        // The same place as beside the answers, so nothing jumps when they come.
        <PhoneQuestionBoard question={{ question: question.question, media: picture }} clock={clock}>
          <AnswerBoard below={below} />
        </PhoneQuestionBoard>
      ) : <Board
        tone="scene"
        landscape={false}
        above={question ? (
          <>
            <h1 data-testid="question-text" className="phone-question mb-auto min-w-0">
              <Markdown>{question.question}</Markdown>
            </h1>
            <AnswerRing clock={clock} />
          </>
        ) : (
          <FitText as="h1" text={t("game:phone.read.look")} max={104} min={32} className="font-extrabold leading-none" />
        )}
        below={below}
      />}
    </div>
  )
}
