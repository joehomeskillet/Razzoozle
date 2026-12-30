import "@fontsource-variable/rubik/wght.css"
import { RouterWithToaster } from "@razzoozle/web/components/AppToaster"
import FirstLoad from "@razzoozle/web/components/FirstLoad"
import { socketClient } from "@razzoozle/web/features/game/contexts/socket-context"
import {
  handleSwUpdateActivated,
  initSwAutoReload,
} from "@razzoozle/web/features/game/utils/swAutoReload"
import { takeOverRouterReload } from "@razzoozle/web/utils/chunkRecovery"
import { safeSwCall } from "@razzoozle/web/utils/safeSwCall"
import { registerSW } from "virtual:pwa-register"
import "@razzoozle/web/i18n"
import "@razzoozle/web/index.css"
import { routeTree } from "@razzoozle/web/route.gen"
import { createRouter } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

const router = createRouter({ routeTree, context: { socket: socketClient }, InnerWrap: FirstLoad })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const root = document.getElementById("root")

if (!root) {
  throw new Error("Root element not found")
}

if (!CSS.supports("height", "100dvh")) {
  const setAppHeight = () => {
    document.documentElement.style.setProperty("--app-height", `${window.innerHeight}px`)
  }
  setAppHeight()
  window.addEventListener("resize", setAppHeight)
}

takeOverRouterReload()

// Auto-reload the open app once when a new service worker (= new deploy) takes
// control, guarded so it never fires during a game or solo run. See
// features/game/utils/swAutoReload.ts.
initSwAutoReload(router)
registerSW({
  immediate: true,
  onRegisteredSW: (_, r) => {
    if (r) safeSwCall(() => r.update())
  },
  onNeedReload: handleSwUpdateActivated,
})

createRoot(root).render(
  <StrictMode>
    <RouterWithToaster router={router} />
  </StrictMode>,
)
