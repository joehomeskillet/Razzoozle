import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { startLiveGame } from "../../../../../e2e/helpers/live-game"
import { contrastRatio } from "../../features/manager/components/console/contrast"

declare global {
  interface Window {
    __mountFixture: (name: string) => void
    __floatingToolbar?: boolean
    __displayPairCode: () => string | undefined
    __fireHealth: () => void
    __firePinError: () => void
    __fireGameStatus: (name: string, data: unknown) => void
    __fireSocketEvent: (name: string, data: unknown) => void
    __fireQuestionUpdate: (current: number, total: number) => void
    __firePlayerKicked: (playerId: string) => void
    __fireStartWarning: () => void
    __setManagerStatus: (name: string, data: unknown) => void
    __setWortartenDisabled: (disabled: boolean) => void
    __setWortartenDisabledTokens: (tokens: number[]) => void
    __showScoreToast: () => void
    __socketEmits: [string, unknown][]
  __worldPhase: (phase: string) => void
  __worldDeadline: number
  __syncWorldClock: () => void
  }
}

const entry = "game-overlays-focus-fixture"
let script: string
let styles = ""

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const bundle = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(
          new URL("../../../../common/src", import.meta.url),
        ),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry) return `\0${entry}`
          if (
            id === "@razzoozle/web/features/game/contexts/socket-context" ||
            id.endsWith("/contexts/socket-context") ||
            id.endsWith("/contexts/socket-context.tsx") ||
            id === "virtual:mock-socket-bus"
          ) {
            return "\0mock-socket-context"
          }
          if (
            id === "@razzoozle/web/lib/api" ||
            id.endsWith("/lib/api") ||
            id.endsWith("/lib/api.ts")
          ) {
            return "\0mock-api"
          }
          if (id === "@tanstack/react-router") {
            return "\0mock-router"
          }
          if (id.endsWith("/features/game/components/GameWrapper")) {
            return "\0stage-layout"
          }
        },
        load(id) {
          // No route turns the floating toolbar on. Only the layout is chosen here,
          // page, toolbar and dialog are the real ones.
          if (id === "\0stage-layout") {
            return `
              import { createElement } from "react"
              import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper/GameWrapper"
              export default (props) => createElement(GameWrapper, window.__floatingToolbar
                ? { ...props, presenterLayout: "experience-immersive" }
                : props)
            `
          }
          if (id === "\0mock-router") {
            return `
              import { useEffect, useRef, useState } from "react"
              export function createFileRoute() { return (options) => options }
              export function useNavigate() { return () => {} }
              export function useParams() { return { gameId: "game-1" } }
              export function useSearch() { return {} }
              export function useBlocker(opts = {}) {
                const [status, setStatus] = useState("idle")
                const optsRef = useRef(opts)
                optsRef.current = opts
                useEffect(() => {
                  const onPopState = () => {
                    if (optsRef.current.disabled) return
                    if (optsRef.current.shouldBlockFn && !optsRef.current.shouldBlockFn({ action: "BACK" })) return
                    setStatus("blocked")
                  }
                  window.addEventListener("popstate", onPopState)
                  return () => window.removeEventListener("popstate", onPopState)
                }, [])
                return {
                  status,
                  reset: () => setStatus("idle"),
                  proceed: () => setStatus("idle"),
                }
              }
            `
          }
          if (id === "\0mock-socket-context") {
            return `
              import { useEffect } from "react"
              const listeners = new Map()
              export const emitLog = []
              export function fireSocketEvent(event, payload) {
                for (const cb of listeners.get(event) ?? []) cb(payload)
              }
              export const socketClient = {
                id: "sock-1",
                connected: true,
                sendBuffer: [],
                emit: (ev, data) => emitLog.push([ev, data]),
                timeout: () => ({
                  emit: (ev, data, ack) => {
                    socketClient.emit(ev, data)
                    ack(null, true)
                  },
                }),
                on: (ev, cb) => {
                  if (!listeners.has(ev)) listeners.set(ev, new Set())
                  listeners.get(ev).add(cb)
                },
                off: (ev, cb) => listeners.get(ev)?.delete(cb),
              }
              export function useClockSync() {}
              export function useSocket() {
                return {
                  isConnected: true,
                  clientId: "client-1",
                  socket: socketClient,
                }
              }
              export function useEvent(event, handler) {
                useEffect(() => {
                  if (!listeners.has(event)) listeners.set(event, new Set())
                  listeners.get(event).add(handler)
                  return () => listeners.get(event)?.delete(handler)
                }, [event, handler])
              }
            `
          }
          if (id === "\0mock-api") {
            return `
              export async function fetchWithAuth() {
                return new Response(JSON.stringify([
                  { emoji: "🐱", label: "katze" },
                  { emoji: "🐶", label: "hund" },
                ]), { status: 200, headers: { "content-type": "application/json" } })
              }
            `
          }
          if (id !== `\0${entry}`) return
          return `
            import { createElement, useState } from "react"
            import { createRoot } from "react-dom/client"
            import "@razzoozle/web/index.css"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import WortartenPicker from "@razzoozle/web/features/game/components/answers/WortartenPicker"
            import DisplayControl from "@razzoozle/web/features/manager/components/DisplayControl"
            import SimControl from "@razzoozle/web/features/manager/components/SimControl"
            import DisplayStatusCard from "@razzoozle/web/features/manager/components/DisplayStatusCard"
            import LowLatencyHealth from "@razzoozle/web/features/game/components/LowLatencyHealth"
            import RejoinQrDialog from "@razzoozle/web/features/game/components/GameWrapper/RejoinQrDialog"
            import FlowerPowerupVote from "@razzoozle/web/features/game/components/player/FlowerPowerupVote"
            import TargetTeamVote from "@razzoozle/web/features/game/components/player/TargetTeamVote"
            import PyramidConfidenceSelector from "@razzoozle/web/features/game/components/player/PyramidConfidenceSelector"
            import PyramidItemButtons from "@razzoozle/web/features/game/items/PyramidItemButtons"
            import EmojiPinInput from "@razzoozle/web/features/game/components/join/EmojiPinInput"
            import PlayerNameSelect from "@razzoozle/web/features/game/components/join/PlayerNameSelect"
            import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
            import Toaster from "@razzoozle/web/components/Toaster"
            import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
            import AvatarPicker from "@razzoozle/web/features/game/components/join/AvatarPicker"
            import FlowerBattlePlayerStatus from "@razzoozle/web/experiences/flower-battle/FlowerBattlePlayerStatus"
            import PyramidPlayerStatus from "@razzoozle/web/experiences/pyramid/PyramidPlayerStatus"
            import DeepSeaPlayerStatus from "@razzoozle/web/features/game/components/player/DeepSeaPlayerStatus"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
            import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
            import { emitLog, fireSocketEvent } from "virtual:mock-socket-bus"
            import { EVENTS } from "@razzoozle/common/constants"
            import { STATUS } from "@razzoozle/common/types/game/status"
            import Room from "@razzoozle/web/features/game/components/states/Room"
            import JoinRoom from "@razzoozle/web/features/game/components/join/Room"
            import { Route as PlayerGameRoute } from "@razzoozle/web/pages/party/$gameId"
            import { Route as ManagerGameRoute } from "@razzoozle/web/pages/party/manager/$gameId"

            await i18n.changeLanguage("de")
            await loadRouteTranslations("/party/manager/game-1")

            function WortartenHarness() {
              const [value, setValue] = useState({ choices: [null, null], openTokenIndex: null })
              const [disabled, setDisabled] = useState(false)
              const [disabledTokens, setDisabledTokens] = useState([])
              window.__setWortartenDisabled = setDisabled
              window.__setWortartenDisabledTokens = setDisabledTokens
              return createElement("div", { "data-audience": "player", tabIndex: -1 },
                createElement(WortartenPicker, {
                  value,
                  onChange: setValue,
                  onSubmit: () => {},
                  disabled,
                  disabledTokens,
                  tokens: ["Heute", "regnet"],
                  posSet: ["Adverb", "Verb"],
                }),
              )
            }

            function RejoinPauseHarness() {
              const statusName = useManagerStore((s) => s.status?.name ?? null)
              return createElement(RejoinQrDialog, { inviteCode: "123456", statusName })
            }

            function LiveRegionsHarness() {
              const [showScore, setShowScore] = useState(false)
              window.__showScoreToast = () => setShowScore(true)
              return createElement("div", null,
                createElement(Toaster),
                createElement(ScoreToast, { correct: true, points: 100, visible: showScore }),
                createElement(AvatarPicker),
                createElement(FlowerBattlePlayerStatus, {
                  status: {
                    gameId: "game-1",
                    revision: "1",
                    questionIndex: 0,
                    teamId: "red",
                    growthStage: 4,
                    maxGrowthStage: 10,
                    sunPoints: 2,
                    activeEffects: [],
                    victoryResolved: false,
                    winnerTeamIds: [],
                    isWinner: false,
                  },
                  season: {
                    mode: "balanced",
                    current: "winter",
                    activeWeather: { kind: "snow", roundsRemaining: 2 },
                  },
                }),
                createElement(PyramidPlayerStatus, {
                  teamState: {
                    teamId: "red",
                    name: "Rot",
                    rank: 1,
                    score: 450,
                    step: 4,
                    delta: 25,
                    answeredCount: 2,
                    memberCount: 3,
                  },
                }),
                createElement(DeepSeaPlayerStatus, {
                  playerState: {
                    playerId: "fish-1",
                    name: "Finn der Fisch",
                    avatar: "fish-01",
                    teamId: undefined,
                    rank: 3,
                    score: 150,
                    streak: 2,
                    answered: true,
                    progress: 0.65,
                  },
                }),
              )
            }

            function ToolbarHarness() {
              return createElement("div", { className: "flex gap-2" },
                createElement(DisplayControl),
                createElement(SimControl),
                createElement(DisplayStatusCard),
                createElement(LowLatencyHealth),
                createElement(RejoinQrDialog, { inviteCode: "123456", statusName: STATUS.WAIT }),
                createElement("button", { type: "button", "data-testid": "outside-toolbar-btn" }, "Outside"),
              )
            }

            function VoteHarness({ mode, board = false }) {
              const [open, setOpen] = useState(false)
              const [targetDeadline] = useState(() => Date.now() + 12_000)
              const phase = usePlayerStore(s => s.status)?.name
              return createElement("div", { "data-audience": "player", "data-phase": phase, tabIndex: -1, className: board ? "flex h-dvh flex-col" : undefined },
                createElement("button", {
                  type: "button",
                  "data-testid": "open-vote-btn",
                  onClick: () => setOpen(true),
                }, "Open Vote"),
                (open || board) && mode === "powerup" && createElement(FlowerPowerupVote, {
                  board,
                  mode: "flowerBattle",
                  offer: open ? {
                    id: "offer-1",
                    offerType: "fertilizer,sunbeam,umbrella_shield",
                    expiresAt: board ? window.__worldDeadline : Date.now() + 30_000,
                  } : null,
                }),
                open && mode === "target" && createElement(TargetTeamVote, {
                  board,
                  mode: "flowerBattle",
                  selection: {
                    offerId: "offer-1",
                    optionId: "acid_rain",
                    selectedAtServerMs: Date.now(),
                    targetVote: {
                    deadlineAtServerMs: board ? window.__worldDeadline ?? targetDeadline : Date.now() + 30_000,
                      candidates: [
                        { teamId: "red", shielded: false, selectable: true },
                        { teamId: "blue", shielded: board, selectable: true },
                        { teamId: "green", shielded: false, selectable: !board },
                      ],
                    },
                  },
                }),
                open && mode === "confidence" && createElement(PyramidConfidenceSelector, { board }),
              )
            }

            function PyramidHarness({ board = false }) {
              return createElement("div", { "data-audience": "player", tabIndex: -1, className: board ? "flex h-dvh flex-col" : undefined },
                createElement(PyramidItemButtons, { phase: STATUS.SELECT_ANSWER, board }),
              )
            }

            function EmojiHarness() {
              const [pin, setPin] = useState(["🐱", "🐶", "🐭", "🐹"])
              const [joinClicks, setJoinClicks] = useState(0)
              return createElement("div", null,
                createElement("input", { id: "before-emoji", type: "text", "aria-label": "Before" }),
                createElement(EmojiPinInput, { value: pin, onChange: setPin }),
                createElement("button", {
                  id: "after-emoji", type: "button",
                  onClick: () => setJoinClicks((count) => count + 1),
                }, "Beitreten (" + joinClicks + ")"),
              )
            }

            function NameSelectHarness() {
              const [val, setVal] = useState(null)
              return createElement(PlayerNameSelect, {
                roster: [
                  { studentId: 1, displayName: "Anna", alreadyJoined: false },
                  { studentId: 2, displayName: "Bruno", alreadyJoined: false },
                ],
                value: val,
                onChange: setVal,
              })
            }

            window.__displayPairCode = () =>
              emitLog.find(([event]) => event === EVENTS.DISPLAY.PAIR)?.[1].code

            window.__fireHealth = () => {
              fireSocketEvent(EVENTS.METRICS.HEALTH, {
                rtt: { p50: 10, p95: 20, count: 1 },
                clockOffset: { p50: 0, p95: 0, count: 1 },
                answerAck: { p50: 5, p95: 10, count: 1 },
                reconnectCount: 0,
                rejected: {},
              })
            }

            window.__fireGameStatus = (name, data) => {
              fireSocketEvent(EVENTS.GAME.STATUS, { name, data })
            }
            window.__fireQuestionUpdate = (current, total) => {
              fireSocketEvent(EVENTS.GAME.UPDATE_QUESTION, { current, total })
            }

            window.__socketEmits = emitLog
            window.__worldPhase = (phase) => usePlayerStore.getState().setStatus(phase, {})
            window.__syncWorldClock = () => useLowLatencyStore.getState().setOffset(Date.now() - performance.now(), 0)
            window.__fireSocketEvent = fireSocketEvent
            window.__firePinError = () => {
              fireSocketEvent(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound")
            }

            window.__firePlayerKicked = (playerId) => {
              fireSocketEvent(EVENTS.MANAGER.PLAYER_KICKED, playerId)
            }

            window.__fireStartWarning = (reason = "teamSetupIncomplete") => {
              fireSocketEvent(EVENTS.MANAGER.START_WARNING, { reason })
            }

            window.__setManagerStatus = (name, data = {}) => {
              useManagerStore.setState({ status: { name, data } })
            }

            let root = null
            window.__mountFixture = (name) => {
              if (root) root.unmount()
              const container = document.getElementById("root")
              root = createRoot(container)
              localStorage.setItem("player_token:game-1", "tok-1")
              useManagerStore.getState().reset()
              useManagerStore.setState({ gameId: "game-1", inviteCode: "123456" })
              usePlayerStore.getState().reset()
              if (name !== "pin") usePlayerStore.getState().join("game-1")
              useQuestionStore.setState({ questionStates: { current: 1, total: 3 } })

              if (name === "pin") {
                root.render(createElement(JoinRoom))
              } else if (name === "wortarten") {
                root.render(createElement(WortartenHarness))
              } else if (name === "toolbar") {
                root.render(createElement(ToolbarHarness))
              } else if (name === "powerup-vote") {
                root.render(createElement(VoteHarness, { mode: "powerup" }))
              } else if (name === "target-vote") {
                root.render(createElement(VoteHarness, { mode: "target" }))
              } else if (name.startsWith("vote-board-")) {
                root.render(createElement(VoteHarness, { mode: name.slice(11), board: true }))
              } else if (name === "pyramid" || name === "pyramid-board") {
                usePlayerStore.getState().hydratePyramidPlayerStatus({
                  gameId: "game-1",
                  teamId: "blue",
                  stepCount: 9,
                  rank: 1,
                  score: 0,
                  step: 0,
                  delta: 0,
                  answeredCount: 0,
                  memberCount: 1,
                  itemCounts: { skip: 1, pushDown: 1 },
                  targetTeamIds: ["red"],
                }, "game-1")
                root.render(createElement(PyramidHarness, { board: name === "pyramid-board" }))
              } else if (name === "emoji") {
                root.render(createElement(EmojiHarness))
              } else if (name === "name-select") {
                root.render(createElement(NameSelectHarness))
              } else if (name === "lang") {
                root.render(createElement(LanguageSwitcher))
              } else if (name === "room") {
                useManagerStore.getState().setPlayers([
                  { id: "p1", clientId: "c1", username: "Alice", points: 0, streak: 0, connected: true },
                ])
                root.render(createElement(Room, {
                  data: { text: "game:waitingForPlayers", inviteCode: "123456" },
                }))
              } else if (name === "player-leave" || name === "player-leave-wortarten") {
                usePlayerStore.getState().setPlayer({ username: "Ada", points: 0 })
                usePlayerStore.getState().setStatus(STATUS.SELECT_ANSWER, {
                  question: "Was ist richtig?",
                  answers: ["Alpha", "Beta"],
                  time: 30,
                  totalPlayer: 1,
                  type: "choice",
                  ...(name === "player-leave-wortarten" && {
                    answers: [],
                    type: "wortarten",
                    tokens: ["Heute", "regnet"],
                    posSet: ["Adverb", "Verb"],
                  }),
                })
                root.render(createElement(PlayerGameRoute.component))
              } else if (name === "manager-exit") {
                useManagerStore.setState({
                  gameId: "game-1",
                  inviteCode: "123456",
                  status: { name: STATUS.WAIT, data: { text: "game:waitingForPlayers" } },
                })
                root.render(createElement(ManagerGameRoute.component))
              } else if (name === "manager-room") {
                useManagerStore.setState({
                  gameId: "game-1",
                  inviteCode: "123456",
                  players: [
                    { id: "p1", clientId: "c1", username: "Alice", points: 0, streak: 0, connected: true },
                  ],
                  status: { name: STATUS.SHOW_ROOM, data: { text: "game:waitingForPlayers", inviteCode: "123456" } },
                })
                root.render(createElement(ManagerGameRoute.component))
              } else if (name === "rejoin-pause") {
                useManagerStore.setState({
                  gameId: "game-1",
                  inviteCode: "123456",
                  status: { name: STATUS.PAUSED, data: {} },
                })
                root.render(createElement(RejoinPauseHarness))
              } else if (name === "live-regions") {
                usePlayerStore.getState().setPlayer({ username: "Ada", points: 0 })
                root.render(createElement(LiveRegionsHarness))
              }
            }
          `
        },
      },
    ],
    build: {
      write: false,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) {
    throw new Error("Expected a build output for the overlays fixture")
  }
  const jsChunk = bundle.output.find((o) => o.type === "chunk")
  if (!jsChunk || jsChunk.type !== "chunk") {
    throw new Error("Expected a JavaScript bundle for the overlays fixture")
  }
  const cssAsset = bundle.output.find(
    (o) => o.type === "asset" && o.fileName.endsWith(".css"),
  )
  styles = cssAsset && cssAsset.type === "asset" ? String(cssAsset.source) : ""
  script = jsChunk.code
})

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => console.error("PAGEERROR:", err))
  await page.route("https://overlay-fixture.invalid/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<style>${styles}</style><div id="root"></div>`,
    }),
  )
  await page.goto("https://overlay-fixture.invalid/")
  await page.addScriptTag({ type: "module", content: script })
})

