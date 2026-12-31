import { EVENTS } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import PinInput from "@razzoozle/web/components/PinInput"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useKeyboard } from "@razzoozle/web/features/game/phone/useKeyboard"
import { type PendingRoom, usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { holdReloadForJoin } from "@razzoozle/web/features/game/utils/swAutoReload"
import { useSearch } from "@tanstack/react-router"
import { CircleAlert } from "lucide-react"
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import Username from "./Username"
import "./join.css"

const PhoneNotice = lazy(() => import("@razzoozle/web/features/game/phone/PhoneNotice")
  .then(({ PhoneNotice }) => ({ default: PhoneNotice })))
const COMPLETE_PIN = /^\d{6}$/u
const JOIN_TIMEOUT_MS = 8000

const Room = () => {
  const { socket, isConnected } = useSocket()
  const { player, join, reset } = usePlayerStore()
  const { pin } = useSearch({ from: "/(auth)/" })
  const [invitation, setInvitation] = useState(() => {
    const linkedPin = pin?.replace(/\s/gu, "") ?? ""
    return COMPLETE_PIN.test(linkedPin) ? linkedPin : ""
  })
  const [request, setRequest] = useState<{ code: string } | null>(null)
  const [error, setError] = useState("")
  const [selectAllSignal, setSelectAllSignal] = useState(0)
  const [blocked, setBlocked] = useState<PendingRoom["joinBlocked"]>()
  const pinEntry = useRef<HTMLDivElement>(null)
  const notice = useRef<HTMLDivElement>(null)
  const { open: keyboardOpen } = useKeyboard()
  // Auto-send an unanswered PIN once per connection.
  const attempt = useRef(player ? "" : invitation)
  const sendState = useRef<"ready" | "sent" | "timedOut">("ready")
  const { t, ready } = useTranslation(blocked ? "game" : "common", { useSuspense: false })
  const invalid = error === "errors:game.notFound"
  const joining = Boolean(invitation || player)

  useLayoutEffect(() => {
    if (!joining) return
    holdReloadForJoin(true)
    return () => holdReloadForJoin(false)
  }, [joining])

  const sendPin = useCallback((retry = false) => {
    const code = attempt.current
    if (!isConnected || !code || sendState.current !== (retry ? "timedOut" : "ready")) return
    sendState.current = "sent"
    setError("")
    setRequest({ code })
    socket.emit(EVENTS.PLAYER.JOIN, code)
    // Socket.IO may buffer on an overdue heartbeat despite reporting connected.
    const packet = socket.sendBuffer?.at(-1)
    if (packet?.data[0] === EVENTS.PLAYER.JOIN && packet.data[1] === code) socket.sendBuffer.pop()
  }, [isConnected, socket])

  const changePin = (value: string) => {
    const code = value.replace(/\s/gu, "")
    if (code && code === attempt.current && sendState.current === "sent" && !error) return
    setRequest(null)
    setInvitation(value)
    setError("")
    sendState.current = "ready"
    attempt.current = COMPLETE_PIN.test(code) ? code : ""
    sendPin()
  }

  // The server names the PIN it answers. A late answer to a discarded one must not
  // open that room or end the attempt that runs now.
  const isDiscarded = (code?: string) => code && code !== attempt.current

  useEvent(EVENTS.GAME.SUCCESS_ROOM, (roomPayload) => {
    if (!attempt.current || isDiscarded(roomPayload?.inviteCode)) return
    attempt.current = ""
    setRequest(null)
    setError("")
    // Capture the optional hint synchronously, before mounting the name field.
    const hint = roomPayload?.joinBlocked
    if (hint === "full" || hint === "locked") {
      setBlocked(hint)
      return
    }
    setBlocked(undefined)
    if (typeof roomPayload === "string") {
      if (roomPayload) join(roomPayload)
    } else if (roomPayload?.gameId) {
      join(roomPayload.gameId, roomPayload)
    }
  })

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message, params) => {
    if (player || isDiscarded(params?.inviteCode)) return
    if (!attempt.current) {
      toast.error(t([message, "join:joinTimeout"]))
      return
    }
    attempt.current = ""
    setRequest(null)
    setBlocked(undefined)
    setError(message)
    if (message === "errors:game.notFound") setSelectAllSignal((count) => count + 1)
  })

  useEffect(() => {
    if (isConnected) {
      if (!player) sendPin()
    } else {
      sendState.current = "ready"
      setRequest(null)
    }
  }, [isConnected, player, sendPin])

  useEffect(() => {
    if (!request) return
    const timer = setTimeout(() => {
      if (request.code !== attempt.current) return
      sendState.current = "timedOut"
      setRequest(null)
      setBlocked(undefined)
      setError("join:joinTimeout")
    }, JOIN_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [request])

  useLayoutEffect(() => {
    const entry = notice.current?.closest(".entry")
    entry?.setAttribute("data-join-blocked", "")
    return () => entry?.removeAttribute("data-join-blocked")
  }, [blocked])

  if (blocked) {
    const loading = <p role="status">{t("common:loading")}</p>
    return (
      <div ref={notice} className="flex min-h-0 w-full flex-1 flex-col">
        <Suspense fallback={loading}>
          {ready ? (
            <PhoneNotice
              id={blocked}
              onAction={() => {
                if (!attempt.current) changePin(invitation)
              }}
              onSecond={() => {
                changePin("")
                setBlocked(undefined)
                setSelectAllSignal((count) => count + 1)
              }}
            />
          ) : loading}
        </Suspense>
      </div>
    )
  }

  if (player) {
    return (
      <Username onBlocked={(reason) => {
        setBlocked(reason)
        reset()
      }} />
    )
  }

  return (
    <div ref={pinEntry} className="w-full" data-pin-keyboard={keyboardOpen || undefined}>
      <h1 className="entry-heading">{t("join:join.prompt")}</h1>
      {!invalid && <p id="pin-hint" className="mt-1 text-center text-base font-medium">{t("common:phone.join.pinHint")}</p>}
      <PinInput
        data-testid="pin-input"
        className="entry-pin join-pin"
        placeholder="–"
        value={invitation}
        selectAllSignal={selectAllSignal}
        invalid={invalid}
        describedBy={error ? "join-error" : "pin-hint"}
        onChange={changePin}
      />
      {error && (
        <p id="join-error" className="entry-error join-error" role="alert">
          <CircleAlert aria-hidden />
          {invalid ? (
            <span><strong>{t("common:phone.join.wrongPin")}</strong><br />{t("common:phone.join.wrongPinHint")}</span>
          ) : t([error, "join:joinTimeout"])}
        </p>
      )}
      {error === "join:joinTimeout" && isConnected && (
        <Button type="button" className="entry-send" onClick={() => {
          sendPin(true)
          pinEntry.current?.querySelector<HTMLInputElement>("[data-pin-digit='0']")?.focus()
        }}>
          {t("common:offlinePage.action")}
        </Button>
      )}
      <p role="status" className="mt-2 text-center text-base font-medium">
        {!isConnected ? t("common:reconnecting") : request ? t("join:join.checking") : null}
      </p>
    </div>
  )
}

export default Room
