// /submit must not offer a question type it has no inputs for.
import { TYPE_META } from "@razzoozle/web/lib/questionTypeMeta"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import SubmitPage from "./SubmitPage"

const config = vi.hoisted(() => ({ excludeTypes: [] as string[] }))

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
vi.mock("@razzoozle/web/features/submission/QuestionMarksField", () => ({
  default: () => null,
}))
vi.mock(
  "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia",
  () => ({ default: () => null }),
)
vi.mock(
  "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig",
  () => ({
    default: ({ excludeTypes = [], section }: { excludeTypes?: string[]; section?: string }) => {
      if (section === "type") config.excludeTypes = excludeTypes

      return null
    },
  }),
)

it("names the type section once, because the selector has no visible label", () => {
  const html = renderToStaticMarkup(<SubmitPage />)
  expect(html.split("quizz:question.config.questionType")).toHaveLength(2)
})

it("gives the language combobox a translated accessible name", () => {
  const html = renderToStaticMarkup(<SubmitPage />)
  expect(html).toMatch(/<button[^>]*role="combobox"[^>]*aria-label="common:language.label"/)
})

it("offers only the types with inputs and renders section labels without uppercase", () => {
  const html = renderToStaticMarkup(<SubmitPage />)

  expect([...config.excludeTypes].sort()).toEqual([
    "drop-pin",
    "fill-blank",
    "matching",
    "mathematik",
    "sequencing",
    "vokabelliste",
    "wortarten",
  ])
  expect(TYPE_META.length - config.excludeTypes.length).toBe(11)
  expect(html).toContain("text-sm font-semibold text-field-ink")
  expect(html).not.toContain("uppercase")
  expect(html).not.toContain("tracking-wide")
})
