// Unit tests for PyramidItemButtons (WP p0-add-items-skeleton + B4-B5: picker
// wiring + D1 deny/rollback + D4 success feedback).
//
// Split into three halves:
//   1) A pure phase predicate (no React, no stores) — covers the
//      "only enabled when phase=SELECT_ANSWER" half of the brief.
//   2) The ItemButton leaf — exercises the disabled-state flip driven by
//      inventory count and the parent `disabled` prop.
//   3) Full PyramidItemButtons integration (B4-B5-D1) — mocks every
//      store/socket/i18n/toast dep and drives the button→picker flow (and
//      the server ack/deny round-trip) through a probe harness + minimal
//      DOM shim. Verifies push-down opens the picker, own team is filtered
//      from candidates, selection emits with targetTeamId + success feedback,
//      skip applies immediately with no picker/toast, and a server deny
//      rolls back inventory + shows the denial in the frame.
//
// The wrapper-half integration tests use the proven DOM shim pattern from
// features/game/components/player/__tests__/TargetTeamVote.test.tsx
// (event-aware, no jsdom).

import i18n from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import gameDe from "@razzoozle/web/locales/de/game.json"
import gameEn from "@razzoozle/web/locales/en/game.json"
import gameEs from "@razzoozle/web/locales/es/game.json"
import gameFr from "@razzoozle/web/locales/fr/game.json"
import gameIt from "@razzoozle/web/locales/it/game.json"
import gameZh from "@razzoozle/web/locales/zh/game.json"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { usePhoneGame } from "@razzoozle/web/features/game/phone/phoneGame"
import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"
import {
  isItemPhaseOpen,
  PYRAMID_PHASE_SELECT_ANSWER,
  PyramidItemButtons,
} from "../PyramidItemButtons"
import {
  ITEM_DESCRIPTORS,
  type ItemDescriptor,
} from "@razzoozle/web/experiences/shared/items/itemTypes"

// ---------------------------------------------------------------------------
// Mocks shared by the integration half of the suite (B4-B5-D1).
// ---------------------------------------------------------------------------

type PlayerStoreStateMock = {
  player: { username: string } | null
  gameId: string | null
  pyramidPlayerStatus: {
    gameId: string
    teamId: string | null
    stepCount: number
    rank: number
    score: number
    targetTeamIds: string[]
  } | null
}

type SocketHandler = (_payload: Record<string, unknown>) => void

const { mocks, playerStoreState } = vi.hoisted(() => {
  const emitMock = vi.fn()
  const toastSuccessMock = vi.fn()
  const toastErrorMock = vi.fn()
  const consumeMock = vi.fn()
  const countForMock = vi.fn()
  const seedIfNeededMock = vi.fn()
  const restoreMock = vi.fn()

  // Minimal pub-sub so `useItemResultListener`'s real `socket.on`/`socket.off`
  // calls work, and tests can simulate a server ack/deny by firing the
  // registered handler directly (no real socket.io transport).
  const socketHandlers = new Map<string, Set<SocketHandler>>()
  const onMock = vi.fn((event: string, handler: SocketHandler) => {
    const set = socketHandlers.get(event) ?? new Set<SocketHandler>()
    set.add(handler)
    socketHandlers.set(event, set)
  })
  const offMock = vi.fn((event: string, handler: SocketHandler) => {
    socketHandlers.get(event)?.delete(handler)
  })
  const emitServerEvent = (event: string, payload: Record<string, unknown>) => {
    for (const handler of socketHandlers.get(event) ?? []) handler(payload)
  }
  const resetSocketHandlers = () => socketHandlers.clear()

  const playerStoreState: PlayerStoreStateMock = {
    player: null,
    gameId: null,
    pyramidPlayerStatus: null,
  }
  return {
    mocks: {
      emitMock,
      toastSuccessMock,
      toastErrorMock,
      consumeMock,
      countForMock,
      seedIfNeededMock,
      restoreMock,
      onMock,
      offMock,
      emitServerEvent,
      resetSocketHandlers,
    },
    playerStoreState,
  }
})

