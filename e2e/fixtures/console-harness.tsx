// Mounts the real manager console (Configurations + ConsoleShell + tabs) without
// a server. Built on the fly by console-primitives.spec.ts; the spec plays the
// server through window.serverEvent.
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { socketClient } from "@razzoozle/web/features/game/contexts/socket-context"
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

Object.assign(window, {
  serverEvent: (event: string, payload: unknown) => {
    for (const listener of socketClient.listeners(event as never)) {
      ;(listener as (data: unknown) => void)(payload)
    }
  },
})

const rootRoute = createRootRoute()
const tabRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/manager/config/$tab",
  component: () => (
    <main className="flex h-dvh">
      <Configurations data={data} />
    </main>
  ),
})
const router = createRouter({ routeTree: rootRoute.addChildren([tabRoute]) })

createRoot(document.getElementById("root")!).render(
  <RouterProvider router={router} />,
)
