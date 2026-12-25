import { EVENTS, QUESTION_TYPES } from "@razzoozle/common/constants"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import CatalogPickerModal from "../CatalogPickerModal"
import { cleanup, fire, hasText, render, setupDom } from "./editorHarness"

vi.mock("react-i18next", async () => (await import("./editorHarness")).i18nMock)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./editorHarness")).socketContextMock,
)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
}))

beforeEach(setupDom)
afterEach(cleanup)

it("says that the catalog could not be read instead of calling it empty", () => {
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)

  fire(EVENTS.CATALOG.ERROR, "errors:catalog.loadFailed")
  expect(hasText("errors:catalog.loadFailed")).toBe(true)
  expect(hasText("manager:catalog.empty")).toBe(false)

  fire(EVENTS.CATALOG.DATA, [])
  expect(hasText("manager:catalog.empty")).toBe(true)
})

it("reports a load failure while keeping the last loaded entries usable", () => {
  const question = { question: "Last loaded question" }
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)

  fire(EVENTS.CATALOG.DATA, [{ id: "1", question }])
  fire(EVENTS.CATALOG.ERROR, "errors:catalog.loadFailed")
  expect(hasText("errors:catalog.loadFailed")).toBe(true)
  expect(hasText(question.question)).toBe(true)

  fire(EVENTS.CATALOG.DATA, [])
  expect(hasText("errors:catalog.loadFailed")).toBe(false)
})

it.each(QUESTION_TYPES)("names the question type %s", (type) => {
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)

  fire(EVENTS.CATALOG.DATA, [{ id: "1", question: { question: "Q", type } }])

  expect(hasText(TYPE_META_BY_ID[type].labelKey)).toBe(true)
})
