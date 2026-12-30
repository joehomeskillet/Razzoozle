import { button, cleanup, click, find, findAll, perform } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it, vi } from "vitest"
import { BlankSteps } from "../BlankSteps"
import { MatchSteps } from "../MatchSteps"
import type { PhoneQuestion } from "../types"
import { WordClassSteps } from "../WordClassSteps"
import { byId, focusedText, mount, tap, text, textOn } from "./stepHarness"

const TOWNS = ["Altdorf", "Delsberg", "Frauenfeld", "Glarus"]
const pairs: PhoneQuestion = {
  type: "matching", question: "Welcher Hauptort gehört zum Kanton?", slotSeed: "game",
  matchItems: ["Uri", "Jura", "Thurgau", "Glarus"].map(label => ({ label, options: TOWNS })),
}
const gaps: PhoneQuestion = {
  type: "fill-blank", question: "Fülle die Lücken", slotSeed: "game",
  segments: ["Die Aare fliesst durch ", " und mündet bei ", " in den Rhein."],
  slotOptions: [["Bern", "Zug"], ["Olten", "Koblenz"]],
}
const words: PhoneQuestion = {
  type: "wortarten", question: "Bestimme die Wortarten", sentence: "Der kleine Hund bellt laut.",
  tokens: ["Der", "kleine", "Hund", "bellt", "laut."], posSet: ["Nomen", "Verb", "Adjektiv", "Artikel"], disabledTokens: [1, 4],
}
const open = [null, null, null, null]
const review = "Stimmt alles?"
const submits = () => findAll(props => props["data-testid"] === "slot-submit")
const tiles = (id = "slot-option-") =>
  findAll(props => String(props["data-testid"]).startsWith(id)).map(props => String(props["data-testid"]))
const tile = (label: string) => byId(tiles().find(id => textOn(id) === label)!)

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it("choosing_moves_on_and_ends_at_review", () => {
  const { sent, draft } = mount(MatchSteps, pairs, open)
  expect(text()).toContain("Welcher Hauptort gehört zum Kanton?")
  expect(text()).toContain("Paar 1 von 4")
  expect(text()).not.toContain("Zurück")

  tap(tile("Altdorf"))
  expect(focusedText()).toBe("Jura")
  expect(text()).toContain("Paar 2 von 4")
  tap(tile("Delsberg"))
  tap(tile("Frauenfeld"))
  expect(text()).toContain("Paar 4 von 4")
  expect(text()).not.toContain(review)
  expect(submits()).toHaveLength(0)

  tap(tile("Glarus"))
  expect(focusedText()).toBe(review)
  expect(text()).not.toContain("Welcher Hauptort")
  expect(text()).toContain("Zum Ändern eine Zeile antippen.")
  expect(text()).toContain("UriAltdorfJuraDelsbergThurgauFrauenfeldGlarusGlarus4 von 4Abgeben")
  expect(sent).not.toHaveBeenCalled()

  tap("slot-row-1")
  expect(focusedText()).toBe("Jura")
  expect(tile("Delsberg")["aria-pressed"]).toBe(true)
  expect(tile("Frauenfeld")["aria-pressed"]).toBe(false)
  tap(tile("Frauenfeld"))
  expect(focusedText()).toBe(review)
  expect(draft.value).toEqual([0, 2, 2, 3])

  tap("slot-submit")
  expect(sent).toHaveBeenCalledExactlyOnceWith({ answerKey: -1, answerText: "[0,2,2,3]" })
})

it("back_keeps_the_values", () => {
  const { draft } = mount(MatchSteps, pairs, open)
  tap(tile("Glarus"))
  tap(tile("Delsberg"))
  tap(button("Zurück"))
  tap(button("Zurück"))
  expect(focusedText()).toBe("Uri")
  expect(draft.value).toEqual([3, 1, null, null])
  // A new choice goes on with the first open pair.
  tap(tile("Altdorf"))
  expect(text()).toContain("Paar 3 von 4")
  tap(tile("Frauenfeld"))
  tap(tile("Glarus"))
  // From the review, back leads to the review.
  tap("slot-row-2")
  tap(button("Zurück"))
  expect(focusedText()).toBe(review)
  expect(draft.value).toEqual([0, 1, 2, 3])
})

it("progress_names_the_kind_of_step", () => {
  mount(BlankSteps, gaps, [1, null])
  expect(text()).toContain("Lücke 2 von 2")
  cleanup()
  mount(WordClassSteps, { ...words, disabledTokens: [] }, [3, 2, null, null, null])
  expect(text()).toContain("Wort 3 von 5")
})

