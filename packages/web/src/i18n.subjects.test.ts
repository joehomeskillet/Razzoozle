import { expect, it } from "vitest"
import i18n, { loadRouteTranslations } from "./i18n"

it.each([
  ["en", "Subjects", "Subject", /\bsubjects?\b/i, /\blabels?\b/i],
  ["fr", "Matières", "Matière", /\bmatières?\b/i, /étiquettes?|libellés?|\blabels?\b/i],
  ["es", "Asignaturas", "Asignatura", /\basignaturas?\b/i, /\b(?:etiquetas?|materias?)\b/i],
  ["it", "Materie", "Materia", /\bmateri[ae]\b/i, /\betichett[ae]\b/i],
  ["zh", "科目", "科目", /科目/, /标签/],
] as const)("uses consistent subject wording in %s", async (lng, tab, field, subject, formerTerm) => {
  await i18n.changeLanguage(lng)
  await loadRouteTranslations("/manager/config/klassen")
  const t = i18n.getFixedT(lng, null)
  const options = { fallbackLng: false, count: 1, name: "ABC" }

  expect(t("manager:tabs.labels", options)).toBe(tab)
  expect(t("manager:labels.addLabel", options)).toBe(field)
  const keys = [
    "manager:media.readOnlyHint", "manager:classes.deleteImpactLabels",
    ...["description", "emptyState", "create", "namePlaceholder", "deleteTitle", "deleteConfirm",
      "assignTitle", "noLabels", "editTitle", "assignLabel", "editLabel", "deleteLabel",
      "errors.name_exists", "errors.create_failed", "errors.update_failed", "errors.not_found",
      "errors.delete_failed", "errors.invalid_label_ids"].map((key) => `manager:labels.${key}`),
    ...["nameExists", "invalid", "nameRequired", "idRequired", "invalidEntityId", "assignFailed"]
      .map((key) => `errors:label.${key}`),
  ]

  for (const key of keys) {
    const text = t(key, options)
    expect(text, key).toMatch(subject)
    expect(text, key).not.toMatch(formerTerm)
  }
})
