import { describe, expect, it } from "vitest"
import { stageAnswerSize, stageBoardQuestionSize, stageQuestionSize } from "./answers"

describe("stageQuestionSize", () => {
  const lines = (count: number, end: string) => Array.from({ length: count }, () => "Zeile").join(end)

  it("shrinks a long question step by step", () => {
    const sizes = [100, 101, 181, 301, 401, 451].map((length) => stageQuestionSize("a".repeat(length)))
    expect(sizes[0]).toBe("")
    expect(new Set(sizes).size).toBe(6)
  })

  it("counts a hard line break as a whole line, a soft one as a character", () => {
    const longest = stageQuestionSize("a".repeat(451))
    expect(stageQuestionSize(lines(12, "\\\n"))).toBe(longest)
    expect(stageQuestionSize(lines(12, "  \r\n"))).toBe(longest)
    expect(stageQuestionSize(lines(12, "\n"))).toBe("")
  })

  it("gives way beside a picture, however short the question is", () => {
    expect(stageQuestionSize("Was siehst du?", true)).toBe(stageQuestionSize("a".repeat(101)))
  })
})

describe("stageBoardQuestionSize", () => {
  it("uses the question token through 64 characters without resizing the answer tiles", () => {
    const short = "a".repeat(64)
    expect(stageBoardQuestionSize(short)).toBe("md:[&>h2]:text-stage-question")
    expect(stageQuestionSize(short)).toBe("")
    expect(stageAnswerSize(short)).toBe("")
  })

  it("keeps the existing stages for longer questions and questions with media", () => {
    for (const length of [65, 100, 200, 450, 451]) {
      const question = "a".repeat(length)
      expect(stageBoardQuestionSize(question)).toBe(stageQuestionSize(question))
    }
    expect(stageBoardQuestionSize("Was siehst du?", true)).toBe(stageQuestionSize("Was siehst du?", true))
    const hardBreak = `${"a".repeat(20)}  \n${"b".repeat(16)}`
    expect(stageBoardQuestionSize(hardBreak)).toBe(stageQuestionSize(hardBreak))
  })
})
