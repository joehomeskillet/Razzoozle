// Mounts the real manager console (Configurations + ConsoleShell + tabs) without
// a server. Built on the fly by console-primitives.spec.ts; the spec plays the
// server through window.serverEvent. Requests that wait for an answer (settings,
// achievements reset and AI key status) are answered here.
import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import DateInput from "@razzoozle/web/components/DateInput"
import Input from "@razzoozle/web/components/Input"
import Radio from "@razzoozle/web/components/Radio"
import Select from "@razzoozle/web/components/Select"
import StatusBadge from "@razzoozle/web/components/StatusBadge"
import Toaster from "@razzoozle/web/components/Toaster"
import LabelRow from "@razzoozle/web/components/ui/LabelRow"
import { Segmented } from "@razzoozle/web/components/ui/Segmented"
import ToggleField from "@razzoozle/web/components/ui/ToggleField"
import {
  socketClient,
  SocketContext,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import ManagerPassword from "@razzoozle/web/features/manager/components/ManagerPassword"
import { Route as AuthLayout } from "@razzoozle/web/pages/(auth)/layout"
import { Route as Join } from "@razzoozle/web/pages/(auth)/index"
import Configurations from "@razzoozle/web/features/manager/components/configurations"
import { applyTheme } from "@razzoozle/web/features/theme/apply"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { loadRouteTranslations } from "@razzoozle/web/i18n"
import "@razzoozle/web/index.css"
import { Route as TemplateRoute } from "@razzoozle/web/pages/manager/template.$templateId"
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import { useState } from "react"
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
  ...(location.pathname === "/manager/config/play" ? { scoringMode: "speed" } : {}),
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

/** Replaces parts of the config, as the server's next manager:config would. */
const setManagerConfig = (patch: Partial<ManagerConfig>) => {
  useManagerStore.setState({
    config: { ...useManagerStore.getState().config, ...patch } as ManagerConfig,
  })
}

let replyToMediaList: ((_reply: unknown) => void) | undefined
const replyMediaList = (items: unknown) => {
  const reply = replyToMediaList
  if (!reply) return false
  replyToMediaList = undefined
  reply(items)
  return true
}

Object.assign(window, { serverEvent, setManagerConfig, replyMediaList })

Object.assign(socketClient, {
  connected: true,
  emit: (event: string, ...args: unknown[]) => {
    const { onSocketEmit } = window as Window & {
      onSocketEmit?: (_event: string, ..._args: unknown[]) => void
    }
    onSocketEmit?.(event, ...args)
    if (event === EVENTS.MEDIA.LIST) {
      const acknowledge = args.at(-1)
      if (typeof acknowledge === "function") {
        replyToMediaList = (items) => acknowledge(null, items)
      }
    }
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
const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "(auth)",
  component: AuthLayout.options.component,
})
const joinRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/",
  component: Join.options.component,
})
const loginRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/manager",
  component: () => (
    <>
      <ManagerPassword onSubmit={noop} />
      <Toaster />
    </>
  ),
})
const SettingsRows = () => {
  const [teamCount, setTeamCount] = useState(1)
  return (
    <>
      <Segmented
        label="Team count"
        value={teamCount}
        onChange={setTeamCount}
        options={[
          { value: 1, label: "One team" },
          { value: 0, label: "Automatic", disabled: true },
          { value: 2, label: "Two teams" },
        ]}
      />
      <output data-testid="selected-team-count">{typeof teamCount}: {teamCount}</output>
      <LabelRow label="Nickname" htmlFor="nickname" id="nickname-row" layout="stacked">
        <Input id="nickname" className="w-full" />
      </LabelRow>
      <ToggleField label="Sound" id="fixture-sound" checked={false} onChange={noop} layout="stacked" />
    </>
  )
}
const primitivesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/manager/fixture-controls",
  component: () => (
    <main className="space-y-4 p-6">
      <Button>Stage primary</Button>
      <div className="console-shell space-y-3 bg-surface p-4">
        <Button>Console primary</Button>
        <Checkbox label="Checkbox" defaultChecked />
        <Radio label="Radio" defaultChecked />
        <Input aria-label="Text" />
        <Select aria-label="Select">
          <option>Option</option>
        </Select>
        <DateInput aria-label="Date" />
        <SettingsRows />
        <StatusBadge status="online">Online</StatusBadge>
        <StatusBadge status="offline">Offline</StatusBadge>
        <StatusBadge status="pending">Pending</StatusBadge>
      </div>
    </main>
  ),
})
const templateRoute = TemplateRoute.update({
  id: "/manager/template/$templateId",
  path: "/manager/template/$templateId",
  getParentRoute: () => rootRoute,
} as never)
const router = createRouter({
  routeTree: rootRoute.addChildren([
    tabRoute,
    authRoute.addChildren([joinRoute, loginRoute]),
    primitivesRoute,
    templateRoute,
  ]),
})

await loadRouteTranslations(location.pathname)

createRoot(document.getElementById("root")!).render(
  <SocketContext.Provider value={connection}>
    <RouterProvider router={router} />
    <Toaster />
  </SocketContext.Provider>,
)
