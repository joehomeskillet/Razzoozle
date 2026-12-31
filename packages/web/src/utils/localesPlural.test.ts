import { createInstance } from "i18next"
import { beforeAll, expect, it } from "vitest"

const files = import.meta.glob<Record<string, unknown>>("../locales/*/*.json", { eager: true, import: "default" })

// Chinese has one form, so it is not asked for a singular.
const languages = ["de", "en", "es", "fr", "it"]
const i18n = createInstance()
const resources: Record<string, Record<string, Record<string, unknown>>> = {}
for (const [file, content] of Object.entries(files)) {
  const [language, name] = file.split("/").slice(-2)
  ;(resources[language] ??= {})[name.replace(".json", "")] = content
}

function flatten(value: object, prefix = ""): [string, string][] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === "string" ? [[prefix + key, child]] : flatten(child as object, `${prefix}${key}.`))
}

/** Keys with a count that need no singular of their own, and why. */
const withoutSingular: Record<string, string> = {
  "experience_hud:flowerPlant.growthDelta": "mass noun",
  "game:assignments.remainingAttempt": "the code picks it for exactly one",
  "game:assignments.remainingAttempts": "the code picks it for all other numbers",
  "game:phone.worlds.items.jokers": "the code picks items.joker for one",
  "game:rankDown": "direction word, does not inflect",
  "game:rankUp": "direction word, does not inflect",
  "manager:ai.generate.countValue": "label, colon, number",
  "manager:assignments.attemptLimit": "the code picks attemptLimitOne for one",
  "manager:assignments.attemptLimitOne": "the code picks it for exactly one",
  "manager:assignments.quizQuestionCount": "work package n309",
  "manager:assignments.unscoredQuestion": "the code picks it for exactly one",
  "manager:assignments.unscoredQuestions": "the code picks it for all other numbers",
  "manager:bulk.hiddenSelected": "label form in es, fr and it, invariant in de and en",
  "manager:catalog.savedCount": "the code picks catalog.saved for one",
  "manager:media.usage.restricted": "label, colon, number",
  "manager:media.usageBadge": "number and a times sign",
  "manager:schueler.createManyDiscardDescription": "label, colon, number",
  "manager:schueler.createManyDone": "label, colon, number",
  "manager:schueler.createManyDuplicates": "label, colon, number",
  "manager:schueler.createManyPreview": "number in brackets",
  "manager:schueler.createManyTooMany": "only shown above the limit",
  "manager:submissions.approveCount": "verb and number",
  "manager:submissions.rejectCount": "verb and number",
}

const countKeys = (language: string) => {
  const found = new Set<string>()
  for (const [ns, content] of Object.entries(resources[language])) {
    for (const [key, value] of flatten(content)) {
      if (value.includes("{{count}}")) found.add(`${ns}:${key.replace(/_(zero|one|two|few|many|other)$/, "")}`)
    }
  }
  return [...found].sort()
}

beforeAll(async () => {
  await i18n.init({ lng: "de", fallbackLng: false, resources, interpolation: { escapeValue: false } })
})

it.each(languages)("%s: every key with a count has a form for one", (language) => {
  const missing = countKeys(language).filter((id) => {
    const [ns, key] = id.split(":")
    const entries = new Map(flatten(resources[language][ns]))
    // Either «_one» beside the key, or the key itself is the singular beside «_other».
    return !(id in withoutSingular) && !entries.has(`${key}_one`) && !(entries.has(key) && entries.has(`${key}_other`))
  })
  expect(missing).toEqual([])
})

it.each(languages)("%s: one and two resolve to their forms", (language) => {
  const t = i18n.getFixedT(language)
  for (const id of countKeys(language).filter((id) => !(id in withoutSingular))) {
    const [ns, key] = id.split(":")
    const entries = new Map(flatten(resources[language][ns]))
    const forms = {
      1: entries.get(`${key}_one`) ?? entries.get(key),
      2: entries.get(`${key}_other`) ?? entries.get(key),
    }
    for (const count of [1, 2] as const) {
      // Placeholders without a value stay as they are on both sides.
      expect(t(id, { count }), id).toBe(t("missing", { count, defaultValue: forms[count] }))
    }
  }
})

it("lists only keys that exist", () => {
  const known = new Set(countKeys("de"))
  expect(Object.keys(withoutSingular).filter((id) => !known.has(id))).toEqual([])
})

it.each(languages)("%s writes no bracketed or slashed plural", (language) => {
  const offenders = Object.values(resources[language]).flatMap((content) => flatten(content))
    .filter(([, value]) => /\{\{count\}\} \p{L}+(?:\((?:s|e|es|n|en)\)|\/[ie]\b)/u.test(value))
  expect(offenders).toEqual([])
})

it.each([
  ["de", "manager:classes.bulkConfirmTitleDelete", "1 Klasse löschen?"],
  ["en", "manager:classes.bulkConfirmTitleDelete", "Delete 1 class?"],
  ["de", "manager:selectQuizz.experienceMode.skippedQuestions", "1 Frage kann in diesem Modus nicht verwendet werden und wird übersprungen"],
  ["en", "manager:result.playerCount", "1 student"],
  ["es", "manager:result.playerCount", "1 alumno"],
  ["fr", "manager:result.playerCount", "1 élève"],
  ["it", "manager:result.playerCount", "1 alunno"],
  ["es", "manager:bulk.selected", "1 seleccionado"],
  ["fr", "manager:assignments.answeredCount", "1 réponse"],
])("%s: %s with one", (language, key, expected) => {
  expect(i18n.getFixedT(language)(key, { count: 1 })).toBe(expected)
})

it.each([
  ["de", "1 Sekunde "],
  ["en", "1 second "],
  ["es", "1 segundo "],
  ["fr", "1 seconde "],
  ["it", "1 secondo "],
])("%s: the lock names one second", (language, expected) => {
  const text = i18n.getFixedT(language)("errors:assignments.locked", { count: 1, seconds: 1 })
  expect(text.replaceAll("\u00a0", " ")).toContain(expected)
})