for (const inputMethod of ["keyboard", "text insertion"] as const) {
  test(`PIN retry advances past unchanged digits using ${inputMethod}`, async ({ page }) => {
    await page.evaluate(() => window.__mountFixture("pin"))
    const first = page.getByTestId("pin-input-digit-0")
    await first.click()
    await page.keyboard.type("123456")
    await page.evaluate(() => window.__firePinError())
    await expect(page.locator("[data-selected-all=true]")).toHaveCount(6)
    await first.click()
    for (const digit of "193456") {
      if (inputMethod === "keyboard") await page.keyboard.press(digit)
      else await page.keyboard.insertText(digit)
    }
    const joins = await page.evaluate(() =>
      window.__socketEmits.filter(([event]) => event === "player:join"),
    )
    expect(joins).toEqual([["player:join", "123456"], ["player:join", "193456"]])
  })
}

for (const [width, height, deviceScaleFactor] of [[375, 667, 2], [390, 844, 3], [440, 956, 3]]) {
  test.describe(`${width}×${height}, DPR ${deviceScaleFactor}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor })

    test("long word and idea fit the live player reveal", async ({ page }) => {
      await openPlayerGame(page, "player-leave")

      const word = "Rechtsschutzversicherungsgesellschaften"
      for (const [index, [type, answer, message]] of [
        ["word-cloud", word, "game:wordCloud.thanks"],
        ["brainstorm", word.repeat(2), "game:brainstorm.thanks"],
      ].entries()) {
        await page.evaluate(({ type, current }) => {
          window.__fireQuestionUpdate(current, 3)
          window.__fireGameStatus("SELECT_ANSWER", {
            question: "Was fällt dir ein?", answers: [], type, time: 30, totalPlayer: 1,
          })
        }, { type, current: index + 1 })
        await page.getByTestId(`${type}-input`).fill(answer)
        await page.getByTestId(`${type}-submit`).click()
        const submission = await page.evaluate(() =>
          window.__socketEmits.filter(([event]) => event === "player:selectedAnswer").at(-1),
        )
        expect(submission).toMatchObject(["player:selectedAnswer", { data: { answerText: answer } }])
        await page.evaluate(({ answer, message }) => window.__fireGameStatus("SHOW_RESULT", {
          correct: false, message, points: 0, myPoints: 0, rank: 1,
          poll: true, textResponses: { [answer]: 1 },
        }), { answer, message })

        const result = page.getByTestId("answer-result")
        const own = result.getByText(answer).first()
        await expect(own).toBeInViewport({ ratio: 1 })
        await expect.poll(() => own.evaluate((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const { left, right } = range.getBoundingClientRect()
          return left >= 0 && right <= window.innerWidth
        }), { message: `${type}: the own answer fits the viewport` }).toBe(true)
      }
    })
  })
}

test("WortartenPicker desktop popover: focuses first option after becoming visible, restores focus on Escape, selection, and token switch", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("wortarten"))

  const token0 = page.getByTestId("wortarten-token-0")
  const token1 = page.getByTestId("wortarten-token-1")
  await token0.focus()
  await page.keyboard.press("Enter")

  const popover = page.getByTestId("wortarten-popover")
  await expect(popover).toBeVisible()
  await expect(page.getByTestId("wortarten-pos-0-Adverb")).toBeFocused()

  // Escape closes popover and returns focus to token 0.
  await page.keyboard.press("Escape")
  await expect(popover).toHaveCount(0)
  await expect(token0).toBeFocused()

  // Reopen via keyboard and select option with Enter -> closes & returns focus to token 0.
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("wortarten-pos-0-Adverb")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(popover).toHaveCount(0)
  await expect(token0).toBeFocused()

  // Open token 0, then click token 1 directly -> focus moves to token 1's first option.
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("wortarten-pos-0-Adverb")).toBeFocused()
  await token1.click()
  await expect(page.getByTestId("wortarten-pos-1-Adverb")).toBeFocused()
})

test("WortartenPicker mobile bottom sheet: focuses first option on open and restores focus on Escape, close button, and selection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.evaluate(() => window.__mountFixture("wortarten"))

  const token0 = page.getByTestId("wortarten-token-0")
  await token0.focus()
  await page.keyboard.press("Enter")

  const sheet = page.getByTestId("wortarten-sheet")
  await expect(sheet).toBeVisible()
  await expect(page.getByTestId("wortarten-pos-0-Adverb")).toBeFocused()

  // Escape closes sheet and returns focus to token 0.
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(token0).toBeFocused()

  // Reopen and close via X button -> returns focus to token 0.
  await page.keyboard.press("Enter")
  await expect(sheet).toBeVisible()
  await sheet.getByRole("button").first().click()
  await expect(sheet).toHaveCount(0)
  await expect(token0).toBeFocused()

  // Reopen and pick an option -> returns focus to token 0.
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("wortarten-pos-0-Adverb")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(sheet).toHaveCount(0)
  await expect(token0).toBeFocused()
})

test.describe("WortartenPicker bottom sheet on a phone", () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, deviceScaleFactor: 2 })

  test("a tap on the next word opens it while the sheet still fades out", async ({ page }) => {
    // A slow phone stays in the fade for longer than the 120 ms it is set to.
    await page.addStyleTag({ content: '[data-state="closed"] { animation-duration: 3s !important }' })
    await page.evaluate(() => window.__mountFixture("wortarten"))
    await page.getByTestId("wortarten-token-0").tap()
    await page.getByTestId("wortarten-pos-0-Adverb").tap()
    await expect(page.getByTestId("wortarten-sheet")).toHaveAttribute("data-state", "closed")
    await page.getByTestId("wortarten-token-1").tap()
    await page.getByTestId("wortarten-pos-1-Verb").tap()
    await expect(page.getByTestId("wortarten-token-0")).toContainText("Adverb")
    await expect(page.getByTestId("wortarten-token-1")).toContainText("Verb")
  })

  test("a tap beside the sheet closes it", async ({ page }) => {
    await page.evaluate(() => window.__mountFixture("wortarten"))
    await page.getByTestId("wortarten-token-0").tap()
    await expect(page.getByTestId("wortarten-sheet")).toBeVisible()
    await page.touchscreen.tap(187, 40)
    await expect(page.getByTestId("wortarten-sheet")).toHaveCount(0)
  })

  test("the last options keep clear of the screen edge without a safe area", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.evaluate(() => window.__mountFixture("wortarten"))
    await page.getByTestId("wortarten-token-0").tap()
    await expect
      .poll(async () => {
        const box = await page.getByTestId("wortarten-pos-0-Verb").boundingBox()
        return box ? 667 - box.y - box.height : 0
      })
      .toBeGreaterThanOrEqual(16)
  })
})

test("SimControl popover: focuses count input on open and restores focus on Escape and Enter submit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  const simTrigger = page.getByRole("button", { name: /Bots/i })
  await simTrigger.focus()
  await page.keyboard.press("Enter")
  const simDialog = page.locator("#sim-control-popover")
  await expect(simDialog).toBeVisible()
  await expect(page.locator("#sim-control-count")).toBeFocused()
  const add = simDialog.getByRole("button", { name: "Hinzufügen" })
  await expect(add).toBeVisible()
  expect(await simDialog.evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true)
  expect(await add.evaluate((button) => {
    const text = document.createRange()
    text.selectNodeContents(document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode()!)
    return text.getClientRects().length
  })).toBe(1)
  await page.keyboard.press("Escape")
  await expect(simDialog).toHaveCount(0)
  await expect(simTrigger).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(page.locator("#sim-control-count")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(simDialog).toHaveCount(0)
  await expect(simTrigger).toBeFocused()
  await expect(simTrigger).toBeFocused()
})

test("DisplayControl popover: focuses input on open, handles Escape from trigger, restores focus without stealing outside clicks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  const displayTrigger = page.locator('button[aria-controls="display-control-popover"]')
  await displayTrigger.focus()
  await page.keyboard.press("Enter")
  const displayDialog = page.locator("#display-control-popover")
  await expect(displayDialog).toBeVisible()
  await expect(displayDialog.locator("input")).toBeFocused()
  // Back past the copy button and display link to the trigger.
  await page.keyboard.press("Shift+Tab")
  await expect(displayDialog.getByRole("button", { name: "Kopieren" })).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(displayDialog.getByRole("link")).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(displayTrigger).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(displayDialog).toHaveCount(0)
  await expect(displayTrigger).toBeFocused()

  // Clicking outside DisplayControl on another button must NOT steal focus back to DisplayControl
  await page.keyboard.press("Enter")
  await expect(displayDialog).toBeVisible()
  const outsideBtn = page.getByTestId("outside-toolbar-btn")
  await outsideBtn.click()
  await expect(displayDialog).toHaveCount(0)
  await expect(outsideBtn).toBeFocused()
})

test("DisplayControl and SimControl close when the focus moves on to another control", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  for (const id of ["display-control-popover", "sim-control-popover"]) {
    const trigger = page.locator(`button[aria-controls="${id}"]`)
    const popover = page.locator(`#${id}`)
    await trigger.focus()
    await page.keyboard.press("Enter")
    await expect(popover.locator("input")).toBeFocused()

    // Forward out of the popover, whatever number of controls it holds.
    for (let i = 0; i < 6 && (await popover.count()) > 0; i += 1) {
      await page.keyboard.press("Tab")
    }
    await expect(popover).toHaveCount(0)
    await expect(trigger).not.toBeFocused()
    await expect(page.locator("button:focus")).toHaveCount(1)

    // Backward past the trigger, except for the first control of the page.
    if (id === "display-control-popover") continue
    await trigger.focus()
    await page.keyboard.press("Enter")
    await expect(popover.locator("input")).toBeFocused()
    await page.keyboard.press("Shift+Tab")
    await expect(popover).toBeVisible()
    await page.keyboard.press("Shift+Tab")
    await expect(popover).toHaveCount(0)
    await expect(trigger).not.toBeFocused()
  }
})

