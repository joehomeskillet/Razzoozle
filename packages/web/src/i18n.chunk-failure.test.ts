import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { useTranslation } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createDomDocument, flushAct } from "./experiences/shared/test-utils/dom-shim"
import deCommon from "./locales/de/common.json"
import deGame from "./locales/de/game.json"
import deSubmit from "./locales/de/submit.json"
import enCommon from "./locales/en/common.json"
import enSubmit from "./locales/en/submit.json"

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal("localStorage", { getItem: () => "de", setItem: () => {} })
})

afterEach(() => {
  vi.doUnmock("./locales/de/common.json")
  vi.doUnmock("./locales/de/submit.json")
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

it("fetches a lost startup chunk again after a pause and shows German", async () => {
  let lostAt = 0
  let fetchedAt = 0
  loseChunk("./locales/de/submit.json", () => {
    lostAt = Date.now()
  })
  const fetch = vi.fn(async (_url: string) => {
    fetchedAt = Date.now()
    return Response.json(deSubmit)
  })
  vi.stubGlobal("fetch", fetch)
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

  const { default: i18n } = await import("./i18n")

  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toContain("/locales/de/submit.json")
  expect(fetchedAt - lostAt).toBeGreaterThanOrEqual(250)
  expect(i18n.getResourceBundle("de", "submit")).toEqual(deSubmit)
  expect(warn).not.toHaveBeenCalled()
})

it.each(["online event", "foreground retry"])("restores German in the mounted form after a failed startup via %s", async (trigger) => {
  loseChunk("./locales/de/common.json")
  loseChunk("./locales/de/submit.json")
  let connected = false
  const fetch = vi.fn(async (url: string) => {
    if (!connected) return new Response(null, { status: 503 })
    return Response.json(url.endsWith("/common.json") ? deCommon : deSubmit)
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
  expect(i18n.getResourceBundle("de", "game")).toEqual(deGame)
  expect(i18n.getResourceBundle("en", "common")).toEqual(enCommon)
  expect(i18n.getResourceBundle("en", "submit")).toEqual(enSubmit)
  expect(i18n.t("common:loading")).toBe(enCommon.loading)
  expect(warn).toHaveBeenCalledTimes(2)

  function SubmitTitle() {
    const { t } = useTranslation("submit", { i18n })
    return createElement("h1", null, t("form.title"))
  }

  const root = createRoot(doc.body as unknown as HTMLElement)
  try {
    await flushAct(() => root.render(createElement(SubmitTitle)))
    expect(doc.body.children[0]).toHaveProperty("textContent", enSubmit.form.title)
    // The import fallback, i18next backend, and immediate recovery all saw 503.
    expect(fetch.mock.calls.filter(([url]) => url.includes("/locales/de/submit.json"))).toHaveLength(3)

    connected = true
    await flushAct(async () => {
      if (trigger === "online event") events.dispatchEvent(new Event("online"))
      await vi.waitFor(() => expect(i18n.getResourceBundle("de", "submit")).toEqual(deSubmit), {
        timeout: 4_000,
      })
    })
    expect(i18n.t("submit:form.title")).toBe(deSubmit.form.title)
    expect(doc.body.children[0]).toHaveProperty("textContent", deSubmit.form.title)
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
