import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { SoloQuestion } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useAnswersMusic } from "../../hooks/useAnswersMusic"
import { useSoloStore } from "../../stores/solo"
import { hapticError, hapticSuccess, hapticTap } from "../../utils/haptics"
import { useSoundUrl } from "../../utils/sfx"
import { useSfx } from "../../utils/useSfx"
import { loadAnswerField, PhoneAnswers } from "../answers/PhoneAnswers"
import { AnswerBoard, PhoneQuestionBoard } from "../PhoneQuestionBoard"
import { useKeyboard } from "../useKeyboard"
import { toPhoneQuestion, useSoloAnswer } from "./useSoloAnswer"
import { useSoloVerdict } from "./useSoloVerdict"

interface PhoneSoloQuestionProps {
  quizzId: string
  question: SoloQuestion
  /** The last row of the result. Hidden, it keeps the room for it below tiles that are sent with one tap. */
  footer: ReactNode
  /** Takes the place of the last row at any time, such as when the quiz was closed. */
  notice?: ReactNode
}

/** One question that is played alone. The verdict comes onto the same board. */
export function PhoneSoloQuestion({ quizzId, question, footer, notice }: PhoneSoloQuestionProps): JSX.Element {
  const { t } = useTranslation()
  const { mode } = useSoloStore()
  const answer = useSoloAnswer(quizzId, question)
  const { question: asked, value, clock, message, locked, result, entry } = answer
  const { verdict, marks, outcome, board, status } = useSoloVerdict(asked, value, result, {
    missed: entry?.missed,
    empty: entry?.missed || (entry?.answerId ?? entry?.answerIds ?? entry?.answerText) === undefined,
    // An assignment keeps the solution back until it is closed.
    hidden: mode === "assignment",
    scored: mode === "ranked",
  })

  const pop = useSfx(useSoundUrl("answersSound"), 0.1)
  const success = useSfx(useSoundUrl("results"), 0.2)
  const failure = useSfx(useSoundUrl("boump"), 0.3)
  const loud = asked.media?.type === MEDIA_TYPES.AUDIO || asked.media?.type === MEDIA_TYPES.VIDEO
  useAnswersMusic(Boolean(clock && !clock.paused) && !loud)

  const told = useRef(false)
  useEffect(() => {
    if (!verdict || told.current) return
    told.current = true
    if (verdict === "right") {
      success()
      hapticSuccess()
    } else if (verdict === "wrong" || verdict === "missed") {
      failure()
      hapticError()
    }
  }, [verdict, success, failure])

  // The field stays as it is while the clock ticks.
  const latest = useRef({ answer, pop })
  latest.current = { answer, pop }
  const field = useMemo(() => {
    const touch = () => {
      latest.current.pop()
      hapticTap()
    }
    return (
      <PhoneAnswers
        question={asked}
        value={value}
        locked={locked}
        verdict={marks}
        prefix="solo-"
        onChange={next => {
          // Letters and the slider come in many small steps.
          if (Array.isArray(next)) touch()
          latest.current.answer.setValue(next)
        }}
        onSubmit={next => {
          touch()
          latest.current.answer.submit(next)
        }}
      />
    )
  }, [asked, value, locked, marks])

  const waiting = message !== undefined && !result
  // These have no row of their own. Its room is kept, so that no tile moves with the verdict. A low window needs it.
  const { height } = useKeyboard()
  const single = height >= 480 &&
    (asked.type === undefined || asked.type === "choice" || asked.type === "boolean" || asked.type === "poll")
  const extra = notice ?? (waiting ? (
    <Button type="button" className="phone-button ml-auto" data-testid="solo-check-retry" onClick={() => answer.retry()}>
      {t("game:phone.solo.sendAgain")}
    </Button>
  ) : (result || single) && footer)

  return (
    <>
      <PhoneQuestionBoard
        question={asked}
        // A text to read has no clock.
        clock={asked.type === "micro-lesson" ? null : clock}
        extra={extra}
        note={waiting && <p role="status" className="phone-text pb-4">{t(message)}</p>}
        outcome={outcome}
      >
        {board || field}
      </PhoneQuestionBoard>
      {status}
    </>
  )
}

/** The time to read a question before its answers open. */
export function PhoneSoloReading({ question }: { question: SoloQuestion }): JSX.Element {
  const { t } = useTranslation()
  const show = useSfx(useSoundUrl("show"), 0.5)
  const { type, media, submittedBy, cooldown } = question
  const asked = useMemo(() => ({
    ...toPhoneQuestion(question),
    // Sound and video start with the answers.
    media: media?.type === MEDIA_TYPES.IMAGE ? media : undefined,
  }), [question, media])

  const [seconds, setSeconds] = useState(cooldown)
  useEffect(() => {
    const id = setInterval(() => setSeconds(left => Math.max(0, left - 1)), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => { show() }, [show])
  useEffect(() => {
    // A field that did not load now is asked for again with the answers.
    loadAnswerField(type).catch(() => {})
  }, [type])

  return (
    <PhoneQuestionBoard question={asked} clock={{ seconds, total: cooldown, endsAt: undefined }}>
      <AnswerBoard
        // The same lower field as PhoneRead.
        below={
          <div className="phone-bleed flex flex-col justify-end gap-3 bg-brand-primary px-5 py-5 text-primary-contrast-text">
            <p className="phone-word">{t("game:phone.read.title")}</p>
            <p className="phone-text">{t("game:phone.read.soon")}</p>
            {submittedBy && <p className="text-base">{t("game:submittedBy", { name: submittedBy })}</p>}
          </div>
        }
      />
    </PhoneQuestionBoard>
  )
}
