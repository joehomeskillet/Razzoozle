import { expect, it } from "vitest"
import i18n, { loadRouteTranslations } from "./i18n"

// «Ansehen» im Editor läuft in einem eigenen Rahmen: eigene Datei, damit kein
// früher geladener Weg den Bereich schon mitgebracht hat.
it("loads the answer texts for the editor preview", async () => {
  await i18n.changeLanguage("de")
  await loadRouteTranslations("/display/editor")
  expect(i18n.t("quizz:multipleSelect.selectHint")).toBe("Mehrere Antworten wählbar")
})
