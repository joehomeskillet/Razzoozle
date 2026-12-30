import { button, cleanup, findAll } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it, vi } from "vitest"
import { OrderTiles } from "../OrderTiles"
import type { PhoneQuestion } from "../types"
import { byId, hints, mount, tap, text } from "./stepHarness"

const question: PhoneQuestion = {
  type: "sequencing", question: "Ordne von West nach Ost",
  shuffledItems: ["Chur", "Genf", "Luzern", "Bern"].map((label, index) => ({ label, id: `town-${index}` })),
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it("order_tiles_number_in_tap_order", () => {
  const { sent, draft } = mount(OrderTiles, question, [])
  expect(text()).toBe("Ordne von West nach OstTippe der Reihe nach.ChurGenfLuzernBernNoch 4 ZeilenNeu beginnenAbgeben")
  expect(button("Neu beginnen").disabled).toBe(true)
  tap("sequencing-item-1")
  tap("sequencing-item-3")
  tap("sequencing-item-2")
  expect(text()).toContain("Chur1Genf3Luzern2Bern")
  expect(byId("sequencing-submit").disabled).toBe(true)

  // A second tap takes the item away, the others count anew.
  tap("sequencing-item-3")
  expect(text()).toContain("Chur1Genf2LuzernBern")
  expect(draft.value).toEqual([1, 2])
  tap(button("Neu beginnen"))
  expect(draft.value).toEqual([])
  expect(text()).toContain("ChurGenfLuzernBern")

  for (const index of [1, 3, 2]) tap(`sequencing-item-${index}`)
  expect(byId("sequencing-submit").disabled).toBe(true)
  tap("sequencing-item-0")
  expect(byId("sequencing-submit").disabled).toBe(false)
  tap("sequencing-submit")
  expect(sent).toHaveBeenCalledExactlyOnceWith({ answerKey: -1, answerText: '["town-1","town-3","town-2","town-0"]' })
})

it("order_tiles_have_a_colour_and_an_empty_place_for_the_number", () => {
  const colours = () => [0, 1, 2, 3].map(index => /\bbg-answer-\d\b/.exec(byId(`sequencing-item-${index}`).className)?.[0])
  const places = () => findAll(props => "data-place" in props).map(props => props["data-place"])
  mount(OrderTiles, question, [])
  expect(colours()).toEqual(["bg-answer-1", "bg-answer-2", "bg-answer-3", "bg-answer-4"])
  expect(places()).toEqual(["empty", "empty", "empty", "empty"])
  expect(hints()).toEqual(["Tippe der Reihe nach."])
  tap("sequencing-item-2")
  expect(places()).toEqual(["empty", "empty", "filled", "empty"])
  expect(text()).toContain("Noch 3 Zeilen")
  for (const index of [0, 1]) tap(`sequencing-item-${index}`)
  expect(text()).toContain("Noch 1 Zeile")
  tap("sequencing-item-3")
  expect(text()).not.toContain("Noch")
  cleanup()

  mount(OrderTiles, question, [0, 1, 2, 3], { locked: true, verdict: { correct: false, right: [1, 2] } })
  expect(colours()).toEqual([undefined, "bg-answer-2", "bg-answer-3", undefined])
  expect(hints()).toEqual([])
})

it("order_tiles_keep_the_solo_ids_and_the_lock", () => {
  mount(OrderTiles, question, [0, 1, 2, 3], { locked: true, prefix: "solo-" })
  expect(byId("solo-sequencing-bank-town-0").disabled).toBe(true)
  expect(byId("solo-sequencing-submit").disabled).toBe(true)
  expect(button("Neu beginnen").disabled).toBe(true)
})
