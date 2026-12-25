import { expect, it, vi } from "vitest"
import deGame from "./locales/de/game.json"
import enCommon from "./locales/en/common.json"
import enSubmit from "./locales/en/submit.json"

it("still starts when initial locale chunks are lost and shows English for them", async () => {
  vi.stubGlobal("localStorage", { getItem: () => "de", setItem: () => {} })
  // A browser keeps a failed import() until reload, so these fail every time.
  for (const path of ["./locales/de/common.json", "./locales/de/submit.json"]) {
    vi.doMock(path, () => {
      throw new Error("chunk lost")
    })
  }
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

  const { default: i18n } = await import("./i18n")

  expect(i18n.language).toBe("de")
  expect(i18n.getResourceBundle("de", "game")).toEqual(deGame)
  expect(i18n.getResourceBundle("en", "common")).toEqual(enCommon)
  expect(i18n.getResourceBundle("en", "submit")).toEqual(enSubmit)
  expect(i18n.t("common:loading")).toBe(enCommon.loading)
  expect(warn).toHaveBeenCalledTimes(2)
})
