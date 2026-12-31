import type { Player, PlayerRecap, TeamStanding } from "@razzoozle/common/types/game"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { teamArt } from "@razzoozle/web/features/characters/art/team"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { button, cleanup, click, find, findAll, focused, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import common from "@razzoozle/web/locales/de/common.json"
import game from "@razzoozle/web/locales/de/game.json"
import submit from "@razzoozle/web/locales/de/submit.json"
import { createInstance } from "i18next"
import { act } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { PhoneFinish } from "../PhoneFinish"

vi.mock("../../FitText", () => ({
  FitText: ({ text }: { text: string }) => <span>{text}</span>,
}))

const characters = vi.hoisted(() => ({ mode: "full" }))
vi.mock("@razzoozle/web/features/characters/useCharacters", () => ({
  resolveCharacterMode: () => characters.mode,
  useCharacters: (place: string) => place === "moment" ? characters.mode : "wrong place",
  useCharactersOn: (place: string) => place === "moment" ? characters.mode : "wrong place",
}))

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, interpolation: { escapeValue: false }, resources: { de: { game, common, submit } } })
type Finished = CommonStatusDataMap["FINISHED"]
const medals = ["first_correct", "streak_3", "streak_5", "climber", "lucky_guess"]
const recap = (correct: number, achievements: string[] = [], total = 12): PlayerRecap => ({
  myRecap: { rank: 2, correct, wrong: total - correct, accuracyPct: 0, fastestMs: null, peakStreak: 1, achievements },
})
const top = ["Nuria", "Samuel", "Jonas", "Amadou"].map((username, index): Player => ({
  id: String(index), clientId: username, username, points: [9840, 9415, 9415, 8720][index], connected: true, streak: 0,
}))
const data: Finished = { subject: "Orte", rank: 9, playerCount: 24, quizId: "ort", studyAllowed: true, top, recap: recap(8) }
const teams: TeamStanding[] = ["blue", "green", "red", "yellow"].map((teamId, index) => ({
  teamId, playerCount: 6, points: [48210, 45980, 32000, 30000][index],
}))
const stored = new Map<string, string>()
const pushState = vi.fn()
const back = vi.fn()
const pop = () => perform(() => {
  const handler = vi.mocked(window.addEventListener).mock.calls.find(([name]) => name === "popstate")?.[1]
  if (typeof handler !== "function") throw new Error("Missing popstate handler")
  handler.call(window, { state: {} } as PopStateEvent)
})
beforeEach(() => {
  setupDom()
  stored.clear()
  vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key), setItem: (key: string, value: string) => stored.set(key, value) })
  characters.mode = "full"
  Object.assign(window, { innerHeight: 844, history: { pushState: pushState.mockClear(), back: back.mockClear() } })
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
  usePlayerStore.setState({ gameId: "g15", player: { username: "Levin", points: 6480 }, experienceTransition: null, pyramidTeamSteps: null })
})
afterEach(cleanup)

let root: HTMLDivElement
function text(node: Element = root): string {
  return node.children?.length ? Array.from(node.children).map(text).join(" ") : node.nodeValue ?? node.textContent ?? ""
}
const hasText = (value: string) => text().includes(value)
function show(overrides: Partial<Finished> = {}, name = "Levin", points = 6480) {
  perform(() => usePlayerStore.setState({ player: { username: name, points, teamId: "blue" } }))
  render(<I18nextProvider i18n={i18n}><div ref={el => { if (el) root = el }}><PhoneFinish data={{ ...data, ...overrides }} /></div></I18nextProvider>)
}
function contains(...texts: string[]) {
  for (const text of texts) expect(hasText(text), text).toBe(true)
}
function excludes(...texts: string[]) {
  for (const text of texts) expect(hasText(text), text).toBe(false)
}

