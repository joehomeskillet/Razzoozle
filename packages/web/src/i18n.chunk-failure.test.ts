import { afterEach, beforeEach, expect, it, vi } from "vitest"
import deGame from "./locales/de/game.json"
import deSubmit from "./locales/de/submit.json"
import enCommon from "./locales/en/common.json"
import enSubmit from "./locales/en/submit.json"

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal("localStorage", { getItem: () => "de", setItem: () => {} })
})

afterEach(() => {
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

it("still starts when the retry fails too and shows English for the lost files", async () => {
  loseChunk("./locales/de/common.json")
  loseChunk("./locales/de/submit.json")
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })))
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

  const { default: i18n } = await import("./i18n")

  expect(i18n.language).toBe("de")
  expect(i18n.getResourceBundle("de", "game")).toEqual(deGame)
  expect(i18n.getResourceBundle("en", "common")).toEqual(enCommon)
  expect(i18n.getResourceBundle("en", "submit")).toEqual(enSubmit)
  expect(i18n.t("common:loading")).toBe(enCommon.loading)
  expect(warn).toHaveBeenCalledTimes(2)
})
