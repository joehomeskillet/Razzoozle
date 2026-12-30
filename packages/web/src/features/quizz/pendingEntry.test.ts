import { describe, expect, it } from "vitest"
import { adoptPendingEntry, isYoutubePage } from "./pendingEntry"

const question = { question: "Q", cooldown: 5, time: 20 }

it("counts visible characters in a pending sentence without changing the formula", () => {
  const chunk = "😀".repeat(37) + "\\(\\frac{3}{4}\\)"
  const entry = { ...question, type: "sentence-builder" as const, sentenceDraft: "Ist " + chunk }
  const result = adoptPendingEntry(entry)
  expect(result.issue).toBeUndefined()
  expect(result.question).toMatchObject({ chunks: ["Ist", chunk] })
  expect(adoptPendingEntry({ ...entry, sentenceDraft: entry.sentenceDraft + "!" }).issue?.message)
    .toBe("errors:quizz.chunkTooLong")
})

describe("a typed media link", () => {
  it.each([
    ["https://www.youtube.com/watch?v=abc", true],
    ["http://youtube.com/embed/abc", true],
    ["https://www.youtube-nocookie.com/embed/abc", true],
    [" https://youtu.be/abc ", true],
    ["https://img.youtube.com/vi/abc/0.jpg", false],
    ["https://notyoutube.com/a.mp4", false],
    ["https://example.org/youtube.com/a.mp4", false],
  ])("%s is a YouTube page: %s", (url, expected) => {
    expect(isYoutubePage(url)).toBe(expected)
  })

  it("names the reason when the question is saved with it", () => {
    const issueOf = (mediaUrlDraft: string) => adoptPendingEntry({ ...question, mediaUrlDraft }).issue
    expect(issueOf("https://youtu.be/abc")).toEqual({
      path: ["media"], message: "quizz:question.media.youtubeUnsupported",
    })
    expect(issueOf("https://example.org/a.mp4")?.message).toBe("errors:quizz.mediaTypePending")
    expect(issueOf("abc")?.message).toBe("errors:quizz.invalidMediaUrl")
  })

  it("is taken over as the image of a drop-pin question, which allows nothing else", () => {
    const dropPin = { ...question, type: "drop-pin" as const, mediaUrlDraft: "https://example.org/a.png" }
    const { question: adopted, issue } = adoptPendingEntry(dropPin)
    expect(issue).toBeUndefined()
    expect(adopted).toMatchObject({ media: { type: "image", url: "https://example.org/a.png" }, mediaUrlDraft: undefined })
  })

  it("waits for a confirmation when zones were drawn on another picture", () => {
    const { question: kept, issue } = adoptPendingEntry({
      ...question, type: "drop-pin" as const, mediaUrlDraft: "https://example.org/b.png",
      hotspots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
    })
    expect(issue).toEqual({ path: ["media"], message: "errors:quizz.mediaTypePending" })
    expect(kept).not.toHaveProperty("media")
  })
})
