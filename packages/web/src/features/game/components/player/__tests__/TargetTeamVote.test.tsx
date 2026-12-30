import { EVENTS } from "@razzoozle/common/constants"
import type {
  FlowerBattlePlayerStatus,
  PowerupApplied,
  PowerupSelected,
  PowerupTargetCandidate,
  PowerupVoteAck,
} from "@razzoozle/common/types/game/socket"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { act, createElement, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { TARGETED_POWERUP_IDS } from "../hooks/useTargetTeamVote"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TargetTeamVote, TargetTeamChips } from "../TargetTeamVote"
import {
  useTargetTeamVote,
  type UseTargetTeamVoteResult,
} from "../hooks/useTargetTeamVote"
import { VOTE_ACK_GRACE_MS } from "../hooks/useVoteAck"
import {
  TARGET_VOTE_WINDOW_MS,
  VOTE_CLOSE_DELAY_MS,
  type TargetVoteSelection,
} from "../flower-battle.types"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}))

const { emitMock, ackHandlerRef, dialogRef } = vi.hoisted(() => ({
  emitMock: vi.fn(),
  ackHandlerRef: { current: null as ((_ack: PowerupVoteAck) => void) | null },
  // Props of the mocked Radix Root/Content, so tests can press "Escape".
  dialogRef: {
    onOpenChange: null as ((_open: boolean) => void) | null,
    onCloseAutoFocus: null as ((_event: Event) => void) | null,
  },
}))

// The default socket-context value creates a real io() client on module
// import; stub useSocket with a shared emitMock so the suite never opens a
// real connection and the live emit path is assertable.
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: emitMock } }),
  useEvent: (event: string, handler: (_ack: PowerupVoteAck) => void) => {
    if (event === EVENTS.FLOWER_BATTLE.POWERUP_VOTE_ACK) {
      ackHandlerRef.current = handler
    }
  },
}))

// Radix needs a real DOM; the mock keeps only the wiring this suite asserts.
vi.mock("@radix-ui/react-alert-dialog", () => ({
  Root: ({
    open,
    children,
    onOpenChange,
  }: {
    open: boolean
    children?: ReactNode
    onOpenChange: (_open: boolean) => void
  }) => {
    if (!open) return null
    dialogRef.onOpenChange = onOpenChange
    return children
  },
  Portal: ({ children }: { children?: ReactNode }) => children,
  Overlay: () => null,
  Content: ({
    onCloseAutoFocus,
  }: {
    onCloseAutoFocus: (_event: Event) => void
  }) => {
    dialogRef.onCloseAutoFocus = onCloseAutoFocus
    return null
  },
}))

/** The server's answer to the vote emitted last. */
const answerVote = (answer: Pick<PowerupVoteAck, "accepted" | "reason">) =>
  act(() =>
    ackHandlerRef.current?.({
      ...answer,
      battleRevision: "1",
      clientMessageId: emitMock.mock.lastCall?.[1].clientMessageId as string,
    }),
  )

const team = (
  teamId: string,
  overrides: Partial<PowerupTargetCandidate> = {},
): PowerupTargetCandidate => ({
  teamId,
  shielded: false,
  selectable: true,
  ...overrides,
})

const activeSelection = (
  candidates = [team("red")],
  deadlineAtServerMs = Date.now() + TARGET_VOTE_WINDOW_MS,
): TargetVoteSelection => ({
  offerId: "offer-1",
  optionId: "acid_rain",
  targetVote: { deadlineAtServerMs, candidates },
})

// TargetTeamChips is the portal-free presentational half of TargetTeamVote
// (see the component's docstring): Radix's Portal only materialises its
// children once mounted via useLayoutEffect, which never fires during
// renderToStaticMarkup, so content living inside RadixAlertDialog.Portal is
// structurally unreachable from a static-markup test. Exercising Chips
// directly is how the actual vote markup gets real (non-attrappen) coverage.
const noop = () => {}
const renderChips = (
  candidates: PowerupTargetCandidate[],
  overrides: Partial<Parameters<typeof TargetTeamChips>[0]> = {},
) =>
  renderToStaticMarkup(
    <TargetTeamChips
      candidates={candidates}
      selectedTeam={null}
      statusMessage=""
      cooldownSec={5}
      totalSec={5}
      onSelect={noop}
      onSubmit={noop}
      {...overrides}
    />,
  )