test("DisplayControl stays open when its text is clicked", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  await page.locator('button[aria-controls="display-control-popover"]').click()
  const popover = page.locator("#display-control-popover")
  await expect(popover.locator("input")).toBeFocused()
  await popover.locator("p").first().click()
  await expect(popover).toBeVisible()
})

test("DisplayControl pairs when a button click blurs the input without moving focus", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  await page.locator('button[aria-controls="display-control-popover"]').click()
  const popover = page.locator("#display-control-popover")
  await popover.locator("input").fill("abc123")
  const pairButton = popover.getByRole("button", { name: "Koppeln" })
  // Safari can blur the input on mousedown without focusing the clicked button.
  await pairButton.evaluate((button) => {
    button.addEventListener("mousedown", (event) => {
      event.preventDefault()
      if (document.activeElement instanceof HTMLInputElement) {
        document.activeElement.blur()
      }
    }, { once: true })
  })

  await pairButton.click()
  await expect.poll(() => page.evaluate(() => window.__displayPairCode())).toBe("ABC123")
})

test("Toolbar popovers close when the window blurs", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  for (const id of [
    "display-control-popover",
    "sim-control-popover",
    "display-status-popover",
    "low-latency-health-popover",
  ]) {
    if (id === "low-latency-health-popover") await page.evaluate(() => window.__fireHealth())
    const trigger = page.locator(`button[aria-controls="${id}"]`)
    const popover = page.locator(`#${id}`)
    await trigger.focus()
    await page.keyboard.press("Enter")
    await expect(popover).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new FocusEvent("blur")))
    await expect(popover).toHaveCount(0)
  }
})