it("private_shows_no_rank_anywhere", () => {
  usePlayerStore.setState({ experienceTransition: {
    mode: "classic", phase: "gameComplete",
    resultsProjection: { playerRank: 1, teamStandings: teams, displayResults: [{ rank: 1, username: "Fremd", points: 5000 }] },
  } })
  show({ endScreen: "private", rank: 1, recap: recap(9, medals) }, "Elif", 4310)
  const safe = () => {
    excludes("Rangliste", "Sticker", "Adler", "Nuria", "Fremd", "Platz ")
    const dom = findAll(() => true).flatMap(props => Object.values(props).filter(value => typeof value === "string"))
    expect(dom.join(" ")).not.toMatch(/Platz\s*\d|Nuria|Samuel|Jonas|Fremd|Amadou/)
  }
  contains("Elif, du hast", "9", "von 12 richtig", "Plätze werden heute nicht gezeigt.")
  safe()
  click(button("Mein Ergebnis"))
  contains("Dein Ergebnis", "9 von 12", "4’310")
  excludes("Platz")
  safe()
  pop()
  show({ endScreen: "private", rank: 2, recap: recap(1) }, "Elif", 412)
  contains("dabei.", "Plätze werden heute nicht gezeigt.")
  safe()
})

it.each<[string, Partial<Finished>]>([
  ["podium", { rank: 1, recap: recap(11, medals) }],
  ["upper half", {}],
  ["few right", { rank: 23, recap: recap(1) }],
  ["private", { endScreen: "private" }],
  ["without solutions", { quizId: undefined, rank: 17, recap: recap(5) }],
])("suggest_a_question_stands_last: %s", (_kind, overrides) => {
  show(overrides)
  const links = findAll(p => typeof p.href === "string").map(p => p.href)
  expect(links.slice(-2)).toEqual(["/", "/submit"])
  contains("Frage vorschlagen")
})

it("finish_texts", () => {
  show({ rank: 1, recap: recap(11, medals) }, "Nuria", 9840)
  contains("Nuria, Platz", "1", "von 24, mit 9’840 Punkten", "5 Trophäen ansehen", "Sticker", "Rangliste", "Neues Spiel")
  expect(find(p => p["data-testid"] === "player-finished-new-game").href).toBe("/")
  expect(findAll(p => p["data-testid"] === "finale-container")).toHaveLength(1)
  show({ recap: recap(8, medals.slice(0, 2)) })
  contains("Levin, du hast", "6’480", "Punkte", "Platz 9 von 24", "2 Trophäen ansehen", "Lösungen")
  show({ rank: 17, recap: { myRecap: { ...recap(5).myRecap, wrong: 4, missed: 1, partial: 2 } } }, "Matteo", 3120)
  contains("Matteo, du hast", "5", "von 12 richtig", "3’120 Punkte", "Lösungen ansehen", "Mein Ergebnis")
  expect(find(p => p.children === "Lösungen ansehen").href).toBe("/quizz/ort/study")
  excludes("Platz", "Trophäen", "Rangliste")
  show({ rank: 23, recap: recap(1) }, "Mia", 412)
  contains("Mia, schön, warst du", "dabei.", "Die 12 Lösungen kannst du in Ruhe ansehen.")
  excludes("Platz", "412")
  click(button("Mein Ergebnis"))
  contains("1 von 12", "412", "23 von 24")
})

it("shows the quiet board when a finished reconnect has no data", () => {
  render(<I18nextProvider i18n={i18n}><div ref={el => { if (el) root = el }}>
    <PhoneFinish data={{}} />
  </div></I18nextProvider>)
  contains("Levin, schön, warst du", "dabei.", "Neues Spiel")
  excludes("Platz", "Punkte", "Rangliste", "6’480")
})

it("finish_texts_without_study_or_scored_questions", () => {
  for (const denied of [{ quizId: undefined }, { studyAllowed: undefined }, { studyAllowed: false }]) {
    show({ ...denied, recap: recap(1) })
    excludes("Lösungen", "Trophäen")
    expect(find(p => p["data-testid"] === "player-finished-new-game").className).toContain("phone-button")
  }
  for (const empty of [undefined, recap(0, [], 0)]) {
    perform(() => usePlayerStore.setState({ experienceTransition: {
      mode: "classic", phase: "gameComplete", resultsProjection: { displayResults: [], teamStandings: teams },
    } }))
    show({ recap: empty, rank: 1 }, "Mia", 0)
    contains("dabei.", "Die Lösungen kannst du in Ruhe ansehen.")
    excludes("0 von 0", "Platz", "Punkte", "Sticker", "0 Lösungen")
    click(button("Mein Ergebnis"))
    excludes("0 von 0", "undefined")
    pop()
  }
  perform(() => usePlayerStore.setState({ experienceTransition: null }))
  show({ rank: 1, playerCount: undefined }, "Nuria", 9840)
  contains("mit 9’840 Punkten")
  excludes("undefined")
  show({ playerCount: undefined })
  excludes("Platz 9", "Plätze werden")
  click(button("Mein Ergebnis"))
  contains("Platz", "9")
  excludes("undefined")
})