describe("TargetTeamChips (Player Client, WP-FLB-17)", () => {
  it("renders one chip per candidate of the server's vote", () => {
    const html = renderChips([team("red"), team("green"), team("yellow")])

    expect(html).toContain('data-testid="flb-target-option-red"')
    expect(html).toContain('data-testid="flb-target-option-green"')
    expect(html).toContain('data-testid="flb-target-option-yellow"')
    expect(html).not.toContain('data-testid="flb-target-option-blue"')
    expect(html.match(/role="radio"/g)?.length).toBe(3)
  })

  it("marks a shielded team visibly but keeps it selectable (not disabled)", () => {
    const html = renderChips([team("red"), team("green", { shielded: true })])

    expect(html).toContain('data-testid="target-team-green-shield"')
    expect(html).not.toContain('data-testid="target-team-red-shield"')

    // The className legitimately contains the Tailwind variant prefix
    // "disabled:cursor-not-allowed" even when NOT disabled — assert on the
    // real HTML attribute (`disabled=""`), not the bare substring.
    const greenTag = /<button[^>]*data-testid="flb-target-option-green"[^>]*>/.exec(html)?.[0]
    expect(greenTag).toBeDefined()
    expect(greenTag).not.toContain('disabled=""')
  })

  it("disables the anti-repeat team and shows its reason text", () => {
    const html = renderChips([team("red"), team("green", { selectable: false })])

    const greenTag = /<button[^>]*data-testid="flb-target-option-green"[^>]*>/.exec(html)?.[0]
    expect(greenTag).toContain('disabled=""')
    expect(html).toContain('data-testid="target-team-green-reason"')

    const redTag = /<button[^>]*data-testid="flb-target-option-red"[^>]*>/.exec(html)?.[0]
    expect(redTag).not.toContain('disabled=""')
    expect(html).not.toContain('data-testid="target-team-red-reason"')
  })

  it("locks every chip once voting is closed (submitted or expired)", () => {
    const candidates = [team("red"), team("green"), team("yellow")]
    const html = renderChips(candidates, { locked: true })

    const tags = html.match(/<button[^>]*data-testid="flb-target-option-[^"]+"[^>]*>/g)
    expect(tags?.length).toBe(3)
    for (const tag of tags ?? []) {
      expect(tag).toContain("disabled")
    }
  })

  it("tells an expired vote apart from a confirmed target", () => {
    const html = renderChips([team("red")], { expired: true })
    const submit = html.slice(html.indexOf('data-testid="flb-target-submit"'))

    expect(submit).toContain("targetVote.status.expired")
    expect(html).not.toContain("targetVote.status.submitted")
    expect(html).not.toContain("animate-spin")
  })

  it("shows the spinner only while the server has not answered", () => {
    const pending = renderChips([team("red")], { pending: true })
    expect(pending).toContain("animate-spin")
    expect(pending).toContain("targetVote.status.sending")
    expect(pending).not.toContain("targetVote.status.submitted")

    const confirmed = renderChips([team("red")], { locked: true })
    expect(confirmed).not.toContain("animate-spin")
    expect(confirmed).toContain("targetVote.status.submitted")
  })

  it("tells a late and a missing answer apart from an expired vote", () => {
    const awaiting = renderChips([team("red")], { pending: true, awaiting: true })
    expect(awaiting).toContain("targetVote.status.awaiting")
    expect(awaiting).toContain("animate-spin")

    const unconfirmed = renderChips([team("red")], { unconfirmed: true })
    expect(unconfirmed).toContain("targetVote.status.unconfirmed")
    expect(unconfirmed).not.toContain("animate-spin")
    expect(awaiting + unconfirmed).not.toContain("targetVote.status.expired")
  })

  it("renders the error visibly, outside the sr-only status region", () => {
    const html = renderChips([team("red")], { errorMessage: "Fehler" })
    const errorTag = /<p[^>]*data-testid="flb-target-error"[^>]*>/.exec(html)?.[0]

    expect(errorTag).toContain('role="alert"')
    expect(errorTag).not.toContain("sr-only")
    expect(html).toContain("Fehler</p>")
  })

  it("exposes the required aria attributes", () => {
    const html = renderChips([team("red"), team("green")])

    expect(html).toContain('role="radiogroup"')
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain("aria-checked")
  })
})

