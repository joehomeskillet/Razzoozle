import { describe, expect, it } from "vitest"
import { gameNumberFormat, gameValueFormat } from "./score"

describe("numbers on the game screens", () => {
  it.each([
    ["de", "1291", "1848", "10’000", "1’000’000", "9’840"],
    ["en", "1291", "1848", "10,000", "1,000,000", "9,840"],
  ])("groups question values only from 10’000 and points always (%s)", (lang, year, later, limit, million, points) => {
    const value = gameValueFormat(lang)
    expect([1291, 1848, 10000, 1000000].map(value)).toEqual([year, later, limit, million])
    expect(gameNumberFormat(lang)(9840)).toBe(points)
  })
})
