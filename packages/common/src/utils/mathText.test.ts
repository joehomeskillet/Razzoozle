import { expect, it } from "vitest"
import { mathToPlain, splitMath } from "./mathText"

it("splitMath separates and preserves each formula and surrounding text", () => {
  expect(splitMath("Berechne \\(\\frac{3}{4}\\).")).toEqual([
    { kind: "text", text: "Berechne " },
    { kind: "math", tex: "\\frac{3}{4}", raw: "\\(\\frac{3}{4}\\)" },
    { kind: "text", text: "." },
  ])
  expect(splitMath("\\(a\\) und \\(b\\)")).toEqual([
    { kind: "math", tex: "a", raw: "\\(a\\)" },
    { kind: "text", text: " und " },
    { kind: "math", tex: "b", raw: "\\(b\\)" },
  ])
})

it("splitMath keeps prices and empty, open or oversized delimiters as text", () => {
  for (const text of ["\\(\\)", "\\( \n\\)", "a \\(b", "Kostet 5$ oder 10$?", "$5 und $10", "\\(" + "😀".repeat(256) + "x\\)"]) {
    expect(splitMath(text)).toEqual([{ kind: "text", text }])
  }
  const tex = "😀".repeat(256)
  const raw = "\\(" + tex + "\\)"
  expect(splitMath(raw)).toEqual([{ kind: "math", tex, raw }])
})

it.each([
  ["\\(\\frac{3}{4}\\)", "3/4"],
  ["\\(\\frac{x+1}{2}\\)", "(x+1)/2"],
  ["\\(\\sqrt{2}\\)", "√2"],
  ["\\(\\sqrt{x+1}\\)", "√(x+1)"],
  ["\\(x^2\\)", "x²"],
  ["\\(10^{-3}\\)", "10⁻³"],
  ["\\(2 \\cdot 3 \\le \\pi\\)", "2 · 3 ≤ π"],
  ["\\(\\unknown\\)", "unknown"],
  ["\\(\\text\\)", "text"],
  ["Für $5: \\(\\sqrt{\\frac{1}{2}}\\), \\(x^2\\).", "Für $5: √(1/2), x²."],
])("mathToPlain converts %s to %s", (text, plain) => {
  expect(mathToPlain(text)).toBe(plain)
})