describe("TargetTeamVote (Player Client, WP-FLB-17) — mode/selection gating", () => {
  it("renders nothing outside FlowerBattle mode, even with an active acid_rain selection", () => {
    const html = renderToStaticMarkup(
      <TargetTeamVote
        mode="classic"
        selection={activeSelection()}
      />,
    )

    expect(html).toBe("")
  })

  it("renders nothing when there is no active selection", () => {
    const html = renderToStaticMarkup(
      <TargetTeamVote
        mode="flowerBattle"
        selection={null}
      />,
    )

    expect(html).toBe("")
  })

  it("kennt locust_swarm als zielgerichtet — spiegelt die Server-Semantik (Issue 1379)", () => {
    // Der Ziel-Dialog oeffnete frueher nur bei acid_rain; ein gezogenes
    // locust_swarm verpuffte ohne Zielwahl (Server: "mirrors acid_rain exactly").
    expect(TARGETED_POWERUP_IDS).toContain("acid_rain")
    expect(TARGETED_POWERUP_IDS).toContain("locust_swarm")
    expect(TARGETED_POWERUP_IDS).not.toContain("fertilizer")
    expect(TARGETED_POWERUP_IDS).not.toContain("sunbeam")
    expect(TARGETED_POWERUP_IDS).not.toContain("umbrella_shield")
  })

  it("renders nothing for defensive power-ups (no target needed)", () => {
    const html = renderToStaticMarkup(
      <TargetTeamVote
        mode="flowerBattle"
        selection={{ ...activeSelection(), optionId: "fertilizer" }}
      />,
    )

    expect(html).toBe("")
  })
})

// --- Minimal DOM shim for createRoot in the node env (same proven pattern as
// features/experience/timeline/useExperienceTimeline.test.ts) ----------------

type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  appendChild: (child: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
  remove: () => void
}