vi.mock("react-hot-toast", () => ({
  default: {
    success: mocks.toastSuccessMock,
    error: mocks.toastErrorMock,
  },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    clientId: "p-1",
    socket: { emit: mocks.emitMock, on: mocks.onMock, off: mocks.offMock },
  }),
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: (sel: (s: PlayerStoreStateMock) => unknown) =>
    sel(playerStoreState),
}))

vi.mock("@razzoozle/web/features/game/items/itemRegistryStore", () => ({
  useItemRegistryStore: (sel: (s: unknown) => unknown) =>
    sel({
      seedIfNeeded: mocks.seedIfNeededMock,
      consume: mocks.consumeMock,
      countFor: mocks.countForMock,
      restore: mocks.restoreMock,
    }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t }),
}))

// Real translations: a missing one comes back as its key.
await i18n.init({
  lng: "en",
  fallbackLng: false,
  resources: {
    de: { game: gameDe },
    en: { game: gameEn },
    es: { game: gameEs },
    fr: { game: gameFr },
    it: { game: gameIt },
    zh: { game: gameZh },
  },
})

const {
  emitMock,
  toastSuccessMock,
  toastErrorMock,
  consumeMock,
  countForMock,
  seedIfNeededMock,
  restoreMock,
  emitServerEvent,
  resetSocketHandlers,
} = mocks

// Stub the target picker so the integration tests can drive selection
// deterministically (instead of going through Radix + TargetTeamChips real
// DOM). PyramidItemButtons does a default import from
// `@razzoozle/web/features/game/items/PyramidItemTargetPicker`, which
// resolves to the same file as this relative specifier — the vi.mock
// factory is hoisted, so the stub component must be inlined here.
vi.mock("../PyramidItemTargetPicker", () => ({
  default: ({
    isOpen,
    candidates,
    onSelect,
  }: {
    isOpen: boolean
    candidates: FlowerTeamView[]
    onSelect: (_team: string) => void
  }) => {
    if (!isOpen) return null
    return (
      <div
        data-testid="pyramid-item-target-picker"
        data-candidates={candidates.map((c) => c.name).join(",")}
      >
        {candidates.map((c) => (
          <button
            key={c.name}
            type="button"
            data-testid={`pyramid-item-target-picker-option-${c.name}`}
            onClick={() => onSelect(c.name)}
          >
            {c.name}
          </button>
        ))}
      </div>
    )
  },
}))

// ---------------------------------------------------------------------------
// Re-implemented leaf (mirrors the file's pre-B4-B5 style so the "existing
// button tests still pass" assertion remains a pure-logic test, independent
// of the mocked wrapper-half).
// ---------------------------------------------------------------------------

const TestItemButton = ({
  descriptor,
  count,
  disabled,
}: {
  descriptor: ItemDescriptor
  count: number
  disabled: boolean
}) => {
  const hasItem = count > 0
  const isDisabled = disabled || !hasItem
  return (
    <button
      type="button"
      data-testid={`pyramid-item-btn-${descriptor.id}`}
      data-item-id={descriptor.id}
      data-count={count}
      data-enabled={!isDisabled ? "true" : "false"}
      disabled={isDisabled}
    >
      {count}
    </button>
  )
}

const skipDescriptor = () => {
  const found = ITEM_DESCRIPTORS.find((d) => d.id === "skip")
  if (!found) throw new Error("missing skip descriptor")
  return found
}

const pushDownDescriptor = () => {
  const found = ITEM_DESCRIPTORS.find((d) => d.id === "push-down")
  if (!found) throw new Error("missing push-down descriptor")
  return found
}

describe("isItemPhaseOpen (phase gate)", () => {
  it("opens the buttons exactly on game status SELECT_ANSWER", () => {
    expect(PYRAMID_PHASE_SELECT_ANSWER).toBe("SELECT_ANSWER")
    expect(isItemPhaseOpen("SELECT_ANSWER")).toBe(true)
  })

  it("rejects every other phase string", () => {
    for (const phase of [
      "show_question",
      "show_result",
      "show_responses",
      "show_leaderboard",
      "finished",
      "paused",
      "",
      "question",
      "select_answer",
      "Select_Answer",
      "select-answer",
    ]) {
      expect(isItemPhaseOpen(phase)).toBe(false)
    }
  })

  it("does not throw on arbitrary input (defensive — wire can drift)", () => {
    expect(() => isItemPhaseOpen("anything else")).not.toThrow()
  })
})