it("top3 shows the three supplied rows then the own score, and never opens in private", () => {
  show({ endScreen: "top3" })
  click(button("Rangliste"))
  contains("Nuria", "Samuel", "Jonas", "Levin", "6’480")
  expect(text()).toMatch(/1 Nuria 9’840 2 Samuel 9’415 2 Jonas 9’415 9 Levin 6’480/)
  excludes("Amadou")
  expect(findAll(p => p["aria-current"] === true)).toHaveLength(1)
  show({ endScreen: "private" })
  excludes("Rangliste", "Nuria", "Samuel", "Jonas", "Platz 9")
  contains("Plätze werden heute nicht gezeigt.")
})

it("uses the final score once after reconnect, including the private own-only row", () => {
  show({ rank: 1, endScreen: "top3" }, "Nuria", 0)
  click(button("Rangliste"))
  expect(text().match(/Nuria/g)).toHaveLength(1)
  pop()
  show({ rank: undefined, endScreen: "private", top: [top[0]] }, "Nuria", 0)
  click(button("Mein Ergebnis"))
  contains("9’840")
  excludes("Platz")
})

it("pyramid uses final team points even with cached steps and shares tied wins", () => {
  const steps = teams.slice(0, 2).map(({ teamId }, i) => ({
    teamId, step: 6 + i, name: teamId, rank: 2 - i, score: 0, delta: 0, answeredCount: 0, memberCount: 1,
  }))
  usePlayerStore.setState({
    pyramidTeamSteps: steps,
    experienceTransition: { mode: "pyramidClimb", phase: "gameComplete", resultsProjection: { displayResults: [], teamStandings: teams.slice(0, 2) } },
  })
  show()
  contains("Adler gewinnt", "48’210", "45’980", "Dein Team Adler")
  excludes("Stufe", "Wolf gewinnt")
  expect(text()).toMatch(/Adler[^]*48’210[^]*Wolf[^]*45’980/)
  perform(() => usePlayerStore.setState({ experienceTransition: {
    mode: "pyramidClimb", phase: "gameComplete", resultsProjection: {
      displayResults: [], teamStandings: teams.slice(0, 2).reverse().map(team => ({ ...team, points: 48210 })),
    },
  } }))
  contains("Adler und Wolf gewinnen")
  perform(() => usePlayerStore.setState({ experienceTransition: {
    mode: "pyramidClimb", phase: "gameComplete", resultsProjection: {
      displayResults: [], teamStandings: teams.slice(0, 2).map(team => ({ ...team, points: 0 })),
    },
  } }))
  contains("Adler und Wolf gewinnen")
  perform(() => usePlayerStore.setState({ experienceTransition: {
    mode: "pyramidClimb", phase: "gameComplete", resultsProjection: { displayResults: [] },
  } }))
  contains("Levin, du hast", "Platz 9 von 24")
  excludes("Stufe", "Plätze werden")
})

it("team_finish", () => {
  const teamGame = (mode: string, teamStandings?: TeamStanding[], winnerTeamIds?: string[]) => perform(() =>
    usePlayerStore.setState({ experienceTransition: { mode, phase: "gameComplete", resultsProjection: { displayResults: [], teamStandings, winnerTeamIds } } }))
  for (const count of [2, 3, 4]) {
    teamGame("classic", teams.slice(0, count))
    show({ rank: 5 }, "Elif", 4310)
    contains("Dein Team Adler gewinnt", "48’210", "Wolf", "45’980", "Elif, 4’310 Punkte, Platz 5")
    expect(hasText("Fuchs")).toBe(count >= 3)
    expect(hasText("Biber")).toBe(count === 4)
  }
  show({ rank: 19 }, "Elif", 4310)
  contains("Elif, 4’310 Punkte")
  excludes("Platz 19")
  const flowers = teams.map((team, i) => ({ ...team, growthStage: [6, 5, 7, 9][i] }))
  teamGame("flowerBattle", flowers, ["yellow"])
  contains("Biber gewinnt", "Blüte 9", "Blüte 7", "Dein Team Adler")
  teamGame("flowerBattle", flowers.map(row => row.teamId === "red" ? { ...row, growthStage: 9 } : row), ["yellow", "red"])
  contains("Biber und Fuchs gewinnen")
  teamGame("deepSea")
  contains("von 12 richtig")
  excludes("Plätze werden", "Adler")
})

