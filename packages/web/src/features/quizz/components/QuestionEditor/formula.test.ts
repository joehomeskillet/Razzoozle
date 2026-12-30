import { mathToPlain, splitMath } from "@razzoozle/common/utils/mathText"
import katex from "katex"
import { expect, it } from "vitest"
import { formulaTex, readFormula, type SimpleFormula } from "./formula"

it("writes a fraction, a root and a power", () => {
  expect(formulaTex({ kind: "fraction", a: "3", b: "4" })).toBe("\\frac{3}{4}")
  expect(formulaTex({ kind: "fraction", a: "x+1", b: "2 km" })).toBe("\\frac{x+1}{2 \\text{km}}")
  expect(formulaTex({ kind: "root", a: "16" })).toBe("\\sqrt{16}")
  expect(formulaTex({ kind: "power", a: "10", b: "-3" })).toBe("{10}^{-3}")
})

it.each<SimpleFormula>([
  { kind: "fraction", a: "3", b: "4" },
  { kind: "fraction", a: "x+1", b: "2 km" },
  { kind: "fraction", a: "zurückgelegter Weg s", b: "2*π*r" },
  { kind: "root", a: "a*b" },
  { kind: "root", a: "\\ { } % & # _ ~" },
  { kind: "root", a: "}{" },
  { kind: "power", a: "10", b: "-3" },
  { kind: "power", a: "}^{", b: "}{" },
])("reads back what it wrote: $kind $a $b", (formula) => {
  const tex = formulaTex(formula)
  expect(readFormula(tex)).toEqual(formula)
  // Every one of them is a single formula that KaTeX accepts.
  expect(splitMath("\\(" + tex + "\\)")).toHaveLength(1)
  expect(() => katex.renderToString(tex, { output: "html", strict: "error" })).not.toThrow()
})

it("shows special characters as typed, never as a command", () => {
  const plain = (a: string) => mathToPlain("\\(" + formulaTex({ kind: "root", a }) + "\\)")
  expect(plain("2*3")).toBe("√(2 · 3)")
  expect(plain("50% & #1_a")).toBe("√(50% & #1_a)")
  expect(plain("\\frac~")).not.toMatch(/[\\~]/)
})

it.each([
  "\\sum_{i}", "x", "\\frac{\\frac{1}{2}}{3}", "\\frac{1}{2}+\\frac{3}{4}", "\\sqrt{a}+\\sqrt{b}", "\\sqrt[3]{8}", "\\frac{\\alpha}{2}",
])("does not know %s", (tex) => {
  expect(readFormula(tex)).toBeNull()
})
