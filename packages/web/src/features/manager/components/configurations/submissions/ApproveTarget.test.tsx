import {
  button, cleanup, click, find, hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
import { useState, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ApproveTarget } from "./ApproveTarget"

vi.mock("react-i18next", async () => (
  await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
).i18nMock)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
}))

const onChange = vi.fn()
const target = "manager:submissions.editor.target"
const search = "manager:submissions.editor.search"
const newQuiz = "manager:submissions.editor.newQuiz"

const Picker = () => {
  const [value, setValue] = useState("")
  return (
    <ConfigProvider data={{ quizz: [
      { id: "fossils", subject: "Fossils" },
      { id: "rocks", subject: "Rock Cycle" },
      { id: "archive", subject: "Archive", archived: true },
    ], submissions: [], results: [] }}>
      <ApproveTarget value={value} onChange={(next) => {
        onChange(next)
        setValue(next)
      }} />
    </ConfigProvider>
  )
}

beforeEach(setupDom)
afterEach(cleanup)

it("offers_catalog_and_active_quizzes_and_remembers_recent_selections", () => {
  render(<Picker />)
  click(button(target))
  expect(hasText("manager:submissions.editor.catalog")).toBe(true)
  expect(hasText("Archive")).toBe(false)
  expect(onChange).not.toHaveBeenCalled()
  click(button("Fossils"))
  expect(onChange).toHaveBeenLastCalledWith("fossils")
  click(find((p) => p["aria-label"] === `${target} Fossils`))
  expect(hasText("manager:submissions.editor.recent")).toBe(true)
  perform(() => find((p) => p.placeholder === search).onChange({ target: { value: "CYCLE" } }))
  expect(hasText("manager:submissions.editor.recent")).toBe(false)
  expect(() => button("Fossils")).toThrow("No rendered element matches")
  click(button("Rock Cycle"))
  expect(onChange).toHaveBeenLastCalledWith("rocks")
})

it("finds a quiz by its words in any order", () => {
  render(<Picker />)
  click(button(target))
  perform(() => find((p) => p.placeholder === search).onChange({ target: { value: "cycle  röck" } }))
  expect(button("Rock Cycle")).toBeTruthy()
  expect(() => button("Fossils")).toThrow("No rendered element matches")
})

it("new_quiz_title_is_committed_only_on_confirmation", () => {
  render(<Picker />)
  click(button(target))
  click(button(newQuiz))
  expect(onChange).not.toHaveBeenCalled()
  const title = find((p) => p.id && p.value === "")
  perform(() => title.onChange({ target: { value: "  New Topic  " } }))
  expect(onChange).not.toHaveBeenCalled()
  perform(() => find((p) => p.onSubmit).onSubmit({ preventDefault: vi.fn() }))
  expect(onChange).toHaveBeenCalledExactlyOnceWith("new:New Topic")
})
