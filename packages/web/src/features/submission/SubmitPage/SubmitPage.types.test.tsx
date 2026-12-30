// /submit must not offer a question type it has no inputs for.
import { TYPE_META } from "@razzoozle/web/lib/questionTypeMeta"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import SubmitPage from "./SubmitPage"

vi.mock("@razzoozle/web/hooks/useScreenSize", () => ({ default: () => ({ width: 1366 }) }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() } }),
  useEvent: () => {},
}))
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: {} }),
}))

it("names the open type list", () => {
  const html = renderToStaticMarkup(<SubmitPage />)
  expect(html).toContain('<nav aria-label="quizz:question.config.questionType"')
})

it("gives the language combobox a translated accessible name", () => {
  const html = renderToStaticMarkup(<SubmitPage />)
  expect(html).toMatch(/<button[^>]*role="combobox"[^>]*aria-label="common:language.label"/)
})

it("offers only the types with inputs and renders section labels without uppercase", () => {
  const html = renderToStaticMarkup(<SubmitPage />)

  const excluded = TYPE_META.filter(meta => !html.includes("question-type-option-" + meta.id))
  expect(excluded.map(meta => meta.id).sort()).toEqual([
    "drop-pin",
    "fill-blank",
    "matching",
    "mathematik",
    "sequencing",
    "vokabelliste",
    "wortarten",
  ])
  expect(TYPE_META.length - excluded.length).toBe(11)
  expect(html).not.toContain("question-type-trigger")
  expect(html).not.toContain("uppercase")
  expect(html).not.toContain("tracking-wide")
})
