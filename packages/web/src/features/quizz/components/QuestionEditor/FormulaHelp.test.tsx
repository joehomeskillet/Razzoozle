import {
  button,
  cleanup,
  click,
  findAll,
  hasText,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import de from "@razzoozle/web/locales/de/quizz.json"
import en from "@razzoozle/web/locales/en/quizz.json"
import es from "@razzoozle/web/locales/es/quizz.json"
import fr from "@razzoozle/web/locales/fr/quizz.json"
import it from "@razzoozle/web/locales/it/quizz.json"
import zh from "@razzoozle/web/locales/zh/quizz.json"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, test } from "vitest"
import { FormulaHelp } from "./FormulaHelp"

const locales = { de, en, es, fr, it, zh }

beforeEach(setupDom)
afterEach(cleanup)

test.each(Object.entries(locales))("every sign has a name to read out and the shortcut is explained in %s", async (lng, quizz) => {
  const i18n = createInstance()
  await i18n.init({ lng, fallbackLng: false, ns: ["quizz"], resources: { [lng]: { quizz } } })
  render(<I18nextProvider i18n={i18n}><FormulaHelp /></I18nextProvider>)
  click(button(quizz.math.open))
  expect(quizz.math.shortcut).toContain("Alt+F")
  expect(hasText(quizz.math.shortcut)).toBe(true)

  // The switch, fraction, root and power say it in words. All others are signs.
  const buttons = findAll((props) => !!props.onClick)
  const signs = buttons.filter((props) => props["aria-label"])
  expect([buttons.length, signs.length]).toEqual([14, 10])
  const names = signs.map((props) => props["aria-label"])
  expect(new Set(names).size).toBe(names.length)
  expect(names).toEqual(signs.map((props) => props.title))
  for (const name of names) {
    // A missing text would come back as its key.
    expect(name).not.toContain("symbol.")
    expect(name).not.toMatch(/[·÷±≤≥≠π°²³]/u)
  }
})
