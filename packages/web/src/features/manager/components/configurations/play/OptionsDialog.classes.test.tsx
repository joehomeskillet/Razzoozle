// The class picker of the options with the real texts: a removed key shows up raw.
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import { OptionsDialog } from "./OptionsDialog"
import { defaultPlayOptions } from "./playOptions"

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))

const config: ManagerConfig = { quizz: [], results: [], submissions: [], klassenEnabled: true }

it.each(["de", "en", "es", "fr", "it", "zh"])("Klassenwahl zeigt Text statt Schlüssel (%s)", async (language) => {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    fallbackLng: false,
    ns: ["manager", "common"],
    resources: {
      [language]: {
        manager: (await import(`../../../../../locales/${language}/manager.json`)).default,
        common: (await import(`../../../../../locales/${language}/common.json`)).default,
      },
    },
  })

  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <OptionsDialog
        open
        options={{ ...defaultPlayOptions(config), classId: "gone" }}
        config={config}
        classes={[{ id: 1, name: "3a" }]}
        onApply={vi.fn()}
        onClose={vi.fn()}
        returnFocusTo={() => ""}
      />
    </I18nextProvider>,
  )

  expect(html).toContain('data-testid="class-select"')
  expect(html).toContain(`<option value="">${i18n.t("manager:assignments.chooseClass")}</option>`)
  expect(html).not.toMatch(/(selectQuizz|play|assignments|gameMode|teams)\.[a-zA-Z]/)
})
