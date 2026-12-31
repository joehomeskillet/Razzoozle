import type { TFunction } from "i18next"

// What the dialog offers, in this order, and what the bundled templates use.
const CATEGORY_KEYS = new Map([
  ["custom", "manager:templates.categoryCustom"],
  ["language", "manager:templates.categories.language"],
  ["deutsch", "common:language.de"],
  ["english", "common:language.en"],
  ["science", "manager:templates.categories.science"],
  ["history", "manager:templates.categories.history"],
  ["math", "manager:templates.categories.math"],
  ["geografie", "submit:category.geography"],
])

export const TEMPLATE_CATEGORIES = [...CATEGORY_KEYS.keys()]

/** A category from elsewhere keeps its own name. */
export const templateCategoryLabel = (category: string, t: TFunction) => {
  const key = CATEGORY_KEYS.get(category)
  return key ? t(key) : category
}
