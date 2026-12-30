import { EVENTS, TYPE_ANSWER_MAX_CHARS } from "@razzoozle/common/constants"
import { useState } from "react"
import { v7 as uuid } from "uuid"
import { useEvent, useSocket, type SocketContextValue } from "@razzoozle/web/features/game/contexts/socket-context"
import { useAnswerStore, type PendingAnswer } from "../stores/answer"
import { usePlayerStore } from "../stores/player"
import { useQuestionStore } from "../stores/question"
import { monoNow } from "../utils/monoNow"
import type { DraftValue, PhoneQuestion } from "./answers/types"
import { answerState, type AnswerState, usePhoneGame } from "./phoneGame"
import { toPayload } from "./useAnswerDraft"

export interface LiveAnswer {
  state: AnswerState
  synced: boolean
  locked: boolean
  error?: "errors:game.invalidAnswer" | "errors:game.answerTextTooLong"
  send: (v: DraftValue) => boolean
}

type AnswerStore = ReturnType<typeof useAnswerStore.getState>

/** How far the answer to this question is. An answer on its way counts from the tap on. */
export const liveAnswerState = (s: AnswerStore, gameId: string | null, question: number | undefined) => answerState({
  alreadyAnswered: s.gameId === gameId && s.alreadyAnswered,
  answerSaved: s.gameId === gameId && s.answerSaved,
  pending: s.pendingAnswers.some(({ message }) =>
    message.gameId === gameId && question !== undefined && message.data.questionIndex === question - 1),
})

/** Keeps the answer until the server has said something about it. The page sends the same message again. */
export function sendPendingAnswer(socket: SocketContextValue["socket"], { message, sentAt }: PendingAnswer) {
  useAnswerStore.getState().setPendingAnswer({ message, socketId: socket.id, sentAt })
  if (!socket.connected) return
  socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, message)
  // A ping timeout inside emit can buffer this packet. Only the page retries after sync.
  if (socket.sendBuffer?.at(-1)?.data[1] === message) socket.sendBuffer.pop()
}

export function useLiveAnswer(q: PhoneQuestion, questionKey: string): LiveAnswer {
  const { socket } = useSocket()
  const gameId = usePlayerStore((s) => s.gameId)
  const question = useQuestionStore((s) => s.questionStates?.current)
  const synced = usePhoneGame((s) => s.synced)
  const [failure, setFailure] = useState<{ questionKey: string; error: LiveAnswer["error"] }>()

  const forThisQuestion = ({ message }: PendingAnswer) =>
    message.gameId === gameId && question !== undefined && message.data.questionIndex === question - 1
  const selectState = (s: AnswerStore) => liveAnswerState(s, gameId, question)
  const state = useAnswerStore(selectState)

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (error) => {
    if (error !== "errors:game.invalidAnswer") return
    const store = useAnswerStore.getState()
    // A saved answer stays. One that is only pending was rejected and has to
    // leave the queue, also after the next question has already opened.
    const pending = store.pendingAnswers.find(({ message }) => message.gameId === gameId)
    if (!pending) return
    const aboutThisQuestion = forThisQuestion(pending)
    if (aboutThisQuestion && store.gameId === gameId && store.answerSaved) return
    store.takePendingAnswer(pending.message.data.clientMessageId)
    if (!aboutThisQuestion) return
    // The question stays: without an answer the result still shows its tile.
    usePhoneGame.setState(({ own }) => ({ own: own && { ...own, value: null } }))
    setFailure({ questionKey, error })
  })

  function send(value: DraftValue) {
    // Another tap or a reconnect can change the lock before React renders again.
    const session = usePlayerStore.getState()
    if (!gameId || !session.player || session.gameId !== gameId) return false
    if (!question || useQuestionStore.getState().questionStates?.current !== question) return false
    if (!usePhoneGame.getState().synced || selectState(useAnswerStore.getState()) !== "open") return false

    const payload = toPayload(q, value)
    if (!payload) return false
    // Structured answers also use answerText, with separate limits on the server.
    const tooLong = typeof value === "string" && "answerText" in payload && (
      q.type === "type-answer"
        ? Array.from(payload.answerText).length > TYPE_ANSWER_MAX_CHARS
        : new TextEncoder().encode(payload.answerText).byteLength > 400
    )
    if (tooLong) {
      setFailure({ questionKey, error: "errors:game.answerTextTooLong" })
      return false
    }

    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    const message = {
      gameId,
      data: {
        ...payload,
        questionIndex: question - 1,
        clientMessageId: uuid(),
        ...(playerToken ? { playerToken } : {}),
      },
    }
    setFailure(undefined)
    usePhoneGame.setState({ own: { question, data: q, value } })
    sendPendingAnswer(socket, {
      message,
      sentAt: q.serverSeq !== undefined && q.answerDeadlineAtServerMs !== undefined ? monoNow() : undefined,
    })
    return true
  }

  return {
    state, synced, locked: !synced || state !== "open", send,
    error: failure?.questionKey === questionKey ? failure.error : undefined,
  }
}
