import { afterEach, describe, it, expect, vi } from "vitest"
import { autoGenerateChunks, shuffleChunksWithGuard } from "./chunks"
import { questionValidator } from "../validators/quizz"

describe("autoGenerateChunks", () => {
  it("splits short sentence word-by-word (5 words or fewer)", () => {
    const sentence = "The quick brown fox"
    const chunks = autoGenerateChunks(sentence)
    expect(chunks).toEqual(["The", "quick", "brown", "fox"])
  })

  it("joins result with space reproduces word sequence", () => {
    const sentence = "The quick brown fox jumps over lazy dog"
    const chunks = autoGenerateChunks(sentence)
    const rejoined = chunks.join(" ")
    expect(rejoined).toBe(sentence)
  })

  it("handles long sentence with multi-word phrases", () => {
    const sentence =
      "The quick brown fox jumps over the lazy dog which was sleeping"
    const chunks = autoGenerateChunks(sentence)
    const rejoined = chunks.join(" ")
    expect(rejoined).toBe(sentence)
    expect(chunks.length).toBeGreaterThan(0)
  })

  it("returns empty array for empty string", () => {
    const chunks = autoGenerateChunks("")
    expect(chunks).toEqual([])
  })

  it("handles sentence with exactly 5 words", () => {
    const sentence = "One two three four five"
    const chunks = autoGenerateChunks(sentence)
    expect(chunks.length).toBe(5)
    expect(chunks.join(" ")).toBe(sentence)
  })

  it("handles sentence with 6 words (triggers phrase splitting)", () => {
    const sentence = "One two three four five six"
    const chunks = autoGenerateChunks(sentence)
    expect(chunks.join(" ")).toBe(sentence)
  })

  it("formula_is_one_chunk", () => {
    const formula = "\\(\\frac{1}{2} + 0\\)"
    expect(autoGenerateChunks("Die Hälfte ist " + formula + " davon")).toContain(formula)
    const longerFormula = "\\(\\frac{1}{2} + 0 + 0\\)"
    const long = "Das ist " + longerFormula + ", und der Rest kommt erst später dazu."
    const chunks = autoGenerateChunks(long)
    expect(chunks.join(" ")).toBe(long)
    expect(chunks.some(chunk => chunk.includes(longerFormula + ","))).toBe(true)
    const phrases = autoGenerateChunks("Eins " + longerFormula + " zwei drei vier fünf.")
    expect(phrases).toHaveLength(4)
    expect(phrases.filter(chunk => chunk.includes(longerFormula))).toHaveLength(1)
  })
})

describe("shuffleChunksWithGuard", () => {
  afterEach(() => vi.restoreAllMocks())

  it("returns a permutation of input", () => {
    const chunks = ["a", "b", "c", "d", "e", "f"]
    const shuffled = shuffleChunksWithGuard(chunks)
    expect(shuffled.length).toBe(chunks.length)
    expect(shuffled.sort()).toEqual(chunks.sort())
  })

  it.each([
    [0.75, ["a", "b"]],
    [0.25, ["b", "a"]],
  ] as const)("allows either order for two elements (random draw %s)", (draw, expected) => {
    const chunks = ["a", "b"]
    const random = vi.spyOn(Math, "random").mockReturnValueOnce(draw).mockReturnValue(0)
    expect(shuffleChunksWithGuard(chunks)).toEqual(expected)
    expect(random).toHaveBeenCalledTimes(1)
  })

  it("handles identical elements (returns unchanged when unavoidable)", () => {
    const chunks = ["a", "a", "a", "a"]
    const shuffled = shuffleChunksWithGuard(chunks)
    expect(shuffled).toEqual(chunks)
  })

  it("retries when three chunks are still in solution order", () => {
    const random = vi.spyOn(Math, "random")
      .mockReturnValueOnce(0.99)
      .mockReturnValueOnce(0.99)
      .mockReturnValue(0)
    expect(shuffleChunksWithGuard(["a", "b", "c"])).toEqual(["b", "c", "a"])
    expect(random).toHaveBeenCalledTimes(4)
  })
})

describe("questionValidator with sentence-builder type", () => {
  it("validates sentence-builder question with valid chunks", () => {
    const question = {
      question: "Assemble the sentence",
      type: "sentence-builder",
      chunks: ["Hello", "world"],
      cooldown: 5,
      time: 15,
    }

    const result = questionValidator.safeParse(question)
    expect(result.success).toBe(true)
  })

  it("fails when chunks is missing for sentence-builder", () => {
    const question = {
      question: "Assemble the sentence",
      type: "sentence-builder",
      cooldown: 5,
      time: 15,
    }

    const result = questionValidator.safeParse(question)
    expect(result.success).toBe(false)
  })

  it("fails when chunks has only 1 element for sentence-builder", () => {
    const question = {
      question: "Assemble the sentence",
      type: "sentence-builder",
      chunks: ["OnlyOne"],
      cooldown: 5,
      time: 15,
    }

    const result = questionValidator.safeParse(question)
    expect(result.success).toBe(false)
  })

  it("validates sentence-builder question with multiple chunks", () => {
    const question = {
      question: "Build a sentence",
      type: "sentence-builder",
      chunks: ["The", "quick", "brown", "fox"],
      cooldown: 5,
      time: 15,
    }

    const result = questionValidator.safeParse(question)
    expect(result.success).toBe(true)
  })

  it("still validates existing choice-type fixture", () => {
    const question = {
      question: "What is 2+2?",
      type: "choice",
      answers: ["4", "5"],
      solutions: [0],
      cooldown: 5,
      time: 15,
    }

    const result = questionValidator.safeParse(question)
    expect(result.success).toBe(true)
  })

  it("sentence-builder does not require answers/solutions", () => {
    const question = {
      question: "Assemble the sentence",
      type: "sentence-builder",
      chunks: ["Hello", "world"],
      cooldown: 5,
      time: 15,
    }

    const result = questionValidator.safeParse(question)
    expect(result.success).toBe(true)
    expect(result.data?.answers).toBeUndefined()
    expect(result.data?.solutions).toBeUndefined()
  })
})