test("DisplayStatusCard and RejoinQrDialog", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  // DisplayStatusCard
  const statusTrigger = page.locator('button[aria-controls="display-status-popover"]')
  await statusTrigger.focus()
  await page.keyboard.press("Enter")
  await expect(page.locator("#display-status-popover")).toBeVisible()
  await expect(page.locator("#display-status-popover")).toBeFocused()
  await expect(page.locator("#display-status-popover")).toHaveCSS("outline-style", "none")
  await page.keyboard.press("Escape")
  await expect(page.locator("#display-status-popover")).toHaveCount(0)
  await expect(statusTrigger).toBeFocused()

  // RejoinQrDialog
  const qrTrigger = page.getByRole("button", { name: /Wieder rein/i })
  await qrTrigger.focus()
  await page.keyboard.press("Enter")
  const qrDialog = page.getByRole("alertdialog")
  await expect(qrDialog).toBeVisible()
  await expect(qrDialog.getByRole("button").first()).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(qrDialog).toHaveCount(0)
  await expect(qrTrigger).toBeFocused()
})

test("LowLatencyHealth popover: exposes aria-expanded, closes on Escape and outside click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))
  await page.waitForTimeout(50)
  await page.evaluate(() => window.__fireHealth())

  const healthTrigger = page.getByRole("button", { name: /Schnellmodus/i })
  await expect(healthTrigger).toBeVisible()
  await healthTrigger.focus()
  await page.keyboard.press("Enter")
  await expect(healthTrigger).toHaveAttribute("aria-expanded", "true")
  await expect(page.locator("#low-latency-health-popover")).toBeFocused()
  await expect(page.locator("#low-latency-health-popover")).toHaveCSS("outline-style", "none")
  await page.keyboard.press("Escape")
  await expect(healthTrigger).toHaveAttribute("aria-expanded", "false")
  await expect(healthTrigger).toBeFocused()

  // Outside click closes popover without stealing focus from clicked control
  await page.keyboard.press("Enter")
  await expect(healthTrigger).toHaveAttribute("aria-expanded", "true")
  const outsideBtn = page.getByTestId("outside-toolbar-btn")
  await outsideBtn.click()
  await expect(healthTrigger).toHaveAttribute("aria-expanded", "false")
  await expect(outsideBtn).toBeFocused()
})

test("Vote dialogs (FlowerPowerupVote, TargetTeamVote) and PyramidItemTargetPicker", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })

  // FlowerPowerupVote
  await page.evaluate(() => window.__mountFixture("powerup-vote"))
  await page.getByTestId("open-vote-btn").click()
  const powerupDialog = page.getByTestId("flb-powerup-vote")
  await expect(powerupDialog).toBeVisible()
  await expect(powerupDialog).toBeFocused()
  const radios = powerupDialog.getByRole("radio")
  await page.keyboard.press("Tab")
  await expect(radios.first()).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(radios.nth(1)).toBeFocused()
  await expect(radios.nth(1)).toBeChecked()
  await page.keyboard.press("Tab")
  await expect(powerupDialog.getByTestId("flb-powerup-submit")).toBeFocused()
  await expect(powerupDialog.getByTestId("flb-powerup-submit")).toBeEnabled()
  await page.keyboard.press("Escape")
  await expect(powerupDialog).toHaveCount(0)
  await expect(page.locator('[data-audience="player"]')).toBeFocused()

  // TargetTeamVote
  await page.evaluate(() => window.__mountFixture("target-vote"))
  await page.getByTestId("open-vote-btn").click()
  const targetDialog = page.getByTestId("flb-target-vote")
  await expect(targetDialog).toBeVisible()
  await expect(targetDialog).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(targetDialog).toHaveCount(0)
  await expect(page.locator('[data-audience="player"]')).toBeFocused()

  // PyramidItemTargetPicker
  await page.evaluate(() => window.__mountFixture("pyramid"))
  const pushDownBtn = page.getByTestId("pyramid-item-btn-push-down")
  await pushDownBtn.focus()
  await page.keyboard.press("Enter")
  const picker = page.getByTestId("pyramid-item-target-picker")
  await expect(picker).toBeVisible()
  const cancelPickerBtn = picker.getByRole("button", { name: /Abbrechen/i })
  await expect(cancelPickerBtn).toBeFocused()
  await cancelPickerBtn.click()
  await expect(picker).toHaveCount(0)
  await expect(pushDownBtn).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(picker).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(picker).toHaveCount(0)
  await expect(pushDownBtn).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(picker).toBeVisible()
  await page.getByTestId("flb-target-option-red").click()
  await expect(picker).toHaveCount(0)
  await expect(pushDownBtn).toBeDisabled()
  await expect(page.locator('[data-audience="player"]')).toBeFocused()
})

// A board that opens under the finger ignores taps for this long (VoteBoard).
const PICKS_START_MS = 300

for (const offerAt of [0, 4_000]) {
  test(`vote_opens_three_seconds_after_result (offer at ${offerAt} ms)`, async ({ page }) => {
    const time = new Date()
    await page.clock.install({ time })
    await page.clock.pauseAt(new Date(+time + 1_000))
    await page.evaluate(() => {
      window.__mountFixture("vote-board-powerup")
      window.__worldPhase("SHOW_RESULT")
      window.__worldDeadline = Date.now() + 11_000
    })
    const board = page.getByTestId("flb-powerup-vote")
    const showOffer = () => page.getByTestId("open-vote-btn").evaluate(button => (button as HTMLButtonElement).click())
    if (offerAt === 0) {
      await showOffer()
      await expect(board).toHaveCount(0)
      await page.clock.runFor(3_000)
    } else {
      await page.clock.runFor(offerAt)
      await showOffer()
    }
    await expect(board.getByRole("timer")).toHaveText(offerAt ? "7" : "8")
    const option = board.getByTestId("flb-powerup-option-fertilizer")
    await expect(board.getByRole("heading")).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(option).toBeFocused()
    await page.clock.runFor(PICKS_START_MS - 1)
    await page.keyboard.press("Enter")
    expect(await page.evaluate(() => window.__socketEmits)).toEqual([])
    await page.clock.runFor(1)
    await page.keyboard.press("Enter")
    const emit = () => page.evaluate(() => window.__socketEmits.at(-1)!)
    const [event, payload] = await emit()
    expect(event).toBe("player:flowerBattle:submitPowerupVote")
    expect(payload).toMatchObject({ optionIndex: 0, offerId: "offer-1" })
    await page.evaluate((vote) => window.__fireSocketEvent("game:flowerBattle:powerupVoteAck", vote),
      { ...payload as object, accepted: false, reason: "invalid_choice" })
    await expect(board.getByRole("alert")).toBeVisible()
    await expect(option).toBeEnabled()
    await page.keyboard.press("Enter")
    const [, retry] = await emit()
    await page.evaluate((vote) => window.__fireSocketEvent("game:flowerBattle:powerupVoteAck", vote),
      { ...retry as object, accepted: true })
    await expect(board.getByRole("status")).toContainText("Gewählt: Dünger")
    if (offerAt === 0) await page.clock.runFor(2_000)
    else await page.evaluate(() => window.__worldPhase("SHOW_QUESTION"))
    await expect(board).toHaveCount(0)
    await expect(page.locator('[data-audience="player"]')).toBeFocused()
  })
}

