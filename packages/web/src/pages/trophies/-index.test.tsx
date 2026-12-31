import { cleanup, find, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ComponentType } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { Route } from "./index"

vi.mock("@razzoozle/web/features/game/components/TrophyGallery", () => ({
  default: ({ back }: { back: React.ReactNode }) => back,
}))
vi.mock("@razzoozle/web/features/characters/useCharacters", () => ({ useCharacters: () => "full" }))
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
)

afterEach(cleanup)

it("sets the phone work scene on the trophy page", () => {
  setupDom()
  const html = document.createElement("html")
  html.setAttribute("data-surface", "console")
  Object.assign(document, { documentElement: html })
  const Page = Route.options.component as ComponentType
  render(<Page />)

  expect(html.getAttribute("data-surface")).toBe("phone")
  expect(html.getAttribute("data-scene")).toBe("work")
})

it.each([
  ["https://quiz.example/party/game-1", 2, true],
  ["https://quiz.example/quizz/quiz-1/solo", 2, true],
  ["https://elsewhere.example/", 2, false],
  ["", 1, false],
] as const)("uses the previous quiz page when opened from %s", (referrer, length, goesBack) => {
  setupDom()
  const back = vi.fn()
  Object.assign(document, { referrer })
  Object.assign(window, { location: { origin: "https://quiz.example" }, history: { length, back } })
  const Page = Route.options.component as ComponentType
  render(<Page />)

  const link = find((props) => props.href === "/")
  const preventDefault = vi.fn()
  link.onClick?.({ button: 0, preventDefault })
  expect(back).toHaveBeenCalledTimes(Number(goesBack))
  expect(preventDefault).toHaveBeenCalledTimes(Number(goesBack))
})
