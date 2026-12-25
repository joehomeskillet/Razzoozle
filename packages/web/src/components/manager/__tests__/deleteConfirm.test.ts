import { createInstance } from "i18next"
import { expect, it } from "vitest"

it.each(["de", "en", "es", "fr", "it", "zh"])("names deletion targets in %s", async (lng) => {
  const manager = (await import(`../../../locales/${lng}/manager.json`)).default
  const i18n = createInstance()
  await i18n.init({ lng, fallbackLng: false, resources: { [lng]: { manager } } })

  expect(i18n.t("manager:media.deleteConfirm", { name: "a.webp" })).toContain("a.webp")
  expect(i18n.t("manager:catalog.deleteConfirm", { name: "Frage X" })).toContain("Frage X")
  for (const key of ["media.bulk.deleteConfirm", "catalog.bulkDeleteConfirm", "result.bulkDeleteTitle", "quizz.bulkDeleteConfirm"]) {
    for (const count of [1, 2]) {
      expect(i18n.t(`manager:${key}`, { count })).toContain(String(count))
    }
  }
  if (lng === "de") {
    expect(i18n.t("manager:media.bulk.deleteConfirm", { count: 1 })).toContain("1 Medium")
    expect(i18n.t("manager:catalog.bulkDeleteConfirm", { count: 1 })).toContain("1 ausgewählte Frage wird")
    expect(i18n.t("manager:result.bulkDeleteTitle", { count: 1 })).toContain("1 Ergebnis löschen")
    expect(i18n.t("manager:quizz.bulkDeleteConfirm", { count: 1 })).toContain("1 ausgewähltes Quiz wird")
  }
})
