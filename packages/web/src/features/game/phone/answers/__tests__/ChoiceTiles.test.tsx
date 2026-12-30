import {
  cleanup, click, find, findAll, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../../locales/de/game.json"
import { ChoiceTiles } from "../ChoiceTiles"
import { ConfidenceRows } from "../ConfidenceRows"
import { MultiTiles } from "../MultiTiles"
import type { PhoneAnswerProps, PhoneQuestion } from "../types"

const onChange = vi.fn()
const onSubmit = vi.fn()
const question: PhoneQuestion = { question: "Hauptort?", type: "choice", answers: ["Bern", "Genf", "Chur"], displayOrder: [2, 0, 1] }
const field = (props: Partial<PhoneAnswerProps> = {}): PhoneAnswerProps =>
  ({ question, value: null, onChange, onSubmit, locked: false, prefix: "", ...props })

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, resources: { de: { game: de } } })
const inGerman = (ui: ReactNode) => <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
const textOf = (ui: ReactNode) =>
  renderToStaticMarkup(inGerman(ui)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
const tiles = (match = /^answer-btn-/) => findAll(p => match.test(p["data-testid"]))
const tile = (id: string) => find(p => p["data-testid"] === id)

beforeEach(() => {
  setupDom()
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  Object.assign(document, { fonts: { ready: new Promise(() => {}) }, documentElement: document.createElement("html") })
})
afterEach(cleanup)

it("choice_sends_on_first_tap", () => {
  render(inGerman(<ChoiceTiles {...field()} />))
  expect(tiles().map(p => p["data-testid"])).toEqual(["answer-btn-2", "answer-btn-0", "answer-btn-1"])
  expect(findAll(p => /-submit$/.test(p["data-testid"]))).toEqual([])
  click(tiles()[1])
  expect(onChange.mock.calls).toEqual([[0]])
  expect(onSubmit.mock.calls).toEqual([[0]])
})

it("choice_keeps_the_tapped_tile", () => {
  render(inGerman(<ChoiceTiles {...field({ value: 0, locked: true })} />))
  expect(tiles().every(p => p.disabled)).toBe(true)
  expect(tile("answer-btn-0").className).toContain("bg-answer-1")
  for (const other of ["answer-btn-1", "answer-btn-2"]) {
    expect(tile(other).className).toMatch(/\bbg-surface\b/)
    expect(tile(other).className).not.toContain("bg-answer")
  }
  // Locked before anything was tapped: nothing looks like a choice.
  render(inGerman(<ChoiceTiles {...field({ locked: true })} />))
  expect(tiles().every(p => p.disabled && p.className.includes("bg-answer-"))).toBe(true)
})

it.each([ChoiceTiles, MultiTiles])("without_answers_four_quiet_fields_stand_in (%o)", (Field) => {
  render(inGerman(<Field {...field({ question: { ...question, answers: [], displayOrder: undefined } })} />))
  expect(tiles()).toHaveLength(4)
  for (const { className, disabled, "aria-hidden": hidden } of tiles()) {
    expect(disabled).toBe(true)
    expect(hidden).toBe(true)
    expect(className).toMatch(/\bbg-surface\b/)
    expect(className).not.toContain("bg-answer")
  }
  // In a game the shapes keep their names.
  render(inGerman(<Field {...field()} />))
  expect(tiles().map(p => p["aria-hidden"])).toEqual([undefined, undefined, undefined])
})

/** Letters are 10 px wide and a tile has 110 px for its text. */
const measureText = () => {
  type Node = { children?: unknown[]; textContent?: string; style: { whiteSpace?: string } }
  const text = (node: Node): string => node.textContent ?? (node.children ?? []).map(child => text(child as Node)).join("")
  const create = document.createElement.bind(document)
  Object.assign(document, {
    createElement: (tag: string) => Object.defineProperties(create(tag), {
      clientWidth: { get: () => 110 },
      scrollWidth: { get(this: Node) { return this.style.whiteSpace === "nowrap" ? Math.max(110, text(this).length * 10) : 110 } },
    }),
  })
}

it("tiles_stack_when_text_needs_two_lines", () => {
  measureText()
  const stacked = () => "data-stacked" in find(p => /auto-rows-fr/.test(p.className)) &&
    find(p => /auto-rows-fr/.test(p.className))["data-stacked"]
  const edge = () => find(p => "data-phone-board" in p).style["--phone-edge"]

  render(inGerman(<ChoiceTiles {...field()} />))
  expect(stacked()).toBeFalsy()
  expect(edge()).toBe("62%")

  const answers = ["Bern", "Eine lange Antwort", "Chur"]
  render(inGerman(<ChoiceTiles {...field({ question: { ...question, answers } })} />))
  expect(stacked()).toBe(true)
  expect(edge()).toBe("33%")

  render(inGerman(<ChoiceTiles {...field()} />))
  expect(stacked()).toBeFalsy()
  expect(edge()).toBe("62%")
})

it("choice_shows_the_verdict", () => {
  const marks = () => Object.fromEntries(tiles(/^solo-choice-tile-/).map(p => [p["data-testid"].at(-1), p["data-mark"]]))
  const show = (verdict: PhoneAnswerProps["verdict"]) =>
    render(inGerman(<ChoiceTiles {...field({ value: 0, locked: true, prefix: "solo-", verdict })} />))
  show({ correct: false, right: [1] })
  expect(marks()).toEqual({ 0: "wrong", 1: "right", 2: undefined })
  expect(tile("solo-choice-tile-1").className).toContain("bg-answer-2")
  expect(tile("solo-choice-tile-0").className).not.toContain("bg-answer")
  show({ correct: false, right: null })
  expect(marks()).toEqual({ 0: "wrong", 1: undefined, 2: undefined })
  show({ correct: true, right: null })
  expect(marks()).toEqual({ 0: "right", 1: undefined, 2: undefined })
})

it("multi_shows_count", () => {
  const several = { ...question, type: "multiple-select" } as PhoneQuestion
  expect(textOf(<MultiTiles {...field({ question: several, value: [2, 1] })} />)).toMatch(/Tippe alle richtigen an\..*2 gewählt.*Abgeben$/)

  render(inGerman(<MultiTiles {...field({ question: several, value: [] })} />))
  expect(tile("multi-select-submit").disabled).toBe(true)
  click(tile("answer-btn-1"))
  expect(onChange).toHaveBeenLastCalledWith([1])
  expect(onSubmit).not.toHaveBeenCalled()

  render(inGerman(<MultiTiles {...field({ question: several, value: [2, 1] })} />))
  expect(tiles().filter(p => p["aria-pressed"]).map(p => p["data-testid"])).toEqual(["answer-btn-2", "answer-btn-1"])
  click(tile("answer-btn-2"))
  expect(onChange).toHaveBeenLastCalledWith([1])
  expect(tile("multi-select-submit").disabled).toBe(false)
  click(tile("multi-select-submit"))
  expect(onSubmit.mock.calls).toEqual([[[2, 1]]])
})

it("multi_does_not_guess_which_choice_was_right", () => {
  const several = { ...question, type: "multiple-select" } as PhoneQuestion
  const marks = (verdict: PhoneAnswerProps["verdict"]) => {
    render(inGerman(<MultiTiles {...field({ question: several, value: [0, 1], locked: true, prefix: "solo-", verdict })} />))
    return tiles(/^solo-multiple-select-tile-/).map(p => p["data-mark"])
  }
  expect(marks({ correct: false, right: null })).toEqual([undefined, undefined, undefined])
  expect(marks({ correct: false, right: [1, 2] })).toEqual(["right", "wrong", "right"])
  expect(marks({ correct: true, right: null })).toEqual([undefined, "right", "right"])
  expect(findAll(p => p["data-testid"] === "solo-multiple-select-submit")).toEqual([])
})

it("multi_has_a_box_on_every_tile", () => {
  const several = { ...question, type: "multiple-select" } as PhoneQuestion
  const boxes = () => findAll(p => "data-box" in p).map(p => p["data-box"])
  render(inGerman(<MultiTiles {...field({ question: several, value: [0] })} />))
  // In the order shown: 2, 0, 1.
  expect(boxes()).toEqual(["empty", "checked", "empty"])
  // The verdict has marks of its own.
  render(inGerman(<MultiTiles {...field({ question: several, value: [0], locked: true, verdict: { correct: false, right: [1] } })} />))
  expect(boxes()).toEqual([])
  render(inGerman(<ChoiceTiles {...field()} />))
  expect(boxes()).toEqual([])
})

it("confidence_rows_are_coloured_and_the_others_step_back", () => {
  const sure: PhoneQuestion = { question: "Wie sicher bist du?", type: "confidence" }
  const colours = () => tiles(/^confidence-option-/).map(p => /\bbg-(answer-\d|surface)\b/.exec(p.className)?.[0])
  render(inGerman(<ConfidenceRows {...field({ question: sure })} />))
  expect(colours()).toEqual(["bg-answer-1", "bg-answer-2", "bg-answer-3"])
  render(inGerman(<ConfidenceRows {...field({ question: sure, value: 1, locked: true })} />))
  expect(colours()).toEqual(["bg-surface", "bg-answer-2", "bg-surface"])
})

it("confidence_sends_on_first_tap", () => {
  const sure: PhoneQuestion = { question: "Wie sicher bist du?", type: "confidence" }
  expect(textOf(<ConfidenceRows {...field({ question: sure })} />)).toBe("Tippe an, wie sicher du bist. Sicher Geht so Unsicher Wird nicht bewertet")
  render(inGerman(<ConfidenceRows {...field({ question: sure })} />))
  click(tile("confidence-option-low"))
  click(tile("confidence-option-high"))
  expect(onSubmit.mock.calls).toEqual([[2], [0]])
  render(inGerman(<ConfidenceRows {...field({ question: sure, value: 1, locked: true })} />))
  expect(tiles(/^confidence-option-/).map(p => [p["aria-pressed"], p.disabled])).toEqual([[false, true], [true, true], [false, true]])
})

it("confidence_in_solo_keeps_its_test_ids_and_drops_the_bar", () => {
  const sure: PhoneQuestion = { question: "Wie sicher bist du?", type: "confidence" }
  const solo = field({ question: sure, value: 1, locked: true, prefix: "solo-" })
  render(inGerman(<ConfidenceRows {...solo} />))
  expect(tiles(/confidence-option-/).map(p => p["data-testid"])).toEqual(["confidence-option-high", "confidence-option-medium", "confidence-option-low"])
  expect(textOf(<ConfidenceRows {...solo} />)).toContain("Wird nicht bewertet")
  expect(textOf(<ConfidenceRows {...solo} verdict={{ correct: true, right: null }} />)).toBe("Sicher Geht so Unsicher")
})
