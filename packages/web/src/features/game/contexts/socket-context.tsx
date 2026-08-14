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
import { io, Socket } from "socket.io-client"
import { v7 as uuid } from "uuid"

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

// Handshake header the satellite (Raspberry Pi kiosk display) uses to
// authenticate as a manager-equivalent display without a typed password. Kept
// in sync with the constant exported by the /satellite/$gameId route.
const SATELLITE_TOKEN_HEADER = "X-Satellite-Token"

// Channel for cross-tab satellite-manager communication.
// Manager tab broadcasts its session token; satellite tab requests it.
const SATELLITE_BROADCAST_CHANNEL = "razzoozle-satellite-auth"

interface SatelliteAuth {
  /** Token to send in the handshake, or `undefined` for normal clients. */
  token?: string
  /** True when the current client booted with `?satellite=true`. */
  enabled: boolean
}

// Detect a satellite boot from the URL and resolve its token. The kiosk boots
// on `/satellite/$gameId` (optionally `?satellite=true&token=...`); the token
// is passed via URL or environment variable. Cross-tab satellites use
// BroadcastChannel to request the token from the manager tab at connection time
// (eliminates localStorage persistence and multi-login privilege confusion).
const resolveSatelliteAuth = (): SatelliteAuth => {
  try {
    if (typeof window === "undefined") {
      return { enabled: false }
    }

    const params = new URLSearchParams(window.location.search)
    // WP #959 — path alone is enough; `?satellite=true` remains for legacy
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

    // Fallback to environment variable (production kiosk token).
    // BroadcastChannel request happens at connection time in the socket auth
    // callback if the satellite doesn't have a token from URL or env.
    const token =
      urlToken ??
      (import.meta.env.VITE_SATELLITE_TOKEN as string | undefined) ??
      ""

    // Treat an empty token as "no token" so we never send an empty header.
    return { enabled, token: token === "" ? undefined : token }
  } catch {
    return { enabled: false }
  }
}

const satelliteAuth = resolveSatelliteAuth()

// Promise-based utility for satellite tab to request token from manager tab
// via BroadcastChannel. Times out after 2 seconds (covers normal load + async
// BroadcastChannel delivery).
const requestSatelliteTokenViaBroadcastChannel = (): Promise<string | undefined> => {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      resolve(undefined)
    }, 2000)

    try {
      const channel = new BroadcastChannel(SATELLITE_BROADCAST_CHANNEL)
      const handleMessage = (event: MessageEvent) => {
        if (event.data.type === "satellite-token-response") {
          clearTimeout(timeout)
          channel.close()
          resolve(event.data.token)
        }
      }

      channel.addEventListener("message", handleMessage)
      channel.postMessage({ type: "get-satellite-token" })
    } catch {
      // BroadcastChannel not supported; resolve with undefined
      resolve(undefined)
    }
  })
}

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

export const socketClient: TypedSocket = io("/", {
  path: socketPath,
  autoConnect: false,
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
  // CONNECT (`40`) packet — engine.io connects (ws/poll opens, pings flow) but the
  // namespace never connects, `isConnected` never flips, and the login splash hangs
  // forever in every real browser. (Node/object-form auth is unaffected, which is
  // why backend/curl smokes passed.) Regression from dd33e187 (W0-A6 login).
  auth: async (cb) => {
    const store = useManagerStore.getState()
    const payload: SocketAuthPayload = { clientId }

    let satelliteToken = satelliteAuth.token

    // If this is a satellite without a URL/env token, request it from the
    // manager tab via BroadcastChannel (cross-tab handoff without localStorage).
    if (satelliteAuth.enabled && !satelliteToken) {
      satelliteToken = await requestSatelliteTokenViaBroadcastChannel()
    }

    if (satelliteToken) {
      payload.satelliteToken = satelliteToken
    }

    if (store.token) {
      payload.sessionToken = store.token
    }

    cb(payload)
  },
  // Also expose the token as an HTTP handshake header (`X-Satellite-Token`) on
  // the initial polling request, so a server-side validator can read whichever
  // source it prefers. Only set when this client actually booted as a satellite
  // and has a token from URL or env (BroadcastChannel tokens are only available
  // in async auth callback above).
  ...(satelliteAuth.token
    ? { extraHeaders: { [SATELLITE_TOKEN_HEADER]: satelliteAuth.token } }
    : {}),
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

  // Set up BroadcastChannel listener for satellite-manager handoff.
  // Manager tab responds to satellite tab's token requests.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") {
      return
    }

    try {
      const channel = new BroadcastChannel(SATELLITE_BROADCAST_CHANNEL)
      const store = useManagerStore.getState()

      const handleMessage = (event: MessageEvent) => {
        if (event.data.type === "get-satellite-token") {
          // Manager tab broadcasts its session token to satellite tab.
          channel.postMessage({
            type: "satellite-token-response",
            token: store.token || undefined,
          })
        }
      }

      channel.addEventListener("message", handleMessage)

      return () => {
        channel.removeEventListener("message", handleMessage)
        channel.close()
      }
    } catch {
      // BroadcastChannel not supported or failed to initialize; satellite
      // handoff falls back to URL token or environment variable.
    }
  }, [])

  useEffect(() => {
    const showLostNotice = () => {
      failedAttemptsRef.current += 1

      if (
        failedAttemptsRef.current < CONNECTION_NOTICE_THRESHOLD ||
        noticeShownRef.current
      ) {
        return
      }

      noticeShownRef.current = true
      // A persistent loading toast (spinner, no auto-dismiss) — non-blocking:
      // the UI underneath stays interactive and the socket keeps retrying.
      toast.loading(
        tRef.current("errors:connection.lost", {
          defaultValue: "Verbindung verloren — versuche neu zu verbinden",
        }),
        { id: CONNECTION_TOAST_ID },
      )
    }

    const onConnect = () => {
      setIsConnected(true)

      // Only celebrate recovery if we had actually flagged a loss; a normal
      // first connect should be silent.
      if (noticeShownRef.current) {
        toast.success(
          tRef.current("errors:connection.restored", {
            defaultValue: "Verbindung wiederhergestellt",
          }),
          { id: CONNECTION_TOAST_ID, duration: 3000 },
        )
      }

      failedAttemptsRef.current = 0
      noticeShownRef.current = false
    }

    const onDisconnect = () => {
      setIsConnected(false)
      // A clean server-initiated close still leaves reconnection running; treat
      // the drop itself as the first failed "attempt" so a sustained outage
      // crosses the threshold and surfaces the notice.
      showLostNotice()
    }

    const onConnectError = (err: Error) => {
      showLostNotice()
    }

    socketClient.on("connect", onConnect)
    socketClient.on("disconnect", onDisconnect)
    socketClient.on("connect_error", onConnectError)

    return () => {
      socketClient.removeListener("connect", onConnect)
      socketClient.removeListener("disconnect", onDisconnect)
      socketClient.removeListener("connect_error", onConnectError)
    }
  }, [])

  const connect = useCallback(() => {
    socketClient.connect()
  }, [])

  const disconnect = useCallback(() => {
    socketClient.disconnect()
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

export const useSocket = () => {
  const context = useContext(SocketContext)
  if (!context) {
    throw new Error("useSocket must be used within SocketProvider")
  }
  return context
}
