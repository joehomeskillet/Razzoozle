import { cleanup, findAll, hasText, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { PublicErrorNotice } from "./ErrorPage"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_key: string, options: { defaultValue: string }) => options.defaultValue, i18n: { language: "de" } }),
}))
// The chunk with the board and its drawings cannot be loaded.
vi.mock("@razzoozle/web/features/game/phone/PhoneNotice", () => {
  throw new Error("Failed to fetch dynamically imported module")
})

beforeEach(setupDom)
afterEach(cleanup)

it("shows the emergency text without a drawing when the chunk of the board is missing", async () => {
  render(<PublicErrorNotice id="crash" onAction={() => {}} />)
  await act(async () => { await vi.dynamicImportSettled() })
  expect(hasText("Neu laden")).toBe(true)
  // The same tree, after the import has failed: no picture in it.
  expect(findAll((props) => props.src !== undefined || props.alt !== undefined)).toHaveLength(0)
})
