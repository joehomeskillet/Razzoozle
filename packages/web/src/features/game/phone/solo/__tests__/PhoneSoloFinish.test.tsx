import type { SoloScoreEntry } from "@razzoozle/common/types/game"
import { cleanup, click, findAll, perform } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ComponentProps } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useSoloStore, type SoloQuestionResult } from "../../../stores/solo"
import { PhoneSoloFinish } from "../PhoneSoloFinish"
import { allById, byId, labelled, setupSolo, show, text } from "./soloHarness"

vi.mock("../../FitText", () => ({ FitText: ({ text }: { text: string }) => <span>{text}</span> }))

const pushState = vi.fn()
const back = vi.fn()
beforeEach(() => {
  setupSolo()
  Object.assign(window, { history: { pushState: pushState.mockClear(), back: back.mockClear() } })
})
afterEach(() => {
  cleanup()
  useSoloStore.getState().reset()
  vi.useRealTimers()
})

const run = (correct: number, total = 10): SoloQuestionResult[] => [
  ...Array.from({ length: total }, (_, questionIndex) => ({ questionIndex, correct: questionIndex < correct, points: 0, achievements: [] })),
  // A poll counts neither as right nor as wrong.
  { questionIndex: total, correct: false, points: 0, achievements: [], poll: true },
  // Nor does a question without points, although it has a right answer.
  { questionIndex: total + 1, correct: true, points: 0, achievements: [], practice: true },
]
const entry = (playerName: string, score: number, isOwnResult?: boolean): SoloScoreEntry =>
  ({ playerName, score, answeredAt: "2026-12-30T10:00:00Z", ...(isOwnResult !== undefined && { isOwnResult }) })
const leaderboard = [entry("Nuria", 9000, false), entry("Jonas", 7000, false), entry("Levin", 5240, true), entry("Levin", 5240, false)]

/** The browser arrives at another entry of its history. */
const pop = (state: unknown) => perform(() => {
  for (const [name, run] of vi.mocked(window.addEventListener).mock.calls) {
    if (name === "popstate") (run as (event: Event) => void)(Object.assign(new Event(name), { state }))
  }
})

const mount = (props: Partial<ComponentProps<typeof PhoneSoloFinish>> = {}) =>
  show(<PhoneSoloFinish playerName="Levin" points={5240} answers={run(8)} leaderboard={leaderboard} onReplay={() => {}} {...props} />)

it("solo_finish", () => {
  const onReplay = vi.fn()
  const onStudy = vi.fn()
  mount({ onReplay, onStudy })
  expect(text()).toContain("Levin, du hast")
  expect(text()).toContain("5’240")
  expect(text()).toContain("Punkte")
  expect(text()).toContain("8 von 10 richtig, Platz 3 der Rangliste")
  click(byId("solo-finished-restart"))
  expect(onReplay).toHaveBeenCalledOnce()
  expect(labelled("Trophäen")[0].href).toBe("/trophies")
  click(labelled("Lernen")[0])
  expect(onStudy).toHaveBeenCalledOnce()
  mount()
  expect(labelled("Lernen")).toEqual([])
})

it("solo_finish: under a quarter right shows no place", () => {
  mount({ answers: run(2), points: 900 })
  expect(text()).toContain("Levin, schön, warst du")
  expect(text()).toContain("dabei.")
  expect(text()).not.toMatch(/Platz|900/)
  mount({ answers: run(3, 12) })
  expect(text()).toContain("3 von 12 richtig, Platz 3")
})

it("solo_finish: the place comes with the leaderboard", () => {
  mount({ leaderboard: [] })
  expect(text()).toContain("8 von 10 richtig")
  expect(text()).not.toContain("Platz")
  expect(labelled("Rangliste")).toEqual([])
  // An older server marks no row.
  mount({ leaderboard: [entry("Nuria", 9000), entry("Levin", 5240)] })
  expect(text()).toContain("Platz 2 der Rangliste")
})

it("solo_finish: the leaderboard is a board of its own", () => {
  mount()
  click(labelled("Rangliste")[0])
  expect(pushState).toHaveBeenCalledOnce()
  const rows = findAll(p => p["aria-current"] === true)
  expect(rows).toHaveLength(1)
  expect(text()).toContain("Nuria")
  expect(text()).toContain("9’000")
  click(labelled("Zurück")[0])
  expect(back).toHaveBeenCalledOnce()
  pop(null)
  expect(text()).toContain("Levin, du hast")
})

it("solo_finish: the browser goes back and forward between the end and the leaderboard", () => {
  mount()
  click(labelled("Rangliste")[0])
  const [entryState] = pushState.mock.lastCall!
  for (let round = 0; round < 2; round += 1) {
    pop({ key: "end" })
    expect(allById("solo-finished-leaderboard")).toEqual([])
    expect(text()).toContain("Levin, du hast")
    pop(entryState)
    expect(byId("solo-finished-leaderboard")).toBeDefined()
    expect(text()).toContain("Nuria")
  }
})

it("solo_finish: the leaderboard is open when the page starts on its entry", () => {
  useSoloStore.setState({ submissionId: "run-1" })
  mount()
  click(labelled("Rangliste")[0])
  const [state] = pushState.mock.lastCall!
  // A reload, or a way back or forward from another page.
  show(null)
  Object.assign(window.history, { state })
  mount()
  expect(byId("solo-finished-leaderboard")).toBeDefined()
  click(labelled("Zurück")[0])
  expect(back).toHaveBeenCalledOnce()
  pop(null)
  expect(allById("solo-finished-leaderboard")).toEqual([])
  expect(text()).toContain("Levin, du hast")

  // A score that is sent again brings its leaderboard later.
  show(null)
  mount({ leaderboard: [] })
  expect(text()).toContain("Levin, du hast")
  mount()
  expect(byId("solo-finished-leaderboard")).toBeDefined()
  expect(pushState).toHaveBeenCalledOnce()
})

it("solo_finish: the entry of an earlier run does not open the leaderboard of this one", () => {
  const earlier = { soloRanking: "run-1" }
  useSoloStore.setState({ submissionId: "run-2" })
  Object.assign(window.history, { state: earlier })
  mount()
  expect(text()).toContain("Levin, du hast")
  click(labelled("Rangliste")[0])
  expect(byId("solo-finished-leaderboard")).toBeDefined()
  // It has an entry of its own, so «Zurück» leads to the end of the run.
  expect(pushState).toHaveBeenCalledOnce()
  pop(earlier)
  expect(text()).toContain("Levin, du hast")
})

it("solo_finish: a score that did not arrive can be sent again", () => {
  const onRetry = vi.fn()
  mount({ leaderboard: [], problem: "errors:game.submitNetworkMessage", onRetry })
  expect(byId("solo-score-submit-error").role).toBe("alert")
  expect(text()).toContain("Deine Abgabe ist nicht angekommen.")
  expect(labelled("Nochmals senden")).toEqual([byId("solo-score-submit-retry")])
  click(byId("solo-score-submit-retry"))
  expect(onRetry).toHaveBeenCalledOnce()
  expect(byId("solo-finished-restart")).toBeDefined()
  mount({ problem: "errors:game.submitDeadlinePassed" })
  expect(text()).toContain("Die Abgabefrist ist abgelaufen.")
  expect(allById("solo-score-submit-retry")).toEqual([])
})

it("solo_finish: waits while the score is on its way", () => {
  mount({ sending: true, onStudy: () => {} })
  expect(byId("solo-finished-restart").disabled).toBe(true)
  expect(labelled("Lernen")[0].disabled).toBe(true)
})
