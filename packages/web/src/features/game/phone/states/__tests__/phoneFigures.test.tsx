// Which figure each phone board asks for. The views, stores and texts are the real ones, only the
// figure is a stand-in: where it stands needs a browser (phoneBounds.figures.spec.ts).
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import TrophyGallery from "@razzoozle/web/features/game/components/TrophyGallery"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useSoloStore, type SoloQuestionResult } from "@razzoozle/web/features/game/stores/solo"
import { button, cleanup, click, findAll, perform } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { loadAnswerField } from "../../answers/PhoneAnswers"
import type { NoticeId } from "../../notices"
import { usePhoneGame } from "../../phoneGame"
import { PhoneNotice } from "../../PhoneNotice"
import { cities, open, settle, setupSolo, show, text } from "../../solo/__tests__/soloHarness"
import { PhoneSoloFinish } from "../../solo/PhoneSoloFinish"
import { PhoneSoloQuestion } from "../../solo/PhoneSoloQuestion"
import { PhoneFinish } from "../PhoneFinish"
import { PhoneResult } from "../PhoneResult"

vi.mock("../../PhoneFigure", () => ({
  PhoneFigure: ({ name, end }: { name: string; end?: string }) => <i data-figure={name} data-end={end} />,
}))

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useRouterState: () => "phone",
}))

type Result = CommonStatusDataMap["SHOW_RESULT"]
type Finished = CommonStatusDataMap["FINISHED"]
let games = 0

beforeEach(() => {
  setupSolo()
  vi.stubGlobal("getComputedStyle", () => ({ width: "100", fontSize: "16", paddingLeft: "0", paddingRight: "0", getPropertyValue: () => "" }))
  vi.stubGlobal("matchMedia", () => ({ matches: true }))
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
  Object.assign(document, { visibilityState: "hidden" })
  Object.assign(window, { history: { pushState: vi.fn(), back: vi.fn() } })
  usePlayerStore.setState({ gameId: `game-${games += 1}`, player: { username: "Lena", points: 1200 }, experienceTransition: null, pyramidTeamSteps: null })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  usePhoneGame.setState(usePhoneGame.getInitialState(), true)
  usePlayerStore.setState(usePlayerStore.getInitialState(), true)
  useSoloStore.setState(useSoloStore.getInitialState(), true)
})

const figures = () => findAll(p => p["data-figure"]).map(p => p["data-figure"])

describe("result", () => {
  const result = (data: Partial<Result>) => show(<PhoneResult questionNumber={4} data={{
    correct: false, message: "game:wrong", points: 0, myPoints: 2140, rank: 6, playerCount: 24, aheadOfMe: null, ...data,
  }} />)

  it.each<[string, Partial<Result>, string[]]>([
    ["right", { correct: true, message: "game:right", points: 977 }, ["right"]],
    ["partly right", { partial: true, points: 420 }, ["partial"]],
    ["wrong", { correctAnswer: "Bern" }, ["wrong"]],
    ["no answer", { message: "game:reveal.noAnswer", correctAnswer: "Bern" }, ["wrong"]],
    ["without a verdict", { poll: true, message: "game:pollThanks" }, []],
  ])("%s", (_, data, expected) => {
    result(data)
    expect(figures()).toEqual(expected)
  })

  it("gives way to the tile of a new trophy", () => {
    result({ correct: true, message: "game:right", points: 977, achievements: ["streak_3"] })
    expect(text()).toContain("Neue Trophäe")
    expect(figures()).toEqual([])
  })

  it("the verdict is still read out first", () => {
    result({ correctAnswer: "Bern" })
    expect(text().trim()).toMatch(/^Leider falsch, die Lösung ist Bern\./)
  })
})

