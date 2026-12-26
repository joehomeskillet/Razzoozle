// Unit tests for the service-worker auto-reload guard (swAutoReload.ts).
//
// The two stores are mocked so we can drive `status` per test and replay
// `subscribe` callbacks to simulate a status transition. navigator /
// window.location.reload / sessionStorage are stubbed via vi.stubGlobal. Module
// state is reset by vi.resetModules() and
// a fresh dynamic import inside each test, so cases stay independent and
// deterministic (no real timers / network). Mirrors the package's vitest
// conventions (describe/it/expect, 2-space indent, no semicolons).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Status = { name: string } | null

// vi.hoisted so the vi.mock factories below can close over this mutable state.
const h = vi.hoisted(() => ({
  playerStatus: null as Status,
  managerStatus: null as Status,
  gameId: null as string | null,
  experienceTransition: null as object | null,
  openDialog: null as object | null,
  subs: [] as Array<() => void>,
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: {
    getState: () => ({ status: h.playerStatus }),
    subscribe: (cb: () => void) => {
      h.subs.push(cb)
      return () => {}
    },
  },
}))

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: {
    getState: () => ({
      status: h.managerStatus,
      gameId: h.gameId,
      experienceTransition: h.experienceTransition,
    }),
    subscribe: (cb: () => void) => {
      h.subs.push(cb)
      return () => {}
    },
  },
}))

const RELOAD_ONCE_KEY = "rzl_sw_reloaded"

// The two router members swAutoReload uses.
let routeListeners: Array<() => void> = []
const router = {
  state: { location: { pathname: "/" } },
  subscribe: (_event: "onResolved", cb: () => void) => {
    routeListeners.push(cb)
    return () => {}
  },
}
// The router names the next page at once, but the old one stays on screen until
// the next one has loaded and onResolved fires.
const startGoTo = (pathname: string): void => {
  router.state.location.pathname = pathname
}
const goTo = (pathname: string): void => {
  startGoTo(pathname)
  for (const cb of routeListeners) {
    cb()
  }
}

let ccListeners: Array<() => void>
let reloadMock: ReturnType<typeof vi.fn>
let updateMock: ReturnType<typeof vi.fn>
let sessionStore: Map<string, string>

const setupGlobals = (controller: object | null): void => {
  ccListeners = []
  reloadMock = vi.fn()
  updateMock = vi.fn()
  sessionStore = new Map<string, string>()

  vi.stubGlobal("navigator", {
    serviceWorker: {
      controller,
      addEventListener: (ev: string, cb: () => void) => {
        if (ev === "controllerchange") {
          ccListeners.push(cb)
        }
      },
      getRegistration: vi.fn().mockResolvedValue({ update: updateMock }),
    },
  })

  vi.stubGlobal("window", { location: { reload: reloadMock } })
  vi.stubGlobal("document", { querySelector: () => h.openDialog })

  vi.stubGlobal("sessionStorage", {
    getItem: (k: string): string | null => sessionStore.get(k) ?? null,
    setItem: (k: string, v: string): void => {
      sessionStore.set(k, v)
    },
  })

  vi.stubGlobal("__APP_VERSION__", "1.0.0-test")
}

const fireControllerChange = (controller = {}): void => {
  Object.assign(navigator.serviceWorker, { controller })
  for (const cb of ccListeners) {
    cb()
  }
}

