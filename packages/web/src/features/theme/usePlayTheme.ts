import { EVENTS } from "@razzoozle/common/constants"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { useRouterState } from "@tanstack/react-router"
import { useLayoutEffect, useState } from "react"

import { applyTheme, parseTheme } from "./apply"
import { useThemeStore } from "./store"

// Only new clients request a design. Cached clients keep their original event shapes.
declare module "@razzoozle/common/types/game/socket" {
  interface ClientToServerEvents {
    "game:theme": (gameId: string, reply: (theme: unknown) => void) => void
  }
}

/** Loads the design of the game or quiz on this path and returns the id of the game, if there is one. */
export function usePlayTheme(path: string): string | undefined {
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
      const parsed = await parseTheme(value)
      if (parsed && !controller.signal.aborted) {
        useThemeStore.getState().setPlayTheme(parsed)
        applyTheme(useThemeStore.getState().theme)
      }
    }
    if (soloId) {
      const requestTheme = async () => {
        const request = new AbortController()
        const abort = () => request.abort()
        controller.signal.addEventListener("abort", abort, { once: true })
        const timeout = setTimeout(abort, 5000)
        try {
          const response = await fetchWithAuth(`/api/quizz/${soloId}/solo-theme`, {
            signal: request.signal, cache: "no-store",
          })
          if (controller.signal.aborted) return
          if (response.status === 503) retry = setTimeout(requestTheme, 1000)
          else if (response.ok) {
            const theme: unknown = await response.json()
            clearTimeout(timeout)
            await accept(theme)
          }
        } catch {
          if (request.signal.aborted && !controller.signal.aborted) {
            retry = setTimeout(requestTheme, 1000)
          }
        } finally {
          clearTimeout(timeout)
          controller.signal.removeEventListener("abort", abort)
        }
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

  return gameId
}
