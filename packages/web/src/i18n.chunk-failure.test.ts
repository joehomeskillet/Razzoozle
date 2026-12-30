import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { useTranslation } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createDomDocument, flushAct } from "./experiences/shared/test-utils/dom-shim"
import deCommon from "./locales/de/common.json"
import deGame from "./locales/de/game.json"
import deJoin from "./locales/de/join.json"
import deQuizz from "./locales/de/quizz.json"
import enCommon from "./locales/en/common.json"
import enGame from "./locales/en/game.json"
import enJoin from "./locales/en/join.json"
import enSubmit from "./locales/en/submit.json"
import frGame from "./locales/fr/game.json"

beforeEach(() => {
  vi.resetModules()
  vi.doMock("i18next", async (importOriginal) => {
    const actual = await importOriginal<typeof import("i18next")>()
    return { ...actual, default: actual.createInstance() }
  })
  vi.stubGlobal("localStorage", { getItem: () => "de", setItem: () => {} })
})

afterEach(() => {
  vi.doUnmock("./locales/de/common.json")
  vi.doUnmock("./locales/de/game.json")
  vi.doUnmock("./locales/de/join.json")
  vi.doUnmock("./locales/de/submit.json")
  vi.doUnmock("./locales/de/errors.json")
  vi.doUnmock("./locales/de/quizz.json")
  vi.doUnmock("./locales/en/errors.json")
  vi.doUnmock("./locales/en/game.json")
  vi.doUnmock("./locales/fr/common.json")
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// Chrome 100 and iOS 16 keep a failed import() until reload, so these mocks
// fail every time. Only a new request can bring the file back.
const loseChunk = (path: string, onLoad = () => {}) =>
  vi.doMock(path, () => {
    onLoad()
    throw new Error("chunk lost")
  })

it("fetches a lost join chunk again after a pause and shows German", async () => {
  let lostAt = 0
  let fetchedAt = 0
  loseChunk("./locales/de/join.json", () => {
    lostAt = Date.now()
  })
  const fetch = vi.fn(async (_url: string) => {
    fetchedAt = Date.now()
    return Response.json(deJoin)
  })
  vi.stubGlobal("fetch", fetch)
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

  const { default: i18n } = await import("./i18n")

  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toContain("/locales/de/join.json")
  expect(fetchedAt - lostAt).toBeGreaterThanOrEqual(250)
  expect(i18n.t("join:join.prompt")).toBe(deJoin.join.prompt)
  expect(warn).not.toHaveBeenCalled()
})

it.each(["online event", "foreground retry"])("restores German in the mounted form after a failed startup via %s", async (trigger) => {
  loseChunk("./locales/de/common.json")
  loseChunk("./locales/de/join.json")
  let connected = false
  const fetch = vi.fn(async (url: string) => {
    if (!connected) return new Response(null, { status: 503 })
    return Response.json(url.endsWith("/common.json") ? deCommon : deJoin)
  })
  vi.stubGlobal("fetch", fetch)
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  const events = new EventTarget()
  const doc = Object.assign(createDomDocument(), { documentElement: { lang: "" } })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", Object.assign(doc.defaultView, {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  }))
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

  const { default: i18n } = await import("./i18n")

  expect(i18n.language).toBe("de")
  expect(i18n.hasResourceBundle("de", "game")).toBe(false)
  expect(i18n.getResourceBundle("en", "join")).toEqual(enJoin)
  expect(i18n.getResourceBundle("en", "common")).toEqual(enCommon)
  expect(i18n.getResourceBundle("en", "submit")).toEqual(enSubmit)
  expect(i18n.t("common:loading")).toBe(enCommon.loading)
  expect(warn).toHaveBeenCalledTimes(2)

  function JoinTitle() {
    const { t } = useTranslation("join", { i18n })
    return createElement("h1", null, t("join.prompt"))
  }

  const root = createRoot(doc.body as unknown as HTMLElement)
  try {
    await flushAct(() => root.render(createElement(JoinTitle)))
    expect(doc.body.children[0]).toHaveProperty("textContent", enJoin.join.prompt)
    // The import fallback, i18next backend, and immediate recovery all saw 503.
    expect(fetch.mock.calls.filter(([url]) => url.includes("/locales/de/join.json"))).toHaveLength(3)

    connected = true
    await flushAct(async () => {
      if (trigger === "online event") events.dispatchEvent(new Event("online"))
      await vi.waitFor(() => expect(i18n.getResourceBundle("de", "join")).toEqual(deJoin), {
        timeout: 4_000,
      })
    })
    expect(i18n.t("join:join.prompt")).toBe(deJoin.join.prompt)
    expect(doc.body.children[0]).toHaveProperty("textContent", deJoin.join.prompt)
  } finally {
    await flushAct(() => root.unmount())
  }
}, 10_000)

it("starts with English fallback when the JSON response body stalls", async () => {
  loseChunk("./locales/de/submit.json")
  const fetch = vi.fn(async (_url: string, options?: RequestInit) => {
    const signal = options?.signal
    return new Response(new ReadableStream({
      start(controller) {
        signal?.addEventListener("abort", () => controller.error(signal.reason), { once: true })
      },
    }))
  })
  vi.stubGlobal("fetch", fetch)
  vi.spyOn(console, "warn").mockImplementation(() => {})

  const { default: i18n } = await import("./i18n")

  expect(i18n.t("submit:form.title")).toBe(enSubmit.form.title)
  expect(fetch).toHaveBeenCalledTimes(2)
  for (const [, options] of fetch.mock.calls) {
    expect(options?.signal?.aborted).toBe(true)
  }
}, 10_000)

it.each(["/party/fixture-id", "/quizz/fixture-id/solo"])("loads game copy on a fresh visit to %s", async (path) => {
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  expect(i18n.hasResourceBundle("de", "game")).toBe(false)
  await loadRouteTranslations(path)
  expect(i18n.t("game:waitingForAnswers")).toBe(deGame.waitingForAnswers)
  expect(i18n.hasResourceBundle("de", "quizz")).toBe(true)
})

it("opens the game even when both error locales fail", async () => {
  loseChunk("./locales/de/errors.json")
  loseChunk("./locales/en/errors.json")
  const fetch = vi.fn(async (_url: string) => new Response(null, { status: 503 }))
  vi.stubGlobal("fetch", fetch)
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  await expect(loadRouteTranslations("/party/fixture-id")).resolves.toBeUndefined()
  await vi.waitFor(() => {
    expect(i18n.t("game:waitingForAnswers")).toBe(deGame.waitingForAnswers)
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/de/errors.json"), expect.anything())
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/en/errors.json"), expect.anything())
  })
})

it("uses preloaded English while German namespaces recover in parallel", async () => {
  loseChunk("./locales/de/game.json")
  loseChunk("./locales/de/quizz.json")
  const waiting = new Map<string, (value: Response) => void>()
  vi.stubGlobal("fetch", (url: string) => new Promise<Response>((resolve) => {
    waiting.set(new URL(url, "https://quiz.example").pathname.split("/").pop()!, resolve)
  }))
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  i18n.addResourceBundle("en", "game", enGame)
  const navigation = loadRouteTranslations("/party/fixture-id")
  try {
    await expect(Promise.race([
      navigation.then(() => "opened"),
      new Promise((resolve) => setTimeout(() => resolve("blocked"), 200)),
    ])).resolves.toBe("opened")
    expect(i18n.t("game:waitingForAnswers")).toBe(enGame.waitingForAnswers)
    await vi.waitFor(() => expect([...waiting.keys()].sort()).toEqual(["game.json", "quizz.json"]))
    const { PyramidPlayerStatus } = await import("./experiences/pyramid/PyramidPlayerStatus")
    const hud = renderToStaticMarkup(createElement(PyramidPlayerStatus, {
      teamState: { teamId: "red", name: "Red", rank: 1, score: 0, step: 4, delta: 0, answeredCount: 0, memberCount: 2 },
    }))
    expect(hud).toContain("Step 4/10")
  } finally {
    waiting.get("game.json")?.(Response.json(deGame))
    waiting.get("quizz.json")?.(Response.json(deQuizz))
  }
  await vi.waitFor(() => {
    expect(i18n.t("game:waitingForAnswers")).toBe(deGame.waitingForAnswers)
    expect(i18n.t("quizz:multipleSelect.selectHint")).toBe(deQuizz.multipleSelect.selectHint)
  })
})

it("keeps navigation pending and resumes it in the same document when the network returns", async () => {
  loseChunk("./locales/de/game.json")
  loseChunk("./locales/en/game.json")
  let reachable = false
  const fetch = vi.fn(async (url: string) => reachable
    ? Response.json(url.includes("/de/") ? deGame : enGame)
    : new Response(null, { status: 503 }))
  vi.stubGlobal("fetch", fetch)
  const window = new EventTarget()
  const listen = vi.spyOn(window, "addEventListener")
  vi.stubGlobal("window", window)
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  const controller = new AbortController()
  const opened = vi.fn()
  const navigation = loadRouteTranslations("/party/fixture-id", controller.signal).then(opened)
  try {
    await vi.waitFor(() => expect(listen).toHaveBeenCalledWith("online", expect.any(Function), { once: true }))
    expect(opened).not.toHaveBeenCalled()
    reachable = true
    window.dispatchEvent(new Event("online"))
    await expect(navigation).resolves.toBeUndefined()
    expect(i18n.t("game:waitingForAnswers")).toBe(deGame.waitingForAnswers)
  } finally {
    controller.abort()
  }
})

it.each(["/manager/config", "/display", "/r/fixture-id", "/submit"])("opens %s although the game copy is unreachable", async (path) => {
  loseChunk("./locales/de/game.json")
  loseChunk("./locales/en/game.json")
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }))
  const { loadRouteTranslations } = await import("./i18n")
  await expect(loadRouteTranslations(path)).resolves.toBeUndefined()
})

