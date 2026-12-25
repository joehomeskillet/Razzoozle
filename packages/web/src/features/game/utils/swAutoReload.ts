import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { safeSwCall } from "@razzoozle/web/utils/safeSwCall"

// Protects a running question on any other route.
const ACTIVE_QUESTION_STATUSES = new Set(["SHOW_QUESTION", "SELECT_ANSWER"])

// Live game (player and host) and every solo mode under /quizz/$id. A reload
// there interrupts the game or loses the solo run, whatever the status is.
const GAME_ROUTE = /^\/(?:party|quizz)\//u

// Paired presenter screens. They keep their route when the pairing ends, so the
// manager store tells whether a game is still on them.
const DISPLAY_ROUTE = /^\/(?:display\/play|satellite\/)/u

// The part of the TanStack router used here. Its location is used instead of
// window.location, which is already the previous page while the player is still
// asked whether to leave.
interface AppRouter {
  state: { location: { pathname: string } }
  subscribe: (event: "onResolved", listener: () => void) => () => void
}

// Reentry / loop guards. `refreshing` blocks a second reload within this page
// life. `RELOAD_ONCE_KEY` (sessionStorage) survives the reload itself so a
// freshly-activated SW that *still* reports a controllerchange race can't put
// us in an infinite reload cycle within the same tab session.
let refreshing = false
let updatePending = false
let router: AppRouter | undefined
// The router names the next page as soon as a navigation starts. This one stays
// on screen until the next has loaded.
let shownPath: string | undefined
const RELOAD_ONCE_KEY = "rzl_sw_reloaded"

const isInGame = (): boolean => {
  const playerStatus = usePlayerStore.getState().status
  const {
    status: managerStatus,
    experienceTransition,
    gameId,
  } = useManagerStore.getState()
  const isPaired = !!(managerStatus || experienceTransition || gameId)
  const paths = [shownPath, router?.state.location.pathname]
  if (
    paths.some(
      (path) =>
        path &&
        (GAME_ROUTE.test(path) || (isPaired && DISPLAY_ROUTE.test(path))),
    )
  ) {
    return true
  }
  return (
    (!!playerStatus && ACTIVE_QUESTION_STATUSES.has(playerStatus.name)) ||
    (!!managerStatus && ACTIVE_QUESTION_STATUSES.has(managerStatus.name))
  )
}

const doReload = (): void => {
  if (refreshing) {
    return
  }
  // sessionStorage once-flag bound to __APP_VERSION__: if we already reloaded
  // for this version in this tab session, never reload again — defends against
  // a controllerchange that re-fires immediately after the reload. New versions
  // will reload again.
  try {
    if (sessionStorage.getItem(RELOAD_ONCE_KEY) === __APP_VERSION__) {
      return
    }
    sessionStorage.setItem(RELOAD_ONCE_KEY, __APP_VERSION__)
  } catch {
    // sessionStorage may be unavailable (private mode / blocked); fall through
    // and rely on the in-memory `refreshing` guard only.
  }
  refreshing = true
  window.location.reload()
}

const reloadWhenSafe = (): void => {
  if (updatePending && !isInGame()) {
    updatePending = false
    doReload()
  }
}

// Triggered when a freshly-activated SW takes control. Reloads now when safe,
// otherwise on the first route or status change after the game.
export const handleSwUpdateActivated = (): void => {
  updatePending = true
  reloadWhenSafe()
}

const probeSwUpdate = (): void => {
  safeSwCall(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    await registration?.update()
  })
}

// Wire up the controllerchange listener for the auto-injected (registerType:
// "autoUpdate") service worker. A new deploy -> new SW installs, skipWaiting +
// clientsClaim activate it -> `controllerchange` fires -> guarded reload.
//
// Guard against the FIRST-EVER install: on a page with no prior controller, the
// initial SW activation also fires controllerchange, and reloading then is both
// pointless and surprising. Capturing the controller presence at module init
// lets us reload only on genuine UPDATES.
export const initSwAutoReload = (appRouter: AppRouter): void => {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return
  }
  router = appRouter
  router.subscribe("onResolved", () => {
    shownPath = appRouter.state.location.pathname
    reloadWhenSafe()
  })
  usePlayerStore.subscribe(reloadWhenSafe)
  useManagerStore.subscribe(reloadWhenSafe)

  const hadControllerAtStartup = !!navigator.serviceWorker.controller
  probeSwUpdate()

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadControllerAtStartup) {
      // First-ever SW taking control of this client — not an update.
      return
    }
    handleSwUpdateActivated()
  })
}
