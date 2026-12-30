import type { SoloCheckAnswerResponse } from "@razzoozle/common/types/game"
import type { AnswerSubmitPayload } from "@razzoozle/web/features/game/components/answers/types"
import { useTimeBarClock } from "@razzoozle/web/features/game/components/display/TimeBar"
import { PhoneAnswers } from "@razzoozle/web/features/game/phone/answers/PhoneAnswers"
import type { DraftValue } from "@razzoozle/web/features/game/phone/answers/types"
import { PhoneQuestionBoard } from "@razzoozle/web/features/game/phone/PhoneQuestionBoard"
import { PhoneHead } from "@razzoozle/web/features/game/phone/PhoneHead"
import { PhoneSoloFrame } from "@razzoozle/web/features/game/phone/solo/PhoneSoloFrame"
import { useSoloVerdict } from "@razzoozle/web/features/game/phone/solo/useSoloVerdict"
import { emptyDraft, toPayload } from "@razzoozle/web/features/game/phone/useAnswerDraft"
import { usePreviewFrame, type PreviewPayload } from "@razzoozle/web/features/quizz/preview/protocol"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { createFileRoute } from "@tanstack/react-router"
import { useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

interface RunProps {
  payload: PreviewPayload
  verdict: SoloCheckAnswerResponse | null
  onAnswer: (run: number, answer: AnswerSubmitPayload) => void
}

/**
 * One go at the question. The preview clock is visual; interaction sends an answer to the editor.
 */
const Run = ({ payload: { select, index, total, run, playable, right }, verdict: result, onAnswer }: RunProps) => {
  const { t } = useTranslation()
  const clock = useTimeBarClock(select.timeLimit === false || select.type === "micro-lesson" ? 0 : select.time)
  // Mixes the options of pairs and gaps, as in the game.
  const asked = useMemo(() => ({ ...select, slotSeed: String(run) }), [select, run])
  const [value, setValue] = useState<DraftValue>(() => emptyDraft(asked))
  const [sent, setSent] = useState(false)
  // Set at once, so that the second of two quick taps already meets it.
  const busy = useRef(false)

  // The server always adds the solution to a wrong answer, if there is one.
  const unsolved = Boolean(result && !result.correct && !result.poll && !result.correctAnswer?.trim() && !result.dropPin)
  const { marks, outcome, board, status } = useSoloVerdict(asked, value, unsolved ? null : result, { scored: true })

  return (
    <PhoneSoloFrame>
      <PhoneHead current={index + 1} total={total} clock={sent ? null : clock} sound={false} />
      <PhoneQuestionBoard
        question={asked}
        clock={null}
        outcome={unsolved
          ? { tone: "scene", text: <p role="status" className="phone-text pb-4">{t("quizz:preview.noSolution")}</p> }
          : outcome}
      >
        {board || (
          <PhoneAnswers
            question={asked}
            value={value}
            locked={!playable || sent}
            verdict={right ? { correct: true, right } : marks}
            prefix="solo-"
            onChange={setValue}
            onSubmit={(next) => {
              const answer = toPayload(asked, next)
              if (!answer || busy.current) return
              busy.current = true
              setSent(true)
              onAnswer(run, answer)
            }}
          />
        )}
      </PhoneQuestionBoard>
      {status}
    </PhoneSoloFrame>
  )
}

/** The phone in «Ansehen» of the question editor. Without the editor around it, it stays empty. */
const PhoneInEditor = () => {
  const { payload, verdict, answer } = usePreviewFrame("phone")
  useScene("question", "phone")
  return payload && <Run key={payload.run} payload={payload} verdict={verdict} onAnswer={answer} />
}

export const Route = createFileRoute("/party/editor")({
  component: PhoneInEditor,
})
