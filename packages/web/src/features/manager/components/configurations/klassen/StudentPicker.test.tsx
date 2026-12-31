import { cleanup, find, findAll, hasText, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"
import StudentPicker from "./StudentPicker"

vi.mock("react-i18next", async () => (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

afterEach(cleanup)

it("finds a student without the accent and in any word order", () => {
  setupDom()
  render(
    <StudentPicker
      open classId={1} className="4b" onClose={vi.fn()} onSelect={vi.fn()}
      allStudents={["Zoé Rochat", "Levin Frei"].map((displayName, index) => ({ id: index + 1, displayName, classes: [] }))}
    />,
  )
  const search = (value: string) => {
    perform(() => find(p => p["aria-label"] === "manager:classes.pickerSearchPlaceholder").onChange({ target: { value } }))
    return findAll(p => p.type !== "text" && Boolean(p.onClick)).length
  }
  for (const value of ["zoe", "Zoe ", "Rochat Zoé"]) {
    expect(search(value), value).toBe(1)
    expect(hasText("Zoé Rochat"), value).toBe(true)
  }
  expect(search("Zoe Frei")).toBe(0)
  expect(search(" ")).toBe(2)
})
