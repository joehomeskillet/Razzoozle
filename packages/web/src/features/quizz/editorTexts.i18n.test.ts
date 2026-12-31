import { createInstance } from "i18next"
import { beforeAll, describe, expect, it } from "vitest"

import { copyTitle } from "./components/QuizzEditorHeader"
import deManager from "../../locales/de/manager.json"
import deQuizz from "../../locales/de/quizz.json"
import enManager from "../../locales/en/manager.json"
import enQuizz from "../../locales/en/quizz.json"
import esManager from "../../locales/es/manager.json"
import esQuizz from "../../locales/es/quizz.json"
import frManager from "../../locales/fr/manager.json"
import frQuizz from "../../locales/fr/quizz.json"
import itManager from "../../locales/it/manager.json"
import itQuizz from "../../locales/it/quizz.json"
import zhManager from "../../locales/zh/manager.json"
import zhQuizz from "../../locales/zh/quizz.json"

// Contract for the texts of the new question editor (release 10.3): the later
// tasks only consume these keys, they never add them.
const resources = {
  de: { quizz: deQuizz, manager: deManager },
  en: { quizz: enQuizz, manager: enManager },
  es: { quizz: esQuizz, manager: esManager },
  fr: { quizz: frQuizz, manager: frManager },
  it: { quizz: itQuizz, manager: itManager },
  zh: { quizz: zhQuizz, manager: zhManager },
}

const expand = (ns: string, groups: Record<string, string>) =>
  Object.entries(groups).flatMap(([prefix, names]) =>
    names.split(" ").map((name) => `${ns}:${prefix}.${name}`),
  )

const KEYS = [
  ...expand("quizz", {
    "type": "choice multipleSelect boolean typeAnswer slider sequencing choiceDesc multipleSelectDesc booleanDesc typeAnswerDesc sliderDesc matchingDesc sequencingDesc dropPinDesc fillBlankDesc sentenceBuilderDesc wortartenDesc vokabellisteDesc mathematikDesc pollDesc wordCloudDesc brainstormDesc confidenceDesc microLessonDesc",
    "typeGroup": "common arrange language collect",
    "status": "saved draft saving offline conflict draftFailed unconfirmed reconciling",
    "list": "title open selectMany selectDone selectAll actions actionsFor move duplicate toCatalog remove notReady newQuestion moveTitle position moveConfirm addKey duplicated",
    "bulk": "open unchanged apply applyTimes applyPoints",
    "canvas": "counter questionText answers markCorrect isCorrect previous next settings options",
    "leave": "title text stay save keep remove removeTitle removeText removeConfirm",
    "conflict": "title text view copy copyTitle overwrite overwriteText",
    "editor": "heading",
    "draft": "title restore openSaved resume never newer untitled offlineTitle offlineText",
    "slider": "precision exact about rough acceptedRange acceptedExact scale unit",
    "matching": "term match addDistractor distractor distractorsFor matchRequired needSecond",
    "fillBlank": "sentence makeGap gapHint selectFirst wrong addWrong removeGap",
    "dropPin": "chooseFirst choose change draw area byNumbers addZone removeZone zoneLabel moved resized dropZonesTitle dropZonesDescription",
    "media": "add hint device library link drop dropImage dropHere useSelected shrunk wrongType",
    "math": "open fraction root power numerator denominator radicand base exponent insert edit remove preview invalid shortcut",
    "formula.symbol": "times dividedBy plusMinus lessOrEqual greaterOrEqual notEqual pi degrees squared cubed",
    "question.config": "displayTime questionDisplayHint",
    "preview": "open stage phone back current again needsConnection noSolution",
    "source": "title catalog quizzes back solution already",
    "sentenceBuilder": "preview",
    "sequencing": "preview",
    "noAnswers": "confidence wordCloud brainstorm microLesson",
    "typechange.fieldLabels": "hotspots",
  }),
  ...expand("manager", {
    "quizz.csv": "instructions fixed otherFile markCorrect invalidCorrectAnswer invalidCorrectIndex ambiguousCorrectAnswer",
    "templates": "saveTitle existsText replace createSecond",
  }),
]

const PLURAL_KEYS = [
  ...expand("quizz", {
    "list": "settingsApplied",
    "bulk": "title",
    "draft": "meta",
    "source": "insert inserted",
    "preview": "zoneCount",
  }),
  ...expand("manager", {
    "quizz.csv": "fix importCount leftOut",
    "templates": "saveText",
  }),
]

const rawText = (lng: string, key: string): unknown => {
  const [ns, path] = key.split(":")

  return path
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      resources[lng as keyof typeof resources][ns as "quizz" | "manager"],
    )
}

const placeholders = (text: string) =>
  [...new Set(text.match(/\{\{[^}]+\}\}/gu) ?? [])].sort()