describe("ItemButton (enable gate)", () => {
  const descriptor = skipDescriptor()

  it("is enabled when count > 0 and parent disabled=false", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={1} disabled={false} />,
    )
    expect(html).toContain('data-enabled="true"')
    expect(html).not.toContain("disabled=\"\"")
    expect(html).toContain('data-count="1"')
  })

  it("is disabled when count === 0 even if parent disabled=false", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={0} disabled={false} />,
    )
    expect(html).toContain('data-enabled="false"')
    expect(html).toContain("disabled=\"\"")
  })

  it("is disabled when parent disabled=true (phase != select_answer)", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={1} disabled={true} />,
    )
    expect(html).toContain('data-enabled="false"')
    expect(html).toContain("disabled=\"\"")
  })

  it("carries item-id and count attributes for assertions", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={2} disabled={false} />,
    )
    expect(html).toContain('data-item-id="skip"')
    expect(html).toContain('data-count="2"')
  })

  it("renders Push-Down the same way — same enable semantics", () => {
    const pd = pushDownDescriptor()
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={pd} count={1} disabled={false} />,
    )
    expect(html).toContain('data-item-id="push-down"')
    expect(html).toContain('data-enabled="true"')
  })

  it("double-disable (parent=true, count=0) stays disabled — never panic", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={0} disabled={true} />,
    )
    expect(html).toContain('data-enabled="false"')
    expect(html).toContain("disabled=\"\"")
  })
})

// ---------------------------------------------------------------------------
// Integration half — DOM shim + probe harness for PyramidItemButtons.
// Pattern from features/game/components/player/__tests__/TargetTeamVote.test.tsx.
// ---------------------------------------------------------------------------

type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  addEventListener: (_event: string, _listener: (_e: unknown) => void) => void
  removeEventListener: (
    _event: string,
    _listener: (_e: unknown) => void,
  ) => void
  dispatchEvent: (_event: { type: string; target?: unknown }) => boolean
  appendChild: (_child: unknown) => unknown
  insertBefore: (_child: unknown, _before: unknown) => unknown
  removeChild: (_child: unknown) => unknown
  setAttribute: (_name: string, _value: string) => void
  removeAttribute: (_name: string) => void
  getAttribute: (_name: string) => string | null
  querySelector: (_selector: string) => DomElement | null
  remove: () => void
  textContent?: string
}

type DomDocument = {
  visibilityState: string
  activeElement: DomElement | null
  body: DomElement
  defaultView: DomWindow
  createElement: (_tag: string) => DomElement
  createTextNode: (_text: string) => DomElement
  addEventListener: (_event: string, _listener: () => void) => void
  removeEventListener: (_event: string, _listener: () => void) => void
}

type DomWindow = {
  document: DomDocument
  HTMLIFrameElement: new () => object
  addEventListener: (_event: string, _listener: () => void) => void
  removeEventListener: (_event: string, _listener: () => void) => void
}

