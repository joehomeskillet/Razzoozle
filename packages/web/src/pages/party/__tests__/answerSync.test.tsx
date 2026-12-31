// The live page of a phone on a fake socket: real page, real stores, real boards.
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { usePhoneGame } from "@razzoozle/web/features/game/phone/phoneGame"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import {
  cleanup, connection, emitted, find, findAll, fire, render, setConnected, setupDom, socketContextMock,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import common from "@razzoozle/web/locales/de/common.json"
import errors from "@razzoozle/web/locales/de/errors.json"
import game from "@razzoozle/web/locales/de/game.json"
import { createInstance } from "i18next"
import { once } from "node:events"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import type { AddressInfo } from "node:net"
import { act, type ReactNode } from "react"
import toast from "react-hot-toast"
import { I18nextProvider } from "react-i18next"
import { io, type Socket } from "socket.io-client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const { navigate, pop, vibrate, plugin, reload, missing } = vi.hoisted(() => ({
  navigate: vi.fn(), pop: vi.fn(), vibrate: vi.fn(), plugin: vi.fn(), reload: vi.fn(), missing: { vote: false },
}))
/** Stands in for the fake socket. */
const wire = vi.hoisted(() => ({ live: undefined as Socket | undefined }))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContextMock } = await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
  const context = { ...socketContextMock.useSocket(), clientId: "device" }
  return {
    ...socketContextMock,
    useSocket: () => ({ ...context, socket: wire.live ?? context.socket, isConnected: socketContextMock.useSocket().isConnected }),
    useClockSync: () => {},
    socketClient: context.socket,
  }
})
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => navigate,
  useParams: () => ({ gameId: "game" }),
  useBlocker: () => ({ status: "idle" }),
  useRouterState: ({ select }: { select: (_state: object) => unknown }) => select({ location: { pathname: "/party/game" } }),
}))
vi.mock("react-hot-toast", () => {
  const toast = { success: vi.fn(), error: vi.fn() }
  return { default: toast, toast }
})
vi.mock("@razzoozle/web/features/game/hooks/useAnswersMusic", () => ({ useAnswersMusic: () => {} }))
vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({ preloadFirstCorrectSound: () => {} }))
vi.mock("@razzoozle/web/features/game/utils/useSfx", () => ({ useSfx: () => pop, unlockSfx: async () => {} }))
vi.mock("@razzoozle/web/features/game/utils/haptics", async (actual) => ({
  ...(await actual<object>()), hapticTap: vibrate, hapticSuccess: () => {}, hapticError: () => {}, hapticWin: () => {},
}))
vi.mock("@razzoozle/web/features/game/components/PluginRenderSlot", () => ({
  default: (props: object) => { plugin(props); return null },
}))
vi.mock("@razzoozle/web/utils/chunkRecovery", async (actual) => ({
  ...(await actual<object>()), reloadWhenReachable: reload,
}))
vi.mock("@razzoozle/web/features/game/components/player/FlowerPowerupVote", () => ({
  get default() {
    if (missing.vote) throw new TypeError("Failed to fetch dynamically imported module: /assets/vote.js")
    return () => null
  },
}))

import { Route } from "../$gameId"

const Page = Route.options.component!
const i18n = createInstance()
void i18n.init({
  lng: "de", initAsync: false, interpolation: { escapeValue: false }, resources: { de: { common, errors, game } },
})

type Answer = CommonStatusDataMap["SELECT_ANSWER"]
type Result = CommonStatusDataMap["SHOW_RESULT"]
type Node = {
  nodeType: number; nodeValue?: string; textContent?: string; children?: Node[]
  hidden?: boolean; getAttribute?(name: string): string | null
}
let screen: Node

/** What can be seen, in reading order. */
const textIn = (node: Node): string => {
  if (node.nodeType === 3) return node.nodeValue ?? ""
  if (node.hidden || node.getAttribute?.("hidden") != null || /\b(?:sr-only|invisible)\b/.test(node.getAttribute?.("class") ?? "")) return ""
  return node.children?.length ? node.children.map(textIn).join(" ") : node.textContent ?? ""
}
const text = () => textIn(screen).replace(/\s+/g, " ").trim()
const byId = (id: string) => find((p) => p["data-testid"] === id)
const has = (id: string) => findAll((p) => p["data-testid"] === id).length > 0
const words = (node: ReactNode): string =>
  Array.isArray(node) ? node.map(words).join("")
    : typeof node === "string" || typeof node === "number" ? String(node)
    : node && typeof node === "object" && "props" in node ? words((node.props as { children?: ReactNode }).children) : ""
