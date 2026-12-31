import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type Status } from "@razzoozle/common/types/game/status"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { useEffect, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useAudioUnlock } from "../hooks/useAudioUnlock"
import { useWakeLock } from "../hooks/useWakeLock"
import { useAnswerStore } from "../stores/answer"
import { usePlayerStore } from "../stores/player"
import { useQuestionStore } from "../stores/question"
import { preloadFirstCorrectSound } from "../utils/firstCorrectSound"
import { ConnectionNotice } from "./ConnectionNotice"
import { usePhoneGame } from "./phoneGame"
import { phoneScene } from "./phoneStates"
import { liveAnswerState } from "./useLiveAnswer"

interface PhoneFrameProps {
  /** None while connecting and once the game is gone. */
  statusName?: Status
  /** Read out for the views that do not speak for themselves. */
  announcement: string
  children: ReactNode
}

/** The frame of the live game on a phone. It owns the height, the safe areas, the scene and the connection notice. */
export function PhoneFrame({ statusName, announcement, children }: PhoneFrameProps): JSX.Element {
  const { t } = useTranslation()
  const { isConnected } = useSocket()
  const gameId = usePlayerStore((s) => s.gameId)
  const { questionStates, setQuestionStates } = useQuestionStore()
  const synced = usePhoneGame((s) => s.synced)
  const feedback = usePhoneGame((s) => s.feedback)
  const open = useAnswerStore((s) => liveAnswerState(s, gameId, questionStates?.current) === "open")
  const answering = statusName === STATUS.SELECT_ANSWER
  // WAIT also stands for "answer given", while the question is still open in front.
  const lobby = usePlayerStore((s) => s.status?.name === STATUS.WAIT && s.status.data.text === "game:waitingForPlayers")
  const quiet = statusName === STATUS.PAUSED || statusName === STATUS.SHOW_START || (statusName === STATUS.WAIT && lobby)
  // After the end there is nothing left to answer, and the server may have closed the game.
  const playing = statusName !== undefined && statusName !== STATUS.FINISHED

  useScene(phoneScene(statusName), "phone")
  useWakeLock(playing)
  useAudioUnlock()
  // The result that may need it comes next, and the lobby stays light.
  useEffect(() => {
    if (answering) preloadFirstCorrectSound()
  }, [answering])

  useEvent(EVENTS.GAME.UPDATE_QUESTION, setQuestionStates)
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => usePhoneGame.setState({ feedback: { text: t(message), error: true } }))
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => usePhoneGame.setState({ feedback: null }), 3000)
    return () => clearTimeout(timer)
  }, [feedback])

  return (
    <section
      data-audience="player"
      // Takes the focus when a view that covered the game closes.
      tabIndex={-1}
      className="flex h-dvh w-full touch-pan-y touch-pinch-zoom flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] outline-none"
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>
      {playing ? (
        <ConnectionNotice connected={isConnected} synced={synced} canAnswer={answering && open} quiet={quiet}>
          {children}
        </ConnectionNotice>
      ) : children}
      {/* A line of its own would move the open answers. */}
      {feedback && !(feedback.inItems && answering) && (
        <p role={feedback.error ? "alert" : "status"} className="shrink-0 bg-surface px-5 py-2 text-base font-medium wrap-anywhere text-ink">
          {feedback.text}
        </p>
      )}
    </section>
  )
}