test("target_reasons_in_words and one tap sends a target or confidence", async ({ page }) => {
  await page.evaluate(() => window.__mountFixture("vote-board-target"))
  await page.getByTestId("open-vote-btn").click()
  const target = page.getByTestId("flb-target-vote")
  await expect(target.getByRole("heading", { name: "Wen trifft es?" })).toBeVisible()
  await expect(target.getByText("Saurer Regen bremst das Team.")).toBeVisible()
  await expect(target.getByTestId("flb-target-option-blue")).toContainText("Hat einen Schirm")
  const blocked = target.getByTestId("flb-target-option-green")
  await expect(blocked).toContainText("Eben erst getroffen, geht nicht")
  await expect(blocked).toBeDisabled()
  await page.waitForTimeout(PICKS_START_MS)
  await target.getByTestId("flb-target-option-red").click()
  expect(await page.evaluate(() => window.__socketEmits.at(-1)?.[1])).toMatchObject({ targetTeamId: "red" })

  await page.evaluate(() => window.__mountFixture("vote-board-confidence"))
  await page.getByTestId("open-vote-btn").click()
  const confidence = page.getByTestId("pyramid-confidence-selector")
  await expect(confidence.getByRole("heading", { name: "Wie sicher seid ihr?" })).toBeVisible()
  await expect(confidence.getByTestId("pyramid-confidence-high")).toContainText("Stimmt es, steigt ihr viel.")
  await expect(confidence.getByTestId("pyramid-confidence-medium")).toContainText("Sonst fallt ihr gleich viel.")
  await expect(confidence.getByTestId("pyramid-confidence-low")).toContainText("Ihr setzt nur wenig ein.")
  await page.waitForTimeout(PICKS_START_MS)
  await confidence.getByTestId("pyramid-confidence-high").click()
  expect(await page.evaluate(() => window.__socketEmits.at(-1)?.[1])).toMatchObject({ confidence: "high" })
})

test("vote_unconfirmed_can_retry_until_the_deadline", async ({ page }) => {
  const time = new Date()
  await page.clock.install({ time })
  await page.clock.pauseAt(new Date(+time + 1_000))
  await page.evaluate(() => {
    window.__mountFixture("vote-board-powerup")
    window.__worldPhase("SHOW_RESULT")
    window.__worldDeadline = Date.now() + 11_000
  })
  await page.getByTestId("open-vote-btn").evaluate(button => (button as HTMLButtonElement).click())
  await page.clock.runFor(3_000 + PICKS_START_MS)
  const board = page.getByTestId("flb-powerup-vote")
  await board.getByTestId("flb-powerup-option-fertilizer").evaluate(button => (button as HTMLButtonElement).click())
  await page.clock.runFor(4_000)
  await expect(board.getByRole("status")).toContainText("Keine Bestätigung erhalten")
  const retry = board.getByTestId("flb-powerup-option-sunbeam")
  await expect(retry).toBeEnabled()
  await retry.evaluate(button => (button as HTMLButtonElement).click())
  const emits = await page.evaluate(() => window.__socketEmits.map(([, payload]) => payload))
  expect(emits.slice(-2)).toEqual([expect.objectContaining({ optionIndex: 0 }), expect.objectContaining({ optionIndex: 1 })])
  await page.clock.runFor(4_000 - PICKS_START_MS)
  await expect(retry).toBeDisabled()
})

for (const mode of ["powerup", "target"]) {
  test(`vote_reopens_on_the_shifted_deadline (${mode})`, async ({ page }) => {
    const time = new Date()
    await page.clock.install({ time })
    await page.clock.pauseAt(new Date(+time + 1_000))
    const duration = mode === "powerup" ? 11_000 : 12_000
    await page.evaluate(({ mode, duration }) => {
      window.__mountFixture(`vote-board-${mode}`)
      window.__worldPhase("SHOW_RESULT")
      window.__worldDeadline = Date.now() + duration
    }, { mode, duration })
    await page.getByTestId("open-vote-btn").evaluate(button => (button as HTMLButtonElement).click())
    await page.clock.runFor(4_000)
    const board = page.getByTestId(`flb-${mode}-vote`)
    const left = duration - 4_000
    await expect(board.getByRole("timer")).toHaveText(String(left / 1000))
    await page.evaluate(() => window.__worldPhase("PAUSED"))
    await expect(board).toHaveCount(0)
    await page.clock.runFor(60_000)
    await page.evaluate(() => window.__worldPhase("SHOW_RESULT"))
    await expect(board).toHaveCount(0)
    await page.evaluate(left => {
      window.__worldDeadline = Date.now() + left
      window.__worldPhase("SHOW_RESULT")
    }, left)
    await expect(board.getByRole("timer")).toHaveText(String(left / 1000))
    await page.clock.runFor(left)
    await expect(board.getByRole("timer")).toHaveText("0")
  })
}

for (const attempted of [false, true]) {
  test(`powerup_vote_restored_from_snapshot_uses_the_new_deadline (attempted: ${attempted})`, async ({ page }) => {
    const time = new Date()
    await page.clock.install({ time })
    await page.clock.pauseAt(new Date(+time + 1_000))
    await page.evaluate(() => {
      window.__mountFixture("vote-board-powerup")
      window.__syncWorldClock()
      window.__worldPhase("SHOW_RESULT")
      window.__worldDeadline = Date.now() + 11_000
    })
    await page.getByTestId("open-vote-btn").evaluate(button => (button as HTMLButtonElement).click())
    const board = page.getByTestId("flb-powerup-vote")
    await page.clock.runFor(3_000 + PICKS_START_MS)
    if (attempted) {
      await board.getByTestId("flb-powerup-option-fertilizer").evaluate(button => (button as HTMLButtonElement).click())
    }
    expect(await page.evaluate(() => window.__socketEmits.length)).toBe(attempted ? 1 : 0)
    await page.clock.runFor(10_000 - PICKS_START_MS)
    await expect(board).toHaveCount(0)

    // No PAUSED or new result was received. The server restores the same vote.
    await page.evaluate(() => {
      window.__worldDeadline = Date.now() + 6_000
      window.__worldPhase("SHOW_RESULT")
    })
    await expect(board.getByRole("timer")).toHaveText("6")
    await expect(board.getByTestId("flb-powerup-option-fertilizer")).toBeEnabled()
    await page.clock.runFor(6_000)
    await expect(board.getByRole("timer")).toHaveText("0")
  })
}

test("pyramid_joker_row_disappears_at_zero", async ({ page }) => {
  await page.evaluate(() => window.__mountFixture("pyramid-board"))
  const joker = page.getByTestId("pyramid-item-btn-skip")
  await expect(joker).toHaveText("Überspringen")
  await expect(page.getByText("Du hast 1 Joker")).toBeVisible()
  await joker.click()
  await expect(joker).toHaveCount(0)
  await expect(page.getByText("Du hast 1 Joker")).toHaveCount(0)
  expect(await page.evaluate(() => window.__socketEmits.at(-1)?.[1])).toMatchObject({ itemId: "skip" })
})