describe("playing alone", () => {
  it.each<[string, Partial<SoloQuestionResult>, string[]]>([
    ["right", { answerId: 1, correct: true, points: 850 }, ["right"]],
    ["wrong", { answerId: 0, correctAnswer: "Bern" }, ["wrong"]],
    ["no answer", { missed: true, correctAnswer: "Bern" }, ["wrong"]],
    ["without a verdict", { answerId: 0, poll: true }, []],
  ])("%s looks like the live result", async (_, answer, expected) => {
    const stored = { questionIndex: 0, correct: false, points: 0, achievements: [], ...answer }
    await loadAnswerField(cities.type)
    open(cities, { phase: "result", answers: [stored], lastResult: stored })
    await settle(() => show(<PhoneSoloQuestion quizzId="quiz" question={cities} footer={null} />))
    expect(figures()).toEqual(expected)
  })

  it("ends like a game, once for each run", () => {
    perform(() => useSoloStore.setState({ submissionId: "run-1" }))
    show(<PhoneSoloFinish playerName="Lena" points={900} answers={[{ questionIndex: 0, correct: true, points: 900, achievements: [] }]} leaderboard={[]} />)
    expect(findAll(p => p["data-figure"]).map(p => [p["data-figure"], p["data-end"]])).toEqual([["finish", "run-1"]])
  })
})

describe("end of a game", () => {
  const recap = (correct: number, achievements: string[] = []): Finished["recap"] => ({
    myRecap: { rank: 2, correct, wrong: 12 - correct, accuracyPct: 0, fastestMs: null, peakStreak: 1, achievements },
  })
  const finish = (data: Partial<Finished> = {}) => show(<PhoneFinish data={{
    subject: "Orte", rank: 9, playerCount: 24, quizId: "ort", studyAllowed: true, recap: recap(8),
    top: [{ id: "1", clientId: "1", username: "Lena", points: 1200, connected: true, streak: 0 }], ...data,
  }} />)

  it.each<[string, Partial<Finished>, string]>([
    ["place 1", { rank: 1, recap: recap(11) }, "first"],
    ["place 2", { rank: 2, recap: recap(10) }, "second"],
    ["place 3", { rank: 3, recap: recap(9) }, "second"],
    ["the upper half", {}, "finish"],
    ["the lower half", { rank: 17, recap: recap(5) }, "finish"],
    ["little right", { rank: 23, recap: recap(1) }, "finish"],
    // The figure does not tell the hidden place.
    ["a private place 1", { endScreen: "private", rank: 1, recap: recap(11) }, "finish"],
  ])("%s", (_, data, expected) => {
    finish(data)
    expect(figures()).toEqual([expected])
  })

  it("teams have their crest", () => {
    usePlayerStore.setState({
      player: { username: "Lena", points: 1200, teamId: "blue" },
      experienceTransition: { mode: "classic", phase: "gameComplete", resultsProjection: { displayResults: [], teamStandings: [
        { teamId: "blue", playerCount: 6, points: 900 }, { teamId: "green", playerCount: 6, points: 800 },
      ] } },
    })
    finish()
    expect(text()).toContain("gewinnt")
    expect(figures()).toEqual([])
  })

  it("only the trophies have a figure among the further views", () => {
    finish({ recap: recap(8, ["streak_3", "climber"]) })
    click(button("Rangliste"))
    expect(figures()).toEqual([])
    show(null)
    finish({ recap: recap(8, ["streak_3", "climber"]) })
    click(button("2 Trophäen ansehen"))
    expect(figures()).toEqual(["trophies"])
  })
})

it("Raz looks at the number of trophies, not at the open ones", async () => {
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ streak_3: 3, climber: 1 }), setItem: () => {} })
  await settle(() => show(<TrophyGallery back={<a href="/">Zurück</a>} />))
  expect(figures()).toEqual(["trophies"])
  click(button("Noch offen"))
  expect(figures()).toEqual([])
})

it.each<[NoticeId, string[]]>([
  ["paused", ["rest"]], ["notFound", ["notice"]], ["full", ["notice"]], ["locked", ["notice"]],
  ["crash", ["notice"]], ["late", []], ["otherTab", []], ["kicked", []], ["ended", []], ["gone", []],
])("notice %s", (id, expected) => {
  show(<PhoneNotice id={id} />)
  expect(figures()).toEqual(expected)
})