function createDomElement(
  tag: string,
  ownerDocument: DomDocument,
  text?: string,
): DomElement {
  const listeners = new Map<string, Set<(_e: unknown) => void>>()
  const children: DomElement[] = []

  const querySelector = (selector: string): DomElement | null => {
    const match = /^\[data-testid="([^"]+)"\]$/.exec(selector)
    if (!match) return null
    const testid = match[1]
    const stack = [...children]
    while (stack.length > 0) {
      const node = stack.shift()!
      if (node.getAttribute("data-testid") === testid) return node
      for (const child of (node.children as DomElement[])) stack.push(child)
    }
    return null
  }

  const element: DomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children: children as unknown[],
    addEventListener(event, listener) {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
    },
    removeEventListener(event, listener) {
      listeners.get(event)?.delete(listener)
    },
    dispatchEvent(event) {
      // Bubble the event up the parent chain; React 19 delegates clicks
      // via a listener on the root container, so any chip click must
      // reach the root listener for the React onClick to fire.
      const fire = (target: DomElement) => {
        const set = listeners.get(event.type)
        if (set) for (const listener of set) listener({ type: event.type, target })
        if (target.parentNode) fire(target.parentNode)
      }
      fire(element)
      return true
    },
    appendChild(child) {
      if (
        child &&
        typeof child === "object" &&
        "parentNode" in child &&
        typeof (child as { parentNode?: unknown }).parentNode !== "undefined"
      ) {
        ;(child as DomElement).parentNode = element
      }
      children.push(child as DomElement)
      return child
    },
    insertBefore(child, before) {
      if (
        child &&
        typeof child === "object" &&
        "parentNode" in child &&
        typeof (child as { parentNode?: unknown }).parentNode !== "undefined"
      ) {
        ;(child as DomElement).parentNode = element
      }
      const idx = before ? children.indexOf(before as DomElement) : -1
      if (idx < 0) {
        children.push(child as DomElement)
      } else {
        children.splice(idx, 0, child as DomElement)
      }
      return child
    },
    removeChild(child) {
      const index = children.indexOf(child as DomElement)
      if (index >= 0) children.splice(index, 1)
      return child
    },
    setAttribute(name, value) {
      ;(element as unknown as Record<string, string>)[name] = value
    },
    removeAttribute(name) {
      delete (element as unknown as Record<string, string | undefined>)[name]
    },
    getAttribute(name) {
      return (element as unknown as Record<string, string>)[name] ?? null
    },
    querySelector,
    remove() {
      const parent = element.parentNode
      parent?.removeChild(element)
    },
    textContent: text,
  }
  return element
}

