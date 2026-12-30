import { expect, it } from "vitest"
import { matchesWords } from "./searchWords"

it('matchesWords("bed kurs", "BED finden Kurs")', () => {
  expect(matchesWords("bed kurs", "BED finden Kurs")).toBe(true)
  expect(matchesWords("bed kurs", "BED finden", "Kurs")).toBe(true)
})

it('matchesWords("säntis", "Santis")', () => {
  expect(matchesWords("säntis", "Santis")).toBe(true)
})

it('matchesWords("bed xyz", "BED finden Kurs")', () => {
  expect(matchesWords("bed xyz", "BED finden Kurs")).toBe(false)
})

it('matchesWords("", "a")', () => {
  expect(matchesWords("", "a")).toBe(true)
})

it('matchesWords("bed-kurs", "BED finden Kurs")', () => {
  expect(matchesWords("bed-kurs", "BED finden Kurs")).toBe(true)
  expect(matchesWords("foo bar", "foo_bar")).toBe(true)
  expect(matchesWords("straße", "gross-strasse")).toBe(true)
})

it("matchesWords trennt ASCII- und geschuetzte Bindestriche", () => {
  const geschuetzt = "BED\u2011Kurs"
  expect(matchesWords("BED-Kurs", "BED Kurs")).toBe(true)
  expect(matchesWords(geschuetzt, "BED Kurs")).toBe(true)
  expect(matchesWords("BED Kurs", "BED-Kurs")).toBe(true)
  expect(matchesWords("BED Kurs", geschuetzt)).toBe(true)
})
