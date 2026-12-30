import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import errorsDe from "@razzoozle/web/locales/de/errors.json"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"

import { QuestionTypeSelector } from "../QuestionTypeSelector"

const renderComponent = async (component: React.ReactElement) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: "de",
    ns: ["quizz", "errors"],
    resources: {
      de: { quizz: quizzDe, errors: errorsDe },
    },
  })

  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>{component}</I18nextProvider>,
  )

  return html
}

describe("QuestionTypeSelector (SSR, Trigger)", () => {
  it("renders trigger with correct accessibility attributes", async () => {
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="choice"
        onTypeChange={vi.fn()}
      />,
    )

    expect(html).toContain('data-testid="question-type-trigger"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain(`aria-label="${quizzDe.type.selectType}: ${quizzDe.type.choice}"`)
  })

  it("displays active type label on trigger", async () => {
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="slider"
        onTypeChange={vi.fn()}
      />,
    )

    expect(html).toContain('data-testid="question-type-trigger"')
    expect(html).toContain(`>${quizzDe.type.slider}</span>`)
  })

  it("renders ChevronDown icon on trigger", async () => {
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="choice"
        onTypeChange={vi.fn()}
      />,
    )

    expect(html).toContain("lucide-chevron-down")
  })

  it("renders trigger without mx-4 column overflow and with min-h-11 touch target", async () => {
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="choice"
        onTypeChange={vi.fn()}
      />,
    )

    const triggerMatch = /<button[^>]*data-testid="question-type-trigger"[^>]*>/.exec(html)
    expect(triggerMatch?.[0]).toBeTruthy()
    expect(triggerMatch?.[0]).not.toContain("mx-4")
    expect(triggerMatch?.[0]).toContain("min-h-11")
  })
})
