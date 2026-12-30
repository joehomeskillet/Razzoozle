import { afterEach, beforeEach, expect, it, vi } from "vitest"
import deGame from "./locales/de/game.json"
import deManager from "./locales/de/manager.json"
import enGame from "./locales/en/game.json"
import frSubmit from "./locales/fr/submit.json"

beforeEach(() => {
  vi.resetModules()
  vi.doMock("i18next", async (importOriginal) => {
    const actual = await importOriginal<typeof import("i18next")>()
    return { ...actual, default: actual.createInstance() }
  })
  vi.stubGlobal("localStorage", { getItem: () => "de", setItem: () => {} })
})

afterEach(async () => {
  // A slow import must not answer the next test.
  await vi.dynamicImportSettled()
  vi.doUnmock("./locales/de/game.json")
  vi.doUnmock("./locales/en/game.json")
  vi.doUnmock("./locales/de/manager.json")
  vi.doUnmock("./locales/fr/submit.json")
  vi.unstubAllGlobals()
})

// The import works, it only takes longer than its time limit.
const delayChunk = (path: string, ms: number) =>
  vi.doMock(path, async (importOriginal) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    return importOriginal()
  })

const loseChunk = (path: string) =>
  vi.doMock(path, () => {
    throw new Error("chunk lost")
  })

/** Answers after `ms`, or never. An aborted request fails as in the browser. */
const slowFetch = (answer?: (url: string) => unknown, ms?: number) =>
  (url: string, options?: RequestInit) => new Promise<Response>((resolve, reject) => {
    options?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true })
    if (answer) setTimeout(() => resolve(Response.json(answer(url))), ms)
  })

const within = (navigation: Promise<unknown>, ms: number) => Promise.race([
  navigation.then(() => "opened"),
  new Promise((resolve) => setTimeout(() => resolve("blocked"), ms)),
])

it("opens the game with an import that arrives after its time limit while the JSON hangs", async () => {
  delayChunk("./locales/de/game.json", 4_000)
  delayChunk("./locales/en/game.json", 4_000)
  vi.stubGlobal("fetch", slowFetch())
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  const controller = new AbortController()
  const navigation = loadRouteTranslations("/party/fixture-id", controller.signal)
  try {
    await expect(within(navigation, 3_500)).resolves.toBe("blocked")
    await expect(within(navigation, 2_000)).resolves.toBe("opened")
    expect(i18n.t("game:waitingForAnswers")).toBe(deGame.waitingForAnswers)
  } finally {
    controller.abort()
  }
}, 10_000)

it("opens the game when every JSON answer takes longer than the import may", async () => {
  loseChunk("./locales/de/game.json")
  loseChunk("./locales/en/game.json")
  vi.stubGlobal("fetch", slowFetch((url) => url.includes("/de/") ? deGame : enGame, 2_500))
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  const controller = new AbortController()
  try {
    await expect(within(loadRouteTranslations("/party/fixture-id", controller.signal), 7_000)).resolves.toBe("opened")
    expect(i18n.t("game:waitingForAnswers")).toBe(deGame.waitingForAnswers)
  } finally {
    controller.abort()
  }
}, 10_000)

it("takes over a language file that arrives after the language switch gave up on it", async () => {
  delayChunk("./locales/fr/submit.json", 4_000)
  vi.stubGlobal("fetch", slowFetch())
  const { default: i18n } = await import("./i18n")
  await i18n.changeLanguage("fr")
  expect(i18n.hasResourceBundle("fr", "submit")).toBe(false)
  await vi.waitFor(() => expect(i18n.t("submit:form.title")).toBe(frSubmit.form.title), { timeout: 3_000 })
}, 10_000)

it("waits for a slow import that has no JSON to fall back on", async () => {
  delayChunk("./locales/de/manager.json", 2_500)
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  await loadRouteTranslations("/manager")
  expect(i18n.t("manager:logout")).toBe(deManager.logout)
}, 10_000)

it.each([
  { scenario: "in German when it arrives during the head start", ownLanguageArrives: true, expected: deGame.waitingForAnswers },
  { scenario: "in English when German stays away", ownLanguageArrives: false, expected: enGame.waitingForAnswers },
])("opens the game $scenario", async ({ ownLanguageArrives, expected }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  vi.doMock("./locales/de/game.json", async () => {
    await held
    return { default: deGame }
  })
  const { default: i18n, loadRouteTranslations } = await import("./i18n")
  vi.useFakeTimers()
  const opened = vi.fn()
  const navigation = loadRouteTranslations("/party/fixture-id")
    .then(() => opened(i18n.t("game:waitingForAnswers")))

  try {
    // Let the actual English import finish before advancing the head start clock.
    await i18n.reloadResources(["en"], ["game"])
    expect(i18n.hasResourceBundle("en", "game")).toBe(true)
    await vi.advanceTimersByTimeAsync(250)
    expect(opened).not.toHaveBeenCalled()

    if (ownLanguageArrives) {
      release()
      await i18n.reloadResources(["de"], ["game"])
    } else {
      await vi.advanceTimersByTimeAsync(250)
    }
    await vi.advanceTimersByTimeAsync(0)
    expect(opened).toHaveBeenCalledExactlyOnceWith(expected)
  } finally {
    release()
    vi.useRealTimers()
    await navigation
  }
})