it("second_tap_does_not_answer_the_next_step", () => {
  const { draft } = mount(MatchSteps, pairs, open)
  vi.advanceTimersByTime(1000)
  click(tile("Altdorf"))
  vi.advanceTimersByTime(120)
  click(tile("Delsberg"))
  expect(draft.value).toEqual([0, null, null, null])
  expect(text()).toContain("Paar 2 von 4")
  vi.advanceTimersByTime(230)
  click(tile("Delsberg"))
  expect(draft.value).toEqual([0, 1, null, null])
})

it("second_tap_does_not_open_a_row_of_the_review", () => {
  mount(MatchSteps, pairs, [0, 1, 2, null])
  tap(tile("Glarus"))
  vi.advanceTimersByTime(120)
  click(byId("slot-row-3"))
  expect(text()).toContain(review)
})

it("shuffled_display_keeps_authored_index", () => {
  const order = ["A", "B", "C", "D"]
  const question: PhoneQuestion = { ...pairs, matchItems: [{ label: "Uri", options: order }, { label: "Jura", options: ["Bern", "Chur", "Genf", "Bern"] }] }
  const { draft } = mount(MatchSteps, question, [null, null])
  const shown = tiles("slot-option-0-")
  expect(shown).toEqual(order.map((_, index) => `slot-option-0-${index}`))
  expect(shown.map(textOn)).not.toEqual(order)
  tap(tile("C"))
  expect(draft.value).toEqual([2, null])
  expect(text().match(/Bern/g)).toHaveLength(2)
  tap(tile("Chur"))
  expect(draft.value).toEqual([2, 1])
  expect(text()).toContain("UriCJuraChur")
})

it("disabled_tokens_are_skipped", () => {
  const { sent, draft } = mount(WordClassSteps, words, Array(5).fill(null))
  // The word classes keep one order for all words.
  expect(tiles("wortarten-pos-0-")).toEqual(words.posSet!.map(pos => `wortarten-pos-0-${pos}`))
  expect(tiles("wortarten-pos-0-").map(textOn)).toEqual(words.posSet)
  expect(text()).toContain("Wort 1 von 3")
  tap("wortarten-pos-0-Artikel")
  expect(focusedText()).toBe("Der kleine Hund bellt laut.Hund")
  tap("wortarten-pos-2-Nomen")
  tap("wortarten-pos-3-Verb")
  expect(draft.value).toEqual([3, null, 0, 1, null])
  expect(text()).toContain("DerArtikelHundNomenbelltVerb3 von 3")
  tap("wortarten-submit")
  expect(sent).toHaveBeenCalledExactlyOnceWith({ answerKey: -1, answerText: '["Artikel","","Nomen","Verb",""]' })
})

it("blanks_show_the_whole_sentence", () => {
  mount(BlankSteps, gaps, [null, null])
  const gap = (n: number) => find(props => props["data-gap"] === n)
  expect(gap(0)["data-state"]).toBe("active")
  expect(gap(1)["data-state"]).toBe("open")
  expect(tiles()).toEqual(["slot-option-0-0", "slot-option-0-1"])
  tap(tile("Bern"))
  expect(gap(0)["data-state"]).toBe("filled")
  expect(gap(1)["data-state"]).toBe("active")
  expect(focusedText()).toBe("Die Aare fliesst durch Bern und mündet bei Lücke 2? in den Rhein.")
  tap(tile("Koblenz"))
  expect(text()).toContain("Die Aare fliesst durch Bern und mündet bei Koblenz in den Rhein.")
  expect(text()).toContain("Lücke 1BernLücke 2Koblenz")
})

it("next_question_starts_at_its_first_step", () => {
  const { replace } = mount(MatchSteps, pairs, [0, 1, 2, null])
  tap(button("Zurück"))
  expect(text()).toContain("Paar 3 von 4")
  perform(() => replace({ ...pairs, question: "Und jetzt?" }, open))
  expect(text()).toContain("Paar 1 von 4")
})

it("locked_steps_take_no_answer", () => {
  mount(MatchSteps, pairs, open, { locked: true })
  expect(byId("slot-option-0-0").disabled).toBe(true)
  cleanup()
  mount(MatchSteps, pairs, [0, 1, 2, 3], { locked: true, prefix: "solo-" })
  expect(byId("solo-slot-submit").disabled).toBe(true)
  expect(byId("solo-slot-row-0").disabled).toBe(true)
})
