import { describe, it, expect } from "vitest"
import { zonesAfterDraw } from "./components/QuestionEditor/dropPinGeometry"
import {
  BOOLEAN_LOCALE_LABELS,
  buildTypePatch,
  getClearedNonEmptyFields,
  isBlankQuestion,
  projectQuestionForMerge,
  projectQuestionForSave,
} from "./questionTypeTransition"
import { QUESTION_TYPES } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { questionValidator } from "@razzoozle/common/validators/quizz"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import quizzEn from "@razzoozle/web/locales/en/quizz.json"
import quizzEs from "@razzoozle/web/locales/es/quizz.json"
import quizzFr from "@razzoozle/web/locales/fr/quizz.json"
import quizzIt from "@razzoozle/web/locales/it/quizz.json"
import quizzZh from "@razzoozle/web/locales/zh/quizz.json"

/**
 * Fixture questions: one representative from each of the 5 V3 type categories.
 * Used to verify buildTypePatch behavior across category boundaries.
 */
const fixtures = {
  // Basis-Auswahl: choice (default)
  choice: {
    type: "choice" as const,
    question: "What is 2+2?",
    answers: ["3", "4", "5", "6"],
    solutions: [1],
    min: 10,
    max: 100,
    correct: 50,
    step: 5,
    unit: "km",
  },
  // Umfrage & Feedback: poll
  poll: {
    type: "poll" as const,
    question: "Do you like pizza?",
    answers: ["Yes", "No", "Maybe"],
    solutions: [0],
    min: 0,
    max: 10,
  },
  // Numerisch: slider
  slider: {
    type: "slider" as const,
    question: "Pick a number",
    min: 0,
    max: 100,
    correct: 50,
    step: 10,
    unit: "meters",
    answers: ["a", "b"],
  },
  // Text-Eingabe: type-answer
  typeAnswer: {
    type: "type-answer" as const,
    question: "Enter the capital",
    acceptedAnswers: ["Berlin", "berlin"],
    matchMode: "normalized" as const,
    answers: ["old"],
    min: 5,
  },
  // Anordnung: sequencing
  sequencing: {
    type: "sequencing" as const,
    question: "Order these steps",
    items: [{ id: "1" }, { id: "2" }],
    correctOrder: ["1", "2"],
    answers: ["old"],
  },
}

