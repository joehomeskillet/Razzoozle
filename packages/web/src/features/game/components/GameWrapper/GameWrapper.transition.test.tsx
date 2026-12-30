import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type Status } from "@razzoozle/common/types/game/status"
import { AutoModeContext } from "@razzoozle/web/features/game/audience"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { act, useContext } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Real motion/react on a frame loop the test can stop: a stopped loop is an
// animation that never ends.
const frames = vi.hoisted(() => {
  const loop = { stopped: false, held: [] as FrameRequestCallback[] }
  const request = (callback: FrameRequestCallback) => {
    if (loop.stopped) return loop.held.push(callback)
    setTimeout(() => callback(performance.now()), 16)
    return 0
  }
  Object.assign(globalThis, { requestAnimationFrame: request })
  return loop
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
const connection = vi.hoisted(() => ({
  isConnected: true,
  socket: {
    emit: vi.fn((_event: string, _payload: unknown, ack?: (error: null, done: boolean) => void) =>
      ack?.(null, true),
    ),
    connected: true,
    sendBuffer: [],
    timeout: (): unknown => connection.socket,
  },
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ ...connection }),
  useEvent: vi.fn(),
}))
vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({
  preloadFirstCorrectSound: vi.fn(),
}))
vi.mock("@razzoozle/web/features/manager/components/DisplayControl", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/DisplayStatusCard", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/SimControl", () => ({ default: () => null }))

import GameWrapper from "./GameWrapper"

let root: Root
let container: DomElement

