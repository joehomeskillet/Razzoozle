import { UNSCORED_QUESTION_TYPES } from "@razzoozle/common/constants"
import type { PlayerAnswerRecord, QuestionResult } from "@razzoozle/common/types/game"
import { describe, expect, it } from "vitest"

import { isAnswerCorrect } from "@razzoozle/web/features/manager/utils/answerCorrectness"

// Helper to create a minimal but valid QuestionResult for testing.
const makeQuestion = (
  overrides: Partial<QuestionResult> = {},
): QuestionResult => ({
  question: "Test question",
  type: "choice",
  answers: ["Answer A", "Answer B", "Answer C"],
  solutions: [0],
  cooldown: 3,
  time: 5,
  playerAnswers: [],
  ...overrides,
})

describe("isAnswerCorrect", () => {
  it.each<[Partial<QuestionResult>, string, string]>([
    [{ type: "mathematik", correct: 2.5, tolerance: 0.25, practice: true }, "2,5", "0x2"],
    [{ type: "fill-blank", slots: [{ options: ["rot", "blau"], correctIndex: 1 }] }, "[1]", "[0]"],
    [{ type: "sentence-builder", chunks: ["Ein", "Satz"] }, "ein Satz", "Satz ein"],
    [{ type: "wortarten", solutions: [0, 1], posSet: ["Artikel", "Nomen"], disabledTokens: [0] }, '["", "Nomen"]', '["Artikel", "Verb"]'],
    [{ type: "sequencing", correctOrder: ["a", "b"] }, '["a", "b"]', '["b", "a"]'],
    [{ type: "matching", leftItems: [{ label: "A", options: ["1", "2"], correctIndex: 1 }] }, "[1]", "[1, 0]"],
    [{ type: "drop-pin", hotspots: [{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }] }, '{"x":0.75,"y":0.25}', '{"x":0.9,"y":0.5}'],
  ])("scores a legacy $type answer", (fields, right, wrong) => {
    const question = makeQuestion(fields)
    const answer = { playerName: "Ada", answerId: -1 }

    expect(isAnswerCorrect(question, { ...answer, answerText: right })).toBe(true)
    expect(isAnswerCorrect(question, { ...answer, answerText: wrong })).toBe(false)
    expect(isAnswerCorrect(question, { ...answer, answerText: "[" })).toBe(false)
  })

  it("uses the recorded verdict even when the old calculation disagrees", () => {
    const answer = { playerName: "Ada", answerId: 0, correct: false }

    expect(isAnswerCorrect(makeQuestion(), answer)).toBe(false)
  })

  it.each([
    ["1,1", 1, 0.1, true],
    ["0.7", 1, 0.3, true],
    ["1.100001", 1, 0.1, false],
    ["1.0000000000000002", 1, 0, false],
    ["1", 1, 0, true],
    ["10000000000000002", 1e16, 1.5, false],
  ] as const)("scores the legacy math value %s against %s with tolerance %s", (answerText, correct, tolerance, expected) => {
    const question = makeQuestion({ type: "mathematik", correct, tolerance })
    expect(isAnswerCorrect(question, { playerName: "Ada", answerId: null, answerText })).toBe(expected)
  })

  describe("unscored types (poll, word-cloud, brainstorm, confidence, micro-lesson)", () => {
    it.each(UNSCORED_QUESTION_TYPES)(
      "always returns false for %s questions",
      (type) => {
        const question = makeQuestion({ type })
        const pa: PlayerAnswerRecord = {
          playerName: "Player 1",
          answerId: 0,
        }

        expect(isAnswerCorrect(question, pa)).toBe(false)
      },
    )
  })

  describe("choice type", () => {
    it("returns true when answerId matches a solution", () => {
      const question = makeQuestion({
        type: "choice",
        solutions: [1, 2],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 2,
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("returns false when answerId does not match any solution", () => {
      const question = makeQuestion({
        type: "choice",
        solutions: [0, 1],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 2,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("returns false when no answer provided (answerId is null)", () => {
      const question = makeQuestion({
        type: "choice",
        solutions: [0],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })
  })

  describe("boolean type", () => {
    it("returns true when answer matches solution", () => {
      const question = makeQuestion({
        type: "boolean",
        answers: ["True", "False"],
        solutions: [0],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 0,
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("returns false when answer does not match solution", () => {
      const question = makeQuestion({
        type: "boolean",
        answers: ["True", "False"],
        solutions: [0],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 1,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })
  })

  describe("type-answer", () => {
    it.each([
      ["Katze🐈", "Katze", true],
      ["abcdefghijklmnopqr🐈", "XYcdefghijklmnopqr🐈", false],
    ])("scores a legacy fuzzy answer against %s by code point", (accepted, answerText, correct) => {
      const question = makeQuestion({ type: "type-answer", acceptedAnswers: [accepted], matchMode: "fuzzy" })

      expect(isAnswerCorrect(question, { playerName: "Ada", answerId: null, answerText })).toBe(correct)
    })

    it("returns true for normalized match", () => {
      const question = makeQuestion({
        type: "type-answer",
        acceptedAnswers: ["Paris"],
        matchMode: "normalized",
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerText: "paris",
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("returns true for exact match", () => {
      const question = makeQuestion({
        type: "type-answer",
        acceptedAnswers: ["Paris"],
        matchMode: "exact",
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerText: "Paris",
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("returns false for exact mismatch (case-sensitive)", () => {
      const question = makeQuestion({
        type: "type-answer",
        acceptedAnswers: ["Paris"],
        matchMode: "exact",
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerText: "paris",
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("returns false when no answerText provided", () => {
      const question = makeQuestion({
        type: "type-answer",
        acceptedAnswers: ["Paris"],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("defaults to normalized match mode when not specified", () => {
      const question = makeQuestion({
        type: "type-answer",
        acceptedAnswers: ["Café"],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerText: "cafe",
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })
  })

  describe("multiple-select", () => {
    it("returns true when all solutions are selected", () => {
      const question = makeQuestion({
        type: "multiple-select",
        solutions: [0, 2],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerIds: [0, 2],
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("returns true when all solutions are selected in different order", () => {
      const question = makeQuestion({
        type: "multiple-select",
        solutions: [0, 2],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerIds: [2, 0],
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it.each([
      [[0, 0, 1], [0, 1], true],
      [[0, 1], [1, 0, 1], true],
      [[0, 0, 1], [0, 1, 2], false],
      [[0, 0, 1], [0, 0, 0], false],
    ])("compares solutions %j with answers %j as sets", (solutions, answerIds, expected) => {
      const question = makeQuestion({ type: "multiple-select", solutions })

      expect(isAnswerCorrect(question, { playerName: "Player 1", answerId: null, answerIds })).toBe(expected)
    })

    it("returns false when not all solutions are selected", () => {
      const question = makeQuestion({
        type: "multiple-select",
        solutions: [0, 2],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerIds: [0],
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("returns false when extra answers are selected", () => {
      const question = makeQuestion({
        type: "multiple-select",
        solutions: [0, 2],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerIds: [0, 1, 2],
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("returns false when no answers are selected", () => {
      const question = makeQuestion({
        type: "multiple-select",
        solutions: [0, 2],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
        answerIds: [],
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("returns false when answerIds is null", () => {
      const question = makeQuestion({
        type: "multiple-select",
        solutions: [0, 2],
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })
  })

  describe("slider", () => {
    it("returns true when answer is within 5% threshold", () => {
      const question = makeQuestion({
        type: "slider",
        min: 0,
        max: 100,
        step: 1,
        correct: 50,
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 52,
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("uses step as minimum threshold", () => {
      const question = makeQuestion({
        type: "slider",
        min: 0,
        max: 100,
        step: 10,
        correct: 50,
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 55,
      }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("accepts a decimal answer exactly one step away", () => {
      const question = makeQuestion({
        type: "slider",
        min: 0,
        max: 1,
        step: 0.1,
        correct: 0.3,
      })
      const pa: PlayerAnswerRecord = { playerName: "Player 1", answerId: 0.4 }

      expect(isAnswerCorrect(question, pa)).toBe(true)
    })

    it("accepts only the neighbour step of a large value", () => {
      const question = makeQuestion({
        type: "slider",
        min: 1e9,
        max: 1e9 + 0.001,
        step: 0.0001,
        correct: 1000000000.0001,
      })
      const answer = (answerId: number): PlayerAnswerRecord => ({
        playerName: "Player 1",
        answerId,
      })

      expect(isAnswerCorrect(question, answer(1000000000.0002))).toBe(true)
      expect(isAnswerCorrect(question, answer(1000000000.0003))).toBe(false)
    })

    it("rejects two steps at the limit of f64 precision", () => {
      const question = makeQuestion({
        type: "slider",
        min: 1e15,
        max: 1e15 + 2,
        step: 0.125,
        correct: 1e15,
      })
      const answer = (answerId: number): PlayerAnswerRecord => ({
        playerName: "Player 1",
        answerId,
      })

      expect(isAnswerCorrect(question, answer(1e15 + 0.125))).toBe(true)
      expect(isAnswerCorrect(question, answer(1e15 + 0.25))).toBe(false)
    })

    it("returns false when answer exceeds threshold", () => {
      const question = makeQuestion({
        type: "slider",
        min: 0,
        max: 100,
        step: 1,
        correct: 50,
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 56,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("returns false when no answer provided", () => {
      const question = makeQuestion({
        type: "slider",
        min: 0,
        max: 100,
        correct: 50,
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: null,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })

    it("returns false when no correct value is set", () => {
      const question = makeQuestion({
        type: "slider",
        min: 0,
        max: 100,
      })
      const pa: PlayerAnswerRecord = {
        playerName: "Player 1",
        answerId: 50,
      }

      expect(isAnswerCorrect(question, pa)).toBe(false)
    })
  })
})