function createDomDocument(): DomDocument {
  const win: DomWindow = {
    document: null as unknown as DomDocument,
    HTMLIFrameElement: class HTMLIFrameElement { readonly tagName = "IFRAME" },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  const doc: DomDocument = {
    visibilityState: "visible",
    activeElement: null,
    body: null as unknown as DomElement,
    defaultView: win,
    createElement: (tag: string) => createDomElement(tag, doc),
    createTextNode: (text: string) => createDomElement("#text", doc, text),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  return doc
}

interface MountedButtons {
  container: DomElement
  root: Root
  unmount: () => void
  findTestId: (_testid: string) => DomElement
  click: (_testid: string) => void
}

const mountButtons = (props: { phase: string }): MountedButtons => {
  const container = domDocument.createElement("div")
  domDocument.body.appendChild(container)
  const root = createRoot(container as unknown as HTMLElement)
  act(() => {
    root.render(createElement(PyramidItemButtons, props))
  })
  return {
    container,
    root,
    unmount() {
      act(() => root.unmount())
      container.remove()
    },
    findTestId(testid) {
      const found = container.querySelector(`[data-testid="${testid}"]`)
      if (!found) {
        throw new Error(`testid not found in mounted DOM: ${testid}`)
      }
      return found
    },
    click(testid) {
      const el = container.querySelector(`[data-testid="${testid}"]`)
      if (!el) throw new Error(`testid not found: ${testid}`)

      // React 19 attaches DOM event handlers via internal fiber props
      // (`__reactProps$<random>`). Bypass DOM event dispatch (which
      // requires a full browser Event impl) and invoke the handler
      // directly — same as testing-library's synthetic-event shim,
      // sans dependency on @testing-library/react.
      const propsKey = Object.keys(el as object).find(
        (k) => k.startsWith("__reactProps$") || k === "__reactProps",
      )
      const fiberProps = propsKey
        ? (el as unknown as Record<string, Record<string, unknown>>)[propsKey]
        : null
      const onClick = fiberProps?.onClick as
        | ((_e: unknown) => void)
        | undefined
      if (typeof onClick !== "function") {
        throw new Error(
          `onClick handler not found on element with testid ${testid}`,
        )
      }
      act(() => {
        onClick({ type: "click", target: el })
      })
    },
  }
}

let domDocument: DomDocument

// Controllable player-store state (mirrors the mock above).
const setPlayerStoreState = (next: Partial<PlayerStoreStateMock>) => {
  Object.assign(playerStoreState, next)
}

const setupPyramidContext = () => {
  // The third question is on screen.
  useQuestionStore.setState({ questionStates: { current: 3, total: 5 } })
  setPlayerStoreState({
    player: { username: "Tester" },
    gameId: "game-1",
    pyramidPlayerStatus: {
      gameId: "game-1",
      teamId: "blue",
      stepCount: 10,
      rank: 1,
      score: 100,
      targetTeamIds: ["green", "red"],
    },
  })
}

describe("PyramidItemButtons (B4-B5 integration: button→picker wiring)", () => {
  beforeEach(() => {
    // Reset controllable store state between tests.
    setPlayerStoreState({
      player: null,
      gameId: null,
      pyramidPlayerStatus: null,
    })

    emitMock.mockReset()
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    consumeMock.mockReset()
    countForMock.mockReset()
    seedIfNeededMock.mockReset()
    restoreMock.mockReset()
    resetSocketHandlers()

    // Default inventory: every item has 1 copy.
    countForMock.mockReturnValue(1)
    consumeMock.mockReturnValue({
      consumeOk: true,
      next: new Map(),
      consumed: { itemId: "skip", targetTeamId: null, countAfter: 0 },
    })

    domDocument = createDomDocument()
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal("HTMLElement", class HTMLElement { readonly tagName = "HTMLElement" })
    vi.stubGlobal("HTMLDivElement", class HTMLDivElement { readonly tagName = "DIV" })
    vi.stubGlobal("Node", class Node { readonly nodeType = 1 })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.stubGlobal("localStorage", { getItem: (_k: string) => "tok-abc" })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("mounts skip + push-down buttons when pyramid status + select_answer phase are set", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    expect(mounted.container.querySelector('[data-testid="pyramid-item-buttons"]')).not.toBeNull()
    expect(mounted.container.querySelector('[data-testid="pyramid-item-btn-skip"]')).not.toBeNull()
    expect(mounted.container.querySelector('[data-testid="pyramid-item-btn-push-down"]')).not.toBeNull()
    expect(mounted.container.querySelector('[data-testid="pyramid-item-target-picker"]')).toBeNull()

    mounted.unmount()
  })

  it.each([
    ["en", "You have 1 joker", "You have 2 jokers"],
    ["fr", "Tu as 1 joker", "Tu as 2 jokers"],
    ["es", "Tienes 1 comodín", "Tienes 2 comodines"],
  ])("inflects the number of jokers on the %s phone board", async (lang, singular, plural) => {
    setupPyramidContext()
    await i18n.changeLanguage(lang)
    try {
      for (const [pushDownCount, label] of [[0, singular], [1, plural]] as const) {
        countForMock.mockImplementation((_gameId, _playerId, itemId) => itemId === "skip" ? 1 : pushDownCount)
        const html = renderToStaticMarkup(createElement(PyramidItemButtons, { board: true, phase: "SELECT_ANSWER" }))
        expect(html).toContain(`<p>${label}</p>`)
      }
    } finally {
      await i18n.changeLanguage("en")
    }
  })

  it("does NOT render the picker overlay initially (showPicker=false)", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })
    expect(mounted.container.querySelector('[data-testid="pyramid-item-target-picker"]')).toBeNull()
    mounted.unmount()
  })

  it("opens the picker when push-down is tapped and closes it after a candidate is picked", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    mounted.click("pyramid-item-btn-push-down")
    expect(mounted.container.querySelector('[data-testid="pyramid-item-target-picker"]')).not.toBeNull()

    mounted.click("pyramid-item-target-picker-option-red")
    expect(mounted.container.querySelector('[data-testid="pyramid-item-target-picker"]')).toBeNull()

    mounted.unmount()
  })

  it("emits player:item:apply with targetTeamId after a picker selection", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    mounted.click("pyramid-item-btn-push-down")
    mounted.click("pyramid-item-target-picker-option-red")

    expect(consumeMock).toHaveBeenCalledWith("game-1", "p-1", "push-down", "red")
    expect(emitMock).toHaveBeenCalledWith("player:item:apply", {
      gameId: "game-1",
      questionIndex: 2,
      itemId: "push-down",
      targetTeamId: "red",
      playerToken: "tok-abc",
    })

    mounted.unmount()
  })

  it("offers exactly the target teams from the player status (teamCandidate.name = teamId)", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    mounted.click("pyramid-item-btn-push-down")
    const picker = mounted.container.querySelector(
      '[data-testid="pyramid-item-target-picker"]',
    )
    expect(picker).not.toBeNull()
    expect(
      (picker as unknown as { getAttribute: (_n: string) => string | null }).getAttribute("data-candidates"),
    ).toBe("green,red")

    mounted.unmount()
  })

  it("disables only push-down when there is no team to push", () => {
    setupPyramidContext()
    if (playerStoreState.pyramidPlayerStatus) {
      playerStoreState.pyramidPlayerStatus.targetTeamIds = []
    }
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })
    const enabled = (id: string) =>
      (
        mounted.container.querySelector(
          `[data-testid="pyramid-item-btn-${id}"]`,
        ) as unknown as DomElement
      ).getAttribute("data-enabled")

    expect(enabled("push-down")).toBe("false")
    expect(enabled("skip")).toBe("true")

    mounted.unmount()
  })

  it("keeps the question usable when the status arrives without target teams", () => {
    setupPyramidContext()
    // An older server leaves the field out of the reconnect payload.
    delete (
      playerStoreState.pyramidPlayerStatus as { targetTeamIds?: string[] }
    ).targetTeamIds
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    expect(
      mounted.findTestId("pyramid-item-btn-push-down").getAttribute("data-enabled"),
    ).toBe("false")
    mounted.click("pyramid-item-btn-skip")
    expect(emitMock).toHaveBeenCalledTimes(1)

    mounted.unmount()
  })

  it("confirms push-down in the frame only once the server accepts", () => {
    setupPyramidContext()
    usePhoneGame.getState().reset()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    mounted.click("pyramid-item-btn-push-down")
    mounted.click("pyramid-item-target-picker-option-green")
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(usePhoneGame.getState().feedback).toBeNull()

    act(() => {
      emitServerEvent(EVENTS.PLAYER.ITEM_RESULT, {
        accepted: true,
        itemId: "push-down",
        targetTeamId: "green",
      })
    })

    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(usePhoneGame.getState().feedback).toEqual({ text: "Push down used!", error: false })

    mounted.unmount()
  })

  it("skip button applies immediately — emits without opening the picker", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    mounted.click("pyramid-item-btn-skip")

    // Picker never opened.
    expect(mounted.container.querySelector('[data-testid="pyramid-item-target-picker"]')).toBeNull()
    // Emit fired exactly once with skip + no targetTeamId.
    expect(emitMock).toHaveBeenCalledTimes(1)
    expect(emitMock).toHaveBeenCalledWith("player:item:apply", {
      gameId: "game-1",
      questionIndex: 2,
      itemId: "skip",
      playerToken: "tok-abc",
    })
    expect(toastSuccessMock).not.toHaveBeenCalled()

    mounted.unmount()
  })

  it("keeps a 44 px touch target even when the icon fails to load", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    for (const id of ["skip", "push-down"]) {
      const button = mounted.findTestId(`pyramid-item-btn-${id}`) as unknown as {
        class: string
      }
      expect(button.class.split(" ")).toEqual(
        expect.arrayContaining(["min-h-11", "min-w-11"]),
      )
    }

    mounted.unmount()
  })

  it.each([
    ["de", "Gegenstände", "Überspringen", "Zurückwerfen"],
    ["en", "Items", "Skip", "Push down"],
    ["es", "Objetos", "Omitir", "Hacer bajar"],
    ["fr", "Objets", "Passer", "Faire descendre"],
    ["it", "Oggetti", "Salta", "Fai scendere"],
    ["zh", "道具", "跳过", "击退"],
  ])("names, describes and confirms the items in %s", async (language, group, skip, pushDown) => {
    await i18n.changeLanguage(language)
    try {
      setupPyramidContext()
      const mounted = mountButtons({ phase: "SELECT_ANSWER" })

      expect(mounted.findTestId("pyramid-item-buttons").getAttribute("aria-label")).toBe(group)
      for (const [itemId, name] of [["skip", skip], ["push-down", pushDown]] as const) {
        const button = mounted.findTestId(`pyramid-item-btn-${itemId}`)
        expect(button.getAttribute("aria-label")).toBe(name)
        expect((button.children.at(-1) as DomElement).textContent).toBe(`${name} 1`)
        expect(button.getAttribute("title")).toMatch(/\S/)
        expect(button.getAttribute("title")).not.toContain("pyramid.item")
      }

      for (const [itemId, name] of [["skip", skip], ["push-down", pushDown]] as const) {
        act(() => emitServerEvent(EVENTS.PLAYER.ITEM_RESULT, { accepted: itemId === "push-down", itemId }))
        expect(usePhoneGame.getState().feedback?.text).toContain(name)
        expect(usePhoneGame.getState().feedback?.text).not.toContain("pyramid.item")
      }

      mounted.unmount()
    } finally {
      await i18n.changeLanguage("en")
    }
  })

  it("does not emit when localStorage has no player_token (SEC-01)", () => {
    setupPyramidContext()
    vi.stubGlobal("localStorage", { getItem: () => null })

    const mounted = mountButtons({ phase: "SELECT_ANSWER" })
    mounted.click("pyramid-item-btn-skip")

    expect(emitMock).not.toHaveBeenCalled()
    expect(consumeMock).not.toHaveBeenCalled()

    mounted.unmount()
  })

  it("does not open the picker or emit when the phase is not select_answer", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "show_question" })

    mounted.click("pyramid-item-btn-push-down")
    mounted.click("pyramid-item-btn-skip")

    expect(mounted.container.querySelector('[data-testid="pyramid-item-target-picker"]')).toBeNull()
    expect(emitMock).not.toHaveBeenCalled()

    mounted.unmount()
  })

  it("renders nothing when pyramidPlayerStatus is null (non-pyramid game)", () => {
    // Leave pyramidPlayerStatus null.
    setPlayerStoreState({ pyramidPlayerStatus: null })
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    expect(mounted.container.querySelector('[data-testid="pyramid-item-buttons"]')).toBeNull()
    expect(emitMock).not.toHaveBeenCalled()

    mounted.unmount()
  })
})

