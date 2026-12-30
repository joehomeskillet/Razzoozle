import { cleanup, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { expect, it } from "vitest"
import type { DraftValue, PhoneQuestion } from "../answers/types"
import { toPayload, useAnswerDraft } from "../useAnswerDraft"

it("payload_per_type", () => {
  const q = { question: "Which?" }
  expect(toPayload(q, 0)).toEqual({ answerKey: 0 })
  expect(toPayload({ ...q, type: "choice" }, 2)).toEqual({ answerKey: 2 })
  expect(toPayload({ ...q, type: "boolean" }, 1)).toEqual({ answerKey: 1 })
  expect(toPayload({ ...q, type: "poll" }, 0)).toEqual({ answerKey: 0 })
  const multi = { ...q, type: "multiple-select" } as const
  expect(toPayload(multi, [])).toBeNull()
  expect(toPayload(multi, [0, 3])).toEqual({ answerKey: -1, answerKeys: [0, 3] })
  const slider = { ...q, type: "slider" } as const
  expect(toPayload(slider, null)).toBeNull()
  expect(toPayload(slider, 4600)).toEqual({ answerKey: 4600 })
  for (const type of ["type-answer", "word-cloud", "brainstorm"] as const) {
    expect(toPayload({ ...q, type }, "  ")).toBeNull()
    expect(toPayload({ ...q, type }, "  Bern ")).toEqual({ answerKey: -1, answerText: "Bern" })
  }
  expect(toPayload({ ...q, type: "mathematik" }, "-")).toBeNull()
  expect(toPayload({ ...q, type: "mathematik" }, " -2,5 ")).toEqual({ answerKey: -1, answerText: "-2.5" })
  const slots = [["A", "B"], ["C"]]
  const blanks: PhoneQuestion = { ...q, type: "fill-blank", slotOptions: slots }
  expect(toPayload(blanks, [1, null])).toBeNull()
  expect(toPayload(blanks, [1])).toBeNull()
  expect(toPayload(blanks, [1, 0])).toEqual({ answerKey: -1, answerText: "[1,0]" })
  const matchItems = slots.map((options) => ({ label: "?", options }))
  expect(toPayload({ ...q, type: "matching", matchItems }, [1, 0])).toEqual({ answerKey: -1, answerText: "[1,0]" })
  expect(toPayload({ ...q, type: "drop-pin" }, { x: 0, y: 0.4 })).toEqual({
    answerKey: -1, answerText: '{"x":0,"y":0.4}',
  })
})

it("ordered_answers_use_item_ids_chunk_text_and_pos_labels", () => {
  const question = "Order?"
  const shuffledItems = [{ id: "x", label: "Same" }, { id: "y", label: "Same" }]
  const order: PhoneQuestion = { question, type: "sequencing", shuffledItems }
  const sentence: PhoneQuestion = { question, type: "sentence-builder", shuffledChunks: ["two", "one"] }
  for (const q of [order, sentence]) {
    expect(toPayload(q, [1])).toBeNull()
    expect(toPayload(q, [1, 1])).toBeNull()
  }
  expect(toPayload(order, [1, 0])).toEqual({ answerKey: -1, answerText: '["y","x"]' })
  expect(toPayload(sentence, [1, 0])).toEqual({ answerKey: -1, answerText: "one two" })
  const words: PhoneQuestion = {
    question, type: "wortarten", tokens: ["Yes", "I", "am"], disabledTokens: [0], posSet: ["verb", "pronoun"],
  }
  expect(toPayload(words, [null, 1, null])).toBeNull()
  expect(toPayload(words, [null, 1, 0])).toEqual({ answerKey: -1, answerText: '["","pronoun","verb"]' })
})

it("initial_draft_matches_the_input_and_never_preselects_a_slider", () => {
  setupDom()
  let value: DraftValue = null
  function Probe({ q }: { q: PhoneQuestion }) {
    value = useAnswerDraft(q, q.question).value
    return null
  }
  try {
    render(<Probe q={{ question: "a", type: "slider", min: 0, max: 10 }} />)
    expect(value).toBeNull()
    render(<Probe q={{ question: "b", type: "multiple-select" }} />)
    expect(value).toEqual([])
    render(<Probe q={{ question: "c", type: "fill-blank", slotOptions: [["a"], ["b"]] }} />)
    expect(value).toEqual([null, null])
    render(<Probe q={{ question: "d", type: "type-answer" }} />)
    expect(value).toBe("")
  } finally {
    cleanup()
  }
})
