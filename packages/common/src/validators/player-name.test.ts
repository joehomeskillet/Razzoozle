import { describe, expect, it } from "vitest"
import { usernameValidator } from "./auth"
import { soloScoreSubmitValidator } from "./solo"
import { submissionValidator } from "./submission"

const choice = {
  question: "Pick one",
  answers: ["A", "B"],
  solutions: [0],
  cooldown: 5,
  time: 20,
}

describe("player name minimum of 2 after trim", () => {
  it("accepts two characters and rejects one for usernames, solo and submissions", () => {
    expect(usernameValidator.parse("  ab  ")).toBe("ab")
    expect(usernameValidator.safeParse(" a ").success).toBe(false)
    // One emoji is two UTF-16 units and one Unicode scalar. Rust counts scalars.
    expect(usernameValidator.safeParse("😀").success).toBe(false)
    expect(usernameValidator.parse("👍a")).toBe("👍a")
    expect(usernameValidator.safeParse("a".repeat(20)).success).toBe(true)
    expect(usernameValidator.safeParse("a".repeat(21)).success).toBe(false)

    expect(soloScoreSubmitValidator.parse({ playerName: "  Al  ", score: 1 }).playerName).toBe("Al")
    expect(soloScoreSubmitValidator.safeParse({ playerName: " A ", score: 1 }).success).toBe(false)
    expect(soloScoreSubmitValidator.safeParse({ playerName: "😀", score: 1 }).success).toBe(false)
    expect(soloScoreSubmitValidator.parse({ playerName: "👍a", score: 1 }).playerName).toBe("👍a")
    expect(soloScoreSubmitValidator.safeParse({ playerName: "A".repeat(100), score: 1 }).success).toBe(true)
    expect(soloScoreSubmitValidator.safeParse({ playerName: "A".repeat(101), score: 1 }).success).toBe(false)

    const parsed = submissionValidator.parse({
      submittedBy: "  Li  ",
      question: choice,
    })
    expect(parsed.submittedBy).toBe("Li")
    expect(submissionValidator.safeParse({
      submittedBy: "A",
      question: choice,
    }).success).toBe(false)
    expect(submissionValidator.safeParse({
      submittedBy: "😀",
      question: choice,
    }).success).toBe(false)
    expect(submissionValidator.parse({
      submittedBy: "👍a",
      question: choice,
    }).submittedBy).toBe("👍a")
    expect(submissionValidator.safeParse({
      submittedBy: "A".repeat(100),
      question: choice,
    }).success).toBe(true)
    expect(submissionValidator.safeParse({
      submittedBy: "A".repeat(101),
      question: choice,
    }).success).toBe(false)
  })
})
