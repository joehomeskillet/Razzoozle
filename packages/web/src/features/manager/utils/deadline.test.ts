import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { deadlineFields, defaultDeadline, formatDeadline, parseDeadline } from "./deadline"

describe("local assignment deadlines in Europe/Zurich", () => {
  beforeEach(() => vi.stubEnv("TZ", "Europe/Zurich"))
  afterEach(() => vi.unstubAllEnvs())

  it("rejects the gap when the clocks move forward and invalid calendar dates", () => {
    expect(parseDeadline("2027-03-28", "02:30")).toBeNull()
    expect(parseDeadline("2027-02-29", "18:00")).toBeNull()
    expect(parseDeadline("2027-10-31", "24:00")).toBeNull()
    expect(parseDeadline("", "18:00")).toBeNull()
  })

  it("uses the first occurrence when the clocks move back", () => {
    expect(parseDeadline("2027-10-31", "02:30")).toBe(Date.UTC(2027, 9, 31, 0, 30))
    expect(parseDeadline("2027-10-31", "03:30")).toBe(Date.UTC(2027, 9, 31, 2, 30))
  })

  it.each([
    ["2027-03-24T19:30:00+01:00", "2027-03-31", Date.UTC(2027, 2, 31, 16)],
    ["2027-10-27T19:30:00+02:00", "2027-11-03", Date.UTC(2027, 10, 3, 17)],
  ])("defaults to 18:00 seven calendar days after %s", (now, date, timestamp) => {
    const fields = defaultDeadline(new Date(now))
    expect(fields).toEqual({ date, time: "18:00" })
    expect(parseDeadline(fields.date, fields.time)).toBe(timestamp)
    expect(deadlineFields(timestamp)).toEqual(fields)
    expect(formatDeadline(timestamp, "de-CH")).toContain("18:00")
  })

  it("formats the date, weekday and time in the caller's locale", () => {
    expect(formatDeadline(Date.UTC(2027, 0, 18, 17), "de-CH")).toMatch(
      /Montag.*18\. Januar 2027.*18:00/,
    )
  })
})