type DomDocument = {
  visibilityState: string
  activeElement: DomElement | null
  body: DomElement
  defaultView: DomWindow
  createElement: (tag: string) => DomElement
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

type DomWindow = {
  document: DomDocument
  HTMLIFrameElement: new () => object
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

function createDomDocument(): DomDocument {
  const eventListeners = new Map<string, Set<() => void>>()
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
    addEventListener(event: string, listener: () => void) {
      const listeners = eventListeners.get(event) ?? new Set<() => void>()
      listeners.add(listener)
      eventListeners.set(event, listeners)
    },
    removeEventListener(event: string, listener: () => void) {
      eventListeners.get(event)?.delete(listener)
    },
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  return doc
}

function createDomElement(tag: string, ownerDocument: DomDocument): DomElement {
  const children: unknown[] = []
  const eventListeners = new Map<string, Set<() => void>>()
  const element: DomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children,
    appendChild(child: unknown) {
      if (
        child &&
        typeof child === "object" &&
        "parentNode" in child &&
        typeof child.parentNode !== "undefined"
      ) {
        ;(child as DomElement).parentNode = element
      }
      children.push(child)
      return child
    },
    removeChild(child: unknown) {
      const index = children.indexOf(child)
      if (index >= 0) {
        children.splice(index, 1)
      }
      return child
    },
    addEventListener(event: string, listener: () => void) {
      const listeners = eventListeners.get(event) ?? new Set<() => void>()
      listeners.add(listener)
      eventListeners.set(event, listeners)
    },
    removeEventListener(event: string, listener: () => void) {
      eventListeners.get(event)?.delete(listener)
    },
    remove() {
      const parent = element.parentNode as DomElement | null
      parent?.removeChild(element)
    },
  }
  return element
}

describe("useTargetTeamVote (Player Client) — live vote emit", () => {
  const getItemMock = vi.fn<(_key: string) => string | null>()
  let domDocument: DomDocument

  // Probe harness: same pattern as FlowerPowerupVote's mountVote — a headless
  // component that calls the hook and stashes its result on a ref, so
  // selectTeam/submit are reachable from the test body.
  const mountHook = (initialSelection = activeSelection(), board = false) => {
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)
    const resultRef: { current: UseTargetTeamVoteResult | null } = { current: null }

    function Probe({ selection }: { selection: TargetVoteSelection }) {
      resultRef.current = useTargetTeamVote({
        mode: "flowerBattle",
        selection,
      }, board)
      return null
    }

    const render = (selection: TargetVoteSelection) =>
      act(() => {
        root.render(createElement(Probe, { selection }))
      })
    render(initialSelection)

    return {
      render,
      hook: (): UseTargetTeamVoteResult => {
        if (!resultRef.current) throw new Error("Hook result was not captured")
        return resultRef.current
      },
      unmount: () => {
        act(() => {
          root.unmount()
        })
        container.remove()
      },
    }
  }

  beforeEach(() => {
    domDocument = createDomDocument()
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal("HTMLElement", class HTMLElement { readonly tagName = "HTMLElement" })
    vi.stubGlobal("HTMLDivElement", class HTMLDivElement { readonly tagName = "DIV" })
    vi.stubGlobal("Node", class Node { readonly nodeType = 1 })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    getItemMock.mockReturnValue("tok-abc")
    vi.stubGlobal("localStorage", { getItem: getItemMock })
    usePlayerStore.getState().reset()
    usePlayerStore.setState({ gameId: "game-1" })
  })

  afterEach(() => {
    vi.useRealTimers()
    useLowLatencyStore.getState().reset()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("casts no vote while it fades out after Escape", () => {
    const mounted = mountHook()

    act(() => mounted.hook().selectTeam("red"))
    act(() => mounted.hook().dismiss())
    act(() => mounted.hook().submit())
    expect(emitMock).not.toHaveBeenCalled()
    mounted.unmount()
  })

  it("emits exactly one SUBMIT_POWERUP_TARGET_VOTE with the offer id", () => {
    const mounted = mountHook()

    act(() => mounted.hook().selectTeam("red"))
    act(() => mounted.hook().submit())
    // Exactly-once: a second submit for the same selection is a guarded no-op.
    act(() => mounted.hook().submit())

    expect(emitMock).toHaveBeenCalledTimes(1)
    expect(emitMock).toHaveBeenCalledWith(EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_TARGET_VOTE, {
      gameId: "game-1",
      targetTeamId: "red",
      playerToken: "tok-abc",
      clientMessageId: expect.any(String),
      offerId: "offer-1",
    })
    mounted.unmount()
  })

  it("confirms the target only after the server accepted the vote", () => {
    const mounted = mountHook()

    act(() => mounted.hook().selectTeam("red"))
    act(() => mounted.hook().submit())
    expect(mounted.hook()).toMatchObject({ pending: true, locked: false })

    act(() =>
      ackHandlerRef.current?.({
        clientMessageId: "someone-else",
        accepted: true,
        battleRevision: "1",
      }),
    )
    expect(mounted.hook().locked).toBe(false)

    answerVote({ accepted: true })
    expect(mounted.hook()).toMatchObject({ pending: false, locked: true })
    mounted.unmount()
  })

  it("reports a denied vote at the button and lets the player retry", () => {
    const mounted = mountHook()

    act(() => mounted.hook().selectTeam("red"))
    act(() => mounted.hook().submit())
    answerVote({ accepted: false, reason: "invalid_choice" })
    expect(mounted.hook()).toMatchObject({
      pending: false,
      locked: false,
      expired: false,
      errorMessage: "game:flowerBattle.targetVote.status.rejected",
    })

    act(() => mounted.hook().submit())
    expect(emitMock).toHaveBeenCalledTimes(2)
    mounted.unmount()
  })

  it("shows a vote that reached the server too late as expired, never as confirmed", () => {
    const mounted = mountHook()

    act(() => mounted.hook().selectTeam("red"))
    act(() => mounted.hook().submit())
    answerVote({ accepted: false, reason: "vote_closed" })
    expect(mounted.hook()).toMatchObject({ locked: false, expired: true })
    mounted.unmount()
  })

  it("emits nothing without a stored playerToken (SEC-01) and stays unlocked", () => {
    getItemMock.mockReturnValue(null)
    const mounted = mountHook()

    act(() => mounted.hook().selectTeam("red"))
    act(() => mounted.hook().submit())

    expect(emitMock).not.toHaveBeenCalled()
    expect(mounted.hook().locked).toBe(false)
    expect(mounted.hook().errorMessage).toBe("game:flowerBattle.targetVote.status.error")
    mounted.unmount()
  })

  it("counts down to the server deadline when the selection arrives late", () => {
    // Synced clock; the event was two seconds on its way.
    vi.useFakeTimers()
    useLowLatencyStore.getState().setOffset(Date.now() - performance.now(), 20)
    const mounted = mountHook(activeSelection(undefined, Date.now() + 10_000))

    expect(mounted.hook()).toMatchObject({ isOpen: true, cooldownSec: 10 })
    act(() => void vi.advanceTimersByTime(10_250))
    expect(mounted.hook().expired).toBe(true)
    mounted.unmount()
  })

  it.each([true, false])("ignores a fast phone clock on the board (synced: %s)", (synced) => {
    vi.useFakeTimers()
    const serverNow = Date.now()
    vi.setSystemTime(serverNow + 5_000)
    if (synced) useLowLatencyStore.getState().setOffset(serverNow - performance.now(), 20)
    const seconds = synced ? 8 : TARGET_VOTE_WINDOW_MS / 1000
    const mounted = mountHook(activeSelection(undefined, serverNow + seconds * 1000), true)
    try {
      expect(mounted.hook()).toMatchObject({ isOpen: true, cooldownSec: seconds, expired: false })
      act(() => void vi.advanceTimersByTime(seconds * 1000 - 250))
      expect(mounted.hook().expired).toBe(false)
      act(() => void vi.advanceTimersByTime(250))
      expect(mounted.hook().expired).toBe(true)
    } finally {
      mounted.unmount()
    }
  })

  it("expires without claiming a confirmed target, then closes until the next offer", () => {
    vi.useFakeTimers()
    const mounted = mountHook()

    act(() => void vi.advanceTimersByTime(TARGET_VOTE_WINDOW_MS))
    expect(mounted.hook()).toMatchObject({ isOpen: true, locked: false, expired: true })

    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    expect(mounted.hook().isOpen).toBe(false)

    mounted.render({ ...activeSelection(), offerId: "offer-2" })
    expect(mounted.hook()).toMatchObject({ isOpen: true, expired: false })
    mounted.unmount()
  })

  it("closes shortly after a confirmed target", () => {
    vi.useFakeTimers()
    const mounted = mountHook()

    act(() => mounted.hook().selectTeam("red"))
    act(() => mounted.hook().submit())
    answerVote({ accepted: true })
    expect(mounted.hook()).toMatchObject({ isOpen: true, locked: true, expired: false })

    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    expect(mounted.hook().isOpen).toBe(false)
    mounted.unmount()
  })

  // Submits just before the deadline and lets it pass without an answer.
  const submitAtTheLastMoment = () => {
    vi.useFakeTimers()
    const mounted = mountHook()
    act(() => mounted.hook().selectTeam("red"))
    act(() => void vi.advanceTimersByTime(TARGET_VOTE_WINDOW_MS - 500))
    act(() => mounted.hook().submit())
    act(() => void vi.advanceTimersByTime(500))
    return mounted
  }

  it("confirms a timely vote whose answer arrives after the deadline", () => {
    const mounted = submitAtTheLastMoment()
    expect(mounted.hook()).toMatchObject({ awaiting: true, expired: false })

    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS + 500))
    expect(mounted.hook()).toMatchObject({ isOpen: true, awaiting: true })

    answerVote({ accepted: true })
    expect(mounted.hook()).toMatchObject({
      isOpen: true,
      locked: true,
      awaiting: false,
      expired: false,
    })
    mounted.unmount()
  })

  it("stops waiting for a missing answer and closes without calling it expired", () => {
    const mounted = submitAtTheLastMoment()

    act(() => void vi.advanceTimersByTime(VOTE_ACK_GRACE_MS))
    expect(mounted.hook()).toMatchObject({
      isOpen: true,
      unconfirmed: true,
      pending: false,
      locked: false,
      expired: false,
    })

    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    expect(mounted.hook().isOpen).toBe(false)
    mounted.unmount()
  })

  it("expires a vote the server denies after the deadline", () => {
    const mounted = submitAtTheLastMoment()

    answerVote({ accepted: false, reason: "vote_closed" })
    expect(mounted.hook()).toMatchObject({ expired: true, awaiting: false })
    mounted.unmount()
  })

  it("keeps the full window on an unsynced phone whose clock runs 15 s ahead", () => {
    vi.useFakeTimers()
    const serverDeadline = Date.now() + TARGET_VOTE_WINDOW_MS
    vi.setSystemTime(Date.now() + 15_000)
    const mounted = mountHook(activeSelection(undefined, serverDeadline))

    expect(mounted.hook()).toMatchObject({
      isOpen: true,
      expired: false,
      cooldownSec: TARGET_VOTE_WINDOW_MS / 1000,
    })
    mounted.unmount()
  })

  it("does not open when anti-repeat blocks the only other team", () => {
    const mounted = mountHook(activeSelection([team("red", { selectable: false })]))

    expect(mounted.hook().isOpen).toBe(false)
    mounted.unmount()
  })

  it("closes on Escape without a vote and hands the focus back to the game view", () => {
    const container = domDocument.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    const selection = activeSelection()
    dialogRef.onOpenChange = null
    const render = () =>
      act(() =>
        root.render(
          createElement(TargetTeamVote, { mode: "flowerBattle", selection }),
        ),
      )
    render()

    act(() => dialogRef.onOpenChange?.(false))
    dialogRef.onOpenChange = null
    render()
    expect(dialogRef.onOpenChange).toBeNull()
    expect(emitMock).not.toHaveBeenCalled()

    const focus = vi.fn()
    const querySelector = vi.fn(() => ({ focus }))
    vi.stubGlobal("document", { querySelector })
    const preventDefault = vi.fn()
    dialogRef.onCloseAutoFocus?.({ preventDefault } as unknown as Event)
    expect(querySelector).toHaveBeenCalledWith('[data-audience="player"]')
    expect(focus).toHaveBeenCalledOnce()
    vi.stubGlobal("document", domDocument)
    act(() => root.unmount())
  })

  // From the wire through the store into the hook, in a game of red and blue.
  // SELECTED is the payload pinned by powerup_selected_target_vote_golden
  // (rust/protocol/src/experience.rs), apart from the clock-dependent deadline.
  describe("with server events in a two-team game", () => {
    const selected = (
      candidates: PowerupTargetCandidate[] | null,
    ): PowerupSelected => ({
      gameId: "game-1",
      teamId: "red",
      offerId: "offer-1",
      optionIndex: 2,
      optionId: "acid_rain",
      selectedAtServerMs: 1_700_000_001_000,
      ...(candidates && {
        targetVote: {
          deadlineAtServerMs: Date.now() + TARGET_VOTE_WINDOW_MS,
          candidates,
        },
      }),
    })
    const blueFertilizer: PowerupApplied = {
      gameId: "game-1",
      sourceTeamId: "blue",
      optionId: "fertilizer",
      applied: { kind: "fertilizer", growthStage: 3 },
    }

    const mountPlayer = () => {
      usePlayerStore.setState({
        flowerBattlePlayerStatus: {
          gameId: "game-1",
          teamId: "red",
        } as FlowerBattlePlayerStatus,
      })
      const root = createRoot(
        domDocument.createElement("div") as unknown as HTMLElement,
      )
      const resultRef: { current: UseTargetTeamVoteResult | null } = {
        current: null,
      }
      function Player() {
        const { selection } = usePlayerStore().flowerBattlePowerup
        resultRef.current = useTargetTeamVote({
          mode: "flowerBattle",
          selection: selection as TargetVoteSelection | null,
        })
        return null
      }
      act(() => root.render(createElement(Player)))
      const store = usePlayerStore.getState()
      return {
        hook: () => resultRef.current,
        select: (payload: PowerupSelected) =>
          act(() =>
            store.receiveFlowerBattlePowerupSelected(payload, "game-1", {
              fallbackOfferId: null,
              localSelectedAtServerMs: 0,
            }),
          ),
        apply: (payload: PowerupApplied) =>
          act(() => store.receiveFlowerBattlePowerupApplied(payload, "game-1")),
        unmount: () => act(() => root.unmount()),
      }
    }

    it("offers exactly the opponent the server lists", () => {
      const player = mountPlayer()
      player.select(selected([team("blue", { shielded: true })]))

      expect(player.hook()).toMatchObject({
        isOpen: true,
        candidates: [{ teamId: "blue", shielded: true, selectable: true }],
      })
      player.unmount()
    })

    it("stays closed when the server opened no target vote", () => {
      const player = mountPlayer()
      player.select(selected(null))

      expect(player.hook()?.isOpen).toBe(false)
      player.unmount()
    })

    it("keeps the target vote open while the other team finishes its own power-up", () => {
      const player = mountPlayer()
      player.select(selected([team("blue")]))

      player.apply(blueFertilizer)
      expect(player.hook()?.isOpen).toBe(true)

      player.apply({
        gameId: "game-1",
        sourceTeamId: "red",
        optionId: "acid_rain",
        targetTeamId: "blue",
        applied: { kind: "restored_idempotent" },
      })
      expect(player.hook()?.isOpen).toBe(false)
      player.unmount()
    })

    it("ends the countdown when the server closes the vote without a target", () => {
      const player = mountPlayer()
      player.select(selected([team("blue")]))
      player.select(selected(null))

      expect(player.hook()).toMatchObject({ isOpen: true, expired: true })
      player.unmount()
    })
  })
})


