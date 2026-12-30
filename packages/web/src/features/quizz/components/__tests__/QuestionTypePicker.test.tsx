import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import de from "@razzoozle/web/locales/de/quizz.json"
import fr from "@razzoozle/web/locales/fr/quizz.json"
import zh from "@razzoozle/web/locales/zh/quizz.json"
import { QuestionTypePicker } from "../QuestionTypePicker"

const config = vi.hoisted(() => ({ klassenEnabled: false }))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (select: (state: { config: typeof config }) => boolean) => select({ config }),
}))

// Render the picker content on the server. Playwright exercises the real dialog.
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
}))

const renderPicker = async ({
  klassenEnabled = false,
  currentType,
  excludeTypes,
  language = "de",
}: {
  klassenEnabled?: boolean
  currentType?: QuestionTypeKey
  excludeTypes?: QuestionTypeKey[]
  language?: "de" | "fr" | "zh"
} = {}) => {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    resources: { de: { quizz: de }, fr: { quizz: fr }, zh: { quizz: zh } },
  })
  config.klassenEnabled = klassenEnabled
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <QuestionTypePicker
        open
        onOpenChange={vi.fn()}
        onPick={vi.fn()}
        currentType={currentType}
        excludeTypes={excludeTypes}
      />
    </I18nextProvider>,
  )
}

it("fifteen_types_without_class_mode", async () => {
  const withoutClass = await renderPicker({ currentType: "choice" })
  const withClass = await renderPicker({ klassenEnabled: true })
  expect(withoutClass.match(/role="option"/g)).toHaveLength(15)
  expect(withClass.match(/role="option"/g)).toHaveLength(18)
  expect(withoutClass).toContain(de.type.choiceDesc)
  expect(withoutClass).toContain(de.typeGroup.arrange)
  expect(withoutClass).not.toContain("Klassenmodus")
})

it("keeps the current mathematics type and honours other exclusions", async () => {
  const html = await renderPicker({ currentType: "mathematik", excludeTypes: ["mathematik", "poll"] })
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1)
  expect(html).toContain('aria-label="Mathematik"')
  expect(html).not.toContain('data-testid="question-type-option-poll"')
  expect(html).not.toContain('data-testid="question-type-option-wortarten"')
  expect(html).not.toContain('data-testid="question-type-option-vokabelliste"')
})

it.each([["fr", fr], ["zh", zh]] as const)("renders translated type descriptions and headings in %s", async (language, quizz) => {
  const html = await renderPicker({ language })
  expect(html).toContain(quizz.type.choiceDesc)
  expect(html).toContain(quizz.typeGroup.language)
})