test("pyramid_picker_board_restores_focus_and_taps_apply_once", async ({ page }) => {
  await page.evaluate(() => window.__mountFixture("pyramid-board"))
  const trigger = page.getByTestId("pyramid-item-btn-push-down")
  const picker = page.getByTestId("pyramid-item-target-picker")
  await trigger.focus()
  await page.keyboard.press("Enter")
  await expect(picker.getByRole("heading", { name: "Wen trifft es?" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(picker).toHaveCount(0)
  await expect(trigger).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(picker).toBeVisible()
  await page.waitForTimeout(PICKS_START_MS)
  await picker.getByTestId("flb-target-option-red").click()
  await expect(picker).toHaveCount(0)
  expect(await page.evaluate(() => window.__socketEmits.filter(([event]) => event === "player:item:apply")))
    .toEqual([["player:item:apply", expect.objectContaining({ itemId: "push-down", targetTeamId: "red" })]])
})

for (const [vote, width, height] of [
  ["powerup", 375, 667], ["powerup", 390, 844], ["powerup", 440, 956],
  ["target", 375, 667], ["target", 390, 844], ["target", 440, 956],
] as const) {
  test(`${vote} vote shows the remaining seconds readably on its card at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.evaluate((name) => window.__mountFixture(name), `${vote}-vote`)
    await page.getByTestId("open-vote-btn").click()
    const dialog = page.getByTestId(`flb-${vote}-vote`)
    await expect(dialog).toBeVisible()
    const { digits, card } = await dialog.evaluate((element) => {
      const context = document.createElement("canvas").getContext("2d")!
      const hex = (color: string) => {
        context.fillStyle = color
        return String(context.fillStyle)
      }
      const number = element.querySelector("[role=timer] > span")!
      return {
        digits: hex(getComputedStyle(number).color),
        card: hex(getComputedStyle(element).backgroundColor),
      }
    })
    if (process.env.STAGE_SHOTS_DIR) {
      await page.waitForTimeout(500)
      await page.screenshot({ path: `${process.env.STAGE_SHOTS_DIR}/${vote}-vote-${width}x${height}.png` })
    }
    expect(contrastRatio(digits, card)).toBeGreaterThanOrEqual(4.5)
  })
}

for (const [width, height, fontSize] of [
  [640, 360, "100%"],
  [640, 360, "200%"],
  [375, 667, "200%"],
  [390, 844, "200%"],
  [440, 956, "200%"],
] as const) {
  for (const vote of ["powerup", "target"] as const) {
    test(`${vote} vote fits and reaches Submit at ${width}x${height} and ${fontSize} text`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.evaluate(({ name, fontSize }) => {
        document.documentElement.style.fontSize = fontSize
        window.__mountFixture(name)
      }, { name: `${vote}-vote`, fontSize })
      await page.getByTestId("open-vote-btn").click()

      const dialog = page.getByTestId(`flb-${vote}-vote`)
      await expect(dialog).toBeInViewport({ ratio: 1 })
      await dialog.getByRole("radio").first().click()
      const submit = dialog.getByTestId(`flb-${vote}-submit`)
      await expect(submit).toBeEnabled()
      await submit.scrollIntoViewIfNeeded()
      await expect(submit).toBeInViewport({ ratio: 1 })
    })
  }
}

test("Join overlays (EmojiPinInput, PlayerNameSelect, LanguageSwitcher)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })

  // EmojiPinInput
  await page.evaluate(() => window.__mountFixture("emoji"))
  const slot1 = page.locator("#emoji-pin-1")
  const slot4 = page.locator("#emoji-pin-4")
  await slot1.focus()
  await page.keyboard.press("Enter")
  const combo = page.getByRole("combobox")
  await expect(combo).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(combo).toHaveCount(0)
  await expect(slot1).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(combo).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(slot4).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(combo).toHaveCount(0)
  await expect(slot1).toBeFocused()

  // PlayerNameSelect
  await page.evaluate(() => window.__mountFixture("name-select"))
  const search = page.locator("#student-search")
  await search.focus()
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("listbox")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(search).toBeFocused()

  // ArrowDown into listbox and clicking row collapses roster; focus does not return to #student-search (it moves on to the PIN).
  await page.keyboard.press("ArrowDown")
  await page.getByRole("option", { name: /Anna/i }).click()
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(search).not.toBeFocused()

  // Re-opening via click when value !== null then pressing Escape collapses back to search input.
  await search.click()
  await expect(page.getByRole("listbox")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(search).toBeFocused()

  // Escape directly in search input after typing temporary query closes roster AND discards text.
  await search.click()
  await expect(page.getByRole("listbox")).toBeVisible()
  await search.fill("Bert")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(search).toHaveValue("")
  await expect(page.getByText("Anna", { exact: true })).toBeVisible()
  await expect(search).toBeFocused()
  await expect(page.getByRole("status")).toHaveCount(0)

  // Re-open after selection, ArrowDown into listbox, then Escape: closes list, clears search, returns focus.
  await search.click()
  await search.fill("Br")
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("listbox")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(search).toHaveValue("")
  await expect(page.getByText("Anna", { exact: true })).toBeVisible()
  await expect(search).toBeFocused()

  // LanguageSwitcher
  await page.evaluate(() => window.__mountFixture("lang"))
  const langTrigger = page.getByRole("combobox")
  await langTrigger.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("listbox")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(langTrigger).toBeFocused()
})

test("Room dialogs (QR enlarge + Kick confirm)", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("room"))

  const qrTrigger = page.getByRole("button", { name: /QR-Code vergrössern|enlargeQr/i })
  await qrTrigger.focus()
  await page.keyboard.press("Enter")
  const qrDialog = page.getByRole("alertdialog")
  await expect(qrDialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(qrDialog).toHaveCount(0)
  await expect(qrTrigger).toBeFocused()

  const kickBtn = page.getByTestId("kick-btn-p1")
  await kickBtn.focus()
  await page.keyboard.press("Enter")
  const kickDialog = page.getByRole("alertdialog")
  await expect(kickDialog).toBeVisible()
  const kickCancelBtn = kickDialog.getByRole("button", { name: /Abbrechen/i })
  await expect(kickCancelBtn).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(kickDialog).toHaveCount(0)
  await expect(kickBtn).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(kickDialog).toBeVisible()
  await kickCancelBtn.click()
  await expect(kickDialog).toHaveCount(0)
  await expect(kickBtn).toBeFocused()

  // The card of a removed player disappears: the focus goes to a control that stays.
  await page.keyboard.press("Enter")
  await expect(kickDialog).toBeVisible()
  await page.getByTestId("kick-confirm-btn").click()
  await expect(kickDialog).toHaveCount(0)
  await page.evaluate(() => window.__firePlayerKicked("p1"))
  await expect(kickBtn).toHaveCount(0)
  await expect(qrTrigger).toBeFocused()
})

for (const [width, height] of [[1024, 768], [1280, 720], [1366, 768], [1920, 1080]] as const) {
  test(`host countdown clears the scene and controls at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => window.__mountFixture("manager-exit"))
    await expect(page.getByTestId("presenter-toolbar")).toBeVisible()
    const bar = page.getByRole("progressbar", { name: "Automatischer Countdown" })
    let bottom: number | undefined
    for (const mode of ["classic", "flowerBattle", "deepSeaEscape", "pyramidClimb"]) {
      await page.evaluate((mode) => {
        const gameId = "game-1"
        const name = mode === "classic" ? "SHOW_LEADERBOARD" : "SHOW_RESPONSES"
        window.__fireSocketEvent("manager:successReconnect", {
          gameId, hasControl: true, autoMode: true, players: [], currentQuestion: { current: 1, total: 2 },
          status: { name, data: { leaderboard: [], oldLeaderboard: [] } },
        })
        if (mode !== "classic") {
          const background = { seed: "7", recipeVersion: 1 }
          const payload = mode === "flowerBattle"
            ? { mode, data: { state: { phase: "round1", teams: [], powerups: [], background } } }
            : mode === "deepSeaEscape"
              ? { mode: "deepSea", data: { background, players: [] } }
              : { mode: "pyramid", data: { background, stepCount: 12, teamSteps: [] } }
          window.__fireSocketEvent("game:experience", { mode, phase: "resolution", payload, answered: 0, total: 2 })
        }
        window.__fireSocketEvent("manager:autoAdvance", {
          gameId, screen: name, remainingMs: 6000, deadlineAtServerMs: Date.now() + 6000,
        })
      }, mode)
      await expect(bar).toBeVisible()
      await expect(bar.locator("..")).toContainClass("bg-surface")
      if (mode !== "classic") {
        await expect(page.locator(`[data-content-transition-key="${mode}"] canvas`).first()).toBeVisible()
      }
      const rect = await bar.evaluate((el) => {
        const pill = el.parentElement!.getBoundingClientRect()
        const covered = [...document.querySelectorAll("canvas, button")].filter((node) => {
          const r = node.getBoundingClientRect()
          return r.bottom > pill.top && r.top < pill.bottom && r.left < pill.right && r.right > pill.left
        })
        return { centre: pill.x + pill.width / 2, bottom: pill.bottom, covered: covered.length }
      })
      expect(rect.centre).toBeCloseTo(width / 2, 0)
      expect(rect.bottom).toBeLessThanOrEqual(height)
      bottom ??= rect.bottom
      expect(rect.bottom).toBe(bottom)
      expect(rect.covered).toBe(0)
    }
  })
}

test("ManagerGamePage exit confirm AlertDialog: focuses Cancel on open and returns focus to Exit button on Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("manager-exit"))

  const exitBtn = page.getByRole("button", { name: /Beenden/i })
  await exitBtn.focus()
  await page.keyboard.press("Enter")
  const exitDialog = page.getByRole("alertdialog")
  await expect(exitDialog).toBeVisible()
  await expect(exitDialog.getByRole("button", { name: /Abbrechen/i })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(exitDialog).toHaveCount(0)
  await expect(exitBtn).toBeFocused()
})

test("Beenden in der schwebenden Leiste öffnet die Rückfrage", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.evaluate(() => {
    window.__floatingToolbar = true
    window.__mountFixture("manager-room")
  })
  const toolbar = page.locator('[data-testid="presenter-toolbar"][data-toolbar-variant="overlay"]')
  const exit = toolbar.getByRole("button", { name: "Beenden", exact: true })
  const dialog = page.getByRole("alertdialog", { name: "Spiel beenden?", exact: true })
  for (const status of ["SHOW_ROOM", "SELECT_ANSWER"]) {
    if (status === "SELECT_ANSWER") {
      await page.evaluate((name) => window.__setManagerStatus(name, {
        question: "Was ist richtig?", answers: ["Alpha", "Beta"], time: 30, totalPlayer: 1, type: "choice",
      }), status)
      await expect(toolbar.getByTestId("game-control-panel")).toBeVisible()
    }
    await expect(exit).toBeVisible()
    await exit.click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect(exit).toBeFocused()
  }
})

