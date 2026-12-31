import { isUnscoredQuestionType, MEDIA_TYPES, type Team } from "@razzoozle/common/constants"
import { useMemo, useRef, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useAnswersMusic } from "../../hooks/useAnswersMusic"
import { usePlayerStore } from "../../stores/player"
import { useQuestionStore } from "../../stores/question"
import { hapticTap } from "../../utils/haptics"
import { useSoundUrl } from "../../utils/sfx"
import { useSfx } from "../../utils/useSfx"
import { PhoneAnswers } from "../answers/PhoneAnswers"
import type { PhoneQuestion as Question, PhoneSelection } from "../answers/types"
import { usePhoneGame } from "../phoneGame"
import { PhoneHead } from "../PhoneHead"
import { PhoneQuestionBoard } from "../PhoneQuestionBoard"
import { useAnswerClock } from "../useAnswerClock"
import { useAnswerDraft } from "../useAnswerDraft"
import { useLiveAnswer } from "../useLiveAnswer"

interface PhoneQuestionProps {
  data: PhoneSelection
  band?: Team
  /** Adds the row of a game world to the question. Without it the question stands alone. */
  withItems?: (question: (items: ReactNode) => ReactNode) => ReactNode
}

/** The question of the live game while the answers are open. */
export function PhoneQuestion({ data, band, withItems }: PhoneQuestionProps): JSX.Element {
  const { t } = useTranslation()
  const gameId = usePlayerStore((s) => s.gameId)
  const username = usePlayerStore((s) => s.player?.username)
  const totalPlayers = usePlayerStore((s) => s.totalPlayers)
  const progress = useQuestionStore((s) => s.questionStates)
  const number = progress?.current
  // The same for every repeat of this question, and different for every neighbour.
  const questionKey = JSON.stringify([gameId, username, number])
  const question = useMemo<Question>(() => ({ ...data, slotSeed: questionKey }), [data, questionKey])
  const { type, media, bonus, practice } = data

  const clock = useAnswerClock(data)
  const answered = usePhoneGame((s) => s.answered?.question === number ? s.answered : null)
  const { value, setValue } = useAnswerDraft(question, questionKey)
  const { state, locked, send } = useLiveAnswer(question, questionKey)
  const offline = locked && state === "open"
  const sending = state === "pending"

  const pop = useSfx(useSoundUrl("answersSound"), 0.1)
  // The clip of the question itself plays alone.
  useAnswersMusic(media?.type !== MEDIA_TYPES.AUDIO && media?.type !== MEDIA_TYPES.VIDEO)

  // The field stays as it is while the clock ticks.
  const latest = useRef({ pop, send, setValue })
  latest.current = { pop, send, setValue }
  const field = useMemo(() => {
    const touch = () => {
      latest.current.pop()
      hapticTap()
    }
    return (
      <PhoneAnswers
        question={question}
        value={value}
        locked={locked}
        offline={offline}
        sending={sending}
        prefix=""
        onChange={(next) => {
          // Letters, the slider and the pin come in many small steps.
          if (Array.isArray(next)) touch()
          latest.current.setValue(next)
        }}
        onSubmit={(next) => { if (latest.current.send(next)) touch() }}
      />
    )
  }, [question, value, locked, offline, sending])

  // A text to read has neither a clock nor a count.
  const reading = type === "micro-lesson"
  const board = (items?: ReactNode) => (
    <>
      <PhoneHead current={number} total={progress?.total} clock={reading ? null : clock} />
      <PhoneQuestionBoard
        question={question}
        clock={null}
        progress={reading || clock || !answered ? undefined : { current: answered.count, total: totalPlayers ?? data.totalPlayer }}
        band={band}
        counts={practice ? t("game:phone.question.practice")
          : bonus && !isUnscoredQuestionType(type) ? t("game:phone.question.double") : undefined}
        extra={items}
      >
        {field}
      </PhoneQuestionBoard>
    </>
  )
  return <>{withItems ? withItems(board) : board()}</>
}