describe("buildTypePatch", () => {
  it("leaves true/false unmarked when the old answer text does not match", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "boolean")

    expect(patch.type).toBe("boolean")
    expect(patch.answers).toEqual(["Wahr", "Falsch"])
    expect(patch.solutions).toEqual([])
    // Slider fields cleared
    expect(patch.min).toBeUndefined()
    expect(patch.max).toBeUndefined()
    expect(patch.correct).toBeUndefined()
    expect(patch.step).toBeUndefined()
    expect(patch.unit).toBeUndefined()
  })

  it("leaves true/false unmarked when there is no valid solution index", () => {
    const current = { type: "choice" as const, solutions: [5, 10] }
    const patch = buildTypePatch(current, "boolean")

    expect(patch.type).toBe("boolean")
    expect(patch.answers).toEqual(["Wahr", "Falsch"])
    expect(patch.solutions).toEqual([])
  })

  it("leaves true/false unmarked when the old question had no solutions", () => {
    const current = { type: "choice" as const, question: "test" }
    const patch = buildTypePatch(current, "boolean")

    expect(patch.type).toBe("boolean")
    expect(patch.answers).toEqual(["Wahr", "Falsch"])
    expect(patch.solutions).toEqual([])
  })

  it("should transition choice → slider with defaults", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "slider")

    expect(patch.type).toBe("slider")
    // Inherits from current if available
    expect(patch.min).toBe(10)
    expect(patch.max).toBe(100)
    expect(patch.correct).toBe(50)
    expect(patch.step).toBe(5)
    expect(patch.unit).toBe("km")
    // Choice fields cleared
    expect(patch.answers).toBeUndefined()
    expect(patch.solutions).toBeUndefined()
  })

  it("should transition to slider with fallback defaults when current lacks values", () => {
    const current = { type: "choice" as const, question: "test" }
    const patch = buildTypePatch(current, "slider")

    expect(patch.type).toBe("slider")
    expect(patch.min).toBe(0)
    expect(patch.max).toBe(100)
    expect(patch.correct).toBe(50)
    expect(patch.step).toBe(1)
    expect(patch.unit).toBe("")
  })

  it("should transition choice → poll with default answers", () => {
    const current = { type: "choice" as const, question: "test" }
    const patch = buildTypePatch(current, "poll")

    expect(patch.type).toBe("poll")
    expect(patch.answers).toEqual(["", ""])
    expect(patch.solutions).toEqual([])
    expect(patch.bonus).toBeUndefined()
  })

  it("should transition choice → poll and preserve answers if present", () => {
    const current = { ...fixtures.poll, type: "choice" as const }
    const patch = buildTypePatch(current, "poll")

    expect(patch.type).toBe("poll")
    expect(patch.answers).toEqual(["Yes", "No", "Maybe"])
    expect(patch.solutions).toEqual([])
  })

  it("should transition to multiple-select with solutions", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "multiple-select")

    expect(patch.type).toBe("multiple-select")
    expect(patch.answers).toEqual(["3", "4", "5", "6"])
    // The teacher marks the second correct answer; none is made up.
    expect(patch.solutions).toEqual(current.solutions)
  })

  it("should transition to multiple-select with 2+ solutions preserved", () => {
    const current = {
      type: "choice" as const,
      answers: ["a", "b", "c"],
      solutions: [0, 2],
    }
    const patch = buildTypePatch(current, "multiple-select")

    expect(patch.type).toBe("multiple-select")
    expect(patch.solutions).toEqual([0, 2])
  })

  it.each([
    ["boolean", ["a", "b", "c"], [1, 0], []],
    ["choice", ["a", "b", "c"], [2, 0], [2]],
    ["choice", ["a", "b"], [5, 1], [1]],
    ["choice", ["a", "b"], [5], []],
    ["choice", ["a", "b"], [], []],
    ["choice", ["a", "b"], [1], [1]],
    ["multiple-select", ["a", "b", "c"], [0, 0, 2, 7], [0, 2]],
    ["multiple-select", ["a", "b"], [1, 1], [1]],
    ["multiple-select", ["a", "b", "c"], [2, 2], [2]],
    ["multiple-select", ["a", "b"], [5], []],
  ] as const)("switches to %s with answers %j and solutions %j → %j", (next, answers, solutions, kept) => {
    const from = next === "multiple-select" ? "choice" : "multiple-select"
    const patch = buildTypePatch({ type: from, answers: [...answers], solutions: [...solutions] }, next)

    expect(patch.solutions).toEqual(kept)
  })

  it.each([
    ["boolean", []],
    ["choice", []],
    ["multiple-select", []],
  ] as const)("does not read word classes as answers when switching to %s", (next, solutions) => {
    const current = { type: "wortarten" as const, tokens: ["Hund", "rennt"], solutions: [1, 0, 1, 5] }

    expect(buildTypePatch(current, next).solutions).toEqual(solutions)
  })

  it("should transition to type-answer with defaults", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "type-answer")

    expect(patch.type).toBe("type-answer")
    expect(patch.answers).toBeUndefined()
    expect(patch.solutions).toBeUndefined()
    expect(patch.acceptedAnswers).toEqual([])
    expect(patch.matchMode).toBe("normalized")
  })

  it("should transition to type-answer and preserve existing values", () => {
    const current = { ...fixtures.typeAnswer, type: "choice" as const }
    const patch = buildTypePatch(current, "type-answer")

    expect(patch.type).toBe("type-answer")
    expect(patch.acceptedAnswers).toEqual(["Berlin", "berlin"])
    expect(patch.matchMode).toBe("normalized")
  })

  it("should transition to sentence-builder", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "sentence-builder")

    expect(patch.type).toBe("sentence-builder")
    expect(patch.chunks).toEqual(["", ""])
    expect(patch.answers).toBeUndefined()
    expect(patch.solutions).toBeUndefined()
  })

  it("should transition to sequencing", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "sequencing")

    expect(patch.type).toBe("sequencing")
    expect(patch.items).toEqual([])
    expect(patch.correctOrder).toEqual([])
    expect(patch.answers).toBeUndefined()
    expect(patch.chunks).toBeUndefined()
  })

  it("should transition to mathematik with specific decimals/tolerance", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "mathematik")

    expect(patch.type).toBe("mathematik")
    // No default: a forgotten solution must not count as 0.
    expect(patch.correct).toBeUndefined()
    expect(patch.tolerance).toBe(0.1)
    expect(patch.decimals).toBe(2)
    // ORPHANED-FIELD: uses individual clears, not SLIDER_CLEAR
    expect(patch.min).toBeUndefined()
    expect(patch.max).toBeUndefined()
  })

  it("should transition to wortarten with posSet", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "wortarten")

    expect(patch.type).toBe("wortarten")
    expect(patch.sentence).toBe("")
    expect(patch.tokens).toEqual([])
    expect(patch.posSet).toEqual([
      "Nomen",
      "Verb",
      "Adjektiv",
      "Artikel",
      "Pronomen",
      "Adverb",
      "Präposition",
      "Konjunktion",
    ])
    // ORPHANED-FIELD: uses individual clears
    expect(patch.min).toBeUndefined()
    expect(patch.correct).toBeUndefined()
  })

  it("should transition to fill-blank", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "fill-blank")

    expect(patch.type).toBe("fill-blank")
    expect(patch.segments).toEqual(["", ""])
    expect(patch.slots).toEqual([{ options: ["", ""], correctIndex: 0 }])
    expect(patch.answers).toBeUndefined()
    expect(patch.items).toBeUndefined()
  })

  it("should transition to matching", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "matching")

    expect(patch.type).toBe("matching")
    expect(patch.leftItems).toEqual([{ label: "", options: ["", ""], correctIndex: 0 }])
    expect(patch.answers).toBeUndefined()
  })

  it("should transition to drop-pin", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "drop-pin")

    expect(patch.type).toBe("drop-pin")
    expect(patch.hotspots).toBeUndefined()
    expect(patch.hotspotSpace).toBe("image")
    expect(patch.answers).toBeUndefined()
  })

  it("should transition to word-cloud (unscored)", () => {
    const current = fixtures.poll
    const patch = buildTypePatch(current, "word-cloud")

    expect(patch.type).toBe("word-cloud")
    expect(patch.answers).toEqual(["Yes", "No", "Maybe"])
    expect(patch.solutions).toEqual([])
    expect(patch.bonus).toBeUndefined()
  })

  it("should transition to brainstorm and preserve existing answers", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "brainstorm")

    expect(patch.type).toBe("brainstorm")
    // Preserves answers if present
    expect(patch.answers).toEqual(["3", "4", "5", "6"])
    expect(patch.solutions).toEqual([])
    expect(patch.bonus).toBeUndefined()
  })

  it("should transition to brainstorm with default answers when empty", () => {
    const current = { type: "choice" as const, question: "test" }
    const patch = buildTypePatch(current, "brainstorm")

    expect(patch.type).toBe("brainstorm")
    expect(patch.answers).toEqual(["", ""])
    expect(patch.solutions).toEqual([])
  })

  it("should transition to confidence (minimal fields)", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "confidence")

    expect(patch.type).toBe("confidence")
    expect(patch.answers).toBeUndefined()
    expect(patch.solutions).toBeUndefined()
    expect(patch.bonus).toBeUndefined()
    expect(patch.items).toBeUndefined()
  })

  it("should transition to micro-lesson and preserve existing answers", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "micro-lesson")

    expect(patch.type).toBe("micro-lesson")
    // Preserves answers if present
    expect(patch.answers).toEqual(["3", "4", "5", "6"])
    expect(patch.solutions).toEqual([])
    expect(patch.bonus).toBeUndefined()
  })

  it("should transition to micro-lesson with default answers when empty", () => {
    const current = { type: "choice" as const, question: "test" }
    const patch = buildTypePatch(current, "micro-lesson")

    expect(patch.type).toBe("micro-lesson")
    expect(patch.answers).toEqual(["", ""])
    expect(patch.solutions).toEqual([])
  })

  it("should transition to vokabelliste (admin-only)", () => {
    const current = fixtures.choice
    const patch = buildTypePatch(current, "vokabelliste")

    expect(patch.type).toBe("vokabelliste")
    expect(patch.question).toBe("")
    expect(patch.answers).toBeUndefined()
    expect(patch.min).toBeUndefined()
  })

  it.each(QUESTION_TYPES)(
    "switches from an untouched %s draft to a boolean question that only needs a marked answer",
    (from) => {
      const draft = { question: "Is Bern the capital?", cooldown: 5, time: 20 }
      const previous = { ...draft, ...buildTypePatch(draft, from) }
      const next = { ...previous, ...buildTypePatch(previous, "boolean") }

      expect(questionValidator.safeParse(next).error?.issues[0]?.message).toBe("errors:quizz.noSolution")
      expect(questionValidator.safeParse({ ...next, solutions: [1] }).success).toBe(true)
      expect(Object.keys(JSON.parse(JSON.stringify(next))).sort()).toEqual(
        ["answers", "cooldown", "question", "solutions", "time", "type"],
      )
    },
  )

  it("should default to choice on unknown type", () => {
    const current = { ...fixtures.choice, type: "poll" as const }
    const patch = buildTypePatch(current, "unknown" as any)

    expect(patch.type).toBe("choice")
  })
})

