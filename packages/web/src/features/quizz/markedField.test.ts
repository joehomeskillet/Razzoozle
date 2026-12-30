import { expect, it } from "vitest"
import { fromField, moveMarks, toField } from "./markedField"

const fraction = "\\(\\frac{3}{4}\\)"

it.each(["Ein Satz", "Ist " + fraction + "!", fraction + "\\( x^2 \\)", "a \\(b", "$5 und 10$"])(
  "round_trip preserves %s", text => {
    expect(fromField(toField(text))).toBe(text)
  },
)

it("caret_decides_the_side", () => {
  const before = toField(fraction)
  expect(before.value).toBe("3/4")
  const after = moveMarks(before, "33/4", 1)
  expect(after.marks).toEqual([{ start: 1, end: 4, kind: "math", tex: "\\frac{3}{4}" }])
  expect(fromField(after)).toBe("3" + fraction)
  expect(fromField(moveMarks(before, "33/4", 2))).toBe("33/4")
  expect(fromField(moveMarks(before, "3/44", 4))).toBe(fraction + "4")
  expect(fromField(moveMarks(toField(fraction + fraction), "3/4", 0))).toBe(fraction)
})

it("editing_inside_math_only_dissolves_that_formula", () => {
  expect(fromField(moveMarks(toField(fraction), "3/4", 2))).toBe(fraction)
  expect(fromField(moveMarks(toField(fraction + fraction), "3/143/4", 3))).toBe("3/14" + fraction)
  expect(fromField(moveMarks(toField(fraction + " und " + fraction), "3/4", 2))).toBe("3/4")
})

it.each([
  "`\\(x\\)`",
  "``example ` \\(x\\)``",
  "[label](https://example.test/\\(x\\))",
  "[label](https://example.test/ 'literal \\(x\\)')",
])("edits literal Markdown without dissolving its math delimiters in %s", literal => {
  const text = literal + " " + fraction
  const field = toField(text)
  expect(field.value).toBe(literal + " 3/4")
  expect(field.marks).toHaveLength(1)
  const at = literal.indexOf("x\\)")
  expect(fromField(moveMarks(field, field.value.slice(0, at) + "y" + field.value.slice(at + 1), at + 1)))
    .toBe(text.replace("x\\)", "y\\)"))
})

it("gap_keeps_its_id_until_a_bracket_is_deleted", () => {
  const state = { value: "[der] [der]", marks: [
    { kind: "gap" as const, id: "a", start: 0, end: 5 },
    { kind: "gap" as const, id: "b", start: 6, end: 11 },
  ] }
  const edited = moveMarks(state, "[der!] [der]", 5)
  expect(edited.marks).toEqual([
    { kind: "gap", id: "a", start: 0, end: 6 },
    { kind: "gap", id: "b", start: 7, end: 12 },
  ])
  for (const [value, caret] of [["der] [der]", 0], ["[der [der]", 4]] as const) {
    expect(moveMarks(state, value, caret)).toEqual({
      value: "der [der]", marks: [{ kind: "gap", id: "b", start: 4, end: 9 }],
    })
  }
})
