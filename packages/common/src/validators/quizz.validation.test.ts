import { readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { questionReadValidator, questionValidator, quizzReadValidator, quizzValidator } from "./quizz"

interface QuestionFixtureCase {
  name: string
  valid: boolean
  expectedError?: string
  question: Record<string, unknown>
}

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, "../../../..")
const fixturesPath = join(here, "__fixtures__/question-cases.json")
const fixtureCases = JSON.parse(
  readFileSync(fixturesPath, "utf8"),
) as QuestionFixtureCase[]

const LOCALES = ["de", "en", "es", "fr", "it", "zh"] as const

const collectFiles = (dir: string, exts: string[]): string[] => {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      out.push(...collectFiles(full, exts))
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

describe("questionValidator - shared fixture parity cases", () => {
  it("loads at least 30 shared edge-case fixtures", () => {
    expect(fixtureCases.length).toBeGreaterThanOrEqual(30)
  })

  it.each(fixtureCases)("$name", (testCase) => {
    const result = questionValidator.safeParse(testCase.question)
    expect(result.success).toBe(testCase.valid)
    if (!testCase.valid) {
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe(testCase.expectedError)
        expect(result.error.issues[0]?.path.length).toBeGreaterThan(0)
      }
    }
  })
})

describe("questionValidator & quizzValidator - field paths", () => {
  it("attaches field paths on mathematik, wortarten, slot, matching, drop-pin, sequencing, and solutions issues", () => {
    const cases: Array<{
      input: Record<string, unknown>
      expectedPath: Array<string | number>
      expectedMessage: string
    }> = [
      {
        input: {
          question: "Math",
          type: "mathematik",
          tolerance: 0.1,
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["correct"],
        expectedMessage: "errors:quizz.mathematikCorrectMissing",
      },
      {
        input: {
          question: "Math",
          type: "mathematik",
          correct: 5,
          tolerance: -1,
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["tolerance"],
        expectedMessage: "errors:quizz.mathematikToleranceNegative",
      },
      {
        input: {
          question: "Math",
          type: "mathematik",
          correct: 5,
          tolerance: 0.1,
          decimals: 8,
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["decimals"],
        expectedMessage: "errors:quizz.mathematikDecimalsRange",
      },
      {
        input: {
          question: "Wortarten",
          type: "wortarten",
          sentence: "Der Hund",
          tokens: ["Der", "Hund"],
          posSet: ["Artikel", "Nomen"],
          solutions: [0, 3],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["solutions", 1],
        expectedMessage: "errors:quizz.invalidSolutionIndex",
      },
      {
        input: {
          question: "Fill",
          type: "fill-blank",
          segments: ["A ", " B"],
          slots: [{ options: ["ok", "  "], correctIndex: 0 }],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["slots", 0, "options", 1],
        expectedMessage: "errors:quizz.slotOptionEmpty",
      },
      {
        input: {
          question: "Match",
          type: "matching",
          leftItems: [{ label: "", options: ["A", "B"], correctIndex: 0 }],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["leftItems", 0, "label"],
        expectedMessage: "errors:quizz.matchingLabelEmpty",
      },
      {
        input: {
          question: "Pin",
          type: "drop-pin",
          media: { type: "video", url: "https://example.com/a.mp4" },
          hotspots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["media", "type"],
        expectedMessage: "errors:quizz.dropPinMediaRequired",
      },
      {
        input: {
          question: "Pin",
          type: "drop-pin",
          media: { type: "image", url: "/media/map.png" },
          hotspots: [{ x: 0.1, y: 0.1, w: 0.005, h: 0.2 }],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["hotspots", 0, "w"],
        expectedMessage: "errors:quizz.dropPinHotspotSize",
      },
      {
        input: {
          question: "Seq",
          type: "sequencing",
          items: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
          correctOrder: ["a", "a"],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["correctOrder", 1],
        expectedMessage: "errors:quizz.sequencingOrderInvalid",
      },
      {
        input: {
          question: "Wortarten",
          type: "wortarten",
          sentence: "Der Hund",
          tokens: ["Der", "Hund"],
          posSet: ["Artikel", "Nomen"],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["solutions"],
        expectedMessage: "errors:quizz.wortartenSolutionsLength",
      },
      {
        input: {
          question: "Pick two",
          type: "multiple-select",
          answers: ["a", "b", "c"],
          solutions: [0, 0],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["solutions"],
        expectedMessage: "errors:quizz.solutionsMin2",
      },
      {
        input: {
          question: "Type",
          type: "type-answer",
          acceptedAnswers: ["Bern"],
          matchMode: 42,
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["matchMode"],
        expectedMessage: "errors:quizz.invalidMatchMode",
      },
      {
        input: {
          question: "Choice",
          type: "choice",
          media: null,
          answers: ["A", "B"],
          solutions: [0],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["media"],
        expectedMessage: "errors:quizz.invalidPayload",
      },
    ]

    for (const c of cases) {
      const res = questionValidator.safeParse(c.input)
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe(c.expectedMessage)
        expect(res.error.issues[0]?.path).toEqual(c.expectedPath)
      }
    }
  })

  it("rejects themeId > 80 chars with localized key and path", () => {
    const res = quizzValidator.safeParse({
      subject: "Quiz",
      themeId: "a".repeat(81),
      questions: [
        {
          question: "Q?",
          type: "choice",
          answers: ["A", "B"],
          solutions: [0],
          cooldown: 5,
          time: 20,
        },
      ],
    })
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error.issues[0]?.message).toBe("errors:quizz.themeIdTooLong")
      expect(res.error.issues[0]?.path).toEqual(["themeId"])
    }
  })

  it("loads saved legacy drop-pin without media.type via read validator while keeping write strict", () => {
    const legacyQuiz = {
      subject: "Legacy Drop-Pin",
      questions: [
        {
          question: "Where is Bern?",
          type: "drop-pin",
          media: { url: "/media/ch-map.png" },
          hotspots: [{ x: 0.2, y: 0.3, w: 0.1, h: 0.1 }],
          cooldown: 5,
          time: 20,
        },
      ],
    }

    expect(quizzReadValidator.safeParse(legacyQuiz).success).toBe(true)
    const writeRes = quizzValidator.safeParse(legacyQuiz)
    expect(writeRes.success).toBe(false)
    if (!writeRes.success) {
      expect(writeRes.error.issues[0]?.message).toBe(
        "errors:quizz.dropPinMediaRequired",
      )
    }

    expect(
      questionReadValidator.safeParse({
        question: "Legacy Math",
        type: "mathematik",
        cooldown: 5,
        time: 20,
      }).success,
    ).toBe(true)
    expect(
      questionReadValidator.safeParse({
        question: "Legacy Wortarten",
        type: "wortarten",
        sentence: "Der Hund",
        tokens: ["Der", "Hund"],
        posSet: ["Artikel", "Nomen"],
        cooldown: 5,
        time: 20,
      }).success,
    ).toBe(true)
  })
})

describe("errors:quizz.* locale coverage across Zod validators and rust/server/src", () => {
  it("defines every errors:quizz.* key used in Zod and Rust in all six locales", () => {
    const zodFiles = collectFiles(
      join(repoRoot, "packages/common/src/validators"),
      [".ts"],
    ).filter((f) => !f.endsWith(".test.ts"))
    const rustFiles = collectFiles(join(repoRoot, "rust/server/src"), [".rs"])

    const usedKeys = new Set<string>()
    const keyRegex = /errors:quizz\.([A-Za-z0-9_]+)/g

    for (const file of [...zodFiles, ...rustFiles]) {
      const content = readFileSync(file, "utf8")
      for (const match of content.matchAll(keyRegex)) {
        if (match[1]) {
          usedKeys.add(match[1])
        }
      }
    }

    expect(usedKeys.size).toBeGreaterThan(20)

    const missing: string[] = []
    for (const locale of LOCALES) {
      const errorsPath = join(
        repoRoot,
        `packages/web/src/locales/${locale}/errors.json`,
      )
      const parsed = JSON.parse(readFileSync(errorsPath, "utf8")) as {
        quizz?: Record<string, string>
      }
      const quizzDict = parsed.quizz ?? {}

      for (const key of usedKeys) {
        const val = quizzDict[key]
        if (typeof val !== "string" || val.trim().length === 0) {
          missing.push(`${locale}:quizz.${key}`)
        }
      }
    }

    expect(missing).toEqual([])
  })
})
