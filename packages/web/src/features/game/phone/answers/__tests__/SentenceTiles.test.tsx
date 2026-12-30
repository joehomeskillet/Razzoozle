import { button, cleanup } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it, vi } from "vitest"
import { SentenceTiles } from "../SentenceTiles"
import type { PhoneQuestion } from "../types"
import { byId, mount, tap, text } from "./stepHarness"

const question: PhoneQuestion = {
  type: "sentence-builder", question: "Wie heisst der Satz?", shuffledChunks: ["bellt.", "Der", "Hund", "Der"],
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it("sentence_tiles_build_and_take_back", () => {
  const { sent, draft } = mount(SentenceTiles, question, [])
  expect(text()).toContain("Bau den Satz")
  expect(button("Ein Wort zurück").disabled).toBe(true)
  tap("sentence-chunk-3")
  tap("sentence-chunk-2")
  expect(text()).toContain("Der Hund")
  expect(text()).not.toContain("Bau den Satz")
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

it("sentence_tiles_keep_the_solo_ids_and_the_lock", () => {
  mount(SentenceTiles, question, [3, 2, 0, 1], { locked: true, prefix: "solo-" })
  expect(byId("solo-sentence-builder-bank-0").disabled).toBe(true)
  expect(byId("solo-sentence-builder-submit").disabled).toBe(true)
  expect(button("Ein Wort zurück").disabled).toBe(true)
})
