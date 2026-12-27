import { EVENTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { useRouterState } from "@tanstack/react-router"
import { useLayoutEffect, useState } from "react"

import { applyTheme } from "./apply"
import { useThemeStore } from "./store"

// Only new clients request a design. Cached clients keep their original event shapes.
declare module "@razzoozle/common/types/game/socket" {
  interface ClientToServerEvents {
    "game:theme": (gameId: string, reply: (theme: unknown) => void) => void
  }
}

export function usePlayTheme(path: string) {
  const { socket, isConnected } = useSocket()
  const [pairedId, setPairedId] = useState<string>()
  const queryId = useRouterState({ select: (s) => s.location.search.gameId })
  const display = /^\/display\/play\/?$/.test(path)
  useEvent(EVENTS.DISPLAY.PAIR_SUCCESS, ({ gameId }) => {
    if (display && gameId) setPairedId(gameId)
  })
  useEvent(EVENTS.DISPLAY.PAIR_ERROR, () => {
    if (display && !queryId) setPairedId(undefined)
  })
  const gameId = display
    ? queryId ?? pairedId
    : /^\/(?:party(?:\/manager)?|satellite)\/([^/]+)\/?$/.exec(path)?.[1]
  const soloId = /^\/quizz\/([^/]+)\/(?:solo|practice)\/?$/.exec(path)?.[1]

  useLayoutEffect(() => {
    if (!display) setPairedId(undefined)
    return () => {
      const state = useThemeStore.getState()
      if (state.globalTheme) {
        state.setPlayTheme(null)
        applyTheme(state.globalTheme)
      }
    }
  }, [display, gameId, soloId])

  const ready = Boolean(soloId || (gameId && isConnected))
  useLayoutEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout> | undefined
    const accept = async (value: unknown) => {
      if (!value) return
      // Loaded on demand like in apply.ts, so that joining stays without zod.
      const { themeValidator } = await import("@razzoozle/common/validators/theme")
      if (controller.signal.aborted) return
      const parsed = themeValidator.safeParse({ ...DEFAULT_THEME, ...value })
      if (parsed.success) {
        useThemeStore.getState().setPlayTheme(parsed.data)
        applyTheme(useThemeStore.getState().theme)
      }
    }
    if (soloId) {
      const requestTheme = async () => {
        try {
          const response = await fetchWithAuth(`/api/quizz/${soloId}/solo-theme`, {
            signal: controller.signal, cache: "no-store",
          })
          if (controller.signal.aborted) return
          if (response.status === 503) retry = setTimeout(requestTheme, 1000)
          else if (response.ok) await accept(await response.json())
        } catch { /* The global theme remains available offline. */ }
      }
      void requestTheme()
    } else if (gameId) {
      const requestTheme = () => {
        socket.timeout(5000).emit("game:theme", gameId, (error, theme) => {
          if (controller.signal.aborted) return
          if (error) retry = setTimeout(requestTheme, 1000)
          else void accept(theme)
        })
      }
      requestTheme()
    }
    return () => {
      controller.abort()
      clearTimeout(retry)
    }
  }, [gameId, ready, socket, soloId])
}