beforeEach(() => {
  vi.useFakeTimers()
  const doc = createDomDocument()
  const createElement = doc.createElement
  Object.assign(doc, {
    createTextNode: (nodeValue: string) => ({ nodeValue, nodeType: 3, parentNode: null }),
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
    createElement: (tag: string) => Object.assign(createElement(tag), {
      getAnimations: () => [],
      insertBefore(this: DomElement, child: DomElement, sibling: DomElement) {
        child.parentNode?.removeChild(child)
        child.parentNode = this
        this.children.splice(this.children.indexOf(sibling), 0, child)
      },
    }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("HTMLElement", doc.defaultView.HTMLIFrameElement)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  frames.stopped = false
  frames.held.splice(0).forEach((callback) => callback(performance.now()))
  vi.runOnlyPendingTimers()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = (statusName: Status) =>
  act(async () =>
    root.render(<GameWrapper statusName={statusName}><p>{statusName}</p></GameWrapper>),
  )

const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))

function screens(node: DomElement = container): DomElement[] {
  if (node.nodeType !== 1) return []
  return node.getAttribute("data-content-transition-key") !== null
    ? [node]
    : node.children.flatMap((child) => screens(child as DomElement))
}

const shown = () =>
  screens().map((screen) => [
    screen.getAttribute("data-content-transition-key"),
    Number((screen.style as unknown as { opacity?: string }).opacity ?? 1),
  ])

/** The new status is the only screen and fully visible, now and later on. */
const expectOnly = async (statusName: Status) => {
  for (let frame = 0; frame < 40; frame += 1) {
    expect(shown()).toEqual([[statusName, 1]])
    await wait(16)
  }
}

const resumeFrames = () =>
  act(async () => {
    frames.stopped = false
    frames.held.splice(0).forEach((callback) => callback(performance.now()))
  })

it("shows a new status at once while no frame runs and keeps it when frames return", async () => {
  await show(STATUS.SHOW_PREPARED)
  await wait(500)
  frames.stopped = true
  await show(STATUS.SHOW_RESULT)
  await expectOnly(STATUS.SHOW_RESULT)

  await resumeFrames()
  await expectOnly(STATUS.SHOW_RESULT)
})

it("keeps a status visible when the frames stop during its entrance", async () => {
  await show(STATUS.SHOW_PREPARED)
  await wait(500)
  await show(STATUS.SHOW_RESULT)
  await wait(48)
  frames.stopped = true
  const entering = screens()[0]
  await expectOnly(STATUS.SHOW_RESULT)

  await resumeFrames()
  await expectOnly(STATUS.SHOW_RESULT)
  // The mounted screen keeps its state.
  expect(screens()[0]).toBe(entering)
})

it("fades each new status in without moving the frame", async () => {
  await show(STATUS.SHOW_QUESTION)
  await wait(500)
  const [question] = screens()
  await show(STATUS.SELECT_ANSWER)
  const [answers] = screens()
  // A new element restarts the CSS animation.
  expect(answers).not.toBe(question)
  expect(answers.getAttribute("class")?.split(" ")).toContain("animate-screen-in")
  for (let frame = 0; frame < 30; frame += 1) {
    expect((answers.style as unknown as { transform?: string }).transform).toBeUndefined()
    await wait(16)
  }

  // An update of the same status does not fade again.
  await show(STATUS.SELECT_ANSWER)
  expect(screens()[0]).toBe(answers)
})

it("follows status changes in quick succession", async () => {
  await show(STATUS.SHOW_RESULT)
  await wait(100)
  await show(STATUS.SHOW_PREPARED)
  await wait(32)
  await show(STATUS.SELECT_ANSWER)
  await expectOnly(STATUS.SELECT_ANSWER)
})

type ButtonProps = { onClick: (event?: { detail: number }) => void; "aria-pressed"?: boolean; "aria-disabled"?: boolean }

/** React props of the first host button whose props match. */
const hostButton = (name: string, node: DomElement = container, value?: string): ButtonProps | undefined => {
  if (node.nodeType !== 1) return undefined
  const key = Object.keys(node).find((candidate) => candidate.startsWith("__reactProps"))
  const props = (key ? Reflect.get(node, key) : {}) as ButtonProps
  if (name in props && node.tagName === "BUTTON" && (value === undefined || Reflect.get(props, name) === value)) return props
  for (const child of node.children) {
    const found = hostButton(name, child as DomElement, value)
    if (found) return found
  }

  return undefined
}

it("sends no host command while offline and lets a lost click be repeated", async () => {
  const onNext = vi.fn(async () => connection.isConnected)
  const showHost = (isConnected: boolean) => {
    connection.isConnected = isConnected

    return act(async () =>
      root.render(<GameWrapper statusName={STATUS.SHOW_LEADERBOARD} manager onNext={onNext} />),
    )
  }
  const auto = () => hostButton("aria-pressed")!
  const next = () => hostButton("data-testid")!
  const nextBlocked = () => next()["aria-disabled"]

  await showHost(false)
  await act(async () => auto().onClick())
  expect(connection.socket.emit).not.toHaveBeenCalled()
  expect(auto()["aria-pressed"]).toBe(false)
  await act(async () => next().onClick())
  expect(onNext).toHaveBeenCalledOnce()
  expect(nextBlocked()).toBe(false)

  await showHost(true)
  await act(async () => auto().onClick())
  expect(connection.socket.emit).toHaveBeenCalledOnce()
  expect(auto()["aria-pressed"]).toBe(true)
  const callsBefore = onNext.mock.calls.length
  await act(async () => {
    next().onClick()
    next().onClick()
  })
  expect(onNext).toHaveBeenCalledTimes(callsBefore + 1)
  expect(nextBlocked()).toBe(true)

  // That click was lost with the connection; the button must not stay blocked.
  await showHost(false)
  await showHost(true)
  expect(nextBlocked()).toBe(false)
})

it.each([
  { detail: 2, delay: 750, calls: 1 },
  { detail: 1, delay: 0, calls: 2 },
  { detail: 0, delay: 0, calls: 2 },
])("uses the browser click sequence across views (next activation detail $detail)", async ({ detail, delay, calls }) => {
  const onNext = vi.fn(async () => true)
  const show = (statusName: Status) =>
    act(async () => root.render(<GameWrapper statusName={statusName} manager onNext={onNext} />))
  const next = () => hostButton("data-testid", container, "next-btn")!

  await show(STATUS.SELECT_ANSWER)
  await act(async () => next().onClick({ detail: 1 }))
  expect(onNext).toHaveBeenCalledOnce()

  // The view unlocks between clicks. The system can allow more than 500 ms.
  await show(STATUS.SHOW_RESPONSES)
  await wait(delay)
  await act(async () => next().onClick({ detail }))
  expect(onNext).toHaveBeenCalledTimes(calls)

  if (detail > 1) {
    await act(async () => next().onClick({ detail: 1 }))
    expect(onNext).toHaveBeenCalledTimes(2)
  }
})

it("tells the screen inside whether the auto mode is on", async () => {
  connection.isConnected = true
  connection.socket.connected = true
  useManagerStore.setState({ gameId: "game-a", awaitingSync: false })
  const seen: boolean[] = []
  const Probe = () => {
    seen.push(useContext(AutoModeContext))
    return null
  }
  await act(async () => root.render(<GameWrapper statusName={STATUS.SHOW_LEADERBOARD} manager><Probe /></GameWrapper>))
  expect(seen.at(-1)).toBe(false)
  await act(async () => hostButton("aria-pressed")!.onClick())
  expect(seen.at(-1)).toBe(true)
  await act(async () => hostButton("aria-pressed")!.onClick())
  expect(seen.at(-1)).toBe(false)
})

describe("beamer sound", () => {
  const render = (props: { manager?: boolean; controls?: boolean } = { manager: true }) =>
    act(async () => root.render(<GameWrapper statusName={STATUS.SHOW_ROOM} {...props} />))
  const sent = () => connection.socket.emit.mock.calls
    .filter(([event]) => event === EVENTS.DISPLAY.SET_MUTED)
    .map(([, payload]) => payload)
  const click = (action: "mute" | "unmute") =>
    act(async () => hostButton("aria-label", container, `game:controls.${action}`)!.onClick())

  beforeEach(() => {
    connection.isConnected = true
    connection.socket.connected = true
    connection.socket.emit.mockClear()
    useManagerStore.setState({ gameId: "game-a", awaitingSync: false })
    useSoundStore.setState({ muted: true, localMuted: true })
  })

  afterEach(() => {
    act(() => {
      useSoundStore.setState({ muted: false, localMuted: false })
      useManagerStore.setState({ gameId: null, awaitingSync: false })
    })
  })

  it("offers the local mute preference as an initial value once when the host opens the game", async () => {
    await render({})
    await render({ manager: true, controls: false })
    expect(sent()).toEqual([])

    await render()
    await render()
    expect(sent()).toEqual([{ gameId: "game-a", muted: true, initialize: true }])
  })

  const answer = (muted: boolean, gameId = "game-a") => {
    const handler = vi.mocked(useEvent).mock.calls
      .filter(([event]) => event === EVENTS.DISPLAY.MUTED)
      .at(-1)?.[1] as unknown as ((_data: { gameId: string; muted: boolean }) => void) | undefined
    return act(async () => handler?.({ gameId, muted }))
  }

  it("takes over the stored switch on a second host device", async () => {
    await render()
    await answer(false, "another-game")
    expect(hostButton("aria-label", container, "game:controls.unmute")).toBeDefined()
    await answer(false)
    expect(hostButton("aria-label", container, "game:controls.mute")).toBeDefined()

    // The first press already changes the beamer.
    await click("mute")
    expect(sent().at(-1)).toEqual({ gameId: "game-a", muted: true })
  })

  it("starts the next game with the preference of this device", async () => {
    const storage = globalThis.localStorage
    vi.stubGlobal("localStorage", { getItem: () => "true", setItem: vi.fn(), removeItem: vi.fn() })
    try {
      await render()
      await answer(false)
      await act(async () => useManagerStore.setState({ gameId: "game-b" }))
      expect(sent().at(-1)).toEqual({ gameId: "game-b", muted: true, initialize: true })
    } finally {
      vi.stubGlobal("localStorage", storage)
    }
  })

  it("keeps a switch pressed before the server's answer", async () => {
    await render()
    await click("unmute")
    await answer(true)
    expect(hostButton("aria-label", container, "game:controls.mute")).toBeDefined()
  })

  it("sends an explicit offline switch once after host synchronization", async () => {
    await render()
    await click("unmute")
    expect(sent().at(-1)).toEqual({ gameId: "game-a", muted: false })
    connection.socket.emit.mockClear()

    connection.isConnected = false
    connection.socket.connected = false
    await act(async () => useManagerStore.setState({ awaitingSync: true }))
    await click("mute")
    expect(sent()).toEqual([])

    connection.isConnected = true
    connection.socket.connected = true
    await render()
    expect(sent()).toEqual([])
    await act(async () => useManagerStore.setState({ awaitingSync: false }))
    await render()
    expect(sent()).toEqual([{ gameId: "game-a", muted: true }])
  })
})

it("reads auto mode when the reconnect status mounts the toolbar", async () => {
  const data = { question: "Quiz", responses: {}, solutions: [], answers: [], autoMode: true }
  useManagerStore.getState().setStatus(STATUS.SHOW_RESPONSES, data)
  await act(async () => root.render(<GameWrapper statusName={STATUS.SHOW_RESPONSES} manager />))
  expect(hostButton("aria-pressed")?.["aria-pressed"]).toBe(true)
  useManagerStore.getState().reset()
})

it("restores auto mode on reconnect so the first click switches it off", async () => {
  useManagerStore.getState().setGameId("game-a")
  connection.socket.emit.mockClear()
  await act(async () => root.render(<GameWrapper statusName={STATUS.SHOW_RESPONSES} manager />))
  const handler = vi.mocked(useEvent).mock.calls
    .filter(([event]) => event === EVENTS.MANAGER.SUCCESS_RECONNECT)
    .at(-1)?.[1] as unknown as (_state: { gameId: string; autoMode: boolean }) => void
  await act(async () => handler({ gameId: "game-a", autoMode: true }))
  expect(hostButton("aria-pressed")?.["aria-pressed"]).toBe(true)
  await act(async () => hostButton("aria-pressed")!.onClick())
  expect(connection.socket.emit).toHaveBeenCalledWith(
    EVENTS.MANAGER.SET_AUTO, expect.objectContaining({ auto: false }), expect.any(Function),
  )
  expect(hostButton("aria-pressed")?.["aria-pressed"]).toBe(false)
  useManagerStore.getState().reset()
})

it("tells a player about the lost connection until the server has sent the current state", async () => {
  usePlayerStore.getState().setGameId("game-a")
  const text = (node: DomElement): string =>
    node.nodeType === 3 ? String(Reflect.get(node, "nodeValue")) : (node.children ?? []).map((child) => text(child as DomElement)).join("")
  const banner = () => text(container).includes("common:reconnecting")
  const showPlayer = (isConnected: boolean) => {
    connection.isConnected = isConnected

    return show(STATUS.SELECT_ANSWER)
  }
  const stateReply = (gameId: string) => {
    const handler = vi
      .mocked(useEvent)
      .mock.calls.filter(([event]) => event === EVENTS.PLAYER.SUCCESS_RECONNECT)
      .at(-1)?.[1] as unknown as (_state: { gameId: string }) => void

    return act(async () => handler({ gameId }))
  }

  await showPlayer(true)
  expect(banner()).toBe(false)
  await showPlayer(false)
  expect(banner()).toBe(true)

  // Answers stay locked here, whatever the question type.
  await showPlayer(true)
  expect(banner()).toBe(true)
  await stateReply("game-b")
  expect(banner()).toBe(true)
  await stateReply("game-a")
  expect(banner()).toBe(false)
})

it.each(["normal", "experience-immersive"] as const)(
  "Beenden steht neben der Hauptaktion, ohne Zeitlimit keine ±10 Sekunden: %s toolbar",
  async (presenterLayout) => {
    const all = (node: DomElement = container): DomElement[] =>
      node.nodeType === 1 ? [node, ...node.children.flatMap((child) => all(child as DomElement))] : []
    const by = (name: string, value: string) => all().filter((node) => node.getAttribute(name) === value)
    const showHost = (statusName: Status, data: object) => act(async () => {
      useManagerStore.setState({ status: { name: statusName, data } as never })
      root.render(<GameWrapper statusName={statusName} manager presenterLayout={presenterLayout} onBack={vi.fn()} />)
    })
    try {
      for (const [statusName, data, panels] of [
        [STATUS.SHOW_ROOM, {}, 0],
        [STATUS.SELECT_ANSWER, { time: 20 }, 1],
        [STATUS.SELECT_ANSWER, { time: 3600, timeLimit: false }, 0],
      ] as const) {
        await showHost(statusName, data)
        const exits = by("aria-label", "common:exit")
        expect(exits).toHaveLength(1)
        expect(exits[0]!.parentNode).toBe(by("data-testid", "next-btn")[0]!.parentNode)
        expect(by("data-testid", "game-control-panel")).toHaveLength(panels)
      }
    } finally {
      act(() => useManagerStore.getState().reset())
    }
  },
)