const button = (label: string) => find((p) => Boolean(p.onClick) && words(p.children) === label)

const show = () => render(
  <I18nextProvider i18n={i18n}>
    <div ref={(node) => { if (node) screen = node as unknown as Node }}><Page /></div>
  </I18nextProvider>,
)
const settle = (run: () => unknown = () => {}) => act(async () => {
  await run()
  await vi.dynamicImportSettled()
})
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const tap = (props: ReturnType<typeof find>) => act(() => { if (!props.disabled) props.onClick({}) })

const announced = () => find((p) => p["aria-live"] === "polite").children
const answers = () => emitted(EVENTS.PLAYER.SELECTED_ANSWER)
const reconnects = () => emitted(EVENTS.PLAYER.RECONNECT)
const choice = (changes: Partial<Answer> = {}): Answer => ({
  question: "Wie heisst die Bundesstadt?", type: "choice", answers: ["Zürich", "Bern"], time: 20, totalPlayer: 3, ...changes,
})
const lake = choice({ question: "Welcher See?", type: "type-answer", answers: undefined })
const status = (name: string, data: object = {}) => settle(() => fire(EVENTS.GAME.STATUS, { name, data }))
const waiting = { text: "game:waitingForAnswers" }
const reconnected = (changes: object = {}) => settle(() => fire(EVENTS.PLAYER.SUCCESS_RECONNECT, {
  gameId: "game", player: { username: "Lena", points: 0 }, currentQuestion: { current: 2, total: 6 },
  alreadyAnswered: false, status: { name: STATUS.SELECT_ANSWER, data: choice() }, ...changes,
}))
const result = (changes: Partial<Result> = {}): Result => ({
  correct: false, message: "game:reveal.noAnswer", points: 0, myPoints: 1630, rank: 9, playerCount: 24, aheadOfMe: null,
  correctAnswer: "Bern", ...changes,
})
const acknowledge = (accepted: boolean, clientMessageId = answers().at(-1).data.clientMessageId) => settle(() => fire(EVENTS.PLAYER.ANSWER_ACK, {
  accepted, reason: accepted ? "ok" : "too_late", clientMessageId,
}))
let sockets = 0
/** Every connection has an id of its own. */
const nextSocket = () => Object.assign(socketContextMock.useSocket().socket, { id: `socket-${++sockets}` })
const connect = (isConnected: boolean) => {
  if (isConnected) nextSocket()
  setConnected(isConnected, show)
}
async function open(data: Answer = choice()) {
  show()
  await reconnected({ status: { name: STATUS.SELECT_ANSWER, data } })
}

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  const storage = (values: Map<string, string>) => ({
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  })
  vi.stubGlobal("localStorage", storage(new Map([["player_token:game", "token"]])))
  vi.stubGlobal("matchMedia", () => ({ matches: true }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  const create = document.createElement.bind(document)
  Object.assign(document, {
    fonts: { ready: Promise.resolve() }, visibilityState: "visible", querySelector: () => null,
    createElement: (tag: string) => Object.assign(create(tag), { contains: () => false }),
  })
  Object.assign(window, { innerHeight: 844, innerWidth: 390, scrollY: 0, sessionStorage: storage(new Map()) })
  connection.isConnected = true
  sockets = 0
  nextSocket()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  missing.vote = false
  wire.live = undefined
  useAnswerStore.getState().reset()
  usePlayerStore.getState().reset()
  useQuestionStore.getState().setQuestionStates(null)
  usePhoneGame.getState().reset()
})

