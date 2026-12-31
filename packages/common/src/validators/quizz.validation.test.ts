import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import { questionReadValidator, questionValidator, quizzReadValidator, quizzValidator } from "./quizz"
import { soloScoreSubmitValidator } from "./solo"
import { submissionFormValidator, submissionRecordValidator, submissionValidator } from "./submission"

vi.mock("uuid", () => ({
  v4: () => "12345678-1234-1234-1234-123456789012",
}))

interface QuestionFixtureCase {
  name: string
  valid: boolean
  expectedError?: string
  expectedUnit?: string
  expectedAbsent?: string[]
  readable?: boolean
  expectedAnswers?: string[]
  question: Record<string, unknown>
}

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, "../../../..")
const fixturesPath = join(here, "__fixtures__/question-cases.json")
const fixtureCases = JSON.parse(
  readFileSync(fixturesPath, "utf8"),
) as QuestionFixtureCase[]
const categoryCases = JSON.parse(
  readFileSync(join(here, "__fixtures__/submission-category-cases.json"), "utf8"),
) as Array<{ name: string; category: string | null; valid: boolean }>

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
    // Whatever a write accepts must stay readable.
    expect(questionReadValidator.safeParse(testCase.question).success).toBe(testCase.valid || testCase.readable === true)
    const result = questionValidator.safeParse(testCase.question)
    expect(result.success).toBe(testCase.valid)
    if (result.success) {
      if (testCase.expectedUnit !== undefined) {
        expect(result.data.unit).toBe(testCase.expectedUnit)
      }
      if (testCase.expectedAnswers !== undefined) {
        expect(result.data.answers).toEqual(testCase.expectedAnswers)
      }
      for (const field of testCase.expectedAbsent ?? []) {
        expect(result.data).not.toHaveProperty(field)
      }
    }
    if (!testCase.valid) {
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe(testCase.expectedError)
        expect(result.error.issues[0]?.path.length).toBeGreaterThan(0)
      }
    }
  })
})