test("ManagerGamePage exit confirm AlertDialog: tapping Exit without pre-focus restores focus to Exit on Cancel and Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("manager-exit"))

  const autoBtn = page.getByRole("button", { name: /Auto-Modus/i })
  const exitBtn = page.getByRole("button", { name: /Beenden/i })
  await autoBtn.focus()
  await expect(exitBtn).not.toBeFocused()

  // Simulate touch/Safari tap where click fires without focusing the button beforehand.
  await exitBtn.evaluate((el) => (el as HTMLButtonElement).click())
  const exitDialog = page.getByRole("alertdialog")
  await expect(exitDialog).toBeVisible()
  await exitDialog.getByRole("button", { name: /Abbrechen/i }).click()
  await expect(exitDialog).toHaveCount(0)
  await expect(exitBtn).toBeFocused()

  // Repeat with focus on document.body (no control focused) and close via Escape.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await exitBtn.evaluate((el) => (el as HTMLButtonElement).click())
  await expect(exitDialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(exitDialog).toHaveCount(0)
  await expect(exitBtn).toBeFocused()
})

test("Toolbar popovers (DisplayStatusCard + LowLatencyHealth): keyboard switch leaves only active popover open and Escape returns focus to active trigger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))
  await page.waitForTimeout(50)
  await page.evaluate(() => window.__fireHealth())

  const statusTrigger = page.locator('button[aria-controls="display-status-popover"]')
  const healthTrigger = page.locator('button[aria-controls="low-latency-health-popover"]')
  const statusPopover = page.locator("#display-status-popover")
  const healthPopover = page.locator("#low-latency-health-popover")

  // Open DisplayStatusCard, Tab to LowLatencyHealth, open it -> only LowLatencyHealth stays open.
  await statusTrigger.focus()
  await page.keyboard.press("Enter")
  await expect(statusPopover).toBeVisible()
  await page.keyboard.press("Tab")
  await expect(healthTrigger).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(healthPopover).toBeVisible()
  await expect(statusPopover).toHaveCount(0)
  await expect(statusTrigger).toHaveAttribute("aria-expanded", "false")
  await page.keyboard.press("Escape")
  await expect(healthPopover).toHaveCount(0)
  await expect(healthTrigger).toBeFocused()

  // Reverse order: Shift+Tab through the trigger to the preceding control.
  await page.keyboard.press("Enter")
  await expect(healthPopover).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(healthTrigger).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(statusTrigger).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(statusPopover).toBeVisible()
  await expect(healthPopover).toHaveCount(0)
  await expect(healthTrigger).toHaveAttribute("aria-expanded", "false")
  await page.keyboard.press("Escape")
  await expect(statusPopover).toHaveCount(0)
  await expect(statusTrigger).toBeFocused()
})

test("PlayerGamePage leave board: Browser Back restores focus on Escape/Cancel and falls back to game view if opener disappears", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openPlayerGame(page, "player-leave")
  await page.evaluate(() => {
    window.__fireGameStatus("SELECT_ANSWER", {
      question: "Was ist richtig?", answers: ["Alpha", "Beta"], time: 30, totalPlayer: 1, type: "choice",
    })
    history.pushState({ step: 1 }, "", "#q1")
  })

  const answer0 = page.getByTestId("answer-btn-0")
  await answer0.focus()
  await expect(answer0).toBeFocused()

  // Browser Back opens the controlled board; Escape restores focus to answer button.
  await page.goBack()
  const leaveDialog = page.getByRole("alertdialog")
  await expect(leaveDialog).toBeVisible()
  await expect(leaveDialog.getByRole("button", { name: "Weiterspielen" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(leaveDialog).toHaveCount(0)
  await expect(answer0).toBeFocused()

  // Browser Back again; the button that plays on restores focus to answer button.
  await page.evaluate(() => history.pushState({ step: 2 }, "", "#q2"))
  await page.goBack()
  await expect(leaveDialog).toBeVisible()
  await leaveDialog.getByRole("button", { name: "Weiterspielen" }).click()
  await expect(leaveDialog).toHaveCount(0)
  await expect(answer0).toBeFocused()

  // If the question ends while the board is open (opener unmounts), focus falls back to the player game area.
  await page.evaluate(() => history.pushState({ step: 3 }, "", "#q3"))
  await page.goBack()
  await expect(leaveDialog).toBeVisible()
  await page.evaluate(() =>
    window.__fireGameStatus("WAIT", { text: "game:waitingForAnswers" }),
  )
  await expect(answer0).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(leaveDialog).toHaveCount(0)
  await expect(page.locator('[data-audience="player"]')).toBeFocused()
})

test("Escape closes the leave board and keeps the answer begun below it", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await openPlayerGame(page, "player-leave-wortarten")
  await page.evaluate(() => {
    window.__fireGameStatus("SELECT_ANSWER", {
      question: "Was ist richtig?", answers: [], time: 30, totalPlayer: 1,
      type: "wortarten", tokens: ["Heute", "regnet"], posSet: ["Adverb", "Verb"],
    })
    history.pushState({ step: 1 }, "", "#q1")
  })

  await page.getByTestId("wortarten-pos-0-Adverb").click()
  const option = page.getByTestId("wortarten-pos-1-Verb")
  await option.focus()

  await page.goBack()
  const leaveDialog = page.getByRole("alertdialog")
  await expect(leaveDialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(leaveDialog).toHaveCount(0)
  await expect(option).toBeFocused()
  // A step takes no second tap within 300 ms.
  await page.waitForTimeout(350)
  await page.getByRole("button", { name: "Zurück" }).click()
  await expect(page.getByTestId("wortarten-pos-0-Adverb")).toHaveAttribute("aria-pressed", "true")
})

test("WortartenPicker DesktopPopover traps Tab and restores focus when disabled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("wortarten"))

  const token0 = page.getByTestId("wortarten-token-0")
  const token1 = page.getByTestId("wortarten-token-1")
  const popover = page.getByTestId("wortarten-popover")
  const adverb = page.getByTestId("wortarten-pos-0-Adverb")
  const verb = page.getByTestId("wortarten-pos-0-Verb")

  await token0.click()
  await expect(popover).toBeVisible()
  await expect(adverb).toBeFocused()

  // Tab stays trapped inside DesktopPopover instead of leaking to token1 / after button.
  await page.keyboard.press("Tab")
  await expect(verb).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(adverb).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(verb).toBeFocused()

  await popover.focus()
  await page.keyboard.press("Shift+Tab")
  await expect(verb).toBeFocused()

  await token0.evaluate((element) => (element as HTMLButtonElement).click())
  await expect(popover).toHaveCount(0)
  await expect(token0).toBeFocused()
  await token0.click()
  await expect(adverb).toBeFocused()

  // If the open token becomes disabled, close picker and move focus to next enabled token.
  await page.evaluate(() => window.__setWortartenDisabledTokens([0]))
  await expect(popover).toHaveCount(0)
  await expect(token1).toBeFocused()

  // If the entire picker disables while open, fall back to player game root instead of body.
  await token1.click()
  await expect(popover).toBeVisible()
  await page.evaluate(() => window.__setWortartenDisabled(true))
  await expect(popover).toHaveCount(0)
  await expect(page.locator('[data-audience="player"]')).toBeFocused()
})

test("WortartenPicker MobileBottomSheet restores focus to next meaningful control when trigger disables", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.__mountFixture("wortarten"))

  const token0 = page.getByTestId("wortarten-token-0")
  const token1 = page.getByTestId("wortarten-token-1")
  const sheet = page.getByRole("dialog")

  await token0.click()
  await expect(sheet).toBeVisible()
  await expect(page.getByTestId("wortarten-pos-0-Adverb")).toBeFocused()

  await page.evaluate(() => window.__setWortartenDisabledTokens([0]))
  await expect(sheet).toHaveCount(0)
  await expect(token1).toBeFocused()

  await token1.click()
  await expect(sheet).toBeVisible()
  await page.evaluate(() => window.__setWortartenDisabled(true))
  await expect(sheet).toHaveCount(0)
  await expect(page.locator('[data-audience="player"]')).toBeFocused()
})

test("DisplayControl and SimControl close on Escape after internal non-focusable text click and stay mutually exclusive on click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("toolbar"))

  const displayTrigger = page.locator('button[aria-controls="display-control-popover"]')
  const simTrigger = page.locator('button[aria-controls="sim-control-popover"]')
  const statusTrigger = page.locator('button[aria-controls="display-status-popover"]')
  const displayPopover = page.locator("#display-control-popover")
  const simPopover = page.locator("#sim-control-popover")
  const statusPopover = page.locator("#display-status-popover")

  // DisplayControl: click internal heading <p> (blurs input to body) then press Escape -> closes & restores trigger.
  await displayTrigger.click()
  await expect(displayPopover).toBeVisible()
  await displayPopover.locator("p").first().click()
  await expect(displayPopover).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(displayPopover).toHaveCount(0)
  await expect(displayTrigger).toBeFocused()

  // SimControl: click internal heading <p> (blurs input to body) then press Escape -> closes & restores trigger.
  await simTrigger.click()
  await expect(simPopover).toBeVisible()
  await simPopover.locator("p").first().click()
  await expect(simPopover).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(simPopover).toHaveCount(0)
  await expect(simTrigger).toBeFocused()

  // Programmatic click without focus/mousedown still dismisses open sibling popovers.
  await statusTrigger.click()
  await expect(statusPopover).toBeVisible()
  await displayTrigger.evaluate((el) => (el as HTMLElement).click())
  await expect(displayPopover).toBeVisible()
  await expect(statusPopover).toHaveCount(0)

  await simTrigger.evaluate((el) => (el as HTMLElement).click())
  await expect(simPopover).toBeVisible()
  await expect(displayPopover).toHaveCount(0)
})