it("draft_survives_connection_loss", async () => {
  await open(lake)
  act(() => byId("type-answer-input").onChange({ target: { value: "Vierwaldst" } }))
  connect(false)
  // The keyboard stays for a short drop. Only the button waits.
  act(() => byId("type-answer-input").onChange({ target: { value: "Vierwaldstä" } }))
  expect(byId("type-answer-input")).toMatchObject({ value: "Vierwaldstä", disabled: false })
  expect(byId("type-answer-submit").disabled).toBe(true)
  await later(1200)
  expect(text()).toContain("Welcher See?")
  expect(text()).toContain("Verbindung weg")
  expect(find((p) => p.className === "phone-ask-edge").hidden).toBe(true)
  expect(find((p) => p["data-phone-bar"]).hidden).toBe(true)

  connect(true)
  await reconnected({ status: { name: STATUS.SELECT_ANSWER, data: lake } })
  expect(find((p) => p.className === "phone-ask-edge").hidden).toBe(false)
  expect(text()).toContain("Wieder da. Du kannst noch antworten.")
  expect(byId("type-answer-input").value).toBe("Vierwaldstä")
  tap(byId("type-answer-submit"))
  tap(byId("type-answer-submit"))
  expect(answers()).toMatchObject([{ data: { answerText: "Vierwaldstä", questionIndex: 1 } }])
})

it("a_sent_number_says_so_on_its_button_until_the_server_has_it", async () => {
  await open(choice({ question: "Wie lang ist die Aare?", type: "mathematik", answers: undefined }))
  const label = () => words(byId("mathematik-submit").children)
  act(() => byId("mathematik-input").onChange({ target: { value: "290" } }))
  expect(label()).toBe("Abgeben")
  // A lost connection has its own words.
  connect(false)
  expect(label()).toBe("Abgeben")
  connect(true)
  await reconnected({ status: { name: STATUS.SELECT_ANSWER, data: usePlayerStore.getState().status!.data } })
  tap(byId("mathematik-submit"))
  expect(label()).toBe(game.sending)
  expect(byId("mathematik-submit").disabled).toBe(true)
  await acknowledge(true)
  expect(label()).toBe("Abgeben")
})

it("a_connection_alone_opens_nothing", async () => {
  await open()
  connect(false)
  await later(1000)
  connect(true)
  await later(2000)
  expect(text()).toContain("Verbindung weg")
  expect(text()).not.toContain("Wieder da")
  expect(byId("answer-btn-1").disabled).toBe(true)

  await reconnected({ gameId: "another-game" })
  expect(byId("answer-btn-1").disabled).toBe(true)
  await reconnected()
  expect(byId("answer-btn-1").disabled).toBe(false)
  expect(text()).toContain("Wieder da. Du kannst noch antworten.")
  await later(2000)
  expect(text()).not.toContain("Wieder da")
})

it("a_lost_verdict_repeats_the_same_message_once", async () => {
  await open()
  tap(byId("answer-btn-1"))
  expect(answers()).toHaveLength(1)
  connect(false)
  connect(true)
  await reconnected()
  const [first, second] = answers()
  expect(answers()).toHaveLength(2)
  expect(second).toEqual(first)
  expect(byId("answer-btn-1").disabled).toBe(true)

  // The server repeats its reply. The phone does not.
  await reconnected()
  expect(answers()).toHaveLength(2)
  await acknowledge(true)
  await status(STATUS.WAIT, waiting)
  expect(has("answer-submitted")).toBe(true)
  await reconnected({ alreadyAnswered: true, status: { name: STATUS.WAIT, data: waiting } })
  expect(answers()).toHaveLength(2)
})

it("an_answer_that_had_arrived_is_not_sent_again", async () => {
  await open()
  tap(byId("answer-btn-1"))
  connect(false)
  connect(true)
  await reconnected({ alreadyAnswered: true, status: { name: STATUS.WAIT, data: waiting } })
  expect(answers()).toHaveLength(1)
  expect(has("answer-submitted")).toBe(true)
  expect(text()).not.toContain("zu spät")
})

it("does not show the previous question's confirmation for a skipped question after reconnect", async () => {
  show()
  await reconnected({ currentQuestion: { current: 1, total: 6 } })
  tap(byId("answer-btn-1"))
  await status(STATUS.WAIT, waiting)
  await acknowledge(true)
  expect(has("answer-submitted")).toBe(true)

  connect(false)
  connect(true)
  await reconnected({
    currentQuestion: { current: 2, total: 6 }, alreadyAnswered: true, skipped: true,
    status: { name: STATUS.WAIT, data: waiting },
  })
  expect(text()).toContain("Schau nach vorn.")
  expect(has("answer-submitted")).toBe(false)
  expect(text()).not.toContain("Antwort abgegeben")
})

