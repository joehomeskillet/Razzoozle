import {
  computeClockOffset,
  type ClockSample,
} from "@razzoozle/common/utils/clock-sync"
import { EVENTS } from "@razzoozle/common/constants"
import type {
  SocketAuthPayload,
  ClientToServerEvents,
  ServerToClientEvents,
} from "@razzoozle/common/types/game/socket"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { sceneListeners } from "@razzoozle/web/features/theme/apply"
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { io, NodeWebSocket, NodeXHR, Socket } from "socket.io-client"
import { v7 as uuid } from "uuid"

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

// Handshake header the satellite (Raspberry Pi kiosk display) uses to
// authenticate as a manager-equivalent display without a typed password. Kept
// in sync with the constant exported by the /satellite/$gameId route.
const SATELLITE_TOKEN_HEADER = "X-Satellite-Token"

interface SatelliteAuth {
  /** Token to send in the handshake, or `undefined` for normal clients. */
  token?: string
  /** True when the current client booted with `?satellite=true`. */
  enabled: boolean
}

// Detect a satellite boot from the URL and resolve its token.
// The kiosk boots on `/satellite/$gameId` (optionally `?satellite=true&token=...`);
// the token is passed via URL or environment variable. A satellite without a
// token pairs as a display instead (see pages/satellite/$gameId.tsx).
const resolveSatelliteAuth = (): SatelliteAuth => {
  try {
    if (typeof window === "undefined") {
      return { enabled: false }
    }

    const params = new URLSearchParams(window.location.search)
    // WP 959 — path alone is enough; `?satellite=true` remains for legacy
    // kiosk URLs that boot outside /satellite/*.
    const enabled =
      params.get("satellite") === "true" ||
      window.location.pathname.startsWith("/satellite/")

    if (!enabled) {
      return { enabled: false }
    }

    const urlToken = params.get("token") ?? undefined

    if (urlToken) {
      // Strip the token from the URL immediately so it can't leak via history,
      // logs, or referrer headers.
      params.delete("token")
      const stripped = `${window.location.pathname}${
        params.toString() ? `?${params}` : ""
      }`
      window.history.replaceState({}, "", stripped)
    }

    // Fallback to environment variable (production kiosk token). A `#pin=` link
    // pairs as a plain display; the kiosk token would let it steer the game.
    const hasPin = new URLSearchParams(window.location.hash.slice(1)).has("pin")
    const token =
      urlToken ??
      (hasPin
        ? undefined
        : (import.meta.env.VITE_SATELLITE_TOKEN as string | undefined)) ??
      ""

    // Treat an empty token as "no token" so we never send an empty header.
    return {
      enabled,
      token: token === "" ? undefined : token,
    }
  } catch {
    return { enabled: false }
  }
}

const satelliteAuth = resolveSatelliteAuth()

export interface SocketContextValue {
  socket: TypedSocket
  isConnected: boolean
  clientId: string
  connect: () => void
  disconnect: () => void
  reconnect: () => void
}

const CLIENT_ID_KEY = "client_id"

const readCookie = (name: string): string | null => {
  const match = new RegExp(`(?:^|; )${name}=([^;]*)`).exec(document.cookie)

  return match?.[1] ? decodeURIComponent(match[1]) : null
}