test("RejoinQrDialog preserves focus inside open dialog when Resume button unmounts on phase transition", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("rejoin-pause"))

  const qrTrigger = page.getByRole("button", { name: /Wieder rein/i })
  await qrTrigger.click()
  const qrDialog = page.getByRole("alertdialog")
  await expect(qrDialog).toBeVisible()

  const resumeBtn = qrDialog.getByRole("button", { name: /fortsetzen/i })
  await resumeBtn.focus()
  await expect(resumeBtn).toBeFocused()

  await resumeBtn.click()
  await page.evaluate(() => window.__setManagerStatus("SHOW_PREPARED", {}))

  await expect(qrDialog).toBeVisible()
  await expect(resumeBtn).toHaveCount(0)
  await expect(qrDialog.getByRole("button").first()).toBeFocused()
})

test("ManagerGamePage exit AlertDialog falls back to Exit button when opener unmounts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => {
    window.__mountFixture("manager-room")
    history.pushState({ step: 1 }, "", "#room")
  })

  const visibleNext = page.locator('[data-testid="next-btn"]:visible').first()
  await visibleNext.focus()
  await expect(visibleNext).toBeFocused()

  await page.goBack()
  const confirmDialog = page.getByRole("alertdialog")
  await expect(confirmDialog).toBeVisible()

  // Remove next-btn from toolbar while AlertDialog is open.
  await page.evaluate(() => window.__setManagerStatus("SHOW_ROUND_RECAP", { roundRecap: [] }))
  await expect(page.locator('[data-testid="next-btn"]:visible')).toHaveCount(0)

  await page.keyboard.press("Escape")
  await expect(confirmDialog).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Beenden", exact: true })).toBeFocused()
})

test("ExperienceStartWarning restores focus to next-btn on touch open and falls back to Exit button when next-btn disappears", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.evaluate(() => window.__mountFixture("manager-room"))

  const visibleNext = page.locator('[data-testid="next-btn"]:visible').first()
  // Simulate Safari/touch tap where activeElement stayed on body before click.
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null
    active?.blur?.()
  })
  await visibleNext.evaluate((el) => (el as HTMLElement).click())
  await page.evaluate(() => window.__fireStartWarning())

  const warningDialog = page.getByRole("alertdialog")
  await expect(warningDialog).toBeVisible()

  await page.keyboard.press("Escape")
  await expect(warningDialog).toHaveCount(0)
  await expect(visibleNext).toBeFocused()

  // Now open warning again, unmount next-btn while dialog is open -> falls back to Exit button.
  await visibleNext.evaluate((el) => (el as HTMLElement).click())
  await page.evaluate(() => window.__fireStartWarning())
  await expect(warningDialog).toBeVisible()
  await page.evaluate(() => window.__setManagerStatus("SHOW_ROUND_RECAP", { roundRecap: [] }))

  await page.keyboard.press("Escape")
  await expect(warningDialog).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Beenden", exact: true })).toBeFocused()
})

test("startLiveGame confirms a delayed start warning", async ({ page }) => {
  await page.evaluate(() => window.__mountFixture("manager-room"))
  const startCommands = () =>
    page.evaluate(() =>
      window.__socketEmits
        .filter(([event]) => event === "manager:startGame")
        .map(([, payload]) => payload),
    )

  await Promise.all([
    startLiveGame({ host: page }),
    (async () => {
      await expect.poll(startCommands).toHaveLength(1)
      await page.evaluate(() => window.__fireStartWarning())
    })(),
  ])

  expect(await startCommands()).toEqual([
    expect.anything(),
    expect.objectContaining({ confirmed: true }),
  ])
})

test("EmojiPinInput closes picker when Tab or Shift+Tab moves focus outside widget", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.__mountFixture("emoji"))

  const before = page.locator("#before-emoji")
  const slot1 = page.locator("#emoji-pin-1")
  const slot4 = page.locator("#emoji-pin-4")
  const after = page.locator("#after-emoji")
  const combo = page.getByRole("combobox")

  // Tab out from combobox to following control closes picker.
  await slot1.focus()
  await page.keyboard.press("Enter")
  await expect(combo).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(after).toBeFocused()
  await expect(combo).toHaveCount(0)

  // Shift+Tab into slot4 keeps picker open, then Shift+Tab to #before-emoji closes picker.
  await slot1.focus()
  await page.keyboard.press("Enter")
  await expect(combo).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(slot4).toBeFocused()
  await expect(combo).toBeVisible()

  await slot1.focus()
  await page.keyboard.press("Shift+Tab")
  await expect(before).toBeFocused()
  await expect(combo).toHaveCount(0)
})

test("ScoreToast announces the final score once", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.__mountFixture("live-regions"))
  await expect(page.getByTestId("flower-battle-player-status")).toBeVisible()
  await page.evaluate(() => window.__showScoreToast())
  const status = page.getByRole("status").filter({ hasText: "Richtig +100" })
  await expect(status).toHaveText("Richtig +100")
})

test.describe("Emoji PIN join button below the open picker", () => {
  test.use({ hasTouch: true })

  for (const action of ["click", "tap"] as const) {
    test(`receives exactly one ${action}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.evaluate(() => window.__mountFixture("emoji"))
      await page.locator("#emoji-pin-1").click()
      const picker = page.getByRole("combobox")
      await expect(picker).toBeVisible()
      // A focused search would open the keyboard over the symbols.
      await expect(picker).not.toBeFocused()

      const join = page.locator("#after-emoji")
      await join[action]()

      await expect(picker).toHaveCount(0)
      await expect(join).toHaveText("Beitreten (1)")
    })
  }
})

test("Pyramid player status announces the steps won", async ({ page }) => {
  await page.evaluate(() => window.__mountFixture("live-regions"))
  const hud = page.getByTestId("pyramid-player-status")
  await expect(hud.getByRole("status")).toContainText("+25 Stufen")
})

for (const [hudId, summary, statusCount] of [
  ["flower-battle-player-status", /Blütenfortschritt/, 2],
  ["pyramid-player-status", /Stufe 4 von/, 1],
  ["deep-sea-player-status", /65[\u00a0 ]% Fortschritt/, 1],
] as const) {
  test(`${hudId} announces its summary without nesting status regions or including visible pills`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => window.__mountFixture("live-regions"))
    const hud = page.getByTestId(hudId)
    await expect(hud).not.toHaveAttribute("role", "status")
    await expect(hud.getByRole("status")).toHaveCount(statusCount)
    await expect(hud.getByRole("status").filter({ hasText: summary })).toHaveClass("sr-only")
  })
}

test("AvatarPicker announces an oversize photo once", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.__mountFixture("live-regions"))
  await page.locator('input[type="file"]').setInputFiles({
    name: "huge.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(6 * 1024 * 1024, 1),
  })
  const message = "Das Bild ist zu gross"
  await expect(page.getByRole("alert")).toHaveText(message)
  await expect(page.getByText(message, { exact: true })).toHaveCount(1)
})

test("the ring around the chosen avatar is round on iOS 16.0", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.evaluate(() => window.__mountFixture("live-regions"))
  // Safari draws an outline as a rectangle before 16.4, a shadow follows the corners.
  const avatar = page.getByRole("button", { name: "Ausgewählter Avatar" })
  await expect(avatar).toHaveCSS("outline-style", "none")
  await expect(avatar).not.toHaveCSS("box-shadow", "none")
})

test("Player lobby gives the focus back to Change Avatar", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openPlayerGame(page, "player-leave")

  const change = page.getByTestId("waiting-room").getByRole("button", { name: "Avatar ändern" })
  await change.focus()
  await page.keyboard.press("Enter")
  await expect(change).toHaveCount(0)
  await page.getByRole("button", { name: "Fertig", exact: true }).focus()
  await page.keyboard.press("Enter")
  await expect(change).toBeFocused()
})

/** The live page of a child. Only the server's answer to its first question opens the answer fields. */
async function openPlayerGame(page: Page, name: "player-leave" | "player-leave-wortarten") {
  await page.evaluate((fixture) => window.__mountFixture(fixture), name)
  await expect(page.getByTestId("question-text")).toBeVisible()
  await page.evaluate(() => {
    window.__fireSocketEvent("player:successReconnect", {
      gameId: "game-1", player: { username: "Ada", points: 0 },
      currentQuestion: { current: 1, total: 3 }, alreadyAnswered: false,
      status: { name: "WAIT", data: { text: "game:waitingForPlayers" } },
    })
  })
}

async function expectInside(page: Page, locator: Locator, margin: number) {
  const box = await locator.boundingBox()
  const viewport = page.viewportSize()
  expect(box).not.toBeNull()
  expect(viewport).not.toBeNull()
  if (!box || !viewport) return
  expect(box.x).toBeGreaterThanOrEqual(margin - 0.5)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - margin + 0.5)
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5)
}

for (const [width, height] of [[640, 768], [1366, 768]] as const) {
  test(`beamer QR stays fully inside the host view at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => window.__mountFixture("manager-room"))
    await page.getByRole("button", { name: "Beamer", exact: true }).click()
    const panel = page.getByRole("dialog", { name: "Beamer" })
    await expect(panel).toBeVisible()
    const qr = panel.locator("[style*='aspect-ratio']")
    await expect(qr).toBeVisible()
    await expectInside(page, panel, 16)
    await expectInside(page, qr, 16)
  })
}