it("a_lost_answer_to_a_closed_question_is_too_late", async () => {
  await open()
  tap(byId("answer-btn-1"))
  connect(false)
  connect(true)
  await reconnected({ status: { name: STATUS.WAIT, data: waiting } })
  expect(answers()).toHaveLength(1)
  expect(text()).toContain("Deine Antwort kam zu spät.")
  expect(toast.error).not.toHaveBeenCalled()
})

// The order of rust/server/src/socket/player/answer.rs in every mode.
it("waits_with_sending_and_says_saved_only_after_the_verdict", async () => {
  await open()
  tap(byId("answer-btn-1"))
  await status(STATUS.WAIT, waiting)
  expect(text()).toContain("Wird gesendet …")
  expect(has("answer-submitted")).toBe(false)
  expect(announced().replace(/\s/g, " ")).toBe("Wird gesendet … Schau nach vorn.")
  await acknowledge(true)
  expect(text()).toContain("Antwort abgegeben")
  expect(text()).not.toContain("Wird gesendet")
  expect(announced()).toBe("Antwort abgegeben. Schau nach vorn.")

  // A late rejection of a copy does not take back a confirmed answer.
  await settle(() => fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer"))
  await acknowledge(false)
  expect(has("answer-submitted")).toBe(true)
  expect(text()).not.toContain("zu spät")
})

it.each(["closed", "expired"])("sends one answer over Socket.IO when the transport has %s at tap time", async (loss) => {
  vi.useRealTimers()
  const requireCommon = createRequire(new URL("../../../../../common/package.json", import.meta.url))
  const { Server } = requireCommon("socket.io")
  const http = createServer()
  const server = new Server(http)
  const received: unknown[] = []
  server.on("connection", (peer: { on: (event: string, handler: (value: unknown) => void) => void }) => {
    peer.on(EVENTS.PLAYER.SELECTED_ANSWER, (message) => received.push(message))
    peer.on("test:done", (ack) => (ack as () => void)())
  })
  http.listen(0, "127.0.0.1")
  await once(http, "listening")
  const client = io(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, { transports: ["websocket"], reconnection: false })
  try {
    await vi.waitFor(() => expect(client.connected).toBe(true), 4000)
    wire.live = client
    await open()
    // React still shows open tiles. Socket.IO would buffer the tap.
    if (loss === "closed") {
      client.io.engine.transport.close()
      expect(client.connected).toBe(false)
      tap(byId("answer-btn-1"))
    } else {
      // After sleep the ping deadline has passed but the timer has not fired.
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000)
      try {
        tap(byId("answer-btn-1"))
      } finally {
        clock.mockRestore()
      }
      await vi.waitFor(() => expect(client.connected).toBe(false), 4000)
    }
    expect(client.sendBuffer).toHaveLength(0)
    client.connect()
    await vi.waitFor(() => expect(client.connected).toBe(true), 4000)
    await reconnected()
    await client.timeout(3000).emitWithAck("test:done")
    expect(received).toEqual([expect.objectContaining({ data: expect.objectContaining({ answerKey: 1, questionIndex: 1 }) })])
  } finally {
    wire.live = undefined
    client.disconnect()
    await server.close()
  }
})

it("names_the_sockets_it_may_still_be_known_by", async () => {
  await open()
  nextSocket()
  await settle(() => fire("connect"))
  nextSocket()
  await settle(() => fire("connect"))
  expect(reconnects().at(-1)).toMatchObject({
    automatic: true, previousSocketId: "socket-1", reconnectSocketIds: ["socket-2"],
  })
  await reconnected()

  // A new page of the same tab asks with the socket that was confirmed last, whatever the store holds.
  render(null)
  nextSocket()
  show()
  expect(reconnects().at(-1)).toMatchObject({ automatic: true, previousSocketId: "socket-3" })
  expect(reconnects().at(-1).reconnectSocketIds).toBeUndefined()
  expect(byId("answer-btn-1").disabled).toBe(true)
  await reconnected()
  expect(byId("answer-btn-1").disabled).toBe(false)
})

