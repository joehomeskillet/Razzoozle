import { EVENTS, TEAMS } from "@razzoozle/common/constants"
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { teamArt } from "@razzoozle/web/features/characters/art/team"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { button, cleanup, find, findAll, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import { act, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../../locales/de/game.json"
import { usePlayerStore } from "../../../stores/player"
import { useQuestionStore } from "../../../stores/question"
import { usePhoneGame } from "../../phoneGame"
import { PhoneWait } from "../PhoneWait"

const socket = vi.hoisted(() => {
  const handlers = new Map<string, (_payload: unknown) => void>()
  return { id: "me", emit: vi.fn(), handlers }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { useEffect } = await import("react")
  return {
    useSocket: () => ({ socket }),
    useEvent: (event: string, handler: (_payload: unknown) => void) => {
      useEffect(() => {
        socket.handlers.set(event, handler)
        return () => { socket.handlers.delete(event) }
      }, [event, handler])
    },
  }
})
vi.mock("../../SoundSheet", () => ({ SoundSheet: () => null }))
vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: { select: (_state: object) => unknown }) => select({ location: { pathname: "/party/game" } }),
}))

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, interpolation: { escapeValue: false }, resources: { de: { game: de } } })
type Node = DomElement & { textContent?: string; nodeValue?: string; children: Node[] }
const text = (node: Node): string => node.getAttribute?.("class")?.split(" ").includes("invisible") ? "" :
  node.children.length ? node.children.map(text).filter(Boolean).join(" ") : node.nodeValue ?? node.textContent ?? ""