const writeCookie = (name: string, value: string) => {
  // 1-year persistent cookie so the player's identity survives a localStorage
  // clear / private-tab quirks — they keep their points/place on rejoin.
  document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${
    60 * 60 * 24 * 365
  }; path=/; SameSite=Lax`
}

// Durable client identity: stored in BOTH localStorage and a long-lived cookie,
// recovering from whichever survives, so a reconnect always re-binds the same
// player session (the reconnect guarantee keys on this id).
export const getClientId = (): string => {
  try {
    const id =
      localStorage.getItem(CLIENT_ID_KEY) ?? readCookie(CLIENT_ID_KEY) ?? uuid()
    localStorage.setItem(CLIENT_ID_KEY, id)
    writeCookie(CLIENT_ID_KEY, id)

    return id
  } catch {
    return uuid()
  }
}

const clientId = getClientId()

// Read the game backend preference from hostname pin, localStorage, env, or default to Rust.
// A `rust.*` / `node.*` hostname hard-pins the backend for the twin-test domains and
// overrides localStorage. Exported so the dev panel can query the current backend choice.
export function getGameBackend(): "rust" | "node" {
  try {
    if (typeof window === "undefined") {
      return "rust"
    }
    // Hostname pin overrides localStorage: the twin-test domains (rust.razzoozle.xyz
    // now, node.* prepared) must deterministically keep their backend, otherwise the
    // Node-vs-Rust A/B comparisons are not trustworthy.
    const host = window.location.hostname
    if (host.startsWith("rust.")) return "rust"
    if (host.startsWith("node.")) return "node"
    const stored = localStorage.getItem("gameBackend")
    if (stored === "node" || stored === "rust") {
      return stored
    }
  } catch {
    // Fail silently
  }
  const envDefault = (import.meta.env.VITE_DEFAULT_BACKEND as string | undefined) ?? "rust"
  return envDefault === "node" ? "node" : "rust"
}

// Compute the socket.io path based on the chosen backend. Caddy routes:
// - Node backend: "/" → :3011, socket.io served at "/ws" (Node's configured path)
// - Rust backend: "/_rust/*" → :3012 (prefix stripped), socket.io at "/socket.io/",
//   so the browser hits "/_rust/socket.io/". (Verified: Node=/ws, Rust=/_rust/socket.io/.)
const chosenBackend = getGameBackend()
const socketPath = chosenBackend === "rust" ? "/_rust/socket.io/" : "/ws"
let handshakeSessionToken: string | undefined

class TimedWebSocket extends NodeWebSocket {
  private awaitingHandshake = false

  override doOpen() {
    const clearHandshake = () => {
      this.awaitingHandshake = false
      clearTimeout(handshake)
      this.off("packet", clearHandshake)
      this.off("error", clearHandshake)
      this.off("close", clearHandshake)
    }
    this.awaitingHandshake = true
    const handshake = setTimeout(() => {
      // Fail this transport so Engine.IO can try polling within the same connection.
      this.onError("websocket handshake timeout", undefined)
      this.close()
    }, 1_000)
    this.once("packet", clearHandshake)
    this.once("error", clearHandshake)
    this.once("close", clearHandshake)
    return super.doOpen()
  }

  // Engine.IO tries the next transport after an error, but not after a close.
  // Only a close from the network carries details, our own close() has none.
  override onClose(details?: Parameters<NodeWebSocket["onClose"]>[0]) {
    if (this.awaitingHandshake && details) {
      this.onError("websocket closed before handshake", details)
      return
    }
    super.onClose(details)
  }
}

const webSocketFirst = [TimedWebSocket, NodeXHR]
// Without WebSocket in the list Engine.IO does not try to upgrade either.
const pollingOnly = [NodeXHR]

export const socketClient: TypedSocket = io("/", {
  path: socketPath,
  autoConnect: false,
  transports: webSocketFirst,
  tryAllTransports: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  // Cap the backoff + add jitter so a venue-wide blip doesn't thundering-herd
  // the server with synchronized reconnects, and clients retry promptly.
  reconnectionDelayMax: 5000,
  randomizationFactor: 0.5,
  // For satellite kiosks, carry the token in the handshake `auth` payload so the
  // server can grant manager privileges without a password prompt. Normal
  // clients only send `clientId` and continue to authenticate via password.
  // Also include sessionToken if the manager has authenticated via HTTP /api/login.
  // socket.io-client v4 `auth` function form is CALLBACK-based: it receives a
  // callback and MUST invoke it with the payload. A return-based `() => payload`
  // silently never fires the callback, so the client never sends the socket.io
  // CONNECT packet — engine.io connects (ws/poll opens, pings flow) but the
  // namespace never connects, `isConnected` never flips, and the login splash hangs
  // forever in every real browser. (Node/object-form auth is unaffected, which is
  // why backend/curl smokes passed.) Regression from dd33e187 (W0-A6 login).
  auth: (cb) => {
    const store = useManagerStore.getState()
    const payload: SocketAuthPayload = { clientId }

    if (satelliteAuth.token) {
      payload.satelliteToken = satelliteAuth.token
    }

    // A satellite is display-only: with a manager session the server would
    // treat it as the host and could hand it the manager slot.
    if (store.token && !satelliteAuth.enabled) {
      payload.sessionToken = store.token
    }

    handshakeSessionToken = payload.sessionToken
    cb(payload)
  },
  // Also expose the token as an HTTP handshake header whenever polling is used.
  // Only set when this client booted as a satellite and has a token.
  ...(satelliteAuth.token
    ? { extraHeaders: { [SATELLITE_TOKEN_HEADER]: satelliteAuth.token } }
    : {}),
})

// Some school filters and proxies accept a WebSocket and close it right after.
// Stay on polling then, until polling itself fails, e.g. on another network.
const SHORT_CONNECTION_MS = 5_000
let connectedAt: number | undefined
let shortConnections = 0

socketClient.on("connect", () => {
  connectedAt = Date.now()
})
socketClient.io.on("error", () => {
  socketClient.io.opts.transports = webSocketFirst
})
socketClient.io.on("close", (reason) => {
  const openedAt = connectedAt
  connectedAt = undefined
  // Closed by us or by the server's application, not by the network.
  if (reason === "forced close") return

  if (socketClient.io.engine.transport.name !== "websocket") {
    socketClient.io.opts.transports = webSocketFirst
    return
  }
  if (openedAt !== undefined) {
    const short = Date.now() - openedAt < SHORT_CONNECTION_MS
    shortConnections = short ? shortConnections + 1 : 0
    if (shortConnections < 2) return
  }
  shortConnections = 0
  socketClient.io.opts.transports = pollingOnly
})

const LOGOUT_TIMEOUT_MS = 3_000

/** The server revokes the session from the authenticated handshake. */
export const revokeSession = (sessionToken: string): Promise<boolean> =>
  new Promise((resolve) => {
    const deadline = Date.now() + LOGOUT_TIMEOUT_MS
    const stopWaiting = () => {
      clearTimeout(timer)
      socketClient.off("connect", send)
    }
    const send = () => {
      stopWaiting()
      const remaining = deadline - Date.now()
      if (handshakeSessionToken !== sessionToken || remaining <= 0) {
        resolve(false)
        return
      }
      socketClient.timeout(remaining).emit(EVENTS.MANAGER.LOGOUT, (error, revoked: unknown) => {
        resolve(!error && revoked === true)
      })
    }
    const timer = setTimeout(() => {
      stopWaiting()
      resolve(false)
    }, LOGOUT_TIMEOUT_MS)
    socketClient.once("connect", send)
    if (socketClient.connected) send()
    else socketClient.connect()
  })

// Number of consecutive failed connect/reconnect attempts before we surface the
// "connection lost" notice. A single dropped frame on flaky wifi recovers within
// one retry, so we wait for a few in a row to avoid flashing the banner on every
// transient blip. The socket keeps retrying forever regardless (reconnection:
// Infinity) — this only governs when the user-facing notice appears.
const CONNECTION_NOTICE_THRESHOLD = 3

// Stable toast id so repeated failures update the SAME loading toast instead of
// stacking, and the reconnect handler can dismiss exactly this one.
const CONNECTION_TOAST_ID = "connection-status"
const WAKE_PING_TIMEOUT_MS = 2_000

// The server binds a display paired by code (game ID in the URL) to its current
// socket. A new socket cannot pair again, so a slow pong must not replace it.
const isCodePairedDisplay = () =>
  window.location.pathname === "/display/play" &&
  new URLSearchParams(window.location.search).has("gameId")

const SocketContext = createContext<SocketContextValue>({
  socket: socketClient,
  isConnected: false,
  clientId,
  connect: () => {
    /* Empty */
  },
  disconnect: () => {
    /* Empty */
  },
  reconnect: () => {
    /* Empty */
  },
})

export const SocketProvider = ({ children }: { children: React.ReactNode }) => {
  const [isConnected, setIsConnected] = useState(false)
  const { t } = useTranslation()
  // Counts consecutive failed connect/reconnect attempts; reset to 0 on any
  // successful (re)connect. Tracked in a ref so the socket event handlers (bound
  // once) read the live value without re-subscribing on every change.
  const failedAttemptsRef = useRef(0)
  // True once the "connection lost" notice has been shown, so we only emit the
  // "restored" toast if we actually warned the user (no false "back online" pop
  // after a clean first connect).
  const noticeShownRef = useRef(false)

  // Keep the latest translator in a ref so the once-bound socket handlers always
  // format with the current language without re-binding listeners.
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    let wakePing: { sentAt: number; timer: ReturnType<typeof setTimeout> } | undefined
    const clearWakePing = () => {
      if (!wakePing) return
      clearTimeout(wakePing.timer)
      wakePing = undefined
    }
    const onWakePong = (data: { clientSendMonoMs: number }) => {
      if (wakePing && data?.clientSendMonoMs === wakePing.sentAt) clearWakePing()
    }
    const onPhone = () => document.documentElement?.dataset?.surface === "phone"
    const onSceneChange = () => {
      if (!onPhone()) return
      toast.dismiss(CONNECTION_TOAST_ID)
      noticeShownRef.current = false
    }
    const showLostNotice = () => {
      failedAttemptsRef.current += 1

      if (
        failedAttemptsRef.current < CONNECTION_NOTICE_THRESHOLD ||
        noticeShownRef.current ||
        onPhone()
      ) {
        return
      }

      noticeShownRef.current = true
      // A persistent loading toast (spinner, no auto-dismiss) — non-blocking:
      // the UI underneath stays interactive and the socket keeps retrying.
      toast.loading(
        tRef.current("join:connection.lost", {
          defaultValue: "Verbindung verloren — versuche neu zu verbinden",
        }),
        { id: CONNECTION_TOAST_ID },
      )
    }

    const onConnect = () => {
      setIsConnected(true)

      // Only celebrate recovery if we had actually flagged a loss; a normal
      // first connect should be silent.
      if (noticeShownRef.current && !onPhone()) {
        toast.success(
          tRef.current("join:connection.restored", {
            defaultValue: "Verbindung wiederhergestellt",
          }),
          { id: CONNECTION_TOAST_ID, duration: 3000 },
        )
      }

      failedAttemptsRef.current = 0
      noticeShownRef.current = false
    }

    const onDisconnect = () => {
      clearWakePing()
      handshakeSessionToken = undefined
      setIsConnected(false)
      // A clean server-initiated close still leaves reconnection running; treat
      // the drop itself as the first failed "attempt" so a sustained outage
      // crosses the threshold and surfaces the notice.
      showLostNotice()
    }

    const onConnectError = (err: Error) => {
      console.error("Connection error:", err.message)
      showLostNotice()
    }

    socketClient.on("connect", onConnect)
    socketClient.on("disconnect", onDisconnect)
    socketClient.on("connect_error", onConnectError)
    socketClient.on(EVENTS.CLOCK.PONG, onWakePong)
    // The socket.io Manager's own reconnection attempts also count toward the
    // threshold so a slow-to-recover link surfaces the notice even if the very
    // first connect_error was swallowed.
    socketClient.io.on("reconnect_attempt", showLostNotice)
    sceneListeners.add(onSceneChange)

    // A suspended browser can still report the old transport as connected.
    const probeConnection = () => {
      if (!socketClient.connected) {
        // Stop the manager's backoff so connect opens a transport immediately.
        socketClient.disconnect()
        socketClient.connect()
        return
      }
      if (wakePing) return

      const sentAt = monoNow()
      const timer = setTimeout(() => {
        wakePing = undefined
        // Engine.IO still closes a dead connection after its own ping timeout.
        if (!socketClient.connected || isCodePairedDisplay()) return
        socketClient.disconnect()
        socketClient.connect()
      }, WAKE_PING_TIMEOUT_MS)
      wakePing = { sentAt, timer }
      socketClient.emit(EVENTS.CLOCK.PING, { clientSendMonoMs: sentAt })
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") probeConnection()
      else clearWakePing()
    }
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted && socketClient.connected) {
        socketClient.disconnect()
        socketClient.connect()
      } else if (!socketClient.connected) {
        probeConnection()
      }
    }
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("online", probeConnection)
    window.addEventListener("pageshow", onPageShow)

    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("online", probeConnection)
      window.removeEventListener("pageshow", onPageShow)
      socketClient.off("connect", onConnect)
      socketClient.off("disconnect", onDisconnect)
      socketClient.off("connect_error", onConnectError)
      socketClient.off(EVENTS.CLOCK.PONG, onWakePong)
      clearWakePing()
      socketClient.io.off("reconnect_attempt", showLostNotice)
      sceneListeners.delete(onSceneChange)
      // Dismiss any lingering notice so it doesn't outlive this provider.
      toast.dismiss(CONNECTION_TOAST_ID)
      socketClient.disconnect()
    }
  }, [])

  const connect = useCallback(() => {
    if (!socketClient.connected) {
      socketClient.connect()
    }
  }, [])

  const disconnect = useCallback(() => {
    if (socketClient.connected) {
      socketClient.disconnect()
    }
  }, [])

  const reconnect = useCallback(() => {
    socketClient.disconnect()
    socketClient.connect()
  }, [])

  return (
    <SocketContext.Provider
      value={{
        socket: socketClient,
        isConnected,
        clientId,
        connect,
        disconnect,
        reconnect,
      }}
    >
      {children}
    </SocketContext.Provider>
  )
}

export { SocketContext }
export const useSocket = () => useContext(SocketContext)

export const useEvent = <E extends keyof ServerToClientEvents>(
  event: E,
  callback: ServerToClientEvents[E],
) => {
  const { socket } = useSocket()

  useEffect(() => {
    // Bind on/off through a signature generic over the event map so the event
    // and its callback stay tied to the same `E`. socket.io's per-key overloads
    // can't be resolved against a still-generic `E`, so we narrow the methods
    // (not the callback to `any`) — the typed-socket contract is preserved.
    type Listen = (_event: E, _callback: ServerToClientEvents[E]) => void
    const on = socket.on.bind(socket) as Listen
    const off = socket.off.bind(socket) as Listen

    on(event, callback)

    return () => {
      off(event, callback)
    }
  }, [socket, event, callback])
}

// Number of ping/pong samples to collect per sync burst. Capped so a venue-wide
// reconnect storm on flaky wifi can't amplify into a ping flood — we sample 5
// then go idle until the next re-sync trigger.
const CLOCK_SYNC_SAMPLES = 5
// Spacing between pings in a burst, so the samples are spread across slightly
// different network conditions instead of all hitting one congested instant.
const CLOCK_SYNC_INTERVAL_MS = 250
// Hard ceiling on a single round-trip; a pong slower than this is dropped as an
// outlier rather than poisoning the offset estimate.
const CLOCK_SYNC_TIMEOUT_MS = 2000
const CLOCK_SYNC_WAKE_DRIFT_MS = 1000

// UseClockSync — UI-only clock synchronisation for low-latency mode.
//
// When low-latency mode is detected (server-timing anchors present), this runs a
// single burst of CLOCK_SYNC_SAMPLES clock:ping → clock:pong round-trips, derives
// a robust median offset (outliers discarded) and publishes it to the
// low-latency store for the countdown to consume. It is purely a UI aid: the
// offset is NEVER sent to the server and NEVER influences scoring (scoring is
// server-receive-authoritative). Players only sync in low-latency mode.
// The host also needs server time for the auto-advance deadline.
export const useClockSync = (host = false): void => {
  const { socket, isConnected } = useSocket()
  const active = useLowLatencyStore((s) => s.active)
  const setOffset = useLowLatencyStore((s) => s.setOffset)

  useEffect(() => {
    if ((!active && !host) || !isConnected) {
      return
    }

    let stopBurst: (() => void) | undefined
    let lastWallToMonoMs: number | undefined

    const startBurst = () => {
      if (stopBurst) {
        return
      }

      const startedWallToMonoMs = Date.now() - monoNow()
      const samples: ClockSample[] = []
      const pending = new Set<number>()
      let sent = 0

      const stop = () => {
        clearInterval(intervalId)
        clearTimeout(guardTimer)
        socket.off(EVENTS.CLOCK.PONG, onPong)
        stopBurst = undefined
      }

      const finish = () => {
        stop()
        const wallToMonoMs = Date.now() - monoNow()
        // A monotonic clock can pause during sleep. Discard samples spanning
        // that discontinuity and start fresh if the page is already visible.
        if (Math.abs(wallToMonoMs - startedWallToMonoMs) > CLOCK_SYNC_WAKE_DRIFT_MS) {
          if (document.visibilityState === "visible") startBurst()
          return
        }

        const result = computeClockOffset(samples)

        if (result) {
          lastWallToMonoMs = wallToMonoMs
          setOffset(result.offsetMs, result.rttMs)
          if (host) return

          // Observability: report the measured RTT + clock offset so the host's
          // "Low Latency Health" widget can show room-wide percentiles. These are
          // UI-derived measurements only; they never influence scoring. Guarded so
          // a malformed result can't throw, and only sent in low-latency mode
          // (this burst only runs when `active`).
          if (Number.isFinite(result.rttMs)) {
            socket.emit(EVENTS.METRICS.REPORT, {
              kind: "rtt",
              value: result.rttMs,
            })
          }

          if (Number.isFinite(result.offsetMs)) {
            socket.emit(EVENTS.METRICS.REPORT, {
              kind: "clockOffset",
              value: result.offsetMs,
            })
          }
        }
      }

      const onPong = (
        data: Parameters<ServerToClientEvents[typeof EVENTS.CLOCK.PONG]>[0],
      ) => {
        // Crash-guard every field: a malformed/legacy pong must never throw.
        const clientSendMonoMs = data?.clientSendMonoMs
        const serverNowMs = data?.serverNowMs

        if (
          typeof clientSendMonoMs !== "number" ||
          typeof serverNowMs !== "number" ||
          !pending.delete(clientSendMonoMs)
        ) {
          return
        }

        const clientRecvMonoMs = monoNow()

        // Drop a stale pong whose round-trip blew the timeout ceiling.
        if (clientRecvMonoMs - clientSendMonoMs <= CLOCK_SYNC_TIMEOUT_MS) {
          samples.push({ clientSendMonoMs, clientRecvMonoMs, serverNowMs })
        }

        if (samples.length >= CLOCK_SYNC_SAMPLES) {
          finish()
        }
      }

      const sendPing = () => {
        sent += 1
        if (sent >= CLOCK_SYNC_SAMPLES) clearInterval(intervalId)
        const clientSendMonoMs = monoNow()
        pending.add(clientSendMonoMs)
        socket.emit(EVENTS.CLOCK.PING, { clientSendMonoMs })
      }

      stopBurst = stop
      socket.on(EVENTS.CLOCK.PONG, onPong)
      const intervalId = setInterval(sendPing, CLOCK_SYNC_INTERVAL_MS)
      // Backstop: never leave the burst hanging if some pongs are lost.
      const guardTimer = setTimeout(
        finish,
        CLOCK_SYNC_INTERVAL_MS * CLOCK_SYNC_SAMPLES + CLOCK_SYNC_TIMEOUT_MS,
      )
      // Fire the first ping immediately, then space out the rest.
      sendPing()
    }

    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        (lastWallToMonoMs === undefined ||
          Math.abs(Date.now() - monoNow() - lastWallToMonoMs) > CLOCK_SYNC_WAKE_DRIFT_MS)
      ) {
        startBurst()
      }
    }

    document.addEventListener("visibilitychange", onVisibility)
    startBurst()

    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      stopBurst?.()
    }
  }, [active, host, isConnected, socket, setOffset])
}