it.each([[undefined, 0], [1, 1]])("reports the ack latency only with a server sequence (%s)", async (serverSeq, reports) => {
  await open(choice({ serverSeq, serverNowMs: 1_700_000_000_000, answerDeadlineAtServerMs: 1_700_000_020_000 }))
  tap(byId("answer-btn-1"))
  await acknowledge(true)
  expect(emitted(EVENTS.METRICS.REPORT)).toHaveLength(reports)
})

it("counts_everyone_who_answered_without_a_time_limit", async () => {
  await open(choice({ timeLimit: false, time: 3600, totalPlayer: 4, answeredCount: 4 }))
  expect(text()).toContain("4 von 4 haben geantwortet")
  // Someone joined during the question.
  await settle(() => fire(EVENTS.GAME.TOTAL_PLAYERS, 6))
  await settle(() => fire(EVENTS.GAME.PLAYER_ANSWER, 5))
  expect(text()).toContain("5 von 6 haben geantwortet")
  await status(STATUS.WAIT, waiting)
  await reconnected({ alreadyAnswered: true, status: { name: STATUS.WAIT, data: waiting } })
  expect(text()).not.toContain("geantwortet")

  // The next game must not start with these numbers.
  act(() => Route.options.onLeave?.({ params: { gameId: "game" } } as never))
  expect(usePlayerStore.getState().totalPlayers).toBeNull()
  expect(usePhoneGame.getState()).toMatchObject({ own: null, answered: null, playerCount: null, synced: false })
})

it("counts_a_replayed_result_once_across_page_mounts", async () => {
  const count = () => JSON.parse(localStorage.getItem("rahoot_achievements") ?? "{}").speed_demon
  const replay = (current: number) => reconnected({
    alreadyAnswered: true, currentQuestion: { current, total: 6 },
    status: { name: STATUS.SHOW_RESULT, data: result({ correct: true, message: "game:correct", achievements: ["speed_demon"] }) },
  })
  show()
  await replay(3)
  expect(count()).toBe(1)
  render(null)
  act(() => {
    usePlayerStore.getState().reset()
    usePhoneGame.getState().reset()
  })
  show()
  await replay(3)
  expect(count()).toBe(1)
  await replay(4)
  expect(count()).toBe(2)
})

it("drops the previous question's pending answer when reconnecting in the next question", async () => {
  show()
  await reconnected({ currentQuestion: { current: 1, total: 6 } })
  tap(byId("answer-btn-1"))
  connect(false)
  connect(true)
  await reconnected({ currentQuestion: { current: 2, total: 6 }, status: { name: STATUS.SELECT_ANSWER, data: lake } })
  expect(answers()).toHaveLength(1)
  expect(useAnswerStore.getState().pendingAnswers).toEqual([])
  expect(byId("type-answer-input")).toMatchObject({ value: "", disabled: false })
  await acknowledge(false)
  expect(byId("type-answer-input").disabled).toBe(false)
  expect(text()).not.toContain("zu spät")
  expect(toast.error).not.toHaveBeenCalled()
})

it("a late rejection of the previous question leaves the current verdict visible", async () => {
  show()
  await reconnected({ currentQuestion: { current: 1, total: 6 } })
  tap(byId("answer-btn-1"))
  const previousId = answers()[0].data.clientMessageId
  await settle(() => fire(EVENTS.GAME.UPDATE_QUESTION, { current: 2, total: 6 }))
  await status(STATUS.SHOW_QUESTION, { question: "Weiter?", cooldown: 3 })
  await status(STATUS.SELECT_ANSWER, choice())

  tap(byId("answer-btn-1"))
  await status(STATUS.WAIT, waiting)
  await acknowledge(false)
  expect(text()).toContain("Deine Antwort kam zu spät.")
  const currentBoard = text()
  await acknowledge(false, previousId)
  expect(text()).toBe(currentBoard)
})

