import { EVENTS, QUESTION_TYPES } from "@razzoozle/common/constants"
import { ACK_TIMEOUT_MS } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import CatalogPickerModal from "../CatalogPickerModal"
import {
  button,
  cleanup,
  click,
  emit,
  find,
  findAll,
  fire,
  focused,
  hasText,
  perform,
  render,
  setupDom,
} from "./editorHarness"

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
  expect(hasText("quizz:picker.lastLoaded")).toBe(true)
  expect(hasText(question.question)).toBe(true)

  click(button("common:offlinePage.retry"))
  expect(emit.mock.calls.filter(([event]) => event === EVENTS.CATALOG.LIST)).toHaveLength(2)
  expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")
  expect(hasText(question.question)).toBe(true)

  fire(EVENTS.CATALOG.DATA, [])
  expect(hasText("errors:catalog.loadFailed")).toBe(false)
  expect(hasText("quizz:picker.lastLoaded")).toBe(false)
})

it("inserts a catalog question with the short row action", () => {
  const question = { question: "Which one?" }
  const onPick = vi.fn()
  const onClose = vi.fn()
  render(<CatalogPickerModal open onClose={onClose} onPick={onPick} />)
  fire(EVENTS.CATALOG.DATA, [{ id: "1", question }])

  click(button("manager:catalog.insert"))
  expect(onPick).toHaveBeenCalledExactlyOnceWith(question)
  expect(onClose).toHaveBeenCalledOnce()
})

it.each(QUESTION_TYPES)("names the question type %s", (type) => {
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)

  fire(EVENTS.CATALOG.DATA, [{ id: "1", question: { question: "Q", type } }])

  expect(hasText(TYPE_META_BY_ID[type].labelKey)).toBe(true)
})

it.each([
  [{ type: "fill-blank", segments: ["", ""], slots: [{ options: ["der", "die"], correctIndex: 1 }] }, "die"],
  [{ type: "mathematik", correct: 56, tolerance: 0 }, "56"],
  // The tiles are not in view here, so their letter would say nothing.
  [{ answers: ["Bern", "Genf"], solutions: [0] }, "Bern"],
])("tells questions with the same text apart by their solution (%#)", (fields, solution) => {
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)
  fire(EVENTS.CATALOG.DATA, [{ id: "1", question: { question: "Setze das richtige Wort ein.", ...fields } }])
  expect(find((p) => p["data-testid"] === "catalog-solution").children).toBe(solution)
})

it("finds a question by the solution shown with it", () => {
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)
  fire(EVENTS.CATALOG.DATA, ["Bern", "Rom"].map((city) => ({
    id: city, question: { question: "Wie heisst die Hauptstadt?", answers: [city, "Genf"], solutions: [0] },
  })))
  perform(() => find((p) => p.id === "catalog-picker-search").onChange({ target: { value: "bern" } }))
  expect(findAll((p) => p["data-testid"] === "catalog-solution").map((p) => p.children)).toEqual(["Bern"])
})

it("shows a loading state until the first reply, not an empty catalog", () => {
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)

  expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")
  expect(hasText("manager:catalog.empty")).toBe(false)

  fire(EVENTS.CATALOG.DATA, [])
  expect(hasText("manager:catalog.empty")).toBe(true)
})

it("offers a retry when the catalog never replies", () => {
  vi.useFakeTimers()
  try {
    render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)
    perform(() => vi.advanceTimersByTime(ACK_TIMEOUT_MS))
    expect(hasText("errors:catalog.loadFailed")).toBe(true)
    click(button("common:offlinePage.retry"))
    expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")
  } finally {
    cleanup()
    vi.useRealTimers()
  }
})

it.each([false, true])("clears a search without hits (load failure: %s)", (loadFailed) => {
  const question = { question: "Capital of France" }
  const search = () => find((p) => p.id === "catalog-picker-search")
  render(<CatalogPickerModal open onClose={() => {}} onPick={() => {}} />)
  fire(EVENTS.CATALOG.DATA, [{ id: "1", question }])
  if (loadFailed) fire(EVENTS.CATALOG.ERROR, "errors:catalog.loadFailed")
  perform(() => search().onChange({ target: { value: "zzz" } }))
  expect(hasText(question.question)).toBe(false)
  expect(hasText("errors:catalog.loadFailed")).toBe(loadFailed)

  click(button("quizz:picker.clearSearch"))

  expect(search().value).toBe("")
  expect(focused).toEqual(["catalog-picker-search"])
  expect(hasText(question.question)).toBe(true)
})