let container: Node | null = null
const show = (element: ReactNode) => render(
  <div ref={node => { container = node as unknown as Node }}>
    <I18nextProvider i18n={i18n}>{element}</I18nextProvider>
  </div>,
)
const screen = () => text(container!).replace(/\s+/g, " ")
const stubDom = (height = 844, reduced = true) => {
  setupDom()
  Object.assign(window, { innerWidth: 390, innerHeight: height })
  vi.stubGlobal("matchMedia", () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  Object.assign(document, { fonts: { ready: Promise.resolve() }, visibilityState: "visible" })
}

const lobby = { text: "game:waitingForPlayers" }
const waiting = { text: "game:waitingForAnswers" }
const join = (teamId?: string) => usePlayerStore.setState({
  player: { username: "Lena", points: 0, teamId }, totalPlayers: 24,
})
const player = (id: string, username: string, teamId?: string) => ({ id, username, teamId, points: 0 })
const send = (payload: { leaderboard: ReturnType<typeof player>[]; refusedTeam?: string }) =>
  socket.handlers.get(EVENTS.PLAYER.UPDATE_LEADERBOARD)!(payload)
const roster = (...players: ReturnType<typeof player>[]) => perform(() => send({ leaderboard: players }))
/** The page: its state comes from the server, on joining and on every reconnect. */
const Page = () => {
  const status = usePlayerStore((s) => s.status)
  return status ? <PhoneWait data={status.data as Parameters<typeof PhoneWait>[0]["data"]} /> : null
}
const serverState = (teamRoster?: { username: string; teamId: string }[], teamId?: string) => {
  usePlayerStore.getState().setStatus("WAIT", { ...lobby, teamMode: true, teamCount: 2, teamRoster })
  usePlayerStore.getState().setPlayer({ teamId })
}
const markedTeams = () => findAll(p => p["data-team"] !== undefined && p["aria-pressed"] === true).map(p => p["data-team"])
/** The animals on the screen and those that grow. */
const animals = () => findAll(p => p.src !== undefined).flatMap(p => TEAMS.filter(team => teamArt[team] === p.src))
const growing = () => findAll(p => p["data-emblem"] !== undefined && !!p.className?.includes("phone-emblem"))
const setTheme = (theme: Partial<Theme>) => useThemeStore.setState({ theme: { ...DEFAULT_THEME, ...theme } })
const teamFields = () => findAll(p => p["data-team"] !== undefined).map(p => p["data-team"])
const click = (match: (_props: Record<string, unknown>) => boolean) => perform(() => find(p => match(p) && !!p.onClick).onClick())

beforeEach(() => {
  stubDom()
  usePhoneGame.getState().reset()
  socket.emit.mockClear()
  join()
})
const close = async () => {
  // FitText refits once the fonts are ready: let React finish before the DOM goes.
  await act(async () => { await new Promise(resolve => setTimeout(resolve)) })
  cleanup()
}
/** Another window: its height and whether the system wants little motion. */
const reopen = async (height?: number, reduced?: boolean) => {
  await close()
  stubDom(height, reduced)
}
afterEach(async () => {
  await close()
  usePlayerStore.getState().reset()
  useQuestionStore.setState({ questionStates: null })
  setTheme({})
})

it("joined_first_avatar_later", () => {
  show(<PhoneWait data={lobby} />)
  expect(screen()).toContain("Lena, du bist dabei.")
  expect(screen()).toContain("Gleich geht es los.")
  expect(screen()).toContain("Avatar ändern")
  expect(screen()).not.toContain("Dein Avatar")
  perform(() => button("Avatar ändern").onClick())
  expect(screen()).toContain("Dein Avatar")
  perform(() => button("Fertig").onClick())
  expect(screen()).toContain("Lena, du bist dabei.")
})

it("team_needs_choice", () => {
  show(<PhoneWait data={{ ...lobby, teamMode: true }} />)
  expect(teamFields()).toEqual(["red", "blue", "green", "yellow"])
  for (const name of ["Fuchs", "Adler", "Wolf", "Biber"]) expect(screen()).toContain(name)
  click(p => p["data-team"] === "yellow")
  expect(socket.emit).toHaveBeenCalledWith(EVENTS.PLAYER.SELECT_TEAM, { teamId: "yellow" })
  roster(player("a", "Elif", "yellow"), player("b", "Noah", "yellow"), player("me", "Lena", "yellow"))
  expect(screen()).toContain("Lena, gleich geht es los.")
  expect(screen()).toContain("Im Team mit Elif und Noah.")
  roster(...["Elif", "Noah", "Ben", "Tim", "Zoe"].map(name => player(name, name, "yellow")), player("me", "Lena", "yellow"))
  expect(screen()).toContain("Im Team mit Elif, Noah und 3 weiteren.")
  roster(player("me", "Lena", "yellow"))
  expect(screen()).not.toContain("Im Team mit")
})

it("own_team_is_marked_before_the_tap", () => {
  show(<PhoneWait data={{ ...lobby, teamMode: true }} />)
  roster(player("me", "Lena", "yellow"), player("a", "Elif", "yellow"))
  expect(find(p => p["data-team"] === "yellow")["aria-pressed"]).toBe(true)
  expect(findAll(p => p["data-testid"] === "team-check")).toHaveLength(1)
  expect(screen()).toContain("Du, Elif")
})

it("the_choice_ends_with_the_answer_of_the_server", () => {
  show(<PhoneWait data={{ ...lobby, teamMode: true }} />)
  click(p => p["data-team"] === "yellow")
  expect(teamFields()).toHaveLength(4)
  expect(markedTeams()).toEqual(["yellow"])
  // The choice of another child is no answer to this one.
  roster(player("a", "Elif", "red"), player("me", "Lena"))
  expect(teamFields()).toHaveLength(4)
  expect(markedTeams()).toEqual(["yellow"])
  roster(player("a", "Elif", "red"), player("me", "Lena", "yellow"))
  expect(teamFields()).toEqual([])
  // Balancing the teams later does not ask again.
  roster(player("a", "Elif", "red"), player("me", "Lena", "blue"))
  expect(teamFields()).toEqual([])
  expect(screen()).toContain("Team Adler")
})

it("a_refused_team_can_be_chosen_again", () => {
  show(<PhoneWait data={{ ...lobby, teamMode: true }} />)
  const refusal = de.phone.lobby.teamRefused
  expect(screen()).not.toContain(refusal)
  click(p => p["data-team"] === "yellow")
  perform(() => send({ leaderboard: [player("me", "Lena")], refusedTeam: "yellow" }))
  expect(teamFields()).toHaveLength(4)
  expect(markedTeams()).toEqual([])
  expect(findAll(p => p.role === "alert")).toHaveLength(1)
  expect(screen()).toContain(refusal)
  click(p => p["data-team"] === "red")
  expect(socket.emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.SELECT_TEAM, { teamId: "red" })
  expect(screen()).not.toContain(refusal)
  // The late refusal of an earlier tap says nothing about the new one.
  perform(() => send({ leaderboard: [player("me", "Lena")], refusedTeam: "yellow" }))
  expect(markedTeams()).toEqual(["red"])
  roster(player("me", "Lena", "red"))
  expect(teamFields()).toEqual([])
})

it("names_come_with_the_state_of_the_server", () => {
  serverState([{ username: "Elif", teamId: "red" }, { username: "Lena", teamId: "blue" }])
  show(<Page />)
  expect(teamFields()).toEqual(["red", "blue"])
  // The server leaves this child out, so the other Lena of the class is named.
  expect(screen()).toContain("Fuchs Elif")
  expect(screen()).toContain("Adler Lena")
  expect(screen()).not.toContain("Du")

  roster(player("a", "Elif", "red"), player("b", "Lena", "red"), player("me", "Lena"))
  expect(screen()).toContain("Fuchs Elif, Lena")

  // Reconnected: the state is newer than the list before it, a list after it is newer still.
  perform(() => serverState([{ username: "Noah", teamId: "blue" }]))
  expect(screen()).toContain("Adler Noah")
  expect(screen()).not.toContain("Elif")
  perform(() => {
    serverState([{ username: "Noah", teamId: "blue" }])
    send({ leaderboard: [player("c", "Noah", "red"), player("me", "Lena")] })
  })
  expect(screen()).toContain("Fuchs Noah")
  // Nobody has a team any more: the server sends no list.
  perform(() => serverState())
  expect(screen()).not.toContain("Noah")
})

it("a_tap_into_a_dead_connection_can_be_repeated", () => {
  serverState()
  show(<Page />)
  click(p => p["data-team"] === "red")
  perform(() => serverState())
  expect(markedTeams()).toEqual([])
  // This time the tap arrived, only the answer was lost.
  click(p => p["data-team"] === "red")
  perform(() => serverState([{ username: "Noah", teamId: "red" }], "red"))
  expect(teamFields()).toEqual([])
  expect(screen()).toContain("Im Team mit Noah.")
})

it.each([[2, ["red", "blue"]], [3, ["red", "blue", "green"]]] as const)("team_count_%i", (teamCount, teams) => {
  show(<PhoneWait data={{ ...lobby, teamMode: true, teamCount }} />)
  expect(teamFields()).toEqual(teams)
})

it("automatic_team_has_no_choice", () => {
  show(<PhoneWait data={{ ...lobby, teamMode: true, teamAssignment: "auto", teamId: "blue" }} />)
  expect(teamFields()).toEqual([])
  expect(screen()).toContain("Lena, gleich geht es los.")
})

it("a_given_team_shows_without_a_team_choice", () => {
  // Flower Battle and Pyramid with the team choice left off.
  const given = { ...lobby, teamMode: false, teamAssignment: "auto", teamId: "blue" } as const
  const state = (...names: string[]) => usePlayerStore.getState().setStatus("WAIT", {
    ...given, teamRoster: names.map(username => ({ username, teamId: "blue" })),
  })
  join("blue")
  state("Noah")
  show(<Page />)
  expect(teamFields()).toEqual([])
  expect(screen()).toContain("Team Adler")
  expect(screen()).toContain("Im Team mit Noah.")
  perform(() => state("Noah", "Elif"))
  expect(screen()).toContain("Im Team mit Noah und Elif.")
})

it("one_team_is_asked_for_at_a_time", () => {
  serverState()
  show(<Page />)
  const tap = (team: string) => click(p => p["data-team"] === team)
  const asked = () => socket.emit.mock.calls.map(([, payload]) => payload.teamId)
  tap("red")
  expect(findAll(p => p["data-team"] !== undefined).map(p => p["aria-disabled"])).toEqual([true, true])
  tap("blue")
  tap("red")
  expect(asked()).toEqual(["red"])
  expect(markedTeams()).toEqual(["red"])
  // The refusal and a break both set the choice free again.
  perform(() => send({ leaderboard: [player("me", "Lena")], refusedTeam: "red" }))
  tap("blue")
  perform(() => serverState())
  tap("red")
  expect(asked()).toEqual(["red", "blue", "red"])
})

it("a_leftover_team_stays_out_of_a_game_without_teams", () => {
  join("blue")
  show(<PhoneWait data={{ ...lobby, teamMode: false }} />)
  expect(screen()).toContain("Lena, du bist dabei.")
  expect(screen()).not.toContain("Adler")
})

it("answer_saved_board", () => {
  show(<PhoneWait data={waiting} waitAnswer="game:hud.answerSaved" />)
  expect(findAll(p => p["data-testid"] === "answer-submitted")).toHaveLength(1)
  expect(findAll(p => p["data-testid"] === "answer-check")).toHaveLength(1)
  expect(screen()).toContain("Antwort abgegeben")
  expect(screen()).toContain("Schau nach vorn.")
  expect(screen()).not.toContain("geantwortet")
  perform(() => usePhoneGame.getState().setAnswered(3, 17))
  expect(screen()).toContain("17 von 24 haben geantwortet")
  perform(() => usePhoneGame.getState().setAnswered(3, 24))
  expect(screen()).toContain("24 von 24 haben geantwortet")
  perform(() => useQuestionStore.setState({ questionStates: { current: 4, total: 12 } }))
  expect(screen()).not.toContain("geantwortet")
})

it("answer_pending_skipped_and_late", () => {
  perform(() => usePhoneGame.getState().setAnswered(3, 17))
  show(<PhoneWait data={waiting} waitAnswer="game:sending" />)
  expect(screen()).toContain("Wird gesendet")
  expect(findAll(p => p["data-testid"] === "answer-check")).toEqual([])
  expect(screen()).not.toContain("geantwortet")
  show(<PhoneWait data={waiting} />)
  expect(screen().trim()).toBe("Schau nach vorn.")
  show(<PhoneWait data={waiting} late />)
  expect(screen()).toContain(de.phone.notices.late.word)
})

it.each([[2, ["red", "blue"]], [4, TEAMS]] as const)("team_animals_stand_beside_%i_names", (teamCount, teams) => {
  show(<PhoneWait data={{ ...lobby, teamMode: true, teamCount }} />)
  expect(animals()).toEqual(teams)
  expect(findAll(p => p.src !== undefined).map(p => p.alt)).toEqual(teams.map(() => ""))
  expect(findAll(p => p["data-testid"] === "team-check")).toEqual([])
  click(p => p["data-team"] === "blue")
  expect(animals()).toEqual(teams)
  expect(findAll(p => p["data-testid"] === "team-check")).toHaveLength(1)
  expect(markedTeams()).toEqual(["blue"])
})

it("the_animal_of_the_chosen_team_grows_once_the_server_agrees", async () => {
  await reopen(844, false)
  serverState()
  show(<Page />)
  click(p => p["data-team"] === "red")
  expect(growing()).toEqual([])
  perform(() => send({ leaderboard: [player("me", "Lena")], refusedTeam: "red" }))
  expect(growing()).toEqual([])
  click(p => p["data-team"] === "blue")
  roster(player("me", "Lena", "blue"))
  expect(animals()).toEqual(["blue"])
  expect(growing()).toHaveLength(1)
  // The teacher evens out the teams: another animal, no second greeting.
  roster(player("me", "Lena", "red"))
  expect(animals()).toEqual(["red"])
  expect(growing()).toEqual([])
  // Back after a break: the same animal stands still.
  perform(() => serverState([{ username: "Noah", teamId: "blue" }], "blue"))
  expect(animals()).toEqual(["blue"])
  expect(growing()).toEqual([])
})

it("the_animal_does_not_grow_with_little_motion", async () => {
  const choose = async (theme: Partial<Theme>, reduced: boolean) => {
    await reopen(844, reduced)
    join()
    setTheme(theme)
    show(<PhoneWait data={{ ...lobby, teamMode: true }} />)
    click(p => p["data-team"] === "yellow")
    roster(player("me", "Lena", "yellow"))
    expect(animals()).toEqual(["yellow"])
    return growing().length
  }
  expect(await choose({}, false)).toBe(1)
  expect(await choose({}, true)).toBe(0)
  expect(await choose({ motionMode: "calm" }, false)).toBe(0)
  expect(await choose({ characterMode: "reduced" }, false)).toBe(0)
})

it("a_given_team_shows_its_animal_at_once", async () => {
  await reopen(844, false)
  show(<PhoneWait data={{ ...lobby, teamMode: true, teamAssignment: "auto", teamId: "green" }} />)
  expect(animals()).toEqual(["green"])
  expect(growing()).toEqual([])
})

it("no_animals_without_teams", () => {
  join("blue")
  show(<PhoneWait data={{ ...lobby, teamMode: false }} />)
  expect(animals()).toEqual([])
  show(<PhoneWait data={waiting} waitAnswer="game:hud.answerSaved" />)
  expect(animals()).toEqual([])
})

it.each<[string, Partial<Theme>, number]>([
  ["switched off", { characterMode: "off" }, 844],
  ["a logo of the school", { logo: "/media/school.svg" }, 844],
  ["a low window", {}, 479],
])("the_choice_is_as_before_without_animals: %s", async (_, theme, height) => {
  await reopen(height)
  setTheme(theme)
  show(<PhoneWait data={{ ...lobby, teamMode: true }} />)
  click(p => p["data-team"] === "yellow")
  expect(animals()).toEqual([])
  expect(markedTeams()).toEqual(["yellow"])
  expect(findAll(p => p["data-testid"] === "team-check")).toHaveLength(1)
  roster(player("me", "Lena", "yellow"))
  expect(animals()).toEqual([])
  expect(screen()).toContain("Team Biber")
})