it("another_tab_locks_until_the_state_is_back", async () => {
  await open()
  await settle(() => fire(EVENTS.GAME.RESET, "errors:game.openedInOtherTab"))
  expect(text()).toContain("Du spielst in einem anderen Fenster.")
  expect(usePhoneGame.getState().synced).toBe(false)
  tap(button("Hier weiterspielen"))
  expect(reconnects().at(-1)).toMatchObject({ gameId: "game", automatic: false })
  expect(usePhoneGame.getState().synced).toBe(false)

  // A joker closed this question. Nothing was saved.
  await reconnected({ alreadyAnswered: true, skipped: true, status: { name: STATUS.WAIT, data: waiting } })
  expect(usePhoneGame.getState().synced).toBe(true)
  expect(text()).toContain("Schau nach vorn.")
  expect(has("answer-submitted")).toBe(false)
})

it("late_answer_is_a_board", async () => {
  await open()
  tap(byId("answer-btn-1"))
  await status(STATUS.WAIT, waiting)
  await acknowledge(false)
  expect(text()).toContain("Deine Antwort kam zu spät.")
  expect(toast.error).not.toHaveBeenCalled()

  await status(STATUS.SHOW_RESULT, result())
  expect(text()).toContain("Keine Antwort")
  expect(text()).toContain("Deine Antwort kam zu spät.")

  // It is about this question only.
  await settle(() => fire(EVENTS.GAME.UPDATE_QUESTION, { current: 3, total: 6 }))
  await status(STATUS.SHOW_QUESTION, { question: "Weiter?", cooldown: 3 })
  await status(STATUS.SELECT_ANSWER, choice())
  expect(byId("answer-btn-1").disabled).toBe(false)
  await status(STATUS.WAIT, waiting)
  expect(text()).not.toContain("zu spät")
})

it("an_answer_in_the_moment_of_a_pause_can_be_given_again", async () => {
  await open()
  tap(byId("answer-btn-1"))
  await status(STATUS.PAUSED)
  expect(text()).toContain("Kurze Pause.")
  await acknowledge(false)
  await status(STATUS.SELECT_ANSWER, choice())
  expect(byId("answer-btn-1").disabled).toBe(false)
  expect(text()).not.toContain("zu spät")
})

it("kicked_stays_on_a_board", async () => {
  await open()
  await settle(() => fire(EVENTS.GAME.RESET, "errors:game.kickedByManager"))
  expect(text()).toContain("Du bist nicht mehr dabei.")
  expect(navigate).not.toHaveBeenCalled()
  expect(toast.error).not.toHaveBeenCalled()
  tap(button("Neue PIN eingeben"))
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/" })
})

it.each([
  ["errors:game.managerDisconnected", "Das Spiel ist vorbei. Die Spielleitung hat es beendet."],
  ["errors:game.notFound", "Das Spiel ist vorbei."],
])("%s is a board during the game", async (reason, board) => {
  await open()
  await settle(() => fire(EVENTS.GAME.RESET, reason))
  expect(text()).toContain(board)
  expect(navigate).not.toHaveBeenCalled()
})

it("other_resets_lead_to_the_start_and_none_counts_after_the_end", async () => {
  show()
  await settle(() => fire(EVENTS.GAME.RESET, "errors:game.notFound"))
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/" })
  expect(toast.error).toHaveBeenCalledOnce()

  await reconnected({ status: { name: STATUS.FINISHED, data: { subject: "Geografie", top: [] } } })
  await settle(() => fire(EVENTS.GAME.RESET, "errors:game.kickedByManager"))
  expect(has("finale-container")).toBe(true)
  expect(navigate).toHaveBeenCalledOnce()
})

it("a_finale_without_its_data_still_opens", async () => {
  show()
  await reconnected({ status: { name: STATUS.FINISHED, data: {} } })
  expect(has("finale-container")).toBe(true)
})

it("team_board_after_ranking", async () => {
  await open()
  usePlayerStore.getState().setPlayer({ teamId: "yellow" })
  await status(STATUS.SHOW_RESULT, result())
  await settle(() => fire(EVENTS.GAME.TEAM_STANDING, { rank: 2, points: 31905, teamAhead: "red" }))
  expect(text()).toContain("Team Biber Zwischenstand, Platz 2 hinter Team Fuchs 31’905 Punkte")
  expect(text()).not.toContain("Keine Antwort")
  await status(STATUS.SHOW_PREPARED, { questionNumber: 3, totalAnswers: 2 })
  expect(text()).not.toContain("Zwischenstand")

  // After a reconnect the server repeats it on the waiting view.
  await reconnected({ status: { name: STATUS.WAIT, data: { text: "game:waitingToContinue" } } })
  await settle(() => fire(EVENTS.GAME.TEAM_STANDING, { rank: 1, points: 31905 }))
  expect(text()).toContain("Zwischenstand, Platz 1")
})

