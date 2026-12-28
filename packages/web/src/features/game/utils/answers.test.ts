import { describe, expect, it } from "vitest"
import { stageQuestionSize } from "./answers"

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
