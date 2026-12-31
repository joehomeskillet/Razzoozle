import { expect, it } from "vitest"
import { addPair, removePair, setDistractor, setMatch, sharesOptions } from "./pairs"
import { buildTypePatch } from "./questionTypeTransition"

it("shared_list_follows_the_right_column", () => {
  const start = buildTypePatch({ type: "choice" }, "matching").leftItems!
  const first = setMatch(start, 0, "Bern")
  const second = setMatch(addPair(first), 1, "Lugano")
  const third = setMatch(addPair(second), 2, "Genf")
  expect(third.map(p => p.correctIndex)).toEqual([0, 1, 2])
  for (const pair of third) expect(pair.options).toEqual(["Bern", "Lugano", "Genf"])
  const renamed = setMatch(third, 0, "Berne")
  for (const pair of renamed) expect(pair.options).toEqual(["Berne", "Lugano", "Genf"])
  const same = setMatch(renamed, 1, "Berne")
  for (const pair of same) expect(pair.options).toEqual(["Berne", "Genf"])
  expect(same.map(p => p.correctIndex)).toEqual([0, 0, 1])
  const split = setMatch(same, 1, "Basel")
  expect(split.map(p => p.options[p.correctIndex])).toEqual(["Berne", "Basel", "Genf"])
  expect(removePair(split, 1)).toEqual([same[0], same[2]])
  expect(removePair(same, 0)).toEqual(same.slice(1))
  expect(third[0].options).toEqual(["Bern", "Lugano", "Genf"])
})

it("legacy_lists_keep_their_order_and_capacity", () => {
  const old = ["Tessin", "Bern"].map((label, i) => ({
    label, options: Array.from({ length: 12 }, (_, j) => String(i * 12 + j)), correctIndex: 10,
  }))
  expect(sharesOptions(old)).toBe(false)
  const next = addPair(old)
  expect(next[2]).toEqual({ label: "", options: old[1].options, correctIndex: -1 })
  expect(setMatch(next, 2, "18", true)[2]).toEqual({ ...next[2], correctIndex: 6 })
  expect(setMatch(next, 2, "13th")).toEqual(next)
  const edited = setDistractor(next, { pair: 1, index: 0 }, "x")
  expect(edited[1].options[0]).toBe("x")
  expect(edited[2]).toEqual(next[2])
  expect(edited[0]).toEqual(old[0])
  expect(setMatch(edited, 0, "Ten")[0].options[10]).toBe("Ten")
  expect(setMatch(edited, 0, "Ten")[1]).toEqual(edited[1])
  expect(removePair(next, 2)).toEqual(old)
})

it("shared distractors respect both limits and keep the solution indices", () => {
  const items = [0, 1].map(correctIndex => ({ label: "A", options: ["a", "b"], correctIndex }))
  let next = items
  for (let index = 2; index <= 12; index++) next = setDistractor(next, { pair: null, index }, String(index))
  expect(sharesOptions(next)).toBe(true)
  expect(next[1].options).toHaveLength(12)
  expect(next[1].options[11]).toBe("11")
  expect(next.map(p => p.correctIndex)).toEqual([0, 1])
  for (let i = 2; i <= 12; i++) next = addPair(next)
  expect(next).toHaveLength(12)
})

it("typing a copied local choice reuses it only on blur and leaves the other lists intact", () => {
  const old = [
    { label: "Tessin", options: ["Locarno", "Bellinzona"], correctIndex: 1 },
    { label: "Bern", options: ["Bern", "Thun"], correctIndex: 0 },
  ]
  const partial = setMatch(addPair(old), 2, "Thu")
  const typed = setMatch(partial, 2, "Thun")
  expect(typed).toEqual([...old, { label: "", options: ["Bern", "Thun", "Thun"], correctIndex: 2 }])
  expect(setMatch(typed, 2, "Thun", true)).toEqual([...old, { label: "", options: old[1].options, correctIndex: 1 }])
})

it("typing beyond a shared distractor leaves it in every option list", () => {
  const options = ["4", "6", "1", "2"]
  const items = addPair([0, 1].map(correctIndex => ({ label: "Term", options, correctIndex })))
  const partial = setMatch(items, 2, "1")
  expect(partial.map(item => item.options)).toEqual(items.map(() => [...options, "1"]))
  const typed = setMatch(partial, 2, "12")
  expect(typed.map(item => item.options)).toEqual(items.map(() => [...options, "12"]))
  expect(typed.map(item => item.correctIndex)).toEqual([0, 1, 4])
})
