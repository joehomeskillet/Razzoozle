import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { safeSwCall } from "@razzoozle/web/utils/safeSwCall"

// Protects a running question on any other route.
const ACTIVE_QUESTION_STATUSES = new Set(["SHOW_QUESTION", "SELECT_ANSWER"])

// Live game (player and host) and every solo mode under /quizz/$id. A reload
// there interrupts the game or loses the solo run, whatever the status is.
const GAME_ROUTE = /^\/(?:party|quizz)\//u

// An old version cannot hand in to a newer server, so this page changes over as
// soon as no attempt would be interrupted.
const ASSIGNMENT_ROUTE = /^\/quizz\/[^/]+\/assignment\//u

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

// A new page starts with the controller that already served it. Worker
// identity distinguishes activations even when the script URL stays the same.
let controller: ServiceWorker | null = null
let refreshing = false
let updatePending = false
let attemptOnShow = false
let joining = false
let router: AppRouter | undefined
// The router names the next page as soon as a navigation starts. This one stays
// on screen until the next has loaded.
let shownPath: string | undefined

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
        ((GAME_ROUTE.test(path) && (attemptOnShow || !ASSIGNMENT_ROUTE.test(path))) ||
          (isPaired && DISPLAY_ROUTE.test(path))),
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
  refreshing = true
  window.location.reload()
}

// A dialog holds entries that a reload would lose, such as a new deadline.
const isDialogOpen = (): boolean =>
  document.querySelector('[role="dialog"], [role="alertdialog"]') !== null

const reloadWhenSafe = (): void => {
  if (updatePending && !joining && !isInGame() && !isDialogOpen()) {
    updatePending = false
    doReload()
  }
}

export const holdReloadForJoin = (active: boolean): void => {
  joining = active
  reloadWhenSafe()
}

/** Told by the assignment page: an open attempt or its result is on the screen. */
export const holdReloadForAttempt = (onShow: boolean): void => {
  attemptOnShow = onShow
  reloadWhenSafe()
}

// Triggered when a freshly-activated SW takes control. Reloads now when safe,
// otherwise on the first route or status change after the game.
export const handleSwUpdateActivated = (): void => {
  const next = navigator.serviceWorker.controller
  if (!next || next === controller) return
  // The first install claims an uncontrolled page without requiring a reload.
  const isUpdate = controller !== null
  controller = next
  if (isUpdate) {
    updatePending = true
    reloadWhenSafe()
  }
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

  controller = navigator.serviceWorker.controller
  probeSwUpdate()

  navigator.serviceWorker.addEventListener("controllerchange", handleSwUpdateActivated)
}
