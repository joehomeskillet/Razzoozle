// Mounts the real manager console (Configurations + ConsoleShell + tabs) without
// a server. Built on the fly by console-primitives.spec.ts; the spec plays the
// server through window.serverEvent. Requests that wait for an answer (settings,
// achievements reset and AI key status) are answered here.
import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import {
  socketClient,
  SocketContext,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import Configurations from "@razzoozle/web/features/manager/components/configurations"
import { applyTheme } from "@razzoozle/web/features/theme/apply"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import "@razzoozle/web/i18n"
import "@razzoozle/web/index.css"
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import { createRoot } from "react-dom/client"

const data = {
  quizz: [{ id: "quiz-1", subject: "Quiz one", questionCount: 3 }],
  results: [
    {
      id: "result-1",
      subject: "Result one",
      date: "2026-01-01T10:00:00.000Z",
      playerCount: 1,
    },
  ],
  submissions: [],
  devMode: true,
  klassenEnabled: true,
  endScreenModes: "full",
} as ManagerConfig

useManagerStore.setState({ role: "admin", username: "admin", config: data })

// Light colors and square corners: the console must follow none of them.
const theme = {
  ...DEFAULT_THEME,
  colorPrimary: "#facc15",
  answerTextColor: "#ffffff",
  stateColors: { ...DEFAULT_THEME.stateColors, wrong: "#ffffff" },
  radius: 0,
}
useThemeStore.setState({ theme })
applyTheme(theme)

const serverEvent = (event: string, payload: unknown) => {
  for (const listener of socketClient.listeners(event as never)) {
    ;(listener as (data: unknown) => void)(payload)
  }
}

Object.assign(window, { serverEvent })

Object.assign(socketClient, {
  connected: true,
  emit: (event: string, ...args: unknown[]) => {
    if (event === EVENTS.USER.GET_AI_KEY_STATUS) {
      const acknowledge = args.at(-1) as (error: null, reply: unknown) => void
      acknowledge(null, { status: { openai: true } })
    }
    if (event === EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG) {
      // Only the reset asks for an acknowledgement, an ordinary save does not.
      const acknowledge = args.at(-1)
      if (typeof acknowledge === "function") {
        setTimeout(() => acknowledge(null, true))
      }
    }
    if (event === EVENTS.MANAGER.SET_GAME_CONFIG) {
      // The server confirms a save with the whole config, after the click.
      setTimeout(() => {
        const config = {
          ...useManagerStore.getState().config,
          ...(args[0] as Partial<ManagerConfig>),
        } as ManagerConfig
        useManagerStore.setState({ config })
        serverEvent(EVENTS.MANAGER.CONFIG, config)
      })
    }
    return socketClient
  },
})

const noop = () => {}
const connection = {
  socket: socketClient,
  isConnected: true,
  clientId: "e2e",
  connect: noop,
  disconnect: noop,
  reconnect: noop,
}

const Console = () => (
  <main className="flex h-dvh">
    <Configurations data={useManagerStore((state) => state.config) ?? data} />
  </main>
)

const rootRoute = createRootRoute()
const tabRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/manager/config/$tab",
  component: Console,
})
const router = createRouter({ routeTree: rootRoute.addChildren([tabRoute]) })

createRoot(document.getElementById("root")!).render(
  <SocketContext.Provider value={connection}>
    <RouterProvider router={router} />
  </SocketContext.Provider>,
)