it("whoever_did_not_answer_sees_the_solution_as_its_tile", async () => {
  await open()
  await status(STATUS.SHOW_RESULT, result())
  expect(text()).toContain("Keine Antwort")
  expect(findAll((p) => /\bbg-answer-2\b/.test(String(p.className)))).not.toHaveLength(0)

  // After a reload the question is gone, and nothing is guessed.
  act(() => usePhoneGame.getState().reset())
  await reconnected({ status: { name: STATUS.SHOW_RESULT, data: result() } })
  expect(text()).toContain("Bern")
  expect(findAll((p) => /\bbg-answer-2\b/.test(String(p.className)))).toHaveLength(0)
})

it("the_time_was_up_also_when_the_result_beats_the_clock", async () => {
  await open(choice({ time: 5 }))
  await later(4300)
  await status(STATUS.SHOW_RESULT, result())
  expect(text()).toContain("Die Zeit war um.")

  // Shown early by the host: the clock had not run out.
  await settle(() => fire(EVENTS.GAME.UPDATE_QUESTION, { current: 3, total: 6 }))
  await status(STATUS.SHOW_QUESTION, { question: "Weiter?", cooldown: 3 })
  await status(STATUS.SELECT_ANSWER, choice({ time: 5 }))
  await later(2000)
  await status(STATUS.SHOW_RESULT, result())
  expect(text()).toContain("Keine Antwort")
  expect(text()).not.toContain("Die Zeit war um.")
})

it("a_tap_can_be_heard_and_felt", async () => {
  await open(choice({ type: "multiple-select" }))
  tap(byId("answer-btn-1"))
  expect(pop).toHaveBeenCalledTimes(1)
  expect(vibrate).toHaveBeenCalledTimes(1)
  tap(byId("multi-select-submit"))
  expect(vibrate).toHaveBeenCalledTimes(2)
  expect(answers()).toHaveLength(1)
  tap(byId("answer-btn-0"))
  expect(vibrate).toHaveBeenCalledTimes(2)
})

it("says_how_the_question_counts", async () => {
  await open()
  expect(text()).not.toMatch(/Zählt/)
  await status(STATUS.SELECT_ANSWER, choice({ bonus: true }))
  expect(text()).toContain("Zählt doppelt")
  await status(STATUS.SELECT_ANSWER, choice({ bonus: true, practice: true }))
  expect(text()).toContain("Zählt nicht")
  expect(text()).not.toContain("Zählt doppelt")
  await status(STATUS.SELECT_ANSWER, choice({ bonus: true, type: "poll" }))
  expect(text()).not.toMatch(/Zählt/)
})

it("mixes_the_steps_per_person_and_sends_the_authored_index", async () => {
  const options = ["Aarau", "Bern", "Chur", "Delsberg", "Engelberg", "Frauenfeld"]
  await open(choice({ type: "matching", answers: undefined, matchItems: [{ label: "Kanton Bern", options }, { label: "Jura", options }] }))
  const tiles = (step: number) => findAll((p) => String(p["data-testid"]).startsWith(`slot-option-${step}-`))
  const shown = (step: number) => tiles(step).map((p) => String([p.children as { props: { text: string } }].flat()[0].props.text))
  const order = shown(0)
  expect(order).not.toEqual(options)
  expect([...order].sort()).toEqual(options)
  await reconnected({ status: { name: STATUS.SELECT_ANSWER, data: usePlayerStore.getState().status!.data } })
  expect(shown(0)).toEqual(order)
  tap(tiles(0)[order.indexOf("Bern")])
  await later(400)
  tap(tiles(1)[shown(1).indexOf("Delsberg")])
  await later(400)
  tap(byId("slot-submit"))
  expect(answers()).toMatchObject([{ data: { answerText: "[1,3]" } }])
})

const pyramidPlayerStatus = {
  gameId: "game", teamId: "blue", stepCount: 9, rank: 1, score: 0, step: 1, delta: 0, answeredCount: 0, memberCount: 1,
  itemCounts: { skip: 0, pushDown: 0 }, targetTeamIds: [],
}

