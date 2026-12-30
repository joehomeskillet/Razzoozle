import { createInstance } from "i18next"
import { test, expect, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import MultiSelectGrid from "./MultiSelectGrid"

const translations = createInstance()
await translations.init({ lng: "en", resources: { en: { common: {} } }, defaultNS: "common" })

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translations.t }),
}))

test("stage tiles keep the same geometry as single choice", () => {
  const threeAnswers = ["Option A", "Option B", "Option C"]
  const html = renderToStaticMarkup(
    <MultiSelectGrid answers={threeAnswers} />
  )

  const tiles = html.match(/<div[^>]*data-tile(?:="true")?[^>]*>/g) ?? []
  expect(tiles).toHaveLength(3)
  expect(tiles[0]).toMatch(/min-h-14|min-h-16/)
  expect(tiles[0]).toContain("break-words")
  expect(tiles[2]).toContain("col-span-2")
  expect(html).not.toContain("<button")
})