beforeEach(() => {
  vi.resetModules()
  h.playerStatus = null
  h.managerStatus = null
  h.gameId = null
  h.experienceTransition = null
  h.openDialog = null
  h.subs = []
  routeListeners = []
  router.state.location.pathname = "/"
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("initSwAutoReload", () => {
  it("first-ever SW install does not reload", async () => {
    setupGlobals(null)
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    fireControllerChange()

    expect(reloadMock).not.toHaveBeenCalled()

    fireControllerChange()
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it("genuine update reloads when not in an active question", async () => {
    setupGlobals({})
    h.playerStatus = { name: "SHOW_LEADERBOARD" }
    h.managerStatus = null
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    fireControllerChange()

    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it("reloads after leaving the game for another build with the same package version", async () => {
    const current = {}
    setupGlobals(current)
    sessionStore.set(RELOAD_ONCE_KEY, "1.0.0-test")
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    goTo("/party/game-1")
    fireControllerChange()
    expect(reloadMock).not.toHaveBeenCalled()

    goTo("/")
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })


  it("ignores duplicate notifications for the controller already serving this page", async () => {
    const current = {}
    setupGlobals(current)
    const { initSwAutoReload, handleSwUpdateActivated } = await import("./swAutoReload")

    initSwAutoReload(router)
    handleSwUpdateActivated()
    fireControllerChange(current)

    expect(reloadMock).not.toHaveBeenCalled()
  })
  it.each(["SHOW_QUESTION", "SELECT_ANSWER"])(
    "defers reload during %s then reloads on transition",
    async (name) => {
      setupGlobals({})
      h.playerStatus = { name }
      h.managerStatus = null
      const { initSwAutoReload } = await import("./swAutoReload")

      initSwAutoReload(router)
      fireControllerChange()

      // Active question — reload must be deferred, and a store subscription armed.
      expect(reloadMock).not.toHaveBeenCalled()
      expect(h.subs.length).toBeGreaterThan(0)

      // Status leaves the active phase; replaying the subscriptions fires the
      // pending reload exactly once (the one-shot `done` guard prevents repeats).
      h.playerStatus = { name: "SHOW_LEADERBOARD" }
      for (const cb of h.subs) {
        cb()
      }

      expect(reloadMock).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    ["/party/game-1", "WAIT"],
    ["/party/game-1", "PAUSED"],
    ["/party/game-1", "SHOW_RESULT"],
    ["/party/manager/game-1", "SHOW_LEADERBOARD"],
    ["/quizz/quiz-1/solo", null],
  ])("defers reload on %s (status %s) until the route is left", async (path, name) => {
    setupGlobals({})
    router.state.location.pathname = path
    h.playerStatus = name ? { name } : null
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    fireControllerChange()
    for (const cb of h.subs) {
      cb()
    }
    expect(reloadMock).not.toHaveBeenCalled()

    goTo("/")
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it("keeps the entries of an open dialog in the console", async () => {
    setupGlobals({})
    router.state.location.pathname = "/manager/config"
    h.openDialog = {}
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    fireControllerChange()
    expect(reloadMock).not.toHaveBeenCalled()

    h.openDialog = null
    goTo("/manager/config")
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it("changes over on the assignment page as long as no attempt is on show", async () => {
    setupGlobals({})
    router.state.location.pathname = "/quizz/quiz-1/assignment/task-1"
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    fireControllerChange()
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it("keeps an open assignment attempt and changes over after it", async () => {
    setupGlobals({})
    router.state.location.pathname = "/quizz/quiz-1/assignment/task-1"
    const { holdReloadForAttempt, initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    holdReloadForAttempt(true)
    fireControllerChange()
    expect(reloadMock).not.toHaveBeenCalled()

    holdReloadForAttempt(false)
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it.each(["/quizz/quiz-1/solo", "/party/game-1"])(
    "keeps %s on screen while the next page still loads",
    async (path) => {
      setupGlobals({})
      const { initSwAutoReload } = await import("./swAutoReload")

      initSwAutoReload(router)
      goTo(path)
      startGoTo("/")
      fireControllerChange()
      for (const cb of h.subs) {
        cb()
      }
      expect(reloadMock).not.toHaveBeenCalled()

      goTo("/")
      expect(reloadMock).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    ["/display/play", { managerStatus: { name: "PAUSED" } }],
    ["/satellite/game-1", { managerStatus: { name: "SHOW_LEADERBOARD" } }],
    ["/satellite/game-1", { experienceTransition: {} }],
    // Paired by code, first status still on its way: a reload loses the pairing.
    ["/display/play", { gameId: "game-1" }],
  ])("defers reload on the paired screen %s (%o) until it is left", async (path, state) => {
    setupGlobals({})
    router.state.location.pathname = path
    Object.assign(h, state)
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    fireControllerChange()
    expect(reloadMock).not.toHaveBeenCalled()

    goTo("/display")
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it("reloads a screen that is unpaired but stays on its route", async () => {
    setupGlobals({})
    router.state.location.pathname = "/display/play"
    h.gameId = "game-1"
    h.managerStatus = { name: "SHOW_LEADERBOARD" }
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    fireControllerChange()
    expect(reloadMock).not.toHaveBeenCalled()

    h.gameId = null
    h.managerStatus = null
    for (const cb of h.subs) {
      cb()
    }
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it("does not reload on navigation without an update", async () => {
    setupGlobals({})
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    goTo("/party/game-1")
    goTo("/")

    expect(reloadMock).not.toHaveBeenCalled()
  })

  it("probes for SW updates on init", async () => {
    setupGlobals({})
    const { initSwAutoReload } = await import("./swAutoReload")

    initSwAutoReload(router)
    await vi.waitFor(() => {
      expect(updateMock).toHaveBeenCalledTimes(1)
    })
  })

  it("handles getRegistration rejection without crashing", async () => {
    setupGlobals({})
    // Capture the mock on the path actually used after re-stub (do not assert
    // the stale updateMock from setupGlobals — that registration is replaced).
    const getRegistration = vi
      .fn()
      .mockRejectedValue(new Error("lookup failed"))
    vi.stubGlobal("navigator", {
      serviceWorker: {
        controller: {},
        addEventListener: vi.fn(),
        getRegistration,
      },
    })
    const { initSwAutoReload } = await import("./swAutoReload")

    expect(() => initSwAutoReload(router)).not.toThrow()
    await vi.waitFor(() => {
      expect(getRegistration).toHaveBeenCalledTimes(1)
    })
  })

  it("handles ServiceWorkerRegistration.update rejection without crashing", async () => {
    setupGlobals({})
    const rejectUpdate = vi.fn().mockRejectedValue(new Error("update failed"))
    vi.stubGlobal("navigator", {
      serviceWorker: {
        controller: {},
        addEventListener: vi.fn(),
        getRegistration: vi.fn().mockResolvedValue({
          update: rejectUpdate,
        }),
      },
    })
    const { initSwAutoReload } = await import("./swAutoReload")

    expect(() => initSwAutoReload(router)).not.toThrow()
    await vi.waitFor(() => {
      expect(rejectUpdate).toHaveBeenCalledTimes(1)
    })
  })
})