const i18n = createInstance()

beforeAll(async () => {
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["quizz", "manager"],
    resources,
  })
})

describe.each(Object.keys(resources))("editor texts in %s", (lng) => {
  it("has every text with the same placeholders as German", () => {
    const t = i18n.getFixedT(lng)
    const de = i18n.getFixedT("de")
    const raw = { skipInterpolation: true }
    const broken = [
      ...KEYS.filter(
        (key) =>
          !i18n.exists(key, { lng }) ||
          placeholders(t(key, raw)).join() !== placeholders(de(key, raw)).join(),
      ),
      // Read the raw file: i18next falls back to _other for a missing form.
      ...PLURAL_KEYS.flatMap((key) =>
        new Intl.PluralRules(lng)
          .resolvedOptions()
          .pluralCategories.map((category) => `${key}_${category}`)
          .filter((form) => rawText(lng, form) === undefined),
      ),
      ...PLURAL_KEYS.flatMap((key) =>
        [1, 2, 1_000_000]
          .filter(
            (count) =>
              !i18n.exists(key, { lng, count }) ||
              !t(key, { count, date: "x" }).includes(String(count)),
          )
          .map((count) => `${key} (${count})`),
      ),
    ]

    expect(broken).toEqual([])
  })
})

describe.each(Object.keys(resources))("title of a copy in %s", (lng) => {
  const family = "👨‍👩‍👧"
  const t = (key: string, options: { title: string }) =>
    i18n.t(key, { ...options, lng, interpolation: { escapeValue: false } })

  it.each([
    ["an emoji at the end", `${"ä".repeat(254)}🦊`, /^ä+$/u],
    ["only composed emoji", family.repeat(51), new RegExp(`^(${family})+$`, "u")],
    ["a word at the cut", "Quiz ".repeat(51), /^(Quiz )*(Q|Qu|Qui|Quiz)$/u],
  ])("fits the limit and stays readable with %s", (_name, title, kept) => {
    expect([...title]).toHaveLength(255)
    const [before, after] = t("quizz:conflict.copyTitle", { title: "|" }).split("|")
    const copy = copyTitle(title, t)

    expect([...copy].length).toBeLessThanOrEqual(255)
    // A composed emoji counts up to five characters here and is dropped whole.
    expect([...copy].length).toBeGreaterThan(249)
    expect(copy.endsWith(after)).toBe(true)
    expect(copy.slice(before.length, -after.length)).toMatch(kept)
  })

  it("leaves a title that fits as it is", () => {
    expect(copyTitle("Rund & rund", t)).toBe(t("quizz:conflict.copyTitle", { title: "Rund & rund" }))
  })
})

describe("German wording of the new editor", () => {
  it("renames the question types", () => {
    expect(
      [
        "choice",
        "multipleSelect",
        "boolean",
        "typeAnswer",
        "slider",
        "sequencing",
      ].map((type) => i18n.t(`quizz:type.${type}`)),
    ).toEqual([
      "Eine richtige Antwort",
      "Mehrere richtige",
      "Wahr oder falsch",
      "Freitext",
      "Schätzen",
      "Reihenfolge",
    ])
  })

  it("words the CSV correction texts", () => {
    expect(
      [
        "markCorrect",
        "invalidCorrectAnswer",
        "invalidCorrectIndex",
        "ambiguousCorrectAnswer",
      ].map((key) => i18n.t(`manager:quizz.csv.${key}`)),
    ).toEqual([
      "Als richtig markieren",
      "In «Richtig» stehen die Nummern der richtigen Antworten ab 1, mehrere mit Komma, oder der Antworttext.",
      "Spalte correctIndex: Nummern der richtigen Antworten, die erste zählt als 0, mehrere mit Komma. Gezählt werden nur ausgefüllte Antworten.",
      "Die Zahl in «Richtig» passt zu einer Position und zu einer anderen Antwort. Kreuze die richtige Antwort an.",
    ])
  })

  it("says Trefferbereich in the preview and the type change dialog", () => {
    expect(
      [1, 2].map((count) => i18n.t("quizz:preview.zoneCount", { count })),
    ).toEqual(["1 Trefferbereich", "2 Trefferbereiche"])
    expect(i18n.t("quizz:typechange.fieldLabels.hotspots")).toBe(
      "Trefferbereiche",
    )
  })

  it("says Lernende instead of Spieler and Trefferbereich instead of Zone", () => {
    expect(JSON.stringify(deQuizz)).not.toContain("Spieler")
    expect(Object.values(deQuizz.dropPin).join(" ")).not.toContain("Zone")
    expect(i18n.t("quizz:dropPin.addZone")).toBe(
      "Weiteren Trefferbereich hinzufügen",
    )
  })
})
