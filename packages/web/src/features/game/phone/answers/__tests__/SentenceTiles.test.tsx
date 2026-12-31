import { button, cleanup, findAll } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it, vi } from "vitest"
import { SentenceTiles } from "../SentenceTiles"
import type { PhoneQuestion } from "../types"
import { byId, hints, mount, tap, text } from "./stepHarness"

const question: PhoneQuestion = {
  type: "sentence-builder", question: "Wie heisst der Satz?", shuffledChunks: ["bellt.", "Der", "Hund", "Der"],
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it("sentence_tiles_build_and_take_back", () => {
  const { sent, draft } = mount(SentenceTiles, question, [])
  expect(text()).toContain("Tippe die Wörter der Reihe nach an.")
  expect(button("Ein Wort zurück").disabled).toBe(true)
  tap("sentence-chunk-3")
  tap("sentence-chunk-2")
  expect(text()).toContain("Der Hund")
  expect(text()).toContain("Noch 2 Wörter")
  expect(byId("sentence-chunk-3")["aria-pressed"]).toBe(true)
  expect(byId("sentence-chunk-1")["aria-pressed"]).toBe(false)

  // The second tap of a double tap does not undo the first.
  tap("sentence-chunk-2")
  expect(draft.value).toEqual([3, 2])
  tap(button("Ein Wort zurück"))
  expect(draft.value).toEqual([3])
  expect(byId("sentence-submit").disabled).toBe(true)

  for (const index of [2, 0, 1]) tap(`sentence-chunk-${index}`)
  expect(byId("sentence-submit").disabled).toBe(false)
  tap("sentence-submit")
  expect(sent).toHaveBeenCalledExactlyOnceWith({ answerKey: -1, answerText: "Der Hund bellt. Der" })
})

it("without_words_four_quiet_fields_stand_in", () => {
  mount(SentenceTiles, { ...question, shuffledChunks: [] }, [])
  const fields = findAll(p => p["aria-hidden"] && /\bbg-surface\b/.test(p.className))
  expect(fields).toHaveLength(4)
  expect(fields.every(p => p.disabled)).toBe(true)
  expect(byId("sentence-submit").disabled).toBe(true)
})

it("sentence_tiles_show_the_next_place_and_grey_out_used_words", () => {
  const colours = () => [0, 1, 2, 3].map(index => /\bbg-(answer-\d|surface-3)\b/.exec(byId(`sentence-chunk-${index}`).className)?.[0])
  const places = () => findAll(props => "data-place" in props)
  mount(SentenceTiles, question, [])
  expect(colours()).toEqual(["bg-answer-1", "bg-answer-2", "bg-answer-3", "bg-answer-4"])
  expect(places()).toHaveLength(1)
  tap("sentence-chunk-1")
  expect(colours()).toEqual(["bg-answer-1", "bg-surface-3", "bg-answer-3", "bg-answer-4"])
  expect(places()).toHaveLength(1)
  expect(hints()).toEqual(["Tippe die Wörter der Reihe nach an."])
  tap("sentence-chunk-2")
  tap("sentence-chunk-0")
  expect(text()).toContain("Noch 1 Wort")
  tap("sentence-chunk-3")
  expect(places()).toHaveLength(0)
  expect(hints()).toEqual(["Lies den Satz und gib ihn ab."])
  expect(text()).not.toContain("Noch")
  cleanup()

  // Nothing is left to tap, whether there was an answer or not.
  mount(SentenceTiles, question, [], { locked: true, verdict: { correct: false, right: null } })
  expect(colours()).toEqual(Array(4).fill("bg-surface-3"))
  expect(hints()).toEqual([])
})

it("sentence_tiles_mark_right_and_wrong_places", () => {
  const seen = () => [0, 1, 2, 3].map(index => {
    const tile = byId(`sentence-chunk-${index}`)
    return [tile["data-mark"], /\bbg-(answer-\d|surface(?:-3)?)\b/.exec(tile.className)?.[0]]
  })
  const labels = () => findAll(props => props.role === "img").map(props => props["aria-label"])
  mount(SentenceTiles, question, [1, 0, 2], { locked: true, verdict: { correct: false, right: [1] } })
  expect(seen()).toEqual([["wrong", "bg-surface"], ["right", "bg-answer-2"], ["wrong", "bg-surface"], [undefined, "bg-surface-3"]])
  // Not by colour alone.
  expect(labels()).toEqual(["falsch", "richtig", "falsch"])
  cleanup()

  // Without the solution nobody knows which word stands wrong.
  mount(SentenceTiles, question, [1, 0, 2, 3], { locked: true, verdict: { correct: false, right: null } })
  expect(seen()).toEqual(Array(4).fill([undefined, "bg-surface-3"]))
  expect(labels()).toEqual([])
})

it("sentence_tiles_keep_the_solo_ids_and_the_lock", () => {
  mount(SentenceTiles, question, [3, 2, 0, 1], { locked: true, prefix: "solo-" })
  expect(byId("solo-sentence-builder-bank-0").disabled).toBe(true)
  expect(byId("solo-sentence-builder-submit").disabled).toBe(true)
  expect(button("Ein Wort zurück").disabled).toBe(true)
})
