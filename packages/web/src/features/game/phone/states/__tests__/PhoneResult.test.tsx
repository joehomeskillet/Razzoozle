import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { cleanup, find, findAll, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import { act, StrictMode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../../locales/de/game.json"
import quizz from "../../../../../locales/de/quizz.json"
import { usePlayerStore } from "../../../stores/player"
import type { DraftValue, PhoneQuestion } from "../../answers/types"
import { usePhoneGame } from "../../phoneGame"
import { PhoneResult } from "../PhoneResult"

const { persist, play, vibrate } = vi.hoisted(() => ({ persist: vi.fn(), play: vi.fn(), vibrate: vi.fn() }))
vi.mock("../../../utils/achievementsStore", () => ({ persistAchievements: persist }))
vi.mock("../../../utils/useSfx", () => ({ useSfx: () => play }))
vi.mock("../../../utils/haptics", () => ({
  hapticSuccess: vibrate, hapticError: vibrate, hapticWin: vibrate, hapticAchievement: vibrate,
}))

type Result = CommonStatusDataMap["SHOW_RESULT"]
const questionNumber = 4
const result = (changes: Partial<Result> = {}): Result => ({
  correct: false, message: "game:wrong", points: 0, myPoints: 2140,
  rank: 6, playerCount: 24, aheadOfMe: null, ...changes,
})
const missed = result({ message: "game:reveal.noAnswer", correctAnswer: "Bern" })
const i18n = createInstance()
void i18n.init({
  lng: "de", initAsync: false, interpolation: { escapeValue: false }, resources: { de: { game: de, quizz } },
})
const board = (data: Result) => (
  <I18nextProvider i18n={i18n}><PhoneResult data={data} questionNumber={questionNumber} /></I18nextProvider>
)
type Node = DomElement & { textContent?: string; nodeValue?: string; children: Node[] }
const text = (node: Node): string => node.getAttribute?.("class")?.split(" ").includes("invisible")
  ? "" : node.children.length ? node.children.map(text).filter(Boolean).join(" ") : node.nodeValue ?? node.textContent ?? ""
const elements = (node: Node): Node[] => [node, ...node.children.flatMap(elements)]
const show = (data: Result) => {
  let container: Node | null = null
  render(<div ref={element => { container = element as unknown as Node }}>{board(data)}</div>)
  const nodes = elements(container!)
  const fields = findAll(p => p.className === "phone-board-above" || p.className === "phone-board-below")
  return {
    text: text(container!).trim(),
    tonalFields: fields.map(p => p.style["--field-bg"]),
    classes: findAll(p => typeof p.className === "string").map(p => p.className).join(" "),
    listItems: nodes.filter(node => node.tagName === "LI").map(text),
    labels: nodes.filter(node => node.tagName === "DT").map(text),
    strong: nodes.filter(node => node.tagName === "STRONG").map(node => node.children.length ? node.children.map(text).join("") : text(node)),
  }
}
const own = (data: Partial<PhoneQuestion>, value: DraftValue, question = questionNumber) =>
  perform(() => usePhoneGame.setState({ own: { question, data: { question: "Frage", ...data }, value } }))

beforeEach(() => {
  usePhoneGame.getState().reset()
  setupDom()
  vi.stubGlobal("matchMedia", () => ({ matches: true }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  Object.assign(document, { fonts: { ready: Promise.resolve() }, visibilityState: "visible" })
})
afterEach(() => {
  cleanup()
  usePhoneGame.getState().reset()
  usePlayerStore.getState().reset()
})

it("boards_per_verdict", () => {
  const right = show(result({ correct: true, points: 977 }))
  expect(right.tonalFields).toEqual(["var(--board-right)", "var(--board-right)"])
  expect(right.text).toContain("Richtig")
  expect(right.text).toContain("+977")
  expect(right.text).toContain("Richtig, plus 977 Punkte.")
  const partial = show(result({ partial: true, points: 420 }))
  expect(partial.tonalFields).toEqual(["var(--scene-bg)", "var(--board-right)"])
  expect(partial.text).toContain("Teilweise richtig")

  own({ type: "choice", answers: ["Aarau", "Bern"] }, 0)
  const wrong = show(result({ correctAnswer: "Bern" }))
  expect(wrong.tonalFields).toEqual(["var(--scene-bg)", "var(--surface)"])
  expect(wrong.text).toContain("Leider falsch")
  expect(wrong.text).toContain("Die Lösung ist")
  expect(wrong.classes).toContain("bg-answer-2")
  expect(wrong.classes).toContain("lucide-check")
  expect(wrong.text).toContain("Leider falsch, die Lösung ist Bern.")
  own({ type: "multiple-select", answers: ["Aare", "Reuss", "Tessin"] }, [0, 1])
  expect(show(result({ correctIndices: [1, 2], correctAnswer: "Reuss, Tessin" })).text).toContain("Die Lösungen sind")

  perform(() => usePhoneGame.setState({ late: questionNumber, ranOut: questionNumber }))
  expect(show(missed).text).toContain("Deine Antwort kam zu spät.")
  perform(() => usePhoneGame.setState({ late: null, own: null }))
  expect(show(missed).text).toContain("Die Zeit war um.")
  perform(() => usePhoneGame.setState({ ranOut: null }))
  const noLead = show(missed).text
  expect(noLead).toContain("Keine Antwort")
  expect(noLead).toContain("Die Lösung ist")
  expect(noLead).not.toContain("Die Zeit war um.")
})

it("shows that a practice question does not count", () => {
  const practice = result({ correct: true, points: 0, practice: true })
  expect(show(practice).text).toContain(de.scoring.practice)
  expect(show({ ...practice, practice: undefined }).text).not.toContain(de.scoring.practice)
})

it("result_after_reload", () => {
  const data = { ...missed, correctIndices: [1], playerCount: undefined }
  perform(() => usePhoneGame.setState({ ranOut: questionNumber - 1 }))
  const withoutOwn = show(data)
  expect(withoutOwn.text).toContain("Bern")
  expect(withoutOwn.text).not.toMatch(/Die Zeit war um|Du hattest|Platz 6/)
  expect(withoutOwn.classes).not.toContain("bg-answer-")
  own({ type: "type-answer", answers: ["Aarau", "Bern"] }, "Zürichsee", questionNumber - 1)
  expect(show(data)).toEqual(withoutOwn)
  own({ type: "choice", answers: ["Aarau", "Bern"] }, 0)
  expect(show(data).classes).toContain("bg-answer-2")

  own({ type: "choice", answers: ["Bern", "Bern"] }, 1)
  expect(show(result({ correctAnswer: "Bern" })).classes).not.toContain("bg-answer-")
  expect(show(result({ correctAnswer: "Bern", correctIndices: [9] })).classes).not.toContain("bg-answer-")
})

it("boards_per_verdict_preserves_custom_trophy_name", async () => {
  const fetchCatalog = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
    achievements: [{ id: "streak_3", name: "Eigene Trophäe" }],
  }))
  try {
    render(board(result({ correct: true, points: 977, achievements: ["streak_3"] })))
    await act(async () => {})
    expect(findAll(p => p.className === "phone-text wrap-anywhere").map(p => p.children))
      .toContain("Eigene Trophäe · Neue Trophäe")
    expect(fetchCatalog).toHaveBeenCalledWith("/api/achievements", expect.any(Object))
  } finally {
    fetchCatalog.mockRestore()
  }
})

it("only_own_mistakes", () => {
  const pairs: [string, string][] = [
    ["Genf", "Genf"], ["Waadt", "Lausanne"], ["Jura", "Delsberg"], ["Thurgau", "Frauenfeld"],
  ]
  const matchItems = pairs.map(([label, right]) => ({ label, options: [right, "Bern"] }))
  own({ type: "matching", matchItems }, [0, 0, 1, 1])
  const corrected = show(result({ partial: true, correctMatchPairs: pairs }))
  expect(corrected.text).toContain("2 von 4 Paaren stimmen. Die anderen gehören so:")
  expect(corrected.labels).toEqual(["Jura", "Thurgau"])
  expect(corrected.text).toContain("Delsberg")
  expect(corrected.text).toContain("Frauenfeld")
  own({ type: "matching", matchItems }, [1, 1, 1, 1])
  const allWrong = show(result({ correctMatchPairs: pairs }))
  expect(allWrong.text).toContain("So gehören die Paare:")
  expect(allWrong.text).not.toContain("0 von 4 Paaren")
  matchItems[2].options.push("Delsberg")
  own({ type: "matching", matchItems }, [0, 0, 2, 1])
  const uncertain = show(result({ partial: true, correctMatchPairs: pairs }))
  expect(uncertain.text).toContain("So gehören die Paare:")
  expect(uncertain.text).not.toContain("von 4 Paaren")
  expect(uncertain.labels).toEqual(pairs.map(([label]) => label))

  own({ type: "fill-blank", slotOptions: [["der", "die"], ["See", "Fluss"]] }, [0, 1])
  expect(show(result({ correctOptions: ["der", "See"] })).text).toContain("1 von 2 Lücken")
  own({ type: "wortarten", tokens: ["Blau", "und", "See"], disabledTokens: [1], posSet: ["Nomen", "Adjektiv"] }, [1, null, 1])
  const words = show(result({ correctTokenPos: [{ token: "Blau", pos: "Adjektiv" }, { token: "See", pos: "Nomen" }] }))
  expect(words.text).toContain("1 von 2 Wörtern")
  expect(words.labels).toEqual(["See"])

  const order = show(result({ correctOrder: ["q7", "q2"], items: [{ id: "q2", label: "Bern" }, { id: "q7", label: "Genf" }] }))
  expect(order.listItems).toEqual(["Genf", "Bern"])
  expect(show(result({ correctChunks: ["Ich", "lerne"] })).listItems).toEqual(["Ich", "lerne"])
  own({ type: "slider", unit: "m" }, 4600)
  const slider = show(result({ correct: true, points: 907, correctAnswer: "4634 m" }))
  expect(slider.text).toContain("4634 m ist genau richtig.")
  expect(slider.text).toContain("Du hattest 4600 m.")
  own({ type: "type-answer" }, "Zürichsee")
  expect(show(result({ correctAnswer: "Vierwaldstättersee" })).text).toContain("Du hattest «Zürichsee».")
})

it("describes the drop-pin solution as a marked area", () => {
  const dropPin = {
    imageUrl: "/karte.png", hotspots: [{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }], playerPin: { x: 0.7, y: 0.7 },
  }
  own({ type: "drop-pin" }, dropPin.playerPin)
  const pin = show(result({ dropPin }))
  expect(pin.text).toContain("Die Lösung liegt im markierten Bereich")
  expect(pin.text).toContain("Der Pin ist deine Antwort.")
  perform(() => usePhoneGame.setState({ own: null }))
  expect(show(result({ dropPin })).text).toContain("Der Pin ist deine Antwort.")
  expect(show(result({ dropPin: { ...dropPin, hotspots: [] } })).text).toContain("Der Pin ist deine Antwort.")
  expect(show({ ...missed, dropPin }).text).not.toContain("Der Pin ist deine Antwort.")
  expect(show(result({ dropPin: { ...dropPin, playerPin: undefined } })).text)
    .not.toContain("Der Pin ist deine Antwort.")
})

it("replaces the drop-pin solution hints when the map fails", async () => {
  const playerPin = { x: 0.7, y: 0.7 }
  const dropPin = { imageUrl: "/missing-map.png", hotspots: [{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }], playerPin }
  own({ type: "drop-pin" }, playerPin)
  const data = result({ dropPin })
  expect(show(data).text).toContain(de.phone.result.pinArea)
  perform(() => find(p => p.src === dropPin.imageUrl).onError?.())
  const failed = show(data).text
  expect(failed).toContain(de.dropPin.imageFailed)
  expect(failed).not.toContain(de.phone.result.pinArea)
  expect(failed).not.toContain(de.phone.result.spokenPin)
  expect(failed).not.toContain(de.phone.result.yourPin)
  expect(show(result({ dropPin: { ...dropPin, imageUrl: "/map.png" } })).text).toContain(de.phone.result.pinArea)
  await act(async () => {})
})

it.each([
  ["mathematik", true, "3,1416", "3.14", "3,14", "3,1416"],
  ["slider", false, 4.5, "3.14 m", "3,14 m", "4,5 m"],
] as const)("shows the solution band for %s with verdict %s", (type, correct, value, correctAnswer, solution, submitted) => {
  own({ type }, value)
  const shown = show(result({ correct, correctAnswer }))
  expect(shown.text).toContain("Die Lösung ist")
  expect(shown.text).toContain(solution)
  expect(shown.text).toContain(`Du hattest ${submitted}.`)
  expect(shown.text).not.toContain("ist genau richtig")
})

it("hides the individual rank while the flower battle victory is unresolved", () => {
  const status = {
    gameId: "garden", teamId: "yellow", questionIndex: 3, revision: "1", growthStage: 8,
    maxGrowthStage: 10, sunPoints: 0, isWinner: false, winnerTeamIds: [], activeEffects: [],
  }
  usePlayerStore.setState({ flowerBattlePlayerStatus: { ...status, victoryResolved: false } })
  expect(show(result({ correct: true })).text).not.toContain("Platz 6")
  usePlayerStore.setState({ flowerBattlePlayerStatus: { ...status, victoryResolved: true } })
  expect(show(result({ correct: true })).text).toContain("Platz 6")
})

it("unscored_boards", () => {
  own({ type: "poll", answers: ["Wandern", "Baden"] }, 0)
  const group = result({ poll: true, message: "game:pollThanks", responses: [11, 7] })
  const votes = show(group)
  expect(votes.text).toContain("So hat die Gruppe gewählt")
  expect(votes.listItems.map(item => item.trim())).toEqual(["Wandern deine Wahl 11", "Baden 7"])
  expect(show({ ...group, responses: undefined }).text).toContain("Schau nach vorn.")
  own({ type: "confidence" }, 2)
  const confidence = show({ ...group, message: "game:confidence.thanks", responses: [5, 10, 7] })
  expect(confidence.listItems[2]).toContain("Unsicher deine Wahl 7")

  own({ type: "word-cloud" }, "Ferien")
  const cloud = { ...group, message: "game:wordCloud.thanks" }
  const words = show({ ...cloud, textResponses: { ferien: 4, Glace: 3, Badi: 2 } })
  expect(words.text).toContain("3 andere schrieben auch")
  expect(words.strong).toEqual(["Ferien."])
  expect(words.text).toContain("Am häufigsten: ferien 4, Glace 3, Badi 2.")
  expect(show({ ...cloud, textResponses: { Ferien: 1 } }).text).toContain("Nur du schriebst")

  own({ type: "brainstorm" }, "Barfuss wandern")
  const ideas = { ...group, message: "game:brainstorm.thanks", textResponses: { Wandern: 16, "Barfuss wandern": 1 } }
  const brainstorm = show(ideas)
  expect(brainstorm.text).toContain("Deine Idee ist eine von")
  expect(brainstorm.strong).toEqual(["17"])
  expect(show({ ...ideas, textResponses: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [String(i), 1])) }).strong)
    .not.toContain("50")
})

it("effects_run_once", async () => {
  const updatePoints = vi.fn()
  usePlayerStore.setState({ gameId: "round-effects", updatePoints })
  usePhoneGame.setState({ previousRank: 8 })
  const data = result({ correct: true, points: 977, achievements: ["streak_3"] })
  const mount = (shown: Result) => render(<StrictMode>{board(shown)}</StrictMode>)
  try {
    mount(data)
    await act(async () => {})
    expect(persist).toHaveBeenCalledExactlyOnceWith(["streak_3"], "round-effects:4")
    expect(updatePoints).toHaveBeenCalledExactlyOnceWith(2140)
    expect(play).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(usePhoneGame.getState()).toMatchObject({ previousRank: 8, seenTrophies: [] })
    render(null)
    expect(usePhoneGame.getState()).toMatchObject({ previousRank: 6, seenTrophies: ["streak_3"] })
    mount({ ...data, achievements: [...data.achievements!] })
    await act(async () => {})
    expect(persist).toHaveBeenCalledTimes(1)
    expect(updatePoints).toHaveBeenCalledTimes(1)
    expect(play).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(1)
  } finally {
    render(null)
    usePlayerStore.setState({ updatePoints: usePlayerStore.getInitialState().updatePoints })
  }
})
