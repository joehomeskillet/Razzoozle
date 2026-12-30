// Real manager console for toaster-dialog.spec.ts. Placement comes from
// RouterWithToaster, the same component main.tsx renders.
import "@razzoozle/web/index.css"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { RouterWithToaster } from "@razzoozle/web/components/AppToaster"
import {
  SocketContext,
  type SocketContextValue,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import Configurations from "@razzoozle/web/features/manager/components/configurations"
import common from "@razzoozle/web/locales/de/common.json"
import errors from "@razzoozle/web/locales/de/errors.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import results from "@razzoozle/web/locales/de/results.json"
import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router"
import { createInstance } from "i18next"
import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { I18nextProvider, initReactI18next } from "react-i18next"
import toast from "react-hot-toast"

declare global {
  interface Window {
    __showNotice: () => void
  }
}

const config = {
  quizz: [],
  results: [],
  submissions: [],
  devMode: false,
  klassenEnabled: false,
} as ManagerConfig

useManagerStore.setState({
  role: "admin",
  username: "admin",
  token: "e2e-token",
  config,
})

const socket = {
  connected: true,
  on() {
    return socket
  },
  off() {
    return socket
  },
  emit() {
    return socket
  },
  timeout() {
    return {
      emit: (...args: unknown[]) => {
        const ack = args.at(-1)
        if (typeof ack === "function") ack(null, true)
      },
    }
  },
}

const connection = {
  socket,
  isConnected: true,
  clientId: "e2e",
  connect() {},
  disconnect() {},
  reconnect() {},
} as unknown as SocketContextValue

const Console = () => (
  <main className="flex h-dvh">
    <Configurations data={useManagerStore((state) => state.config) ?? config} />
  </main>
)

const rootRoute = createRootRoute()
const tabRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/manager/config/$tab",
  component: Console,
})
const router = createRouter({
  routeTree: rootRoute.addChildren([tabRoute]),
})

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: "de",
  fallbackLng: false,
  defaultNS: "common",
  ns: ["common", "manager", "errors", "results"],
  resources: { de: { common, errors, manager, results } },
})

const showNotice = () => {
  toast.success(
    createElement(
      "span",
      { id: "console-toast", style: { display: "flex", flexDirection: "column" } },
      createElement("span", null, "Erste Zeile der kurzen Meldung"),
      createElement("span", null, "Zweite Zeile der kurzen Meldung"),
    ),
    { id: "console-toast", duration: 60_000 },
  )
}

window.__showNotice = showNotice
await router.load()
createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18n}>
    <SocketContext.Provider value={connection}>
      <RouterWithToaster router={router} />
    </SocketContext.Provider>
  </I18nextProvider>,
)