describe("quiz and submission write validation", () => {
  const choice = {
    question: "Pick one",
    answers: ["A", "B"],
    solutions: [0],
    cooldown: 5,
    time: 20,
  }

  it("validates explicit covers and falls back on unknown saved motifs", () => {
    const quiz = { subject: "Quiz", questions: [choice] }
    for (const cover of ["rz:lab", "rz:flower_battle", "/media/map.png", "https://example.org/map.jpg"]) {
      expect(quizzValidator.parse({ ...quiz, cover }).cover).toBe(cover)
    }
    for (const cover of [42, null, "", "rz:other", "/media/../map.png", "data:text/html,hello"]) {
      expect(quizzValidator.safeParse({ ...quiz, cover }).success).toBe(false)
    }
    expect(quizzReadValidator.parse({ ...quiz, cover: "rz:other" }).cover).toBeUndefined()
  })

  it("reads a legacy blank title but requires a non-blank title on write", () => {
    const quiz = { subject: " \t\ufeff", questions: [choice] }

    expect(quizzReadValidator.safeParse(quiz).success).toBe(true)
    expect(quizzValidator.safeParse(quiz).error?.issues[0]).toMatchObject({
      message: "errors:quizz.subjectEmpty",
      path: ["subject"],
    })
  })

  it("can save a title change to a legacy quiz with unused answer fields", () => {
    const legacy = {
      subject: "Old title",
      questions: [{
        ...choice,
        type: "slider",
        min: 0,
        max: 10,
        correct: 5,
        answers: ["A", " "],
        solutions: [99],
      }],
    }
    const saved = quizzReadValidator.parse(legacy)
    expect(saved.questions[0]).not.toHaveProperty("solutions")
    const updated = quizzValidator.parse({ ...saved, subject: "New title" })

    expect(updated.subject).toBe("New title")
    expect(updated.questions[0]).not.toHaveProperty("answers")
    expect(updated.questions[0]).not.toHaveProperty("solutions")
  })

  it.each([" ", "\u0085"])("rejects blank public submission text %j at the question field", (question) => {
    const submission = { submittedBy: "Anna", question: { ...choice, question } }

    expect(submissionValidator.safeParse(submission).error?.issues[0]).toMatchObject({
      message: "errors:quizz.questionEmpty",
      path: ["question", "question"],
    })
  })

  it("limits public submissions to 1000 trimmed Unicode scalars and keeps old records readable", () => {
    const textAtLimit = "🌳".repeat(1000)
    const questionAtLimit = `\u0085 ${textAtLimit} \u0085`
    const submission = { submittedBy: "Anna", question: { ...choice, question: questionAtLimit } }
    const overLimit = { ...submission, question: { ...choice, question: `\ufeff${textAtLimit}` } }
    const longRecord = {
      ...overLimit,
      id: "legacy",
      submittedAt: "2026-01-01T00:00:00.000Z",
      status: "pending",
    }

    expect(submissionValidator.parse(submission).question.question).toBe(questionAtLimit)
    expect(submissionValidator.safeParse(overLimit).error?.issues[0]).toMatchObject({
      message: "errors:submission.invalid",
      path: ["question", "question"],
    })
    expect(submissionRecordValidator.safeParse(longRecord).success).toBe(true)
  })

  // Same rules as the name tests in http/submit.rs and http/solo.rs.
  it.each([
    ["A", "errors:auth.usernameTooShort"],
    [" \u0085😀 ", "errors:auth.usernameTooShort"],
    ["😀a", null],
    [`\u0085 ${"🌳".repeat(100)} `, null],
    ["", "game:usernameRequired"],
    [" \t\u0085", "game:usernameRequired"],
    ["🌳".repeat(101), "errors:auth.nameTooLong"],
    ["An\u0000na", "errors:auth.nameInvalidCharacter"],
  ])("checks the stored name %j like the server", (name, message) => {
    const submission = submissionValidator.safeParse({ submittedBy: name, question: choice })
    const solo = soloScoreSubmitValidator.safeParse({ playerName: name, score: 0 })

    expect(submission.error?.issues[0]?.message ?? null).toBe(message)
    expect(solo.error?.issues[0]?.message ?? null).toBe(message)
    if (message === null) {
      expect(solo.data?.playerName).toBe(name.replace(/[\u0085 ]/g, ""))
    }
  })

  const storedRecord = {
    submittedBy: "Anna",
    question: choice,
    id: "stored",
    submittedAt: "2026-01-01T00:00:00.000Z",
    status: "pending",
  }

  it.each(["    ", "  Anna  ", "🌳".repeat(101)])("reads the stored name %j unchanged", (submittedBy) => {
    expect(submissionRecordValidator.parse({ ...storedRecord, submittedBy }).submittedBy).toBe(submittedBy)
  })

  it("reads legacy and versioned submission records", () => {
    expect(submissionRecordValidator.parse(storedRecord).version).toBe(0)
    expect(submissionRecordValidator.parse({ ...storedRecord, version: null }).version).toBe(0)
    const decision = {
      version: 2,
      decidedAt: "2026-01-02T00:00:00.000Z",
      target: { kind: "quiz", id: "quizz-1", subject: "Quiz" },
    }
    expect(submissionRecordValidator.parse({ ...storedRecord, ...decision })).toMatchObject(decision)
    expect(submissionRecordValidator.safeParse({ ...storedRecord, version: -1 }).success).toBe(false)
  })

  // http/submit.rs runs the same fixture.
  it.each(categoryCases)("checks the category like the server: $name", ({ category, valid }) => {
    const parsed = submissionValidator.safeParse({ submittedBy: "Anna", question: choice, category })

    expect(parsed.success).toBe(valid)
    if (parsed.success) {
      expect(parsed.data.category).toBe(category ?? undefined)
    }
  })

  it("takes only known categories from the public form", () => {
    const submission = { submittedBy: "Anna", question: choice }

    expect(submissionFormValidator.safeParse(submission).success).toBe(true)
    expect(submissionFormValidator.safeParse({ ...submission, category: "science" }).success).toBe(true)
    expect(submissionFormValidator.safeParse({ ...submission, category: "Weihnachten" }).success).toBe(false)
  })

  it("reads any stored category that fits the column", () => {
    expect(submissionRecordValidator.safeParse({ ...storedRecord, category: "🌳".repeat(50) }).success).toBe(true)
    expect(submissionRecordValidator.safeParse({ ...storedRecord, category: "🌳".repeat(51) }).success).toBe(false)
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
      {
        input: {
          question: "Choice dup",
          type: "choice",
          answers: ["Igel", " Igel "],
          solutions: [0],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["answers", 1],
        expectedMessage: "errors:quizz.duplicateAnswer",
      },
      {
        input: {
          question: "Multi dup",
          type: "multiple-select",
          answers: ["Igel", "Igel"],
          solutions: [0],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["answers", 1],
        expectedMessage: "errors:quizz.duplicateAnswer",
      },
      {
        input: {
          question: "Poll dup",
          type: "poll",
          answers: ["Ja", "Ja "],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["answers", 1],
        expectedMessage: "errors:quizz.duplicateAnswer",
      },
      {
        input: {
          question: "Boolean dup",
          type: "boolean",
          answers: ["Wahr", "Wahr "],
          solutions: [0],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["answers", 1],
        expectedMessage: "errors:quizz.duplicateAnswer",
      },
      {
        input: {
          question: "Seq dup",
          type: "sequencing",
          items: [
            { id: "a", label: "Mai" },
            { id: "b", label: " Mai " },
          ],
          correctOrder: ["a", "b"],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["items", 1, "label"],
        expectedMessage: "errors:quizz.sequencingDuplicateLabel",
      },
      {
        input: {
          question: "Wortarten missing POS",
          type: "wortarten",
          sentence: "Die Katze",
          tokens: ["Die", "Katze"],
          posSet: ["Artikel", "Nomen"],
          solutions: [0, -1],
          cooldown: 5,
          time: 20,
        },
        expectedPath: ["solutions", 1],
        expectedMessage: "errors:quizz.wortartenMissingPos",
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

  it("accepts answers that differ only in case for spelling questions", () => {
    expect(questionValidator.safeParse({
      question: "Which one is right?",
      type: "choice",
      answers: ["das Essen", "das essen"],
      solutions: [0],
      cooldown: 5,
      time: 20,
    }).success).toBe(true)
  })

  it("keeps legacy duplicate answers and duplicate sequencing labels readable", () => {
    const legacyChoice = {
      question: "Old choice",
      type: "choice",
      answers: ["Igel", " Igel "],
      solutions: [0],
      cooldown: 5,
      time: 20,
    }
    const legacySeq = {
      question: "Old seq",
      type: "sequencing",
      items: [
        { id: "a", label: "Mai" },
        { id: "b", label: "Mai" },
      ],
      correctOrder: ["a", "b"],
      cooldown: 5,
      time: 20,
    }
    expect(questionReadValidator.safeParse(legacyChoice).success).toBe(true)
    expect(questionReadValidator.safeParse(legacySeq).success).toBe(true)
  })

  it("limits quiz titles to 255 Unicode scalar values on write", () => {
    const quiz = {
      subject: "🌳".repeat(255),
      questions: [{
        question: "Q?",
        type: "choice",
        answers: ["A", "B"],
        solutions: [0],
        cooldown: 5,
        time: 20,
      }],
    }
    expect(quizzValidator.safeParse(quiz).success).toBe(true)

    const legacyQuiz = { ...quiz, subject: `${quiz.subject}🌳` }
    expect(quizzReadValidator.safeParse(legacyQuiz).success).toBe(true)
    const result = quizzValidator.safeParse(legacyQuiz)
    expect(result.error?.issues).toMatchObject([
      { message: "errors:quizz.subjectTooLong", path: ["subject"] },
    ])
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
    for (const answers of [undefined, [" "]]) {
      expect(
        questionReadValidator.safeParse({
          question: "Legacy lesson without text",
          type: "micro-lesson",
          answers,
          cooldown: 5,
          time: 20,
        }).success,
      ).toBe(true)
    }
  })

  it("reads legacy choice quiz with out-of-range solutions [0, 9] via MCP config-store while write rejects it", async () => {
    const legacyQuiz = {
      subject: "Legacy Choice Out Of Range",
      questions: [
        {
          question: "Pick one",
          type: "choice",
          answers: ["A", "B"],
          solutions: [0, 9],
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
        "errors:quizz.invalidSolutionIndex",
      )
      expect(writeRes.error.issues[0]?.path).toEqual([
        "questions",
        0,
        "solutions",
        1,
      ])
    }

    const tempConfig = mkdtempSync(join(tmpdir(), "rzz-mcp-compat-"))
    const prevEnv = process.env.RAHOOT_CONFIG
    try {
      mkdirSync(join(tempConfig, "quizz"), { recursive: true })
      writeFileSync(
        join(tempConfig, "quizz", "legacy-choice.json"),
        JSON.stringify(legacyQuiz),
      )

      process.env.RAHOOT_CONFIG = tempConfig
      vi.resetModules()
      const mcpConfigStorePath = join(
        repoRoot,
        "packages/mcp/src/config-store.ts",
      )
      const configStore = (await import(
        /* @vite-ignore */ mcpConfigStorePath
      )) as {
        getAllQuizzes: () => Array<{ id: string; subject: string }>
        getQuizzById: (id: string) => { id: string; subject: string }
        saveQuizz: (data: unknown) => { id: string }
      }

      const all = configStore.getAllQuizzes()
      expect(all.map((q) => q.id)).toContain("legacy-choice")
      expect(configStore.getQuizzById("legacy-choice").subject).toBe(
        "Legacy Choice Out Of Range",
      )
      expect(() => configStore.saveQuizz(legacyQuiz)).toThrow(
        "errors:quizz.invalidSolutionIndex",
      )
    } finally {
      if (prevEnv === undefined) {
        delete process.env.RAHOOT_CONFIG
      } else {
        process.env.RAHOOT_CONFIG = prevEnv
      }
      vi.resetModules()
      rmSync(tempConfig, { recursive: true, force: true })
    }
  })

  it("changes only the archived flag when MCP config-store archives and restores a quiz", async () => {
    const stored = {
      subject: "Stored",
      customNote: "keep",
      questions: [
        {
          question: "Guess?",
          type: "slider",
          // Left over from an earlier question type; reads drop it.
          answers: ["A", ""],
          min: 0,
          max: 10,
          correct: 5,
          step: 1,
          cooldown: 5,
          time: 20,
        },
      ],
    }
    const tempConfig = mkdtempSync(join(tmpdir(), "rzz-mcp-archive-"))
    const file = join(tempConfig, "quizz", "stored.json")
    const prevEnv = process.env.RAHOOT_CONFIG
    try {
      mkdirSync(join(tempConfig, "quizz"))
      writeFileSync(file, JSON.stringify(stored))

      process.env.RAHOOT_CONFIG = tempConfig
      vi.resetModules()
      const configStore = (await import(
        /* @vite-ignore */ join(repoRoot, "packages/mcp/src/config-store.ts")
      )) as { setQuizzArchived: (id: string, archived: boolean) => void }

      for (const archived of [true, false]) {
        configStore.setQuizzArchived("stored", archived)
        expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ...stored, archived })
      }
    } finally {
      if (prevEnv === undefined) {
        delete process.env.RAHOOT_CONFIG
      } else {
        process.env.RAHOOT_CONFIG = prevEnv
      }
      vi.resetModules()
      rmSync(tempConfig, { recursive: true, force: true })
    }
  })

  it("changes only the moderation fields when MCP config-store rejects or approves a submission", async () => {
    const slider = {
      question: "Guess?",
      type: "slider",
      min: 0,
      max: 10,
      correct: 5,
      step: 1,
      cooldown: 5,
      time: 20,
    }
    const stored = {
      id: "stored",
      submittedBy: "Anna",
      submittedAt: "2026-01-01T00:00:00.000Z",
      status: "pending",
      customNote: "keep",
      // Left over from an earlier question type; reads drop it.
      question: { ...slider, answers: ["A", "B"] },
    }
    const tempConfig = mkdtempSync(join(tmpdir(), "rzz-mcp-moderation-"))
    const file = join(tempConfig, "submissions", "stored.json")
    const prevEnv = process.env.RAHOOT_CONFIG
    try {
      mkdirSync(join(tempConfig, "submissions"))
      mkdirSync(join(tempConfig, "quizz"))
      writeFileSync(
        join(tempConfig, "quizz", "target.json"),
        JSON.stringify({ subject: "Target", questions: [slider] }),
      )

      process.env.RAHOOT_CONFIG = tempConfig
      vi.resetModules()
      const configStore = (await import(
        /* @vite-ignore */ join(repoRoot, "packages/mcp/src/config-store.ts")
      )) as {
        approveSubmission: (id: string, quizzId: string) => unknown
        rejectSubmission: (id: string, reason?: string, category?: string) => void
      }

      writeFileSync(file, JSON.stringify(stored))
      configStore.rejectSubmission("stored", "Duplicate", "science")
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
        ...stored,
        status: "rejected",
        rejectionReason: "Duplicate",
        category: "science",
      })

      writeFileSync(file, JSON.stringify(stored))
      configStore.approveSubmission("stored", "target")
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ...stored, status: "approved" })
    } finally {
      if (prevEnv === undefined) {
        delete process.env.RAHOOT_CONFIG
      } else {
        process.env.RAHOOT_CONFIG = prevEnv
      }
      vi.resetModules()
      rmSync(tempConfig, { recursive: true, force: true })
    }
  })

  it("lists legacy submissions and catalog entries via MCP config-store while writes stay strict", async () => {
    const question = {
      question: "Legacy gap",
      type: "fill-blank",
      slots: [{ options: ["ok", ""], correctIndex: 0 }],
      cooldown: 5,
      time: 20,
    }
    const submission = {
      id: "legacy",
      submittedBy: "Anna",
      submittedAt: "2026-01-01T00:00:00.000Z",
      status: "pending",
      question,
    }
    const tempConfig = mkdtempSync(join(tmpdir(), "rzz-mcp-records-"))
    const submissionFile = join(tempConfig, "submissions", "legacy.json")
    const prevEnv = process.env.RAHOOT_CONFIG
    try {
      mkdirSync(join(tempConfig, "submissions"))
      mkdirSync(join(tempConfig, "catalog"))
      writeFileSync(submissionFile, JSON.stringify(submission))
      writeFileSync(
        join(tempConfig, "catalog", "legacy.json"),
        JSON.stringify({ question }),
      )

      process.env.RAHOOT_CONFIG = tempConfig
      vi.resetModules()
      const configStore = (await import(
        /* @vite-ignore */ join(repoRoot, "packages/mcp/src/config-store.ts")
      )) as {
        getSubmissions: () => Array<{ id: string }>
        getSubmissionsMeta: () => Array<{ id: string; version: number }>
        getSubmissionById: (id: string) => { id: string } | null
        getCatalog: () => Array<{ id: string }>
        getCatalogById: (id: string) => { id: string } | null
        saveCatalogEntry: (payload: unknown) => unknown
      }

      expect(configStore.getSubmissions().map((s) => s.id)).toEqual(["legacy"])
      expect(configStore.getSubmissionsMeta()).toMatchObject([{ id: "legacy", version: 0 }])
      writeFileSync(submissionFile, JSON.stringify({ ...submission, version: 3 }))
      expect(configStore.getSubmissionsMeta()).toMatchObject([{ id: "legacy", version: 3 }])
      expect(configStore.getSubmissionById("legacy")?.id).toBe("legacy")
      expect(configStore.getCatalog().map((c) => c.id)).toEqual(["legacy"])
      expect(configStore.getCatalogById("legacy")?.id).toBe("legacy")
      expect(() => configStore.saveCatalogEntry({ question })).toThrow(
        "errors:quizz.slotOptionEmpty",
      )
    } finally {
      if (prevEnv === undefined) {
        delete process.env.RAHOOT_CONFIG
      } else {
        process.env.RAHOOT_CONFIG = prevEnv
      }
      vi.resetModules()
      rmSync(tempConfig, { recursive: true, force: true })
    }
  })

  it("accepts raw JSON integral float tokens like decimals: 6.0 and counts Unicode scalar values", () => {
    const parsed = JSON.parse(
      '{"question":"Math","type":"mathematik","correct":4,"tolerance":0.1,"decimals":6.0,"cooldown":5.0,"time":20.0}',
    ) as Record<string, unknown>
    expect(questionValidator.safeParse(parsed).success).toBe(true)

    const ok101Emoji = {
      question: "Emoji?",
      type: "type-answer",
      acceptedAnswers: ["😀".repeat(101)],
      cooldown: 5,
      time: 20,
    }
    expect(questionValidator.safeParse(ok101Emoji).success).toBe(true)

    const tooMany201Emoji = {
      question: "Emoji?",
      type: "type-answer",
      acceptedAnswers: ["😀".repeat(201)],
      cooldown: 5,
      time: 20,
    }
    const emojiErr = questionValidator.safeParse(tooMany201Emoji)
    expect(emojiErr.success).toBe(false)
    if (!emojiErr.success) {
      expect(emojiErr.error.issues[0]?.message).toBe(
        "errors:quizz.acceptedAnswerTooLong",
      )
    }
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