it("asks again for German game copy lost during the prefetch while English loaded", async () => {
  loseChunk("./locales/de/game.json")
  let reachable = false
  vi.stubGlobal("fetch", async () => reachable
    ? Response.json(deGame)
    : new Response(null, { status: 503 }))
  const { default: i18n, prefetchGameTranslations, loadRouteTranslations } = await import("./i18n")
  prefetchGameTranslations()
  await vi.waitFor(() => expect(i18n.hasResourceBundle("en", "game")).toBe(true), { timeout: 4_000 })
  await i18n.loadNamespaces("game")
  expect(i18n.hasResourceBundle("de", "game")).toBe(false)

  reachable = true
  await loadRouteTranslations("/party/fixture-id")
  await vi.waitFor(() => expect(i18n.t("game:waitingForAnswers")).toBe(deGame.waitingForAnswers))
})

it("loads the game in a language whose switch started on the PIN screen", async () => {
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  vi.doMock("./locales/fr/common.json", async (importOriginal) => {
    await held
    return importOriginal()
  })
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  const switching = i18n.changeLanguage("fr")
  try {
    await loadRouteTranslations("/party/fixture-id")
    await vi.waitFor(() => expect(i18n.getResourceBundle("fr", "game")).toEqual(frGame))
  } finally {
    release()
    await switching
  }
  expect(i18n.t("game:waitingForAnswers")).toBe(frGame.waitingForAnswers)
})

it("fetches JSON when a dynamic import stalls", async () => {
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  vi.doMock("./locales/de/game.json", async (importOriginal) => {
    await held
    return importOriginal()
  })
  const fetch = vi.fn(async () => Response.json(deGame))
  vi.stubGlobal("fetch", fetch)
  const { default: i18n, prefetchGameTranslations } = await import("./i18n")
  prefetchGameTranslations()
  try {
    await vi.waitFor(() => expect(i18n.getResourceBundle("de", "game")).toEqual(deGame), { timeout: 2_500 })
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/locales/de/game.json"), expect.anything())
  } finally {
    release()
  }
})