it("subviews return focus on browser and button back", async () => {
  show({ rank: 1, recap: recap(11, [...medals, medals[0]]) }, "Nuria", 9840)
  const open = button("5 Trophäen ansehen")
  await act(async () => click(open))
  expect(pushState).toHaveBeenCalledOnce()
  contains("Nuria, deine 5 Trophäen", "5 richtig in Folge")
  expect(text().match(/Erste richtige Antwort/g)).toHaveLength(1)
  pop()
  expect(focused.at(-1)).toBe(open.id)
  click(button("Rangliste"))
  const currentTarget = { disabled: false }
  click(button("Zurück"), { currentTarget })
  click(button("Zurück"), { currentTarget })
  expect(currentTarget.disabled).toBe(true)
  expect(back).toHaveBeenCalledOnce()
  pop()
  expect(focused.at(-1)).toBe(button("Rangliste").id)
})

it("missed_trophies_are_stored_once", () => {
  stored.set("rahoot_achievements", JSON.stringify({ first_correct: 3 }))
  show({ recap: recap(8, ["first_correct", "streak_3", "streak_3"]) })
  show({ recap: recap(8, ["first_correct", "streak_3"]) })
  expect(JSON.parse(stored.get("rahoot_achievements")!)).toEqual({ first_correct: 3, streak_3: 1 })
  expect(stored.get("rahoot_achievements_last_round")).toBe("g15:finished")
})

it("team_finish_shows_an_animal_in_every_row_and_the_crest_of_the_winner", () => {
  const teamGame = (teamStandings: TeamStanding[]) => perform(() => usePlayerStore.setState({
    gameId: crypto.randomUUID(),
    experienceTransition: { mode: "classic", phase: "gameComplete", resultsProjection: { displayResults: [], teamStandings } },
  }))
  const emblems = (innerHeight = 844) => {
    Object.assign(window, { innerHeight })
    render(null)
    show({ rank: 5 }, "Elif", 4310)
    return findAll(p => p["data-emblem"] !== undefined).map(p => p["data-emblem"])
  }
  const heads = () => findAll(p => p.src !== undefined).map(p => p.src)
  teamGame(teams)
  expect(emblems()).toEqual(["crest", "head", "head", "head"])
  expect(heads()).toEqual([teamArt.green, teamArt.red, teamArt.yellow])
  expect(emblems(699)).toEqual(["head", "head", "head", "head"])
  expect(heads()).toEqual([teamArt.blue, teamArt.green, teamArt.red, teamArt.yellow])
  expect(emblems(479)).toEqual([])
  teamGame(teams.map((team, i) => i < 2 ? { ...team, points: 48210 } : team))
  // Two winners share the first place: no crest for one alone.
  expect(emblems()).toEqual(["head", "head", "head", "head"])
  teamGame(teams.map(team => ({ ...team, points: 0 })))
  expect(emblems()).toEqual(["head", "head", "head", "head"])
  characters.mode = "off"
  expect(emblems()).toEqual([])
  contains("Wolf", "Biber")
})

it("the_emblem_of_the_winners_grows_once_per_game", () => {
  const growing = () => findAll(p => !!p.className?.includes?.("phone-emblem")).map(p => p["data-emblem"])
  const finish = (gameId: string) => perform(() => usePlayerStore.setState({
    gameId,
    experienceTransition: { mode: "classic", phase: "gameComplete", resultsProjection: { displayResults: [], teamStandings: teams } },
  }))
  finish("first")
  show({ rank: 5, recap: recap(8, medals) }, "Elif", 4310)
  expect(growing()).toEqual(["crest"])
  click(button("Trophäen"))
  expect(findAll(p => p["data-emblem"] !== undefined)).toEqual([])
  pop()
  expect(findAll(p => p["data-emblem"] !== undefined)).toHaveLength(4)
  expect(growing()).toEqual([])
  render(null)
  finish("second")
  show({ rank: 5 }, "Elif", 4310)
  expect(growing()).toEqual(["crest"])
})
