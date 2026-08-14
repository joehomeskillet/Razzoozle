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

// Channel for cross-tab satellite-manager communication with nonce-based
// authentication (SEC-WP 964: Satellite Session Handoff without localStorage).
// Manager tab generates a cryptographically random nonce and broadcasts its
// session token ONLY to the satellite tab that presents the matching nonce,
// preventing unauthorized same-origin interception.
const SATELLITE_BROADCAST_CHANNEL = "razzoozle-satellite-auth"

// Time window (ms) for satellite handoff after manager tab load. After this,
// the nonce expires and cannot be reused (one-shot window).
const SATELLITE_NONCE_VALIDITY_MS = 60000

interface SatelliteAuth {
  /** Token to send in the handshake, or `undefined` for normal clients. */
  token?: string
  /** True when the current client booted with `?satellite=true`. */
  enabled: boolean
  /** Nonce for authenticating BroadcastChannel requests. */
  nonce?: string
}

// Detect a satellite boot from the URL and resolve its token and nonce.
// The kiosk boots on `/satellite/$gameId` (optionally `?satellite=true&token=...`);
// the token is passed via URL or environment variable. The nonce is passed via
// URL fragment (`#satellite=<nonce>`) to prevent server-side logging.
// Cross-tab satellites use BroadcastChannel with nonce authentication to request
// the token from the manager tab at connection time (SEC-WP 964).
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

    // SEC-WP 964: Extract nonce from URL fragment (#satellite=<nonce>).
    // Fragment is not sent to server, preventing nonce logging.
    let nonce: string | undefined
    const hash = window.location.hash
    if (hash.startsWith("#satellite=")) {
      nonce = decodeURIComponent(hash.slice("#satellite=".length))
      // Clean the fragment from browser history
      window.history.replaceState({}, "", window.location.pathname + window.location.search)
    }

    // Fallback to environment variable (production kiosk token).
    // BroadcastChannel request happens at connection time in the socket auth
    // callback if the satellite doesn't have a token from URL or env.
    const token =
      urlToken ??
      (import.meta.env.VITE_SATELLITE_TOKEN as string | undefined) ??
      ""

    // Treat an empty token as "no token" so we never send an empty header.
    return {
      enabled,
      token: token === "" ? undefined : token,
      nonce,
    }
  } catch {
    return { enabled: false }
  }
}

const satelliteAuth = resolveSatelliteAuth()

// Promise-based utility for satellite tab to request token from manager tab
// via BroadcastChannel with nonce authentication. Times out after 2 seconds
// (covers normal load + async BroadcastChannel delivery).
const requestSatelliteTokenViaBroadcastChannel = (
  nonce?: string
): Promise<string | undefined> => {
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
      // SEC-WP 964: Include nonce in request for authentication.
      channel.postMessage({ type: "get-satellite-token", nonce })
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
  // CONNECT packet — engine.io connects (ws/poll opens, pings flow) but the
  // namespace never connects, `isConnected` never flips, and the login splash hangs
  // forever in every real browser. (Node/object-form auth is unaffected, which is
  // why backend/curl smokes passed.) Regression from dd33e187 (W0-A6 login).
  auth: async (cb) => {
    const store = useManagerStore.getState()
    const payload: SocketAuthPayload = { clientId }

    let satelliteToken = satelliteAuth.token

    // If this is a satellite without a URL/env token, request it from the
    // manager tab via BroadcastChannel with nonce authentication (SEC-WP 964).
    if (satelliteAuth.enabled && !satelliteToken && satelliteAuth.nonce) {
      satelliteToken = await requestSatelliteTokenViaBroadcastChannel(satelliteAuth.nonce)
    }

    if (satelliteToken) {
      payload.satelliteToken = satelliteToken
    }

    if (store.token) {
      payload.sessionToken = store.token
    }

    cb(payload)
  },
  // Also expose the token as an HTTP handshake header on the initial polling
  // request, so a server-side validator can read whichever source it prefers.
  // Only set when this client booted as a satellite and has a token from URL or
  // env (BroadcastChannel tokens are only available in async auth callback).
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

  // SEC-WP 964: Set up BroadcastChannel listener for nonce-authenticated
  // satellite-manager handoff. Manager tab generates a one-time nonce on load,
  // responds to satellite tab's token requests ONLY if the request includes the
  // matching nonce, invalidates the nonce after first use, and expires the
  // handoff window after 60 seconds (preventing unauthorized same-origin
  // interception).
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") {
      return
    }

    try {
      const channel = new BroadcastChannel(SATELLITE_BROADCAST_CHANNEL)
      const store = useManagerStore.getState()

      // Generate a cryptographically random one-time nonce for this manager session.
      const managerNonce =
        typeof crypto !== "undefined" && crypto.getRandomValues
          ? Array.from(crypto.getRandomValues(new Uint8Array(16)))
              .map((b) => b.toString(16).padStart(2, "0"))
              .join("")
          : uuid()

      const managerLoadTime = Date.now()
      let nonceUsed = false

      const handleMessage = (event: MessageEvent) => {
        if (event.data.type === "get-satellite-token") {
          // Validate nonce: request must include the correct nonce, nonce must
          // not have been used before (one-shot), and request must arrive within
          // the validity window (60s from manager tab load).
          const requestNonce = event.data.nonce
          const isWithinWindow = Date.now() - managerLoadTime < SATELLITE_NONCE_VALIDITY_MS
          const isNonceValid = requestNonce === managerNonce && !nonceUsed && isWithinWindow

          if (isNonceValid) {
            nonceUsed = true
            // Manager tab responds with session token to authenticated satellite tab.
            channel.postMessage({
              type: "satellite-token-response",
              token: store.token || undefined,
            })
          }
          // Silently ignore requests with invalid/missing nonce or expired window.
        }
      }

      channel.addEventListener("message", handleMessage)

      return () => {
        channel.removeEventListener("message", handleMessage)
        channel.close()
      }
    } catch {
      // BroadcastChannel not supported or failed to initialize; satellite
      // handoff falls back to URL token or environment variable. Future
      // phases (ADR #858/#964) may implement server-side scoped token exchange.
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
