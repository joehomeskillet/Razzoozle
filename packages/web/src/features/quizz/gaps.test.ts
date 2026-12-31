import { expect, it } from "vitest"
import { fromGaps, toGaps } from "./gaps"
import { moveMarks, toField } from "./markedField"

const cube = "\\(\\sqrt[3]{8}\\)"
const wrong = "\\(f(x, y)\\)"

it.each([1, 2, 8])("round trip preserves %i gaps, edge positions, brackets and formulas", count => {
  const slots = Array.from({ length: count }, (_, i) => ({
    options: ["der", "1,5", wrong, cube], correctIndex: i % 4,
  }))
  const ids = slots.map((_, i) => String(i))
  const saved = new Map(ids.map((id, i) => [id, slots[i]]))
  for (const [first, last] of [["", ""], ["[1] " + cube, " danach"], ["", cube + "[1]"]]) {
    const segments = [first, ...Array(count - 1).fill(" und "), last]
    const state = toGaps(segments, ids, slots)
    expect(state.marks.filter(m => m.kind === "gap")).toHaveLength(count)
    expect(state.value).not.toContain("\\(")
    expect(fromGaps(state, saved)).toEqual({ slots, segments })
  }
})

it("renaming a solution keeps the original index and every distractor", () => {
  const slot = { options: ["1,5", "der", wrong], correctIndex: 1 }
  const segments = ["[1] ", "."]
  const field = toGaps(segments, ["a"], [slot])
  const edited = moveMarks(field, "[1] [die].", 8)
  expect(fromGaps(edited, new Map([["a", slot]]))).toEqual({
    segments, slots: [{ ...slot, options: ["1,5", "die", wrong] }],
  })
  expect(slot.options[1]).toBe("der")
  expect(fromGaps(toField("Text [1] " + cube), new Map())).toEqual({ segments: ["Text [1] " + cube], slots: [] })
})

it("a renamed solution keeps its new wording as a wrong choice of another gap", () => {
  const slots = [
    { options: ["Genfersee", "Neuenburgersee"], correctIndex: 0 },
    { options: ["Genfersee", "Bodensee", "Neuenburgersee"], correctIndex: 2 },
  ]
  const field = toGaps(["", " und ", "."], ["a", "b"], slots)
  const saved = new Map([["a", slots[0]], ["b", slots[1]]])
  const renamed = fromGaps(moveMarks(field, "[Genfer See] und [Neuenburgersee].", 11), saved)
  expect(renamed.slots[1]).toEqual({ options: ["Genfer See", "Bodensee", "Neuenburgersee"], correctIndex: 2 })
  // While the gap is empty nothing gets lost.
  expect(fromGaps(moveMarks(field, "[] und [Neuenburgersee].", 1), saved).slots[1]).toEqual(slots[1])
})

it.each([
  [["Bern", "Basel", "Chur", "Lugano"], ["Bern", "Sion", "Chur", "Lugano"]],
  [["Bern", "Basel", "Lugano"], ["Bern", "Chur", "Lugano"]],
])("replaces a shared former solution with one unused successor in %j", (options, expected) => {
  const slots = [
    { options: ["Basel", "Genf"], correctIndex: 0 },
    { options: ["Basel", "Sitten"], correctIndex: 0 },
    { options, correctIndex: 0 },
  ]
  const ids = ["a", "b", "c"]
  const saved = new Map(ids.map((id, i) => [id, slots[i]]))
  const field = toGaps(["", " und ", " und ", "."], ids, [
    { options: ["Sion"], correctIndex: 0 },
    { options: ["Chur"], correctIndex: 0 },
    slots[2],
  ])

  expect(fromGaps(field, saved).slots[2]).toEqual({ options: expected, correctIndex: 0 })
})

it("only gaps without their own distractors borrow other distinct solutions", () => {
  const slots = [
    { options: ["eins"], correctIndex: 0 },
    { options: ["zwei", "zwo"], correctIndex: 0 },
    { options: ["eins"], correctIndex: 0 },
  ]
  const field = toGaps(["", "", "", ""], ["a", "b", "c"], slots)
  const result = fromGaps(field, new Map([["b", slots[1]]]))
  expect(result.slots).toEqual([
    { options: ["eins", "zwei"], correctIndex: 0 },
    { options: ["zwei", "zwo"], correctIndex: 0 },
    { options: ["eins", "zwei"], correctIndex: 0 },
  ])
})

it("borrowed answers differing only by surrounding spaces are one choice", () => {
  const slots = ["eins", "zwei", " zwei "].map(text => ({ options: [text], correctIndex: 0 }))
  const field = toGaps(["", "", "", ""], ["a", "b", "c"], slots)
  expect(fromGaps(field, new Map()).slots[0].options).toEqual(["eins", "zwei"])
})

it("caps generated choices at twelve", () => {
  const slots = Array.from({ length: 13 }, (_, correct) => ({ options: [String(correct)], correctIndex: 0 }))
  const ids = slots.map((_, i) => String(i))
  const field = toGaps(Array(14).fill(" "), ids, slots)
  expect(fromGaps(field, new Map()).slots[0].options).toEqual(slots.slice(0, 12).map(slot => slot.options[0]))
})