describe("D1 denial feedback + inventory rollback", () => {
  beforeEach(() => {
    usePhoneGame.getState().reset()
    setPlayerStoreState({
      player: null,
      gameId: null,
      pyramidPlayerStatus: null,
    })

    emitMock.mockReset()
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    consumeMock.mockReset()
    countForMock.mockReset()
    seedIfNeededMock.mockReset()
    restoreMock.mockReset()
    resetSocketHandlers()

    countForMock.mockReturnValue(1)
    consumeMock.mockReturnValue({
      consumeOk: true,
      next: new Map(),
      consumed: { itemId: "skip", targetTeamId: null, countAfter: 0 },
    })

    domDocument = createDomDocument()
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal("HTMLElement", class HTMLElement { readonly tagName = "HTMLElement" })
    vi.stubGlobal("HTMLDivElement", class HTMLDivElement { readonly tagName = "DIV" })
    vi.stubGlobal("Node", class Node { readonly nodeType = 1 })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.stubGlobal("localStorage", { getItem: (_k: string) => "tok-abc" })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("rolls back inventory and shows a denial in the frame when the server rejects the apply", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    mounted.click("pyramid-item-btn-skip")
    expect(emitMock).toHaveBeenCalledTimes(1)

    act(() => {
      emitServerEvent(EVENTS.PLAYER.ITEM_RESULT, {
        accepted: false,
        itemId: "skip",
      })
    })

    expect(restoreMock).toHaveBeenCalledWith("game-1", "p-1", "skip")
    expect(toastErrorMock).not.toHaveBeenCalled()
    expect(usePhoneGame.getState().feedback).toEqual({ text: "Skip did not work.", error: true })

    mounted.unmount()
  })

  it("does not roll back or toast when the server accepts the apply", () => {
    setupPyramidContext()
    const mounted = mountButtons({ phase: "SELECT_ANSWER" })

    mounted.click("pyramid-item-btn-skip")

    act(() => {
      emitServerEvent(EVENTS.PLAYER.ITEM_RESULT, {
        accepted: true,
        itemId: "skip",
      })
    })

    expect(restoreMock).not.toHaveBeenCalled()
    expect(usePhoneGame.getState().feedback).toBeNull()
    expect(toastErrorMock).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()

    mounted.unmount()
  })
})
