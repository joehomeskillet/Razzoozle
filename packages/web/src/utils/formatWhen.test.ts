import { expect, it } from "vitest"
import { formatDay, formatMoment } from "./formatWhen"

const now = new Date(2026, 11, 30, 15, 0, 0)

it("formatDay mit now 2026-12-30", () => {
  expect(formatDay(new Date(2026, 11, 30, 8).getTime(), "de", now)).toBe("heute")
  expect(formatDay(new Date(2026, 11, 29, 23).toISOString(), "de", now)).toBe("gestern")
  expect(formatDay(new Date(2026, 11, 21, 12).toISOString(), "de", now)).toBe("Mo, 21. Dez.")
  expect(formatDay(new Date(2025, 11, 21, 12).toISOString(), "de", now)).toBe("21.12.2025")
  expect(formatDay("not-a-date", "de", now)).toBe("")
})

it("formatDay liest ein ISO-Datum ohne Uhrzeit in New York als lokalen Tag", () => {
  const previous = process.env.TZ
  process.env.TZ = "America/New_York"
  try {
    const today = new Date(2026, 11, 30, 15, 0, 0)
    const utcMidnight = new Date("2026-12-30T00:00:00Z")
    expect(utcMidnight.getTimezoneOffset()).toBeGreaterThan(0)
    expect(utcMidnight.getDate()).toBe(29)
    expect(formatDay("2026-12-30", "de", today)).toBe("heute")
    expect(formatDay("2026-12-30T00:00:00Z", "de", today)).toBe("gestern")
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})

it("formatMoment nennt Wochentag, Datum und Uhrzeit", () => {
  expect(formatMoment(new Date(2026, 11, 28, 14, 53).getTime(), "de")).toBe(
    "Montag, 28. Dezember 2026, 14:53",
  )
  expect(formatMoment(new Date(2026, 11, 28, 14, 53).getTime(), "de", "short")).toBe("28. Dez. 2026, 14:53")
  expect(formatMoment("not-a-date", "de")).toBe("")
})