it("shows only new jokers on their result alongside a trophy, never over the team", async () => {
  show()
  await reconnected({ pyramidPlayerStatus, currentQuestion: { current: 5, total: 6 } })
  const data = result({ message: "game:correct", correct: true, points: 980, achievements: ["streak_3"] })
  await status(STATUS.SHOW_RESULT, data)
  const grant = { gameId: "game", teamId: "blue", itemId: "skip", newCount: 2 }
  await settle(() => fire(EVENTS.PLAYER.ITEM_GRANTED, grant))
  expect(text()).toContain("Neu: Überspringen 2")
  expect(text()).not.toContain("Ihr steht auf Stufe")
  await settle(() => fire(EVENTS.PLAYER.ITEM_GRANTED, { ...grant, itemId: "push-down" }))
  await settle(() => fire(EVENTS.PLAYER.ITEM_GRANTED, { ...grant, newCount: 3 }))
  expect(text()).toContain("Neue Trophäe")
  expect(text()).toContain("Neu: Überspringen 3, Zurückwerfen 2")
  expect(text()).not.toContain("Überspringen 2")
  expect(toast.success).not.toHaveBeenCalled()

  await reconnected({ currentQuestion: { current: 6, total: 6 }, status: { name: STATUS.SHOW_RESULT, data: result() },
    pyramidPlayerStatus: { ...pyramidPlayerStatus, itemCounts: { skip: 3, pushDown: 2 } } })
  expect(text()).toContain("Ihr steht auf Stufe 1 von 9")
  expect(text()).not.toMatch(/Überspringen|Zurückwerfen/)
})

it("keeps item results and a restored vote in the phone frame", async () => {
  show()
  await reconnected({ pyramidPlayerStatus })
  await settle(() => fire(EVENTS.PLAYER.ITEM_RESULT, { accepted: false, itemId: "skip" }))
  expect(text()).toContain("Überspringen hat nicht geklappt.")
  await settle(() => fire(EVENTS.PLAYER.ITEM_RESULT, { accepted: true, itemId: "push-down" }))
  expect(text()).toContain("Zurückwerfen eingesetzt!")
  await reconnected({ status: { name: STATUS.WAIT, data: waiting }, flowerBattleVote: { targetTeam: "red" } })
  expect(text()).toContain("Ziel bestätigt · Fuchs")
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).not.toHaveBeenCalled()
})

it("a_double_tap_on_an_answer_casts_no_team_vote", async () => {
  await open()
  await reconnected({ pyramidPlayerStatus })
  tap(byId("answer-btn-1"))
  await status(STATUS.WAIT, waiting)
  expect(text()).toContain("Wie sicher seid ihr?")
  tap(byId("pyramid-confidence-high"))
  expect(emitted(EVENTS.PLAYER.SELECT_CONFIDENCE)).toHaveLength(0)
  await later(350)
  tap(byId("pyramid-confidence-low"))
  expect(emitted(EVENTS.PLAYER.SELECT_CONFIDENCE)).toMatchObject([{ confidence: "low" }])
})

it("plugins_and_huds_still_mount", async () => {
  missing.vote = true
  await open()
  expect(plugin).toHaveBeenLastCalledWith({ status: STATUS.SELECT_ANSWER, data: choice() })
  await reconnected({ flowerBattlePlayerStatus: {
    gameId: "game", teamId: "yellow", questionIndex: 1, revision: "1", victoryResolved: false, isWinner: false,
    winnerTeamIds: [], activeEffects: [], growthStage: 8, maxGrowthStage: 10, sunPoints: 0,
  } })
  // The file of the vote is gone after an update. The question can still be answered.
  expect(byId("answer-btn-1").disabled).toBe(false)
  expect(reload).not.toHaveBeenCalled()
  const data = result({ correct: true, message: "game:correct", points: 977 })
  await status(STATUS.SHOW_RESULT, data)
  expect(plugin).toHaveBeenLastCalledWith({ status: STATUS.SHOW_RESULT, data })
  expect(text()).toContain("Eure Blüte: 8 von 10")
  expect(reload).toHaveBeenCalledOnce()
})