describe("useTargetTeamVote hook (WP-16, Issue 1388)", () => {
  let domDocument: DomDocument

  beforeEach(() => {
    domDocument = createDomDocument()
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal("HTMLElement", class HTMLElement { readonly tagName = "HTMLElement" })
    vi.stubGlobal("HTMLDivElement", class HTMLDivElement { readonly tagName = "DIV" })
    vi.stubGlobal("Node", class Node { readonly nodeType = 1 })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.stubGlobal("localStorage", { getItem: () => "tok-abc" })
    usePlayerStore.getState().reset()
    usePlayerStore.setState({ gameId: "game-1" })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("isOpen is true when acid_rain selection exists (phase-independent per Issue 1388)", () => {
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)
    const resultRef: { current: UseTargetTeamVoteResult | null } = { current: null }

    function TestHook() {
      resultRef.current = useTargetTeamVote({
        mode: "flowerBattle",
        selection: activeSelection(),
      })
      return null
    }

    let isOpen = false
    act(() => {
      root.render(createElement(TestHook))
    })
    if (resultRef.current) {
      isOpen = resultRef.current.isOpen
    }

    act(() => {
      root.unmount()
    })
    container.remove()

    // Fix verifies: isOpen computes correctly regardless of phase
    // (the server window runs from the SELECTED emit, independent of client phase)
    expect(isOpen).toBe(true)
  })
})