describe("getClearedNonEmptyFields", () => {
  it("should identify fields being cleared to undefined", () => {
    const current = {
      answers: ["a", "b"],
      solutions: [1],
      min: 10,
      max: 100,
    }
    const patch: Partial<Question> = {
      type: "type-answer",
      answers: undefined,
      solutions: undefined,
      min: undefined,
      max: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    expect(cleared).toContain("answers")
    expect(cleared).toContain("solutions")
    expect(cleared).toContain("min")
    expect(cleared).toContain("max")
    expect(cleared.length).toBe(4)
  })

  it("should ignore fields already empty in current", () => {
    const current = {
      answers: undefined,
      solutions: [],
      min: undefined,
    }
    const patch: Partial<Question> = {
      answers: undefined,
      solutions: undefined,
      min: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    // Empty arrays and undefined should not be listed
    expect(cleared).not.toContain("answers")
    expect(cleared).not.toContain("solutions")
    expect(cleared).not.toContain("min")
  })

  it("should only flag fields that exist in the patch as undefined", () => {
    const current = {
      answers: ["a", "b"],
      solutions: [0],
      question: "Test",
    }
    const patch: Partial<Question> = {
      type: "boolean",
      answers: undefined,
      // solutions is not in patch, so it's not considered for clearing
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    expect(cleared).toContain("answers")
    expect(cleared).not.toContain("solutions") // Not in patch
    expect(cleared).not.toContain("question") // Not in patch
  })

  it("should handle empty arrays in current correctly", () => {
    const current = {
      items: [],
      answers: ["a"],
    }
    const patch: Partial<Question> = {
      items: undefined,
      answers: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    expect(cleared).not.toContain("items") // Empty array not considered non-empty
    expect(cleared).toContain("answers") // Non-empty array is cleared
  })

  it("should work with sequencing patch", () => {
    const current = {
      answers: ["a", "b"],
      solutions: [1],
      items: [{ id: "1", label: "Item 1" }],
      correctOrder: ["1"],
    }
    const patch: Partial<Question> = {
      type: "sequencing",
      items: [],
      correctOrder: [],
      answers: undefined,
      solutions: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    // Written labels and order are lost even when the patch replaces them with empty arrays.
    expect(cleared).toContain("answers")
    expect(cleared).toContain("solutions")
    expect(cleared).toContain("items")
    expect(cleared).toContain("correctOrder")
  })
})

  it("should treat empty string arrays as empty (no loss warning)", () => {
    // Semantics: ["", ""] is a template with no actual content
    const current = {
      answers: ["", ""],
      solutions: [],
    }
    const patch: Partial<Question> = {
      type: "confidence",
      answers: undefined,
      solutions: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    // Empty arrays/strings should not trigger loss warning
    expect(cleared).not.toContain("answers")
    expect(cleared).not.toContain("solutions")
    expect(cleared.length).toBe(0)
  })

  it("should treat whitespace-only arrays as empty (no loss warning)", () => {
    // Semantics: ["  ", "  "] is a template with no actual content
    const current = {
      answers: ["  ", "  "],
    }
    const patch: Partial<Question> = {
      type: "confidence",
      answers: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    // Whitespace-only arrays should not trigger loss warning
    expect(cleared).not.toContain("answers")
    expect(cleared.length).toBe(0)
  })

  it("should detect mixed arrays with at least one non-empty entry (loss warning)", () => {
    // Semantics: ["Berlin", ""] has content in first entry → non-empty
    const current = {
      answers: ["Berlin", ""],
      solutions: [1],
    }
    const patch: Partial<Question> = {
      type: "confidence",
      answers: undefined,
      solutions: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    // Mixed array with content should trigger loss warning
    expect(cleared).toContain("answers")
    expect(cleared).toContain("solutions")
    expect(cleared.length).toBe(2)
  })

  it("should detect fully-filled arrays as non-empty (loss warning)", () => {
    // Semantics: ["Paris", "London"] all entries have content → non-empty
    const current = {
      answers: ["Paris", "London"],
    }
    const patch: Partial<Question> = {
      type: "confidence",
      answers: undefined,
    }

    const cleared = getClearedNonEmptyFields(current, patch)

    // Fully-filled array should trigger loss warning
    expect(cleared).toContain("answers")
    expect(cleared.length).toBe(1)
  })

  it("should handle choice → confidence with no user input (fresh question)", () => {
    // Simulate fresh question: answers template, no user input
    const current = {
      type: "choice" as const,
      answers: ["", ""],
      solutions: [],
    }
    const patch = buildTypePatch(current, "confidence")
    const cleared = getClearedNonEmptyFields(current, patch)

    // No actual user input → no loss warning
    expect(cleared).not.toContain("answers")
    expect(cleared.length).toBe(0)
  })

  it("should handle choice → confidence with filled answers (destructive)", () => {
    // User has filled in actual answers before switching type
    const current = {
      type: "choice" as const,
      answers: ["Option A", "Option B"],
      solutions: [1],
    }
    const patch = buildTypePatch(current, "confidence")
    const cleared = getClearedNonEmptyFields(current, patch)

    // Actual user input → loss warning
    expect(cleared).toContain("answers")
    expect(cleared).toContain("solutions")
    expect(cleared.length).toBeGreaterThan(0)
  })

  it("returns an empty patch when the type does not change", () => {
    const current = { type: "sentence-builder" as const, chunks: ["Der", "Hund"] }
    expect(buildTypePatch(current, "sentence-builder")).toEqual({})
  })

  it("clears foreign chunks when leaving sentence-builder", () => {
    const current = { type: "sentence-builder" as const, chunks: ["", ""] }
    const patch = buildTypePatch(current, "choice")
    expect(patch.chunks).toBeUndefined()
    expect(getClearedNonEmptyFields(current, patch)).not.toContain("chunks")
  })

  it("warns when written sentence chunks are replaced", () => {
    const current = { type: "sentence-builder" as const, chunks: ["Der", "Hund"] }
    const patch = buildTypePatch(current, "choice")
    expect(patch.chunks).toBeUndefined()
    expect(getClearedNonEmptyFields(current, patch)).toContain("chunks")
  })

  it("does not warn for an untouched matching template", () => {
    const current = {
      type: "matching" as const,
      leftItems: [{ label: "", options: ["", ""], correctIndex: 0 }],
    }
    const patch = buildTypePatch(current, "choice")
    expect(patch.leftItems).toBeUndefined()
    expect(getClearedNonEmptyFields(current, patch)).not.toContain("leftItems")
  })

  it("does not warn when blank accepted answers are cleared", () => {
    const current = { type: "type-answer" as const, acceptedAnswers: [""] }
    const patch = buildTypePatch(current, "choice")
    expect(patch.acceptedAnswers).toBeUndefined()
    expect(getClearedNonEmptyFields(current, patch)).not.toContain("acceptedAnswers")
  })

  it("warns when written answers are replaced by true/false labels", () => {
    const current = { type: "choice" as const, answers: ["Ja", "Nein"], solutions: [0] }
    const patch = buildTypePatch(current, "boolean")
    expect(patch.answers).toEqual(["Wahr", "Falsch"])
    expect(getClearedNonEmptyFields(current, patch)).toContain("answers")
  })

  it("warns about word pairs, not about an empty word list", () => {
    const lost = (word: string) => {
      const current = {
        type: "vokabelliste" as const,
        vokabel: { rows: [{ word, translation: "" }], direction: "translation-to-word" as const },
      }
      return getClearedNonEmptyFields(current, buildTypePatch(current, "choice"))
    }
    expect(lost("Hund")).toEqual(["vokabel"])
    expect(lost(" ")).toEqual([])
  })

  it("uses the active locale for boolean labels", () => {
    const patch = buildTypePatch({ type: "choice" }, "boolean", {
      booleanAnswers: ["Vrai", "Faux"],
    })
    expect(patch.answers).toEqual(["Vrai", "Faux"])
  })

  it("warns when a stored drop-pin square would be removed", () => {
    const current = {
      type: "drop-pin" as const,
      hotspots: [{ x: 0.25, y: 0.25, w: 0.25, h: 0.25 }],
    }
    const patch = buildTypePatch(current, "choice")
    expect(getClearedNonEmptyFields(current, patch)).toContain("hotspots")
  })

  it("does not warn for an empty drop-pin draft", () => {
    const current = { type: "drop-pin" as const, hotspotSpace: "image" as const }
    const patch = buildTypePatch(current, "choice")
    expect(getClearedNonEmptyFields(current, patch)).not.toContain("hotspots")
  })

  it.each([[[2]], [[2, 2]]])("asks for a second correct answer when a choice with %j becomes multiple-select", (solutions) => {
    const current = {
      type: "choice" as const, question: "Welcher Planet?", answers: ["Mond", "Sonne", "Mars"],
      solutions, cooldown: 5, time: 20,
    }
    const switched = { ...current, ...buildTypePatch(current, "multiple-select") }
    const save = (question: object) =>
      questionValidator.safeParse(dropEmptyAnswers(projectQuestionForSave(question as typeof switched)))

    expect(save(switched).error?.issues[0].message).toBe("errors:quizz.solutionsMin2")
    expect(save({ ...switched, solutions: [...switched.solutions!, 0] }).data).toMatchObject({ solutions: [2, 0] })
  })

  it("does not warn when an empty choice becomes multiple-select and then a slider", () => {
    const current = { type: "choice" as const, answers: ["", ""], solutions: [] }
    const patch = buildTypePatch(current, "multiple-select")
    expect(getClearedNonEmptyFields(current, patch)).toEqual([])
    const next = { ...current, ...patch, type: "multiple-select" as const }
    expect(getClearedNonEmptyFields(next, buildTypePatch(next, "slider"))).toEqual([])
  })

  it("warns when an explicitly marked true/false answer would be lost", () => {
    const draft = { type: "boolean" as const, answers: ["Wahr", "Falsch"], solutions: [0] }
    const written = { ...draft, question: "Die Erde ist rund." }
    const lost = (current: typeof draft) =>
      getClearedNonEmptyFields(current, buildTypePatch(current, "poll"))
    expect(lost(written)).toEqual(["solutions"])
    expect(lost(draft)).toEqual(["solutions"])
  })

  it("warns when a moved hotspot would be removed", () => {
    const current = {
      type: "drop-pin" as const,
      hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }],
    }
    const patch = buildTypePatch(current, "choice")
    expect(getClearedNonEmptyFields(current, patch)).toContain("hotspots")
  })

describe("isBlankQuestion", () => {
  const slider = { type: "slider", question: "", min: 0, max: 100, correct: 50, step: 1 } as const

  it.each([
    [{ question: "", answers: ["", "", "", ""], solutions: [] }, true],
    [slider, true],
    [{ type: "boolean", question: " ", answers: ["Wahr", "Falsch"], solutions: [] }, true],
    [{ type: "boolean", question: "", answers: ["Wahr", "Falsch"], solutions: [1] }, false],
    [{ ...slider, question: "Wie viele?" }, false],
    [{ ...slider, max: 20 }, false],
    [{ question: "", answers: ["Bern", ""], solutions: [] }, false],
    [{ question: "", media: { type: "image", url: "/media/a.webp" } }, false],
    [{ type: "sentence-builder", question: "", chunks: ["", ""], sentenceDraft: "Der Hund" }, false],
  ] as const)("knows whether anything was entered (%#)", (question, blank) => {
    expect(isBlankQuestion(question as unknown as Question, { booleanAnswers: ["Wahr", "Falsch"] })).toBe(blank)
  })
})

describe("save projection and fresh questions", () => {
  it.each([
    { solutions: [1, 0], saved: [0] },
    { solutions: [1, 2], saved: [1] },
    { solutions: [2, 0], saved: [1] },
  ])("saves a choice made from marked answers $solutions around a blank one", ({ solutions, saved }) => {
    const current = {
      type: "multiple-select" as const,
      question: "Welcher Planet?",
      answers: ["Mars", "", "Venus"],
      solutions,
      cooldown: 5,
      time: 20,
    }
    const question = { ...current, ...buildTypePatch(current, "choice") }
    const result = questionValidator.safeParse(dropEmptyAnswers(projectQuestionForSave(question)))

    expect(result.error?.issues).toBeUndefined()
    expect(result.data).toMatchObject({ answers: ["Mars", "Venus"], solutions: saved })
  })

  it("does not warn when the real default question becomes a slider", () => {
    const current = {
      question: "",
      answers: ["", "", "", ""],
      solutions: [],
      cooldown: 5,
      time: 20,
    }
    const patch = buildTypePatch(current, "slider")
    expect(getClearedNonEmptyFields(current, patch)).toEqual([])
  })

  it("keeps a decimal mathematic answer on a slider", () => {
    const patch = buildTypePatch({ type: "mathematik", correct: 2.5, tolerance: 0.1 }, "slider")
    expect(patch).toMatchObject({ min: 0, max: 100, correct: 2.5, step: 1 })
  })

  it("marks a new drop-pin zone as image space without saving the placeholder", () => {
    const patch = buildTypePatch({ type: "choice" }, "drop-pin")
    const drawn = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }
    expect(patch.hotspotSpace).toBe("image")
    expect(patch.hotspots).toBeUndefined()
    expect(zonesAfterDraw(patch.hotspots ?? [], drawn)).toEqual([drawn])
  })

  it("strips fields the target type cannot save and keeps wortarten solutions", () => {
    const choice = projectQuestionForSave({
      type: "choice" as const,
      question: "Q",
      answers: ["a", "b"],
      solutions: [0],
      chunks: ["", ""],
      acceptedAnswers: [""],
      leftItems: [{ label: "", options: ["", ""], correctIndex: 0 }],
      cooldown: 5,
      time: 20,
    })
    expect(choice.answers).toEqual(["a", "b"])
    expect(choice.chunks).toBeUndefined()
    expect(choice.acceptedAnswers).toBeUndefined()
    expect(choice.leftItems).toBeUndefined()

    const wortarten = projectQuestionForSave({
      type: "wortarten" as const,
      question: "Q",
      sentence: "Der Hund",
      tokens: ["Der", "Hund"],
      solutions: [0, 1],
      answers: ["", "", "", ""],
      cooldown: 5,
      time: 20,
    })
    expect(wortarten.solutions).toEqual([0, 1])
    expect(wortarten.answers).toBeUndefined()

    const wortartenDisabled = projectQuestionForSave({
      type: "wortarten" as const,
      question: "Q",
      sentence: "Die kleine Katze",
      tokens: ["Die", "kleine", "Katze"],
      posSet: ["Nomen", "Verb", "Adjektiv", "Artikel"],
      solutions: [-1, 2, -1],
      disabledTokens: [0],
      cooldown: 5,
      time: 20,
    })
    expect(wortartenDisabled.solutions).toEqual([0, 2, -1])
  })

  it("clears disallowed fields on an AI merge without replacing the editor id", () => {
    const patch = projectQuestionForMerge({
      id: "incoming",
      type: "type-answer",
      question: "Hauptstadt?",
      acceptedAnswers: ["Bern"],
      matchMode: "normalized",
      cooldown: 5,
      time: 20,
    })
    expect("id" in patch).toBe(false)
    expect(patch.acceptedAnswers).toEqual(["Bern"])
    expect(patch.answers).toBeUndefined()
    expect(patch.chunks).toBeUndefined()
  })
})

describe("boolean solution mapping in singleSolution", () => {
  it("keeps the boolean label constant in sync with every quizz locale file", () => {
    expect(BOOLEAN_LOCALE_LABELS).toEqual({
      de: quizzDe.boolean,
      en: quizzEn.boolean,
      es: quizzEs.boolean,
      fr: quizzFr.boolean,
      it: quizzIt.boolean,
      zh: quizzZh.boolean,
    })
  })

  it("maps reversed boolean labels by text across all six locales (trimmed, case-insensitive)", () => {
    const cases: Array<[string[], number[], number[]]> = [
      [["Falsch", "Wahr"], [0], [1]],
      [["Falsch", "Wahr"], [1], [0]],
      [["  fAlSe ", " tRuE "], [0], [1]],
      [["Falso", "Verdadero"], [0], [1]],
      [["faux", "VRAI"], [1], [0]],
      [["Falso", "Vero"], [0], [1]],
      [["错误", "正确"], [0], [1]],
      [["A", "B", "  wahr  "], [2], [0]],
      [["A", "B", "Falsch"], [2], [1]],
    ]

    for (const [answers, solutions, expected] of cases) {
      const patch = buildTypePatch({ type: "choice", answers, solutions }, "boolean")
      expect(patch.solutions, `answers=${JSON.stringify(answers)} solutions=${JSON.stringify(solutions)}`).toEqual(expected)
    }
  })

  it("leaves the answers of a true/false question behind, except in a poll", () => {
    const current = { type: "boolean" as const, answers: ["Wahr", "Falsch"], solutions: [0] }
    for (const type of ["choice", "multiple-select", "word-cloud", "brainstorm", "micro-lesson"] as const) {
      expect(buildTypePatch(current, type), type).toMatchObject({ answers: ["", ""], solutions: [] })
    }
    expect(buildTypePatch(current, "poll")).toMatchObject({ answers: ["Wahr", "Falsch"] })
    // The dialog names them once an answer was marked.
    expect(getClearedNonEmptyFields(current, buildTypePatch(current, "choice"))).toContain("solutions")
  })

  it("matches custom locale booleanAnswers options by text", () => {
    const patch = buildTypePatch(
      { type: "choice", answers: ["Non", "Oui"], solutions: [0] },
      "boolean",
      { booleanAnswers: ["Oui", "Non"] },
    )
    expect(patch.solutions).toEqual([1])
  })

  it("does not mark the first answer when the old text is not a boolean label", () => {
    const patch = buildTypePatch(
      { type: "choice", answers: ["Ja", "Nein"], solutions: [1] },
      "boolean",
    )
    expect(patch.solutions).toEqual([])
  })

  it("keeps the solution index only when the marked answer text was empty", () => {
    expect(
      buildTypePatch({ type: "choice", answers: ["", "   "], solutions: [1] }, "boolean").solutions,
    ).toEqual([1])
    expect(
      buildTypePatch({ type: "choice", answers: undefined, solutions: [1] }, "boolean").solutions,
    ).toEqual([1])
  })
})

it.each(Object.entries({ quizzDe, quizzEn, quizzEs, quizzFr, quizzIt, quizzZh }))(
  "describes types without technical terms or a contradiction (%s)",
  (_locale, { type, noAnswers }) => {
    const technical = /→|bulk|dropdown|en masa|desplegable|en masse|via listes|in blocco|tendina|批量|下拉/i
    expect(type.vokabellisteDesc).not.toMatch(technical)
    expect(type.matchingDesc).not.toMatch(technical)
    // The solution field stands right below, so these two do need an answer.
    const [noneNeeded] = noAnswers.confidence.split(/[.。]/)
    expect(noAnswers.mathematik).not.toContain(noneNeeded)
    expect(noAnswers.slider).not.toContain(noneNeeded)
  },
)
