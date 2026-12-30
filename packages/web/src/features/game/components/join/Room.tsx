import { EVENTS } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import PinInput from "@razzoozle/web/components/PinInput"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useSearch } from "@tanstack/react-router"
import { CircleAlert, Clock } from "lucide-react"
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

// Must match the server-side invite-code validator (length 6) and the PinInput
// default length, so we only emit once a complete code is entered.
const PIN_LENGTH = 6
// How long to wait for SUCCESS_ROOM (or an error) before surfacing a timeout.
const JOIN_TIMEOUT_MS = 8000

const Room = () => {
  const { socket, isConnected } = useSocket()
  const { join } = usePlayerStore()
  const [invitation, setInvitation] = useState("")
  const [isJoining, setIsJoining] = useState(false)
  const [error, setError] = useState("")
  const [selectAllSignal, setSelectAllSignal] = useState(0)
  const { pin } = useSearch({ from: "/(auth)/" })
  // A linked PIN goes out by itself, once per connection, until the server answers or the player types.
  const linkSentRef = useRef(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { t } = useTranslation()

  const cleanPin = invitation.replace(/\s/gu, "")
  const linkedPin = pin?.replace(/\s/gu, "")
  // The PIN whose answer counts, until it is answered or the player types.
  const attemptRef = useRef<string | null | undefined>(linkedPin)
  const invalid = error === "join:join.unknown" || error === "join:join.incomplete"

  const clearJoinTimeout = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
  }, [])

  const startJoin = useCallback(
    (code: string) => {
      setError("")
      setIsJoining(true)
      clearJoinTimeout()

      // Backstop: if neither SUCCESS_ROOM nor an error arrives, re-enable the
      // form and tell the player so they aren't stuck on a dead spinner.
      timeoutRef.current = setTimeout(() => {
        setIsJoining(false)
        timeoutRef.current = null
        setError("join:joinTimeout")
      }, JOIN_TIMEOUT_MS)

      attemptRef.current = code
      socket.emit(EVENTS.PLAYER.JOIN, code)
      // With an overdue heartbeat Socket.IO keeps the PIN and sends it after the
      // reconnect, in addition to the attempt that belongs to the new connection.
      if (socket.sendBuffer?.at(-1)?.data[1] === code) socket.sendBuffer.pop()
    },
    [clearJoinTimeout, socket],
  )

  const handleJoin = (event?: FormEvent<HTMLFormElement | HTMLButtonElement>) => {
    event?.preventDefault()
    if (isJoining || !isConnected) return
    if (cleanPin.length !== PIN_LENGTH) {
      setError("join:join.incomplete")
      const missing = invitation.padEnd(PIN_LENGTH).indexOf(" ")
      event?.currentTarget.closest("form")?.querySelector<HTMLInputElement>(`[data-pin-digit="${missing}"]`)?.focus()
      return
    }

    startJoin(cleanPin)
  }

  // The server names the PIN it answers. A late answer to a discarded one must not
  // open that room or end the attempt that runs now.
  const isDiscarded = (code?: string) => code && code !== attemptRef.current

  useEvent(EVENTS.GAME.SUCCESS_ROOM, (roomPayload) => {
    if (isDiscarded(roomPayload?.inviteCode)) return
    attemptRef.current = null
    clearJoinTimeout()
    setIsJoining(false)
    // Handle both legacy string payload and new object payload.
    // Store the room details: Username mounts after this handler
    // and would otherwise miss SUCCESS_ROOM (no event replay).
    if (typeof roomPayload === "string") {
      if (roomPayload) {
        join(roomPayload)
      }
      return
    }
    if (roomPayload?.gameId) join(roomPayload.gameId, roomPayload)
  })

  // Unwind the in-flight state so the player can correct the code and retry.
  // After the swap to the name step, Username owns game:errorMessage.
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message, params) => {
    if (isDiscarded(params?.inviteCode)) return
    attemptRef.current = null
    if (!isJoining) {
      toast.error(t([message, "join:joinTimeout"]))
      return
    }
    clearJoinTimeout()
    setIsJoining(false)
    setError(message === "errors:game.notFound" ? "join:join.unknown" : message)
    setSelectAllSignal((count) => count + 1)
  })

  // The answer to a request under way is lost with the connection. A linked PIN
  // is sent again below, a typed one with the button.
  useEffect(() => {
    if (isConnected) return
    linkSentRef.current = false
    if (timeoutRef.current === null) return
    clearJoinTimeout()
    setIsJoining(false)
  }, [isConnected, clearJoinTimeout])

  useEffect(() => {
    if (!isConnected || !linkedPin || linkSentRef.current || attemptRef.current !== linkedPin) {
      return
    }

    linkSentRef.current = true
    if (/^\d{6}$/u.test(linkedPin)) setInvitation(linkedPin)
    startJoin(linkedPin)
  }, [linkedPin, isConnected, startJoin])

  useEffect(() => clearJoinTimeout, [clearJoinTimeout])

  return (
    <form onSubmit={handleJoin}>
      <h1 className="entry-heading">{t("join:join.prompt")}</h1>
      <PinInput
        data-testid="pin-input"
        className="entry-pin"
        placeholder="–"
        value={invitation}
        selectAllSignal={selectAllSignal}
        invalid={invalid}
        errorId={error ? "join-error" : undefined}
        readOnly={isJoining}
        onChange={(value) => {
          attemptRef.current = null
          setInvitation(value)
          setError("")
        }}
      />
      {error && (
        <p id="join-error" className="entry-error" role="alert">
          <CircleAlert aria-hidden />{t([error, "join:joinTimeout"])}
        </p>
      )}
      <Button
        data-testid="join-submit"
        type="submit"
        onClick={handleJoin}
        className="entry-send"
        disabled={isJoining || !isConnected}
        aria-busy={isJoining}
        aria-live="polite"
      >
        {!isConnected ? t("common:reconnecting") : isJoining ? (
          <><Clock aria-hidden />{t("join:join.checking")}</>
        ) : (
          t("join:join.play")
        )}
      </Button>
    </form>
  )
}

export default Room
