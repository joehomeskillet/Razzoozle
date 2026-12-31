import { EVENTS } from "@razzoozle/common/constants"
import type { PowerupVoteAck } from "@razzoozle/common/types/game/socket"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { VoteBoard } from "@razzoozle/web/features/game/phone/states/VoteBoard"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { act, createElement, useEffect, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  FlowerPowerupVote,
  FlowerPowerupVoteCards,
  type FlowerPowerupVoteCardsProps,
} from "../FlowerPowerupVote"
import {
  parsePowerupOptions,
  POWERUP_VOTE_WINDOW_MS,
  VOTE_CLOSE_DELAY_MS,
  type PowerupOfferView,
} from "../flower-battle.types"
import { VOTE_ACK_GRACE_MS } from "../hooks/useVoteAck"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}))

vi.mock("@razzoozle/web/features/game/phone/states/VoteBoard", () => ({ VoteBoard: vi.fn(() => null) }))

const { emitMock, ackHandlerRef, dialogRef, cardsElementRef } = vi.hoisted(() => ({
  emitMock: vi.fn(),
  ackHandlerRef: { current: null as ((_ack: PowerupVoteAck) => void) | null },
  // `fading`: a closed dialog stays mounted, as during its fade-out.
  dialogRef: { onOpenChange: null as ((_open: boolean) => void) | null, fading: false },
  // The Content mock stashes the <FlowerPowerupVoteCards …/> element so the
  // emit tests can drive the real component's onSelect/onSubmit handlers.
  cardsElementRef: {
    current: null as { props: FlowerPowerupVoteCardsProps } | null,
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

/** The server's answer to the vote emitted last. */
const answerVote = (answer: Pick<PowerupVoteAck, "accepted" | "reason">) =>
  act(() =>
    ackHandlerRef.current?.({
      ...answer,
      battleRevision: "1",
      clientMessageId: emitMock.mock.lastCall?.[1].clientMessageId as string,
    }),
  )

// Portal-free pass-through: Content captures its Cards child element instead
// of rendering it, so the whole mounted tree produces no DOM nodes (vitest
// env is node) while the handlers stay reachable via the element's props.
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
    if (!open && !dialogRef.fading) return null
    dialogRef.onOpenChange = onOpenChange
    return children
  },
  Portal: ({ children }: { children?: ReactNode }) => children,
  Overlay: () => null,
  Content: ({ children }: { children?: ReactNode }) => {
    cardsElementRef.current = children as {
      props: FlowerPowerupVoteCardsProps
    }
    // Unmounted Content = closed dialog, so tests can observe the closing.
    useEffect(
      () => () => {
        cardsElementRef.current = null
      },
      [],
    )
    return null
  },
}))

const futureOffer = (offerType: string): PowerupOfferView => ({
  id: "offer-1",
  offerType,
  // Past the vote window, so the time bar shows the window and not this deadline.
  expiresAt: Date.now() + POWERUP_VOTE_WINDOW_MS + 5_000,
})

// FlowerPowerupVoteCards is the portal-free presentational half of
// FlowerPowerupVote (see the component's docstring): Radix's Portal only
// materialises its children once mounted via useLayoutEffect, which never
// fires during renderToStaticMarkup, so content living inside
// RadixAlertDialog.Portal is structurally unreachable from a static-markup
// test. Exercising Cards directly is how the actual vote markup gets real
// (non-attrappen) coverage.
const noop = () => {}
const renderCards = (
  options: ReturnType<typeof parsePowerupOptions>,
  overrides: Partial<Parameters<typeof FlowerPowerupVoteCards>[0]> = {},
) =>
  renderToStaticMarkup(
    <FlowerPowerupVoteCards
      options={options}
      selected={null}
      cardsDisabled={false}
      locked={false}
      statusMessage=""
      cooldownSec={10}
      totalSec={10}
      onSelect={noop}
      onSubmit={noop}
      {...overrides}
    />,
  )

describe("parsePowerupOptions (WP-FLB-16 wire parsing)", () => {
  it("parses exactly 3 options from a comma-joined offerType (hard literal)", () => {
    expect(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield")).toEqual([
      "fertilizer",
      "sunbeam",
      "umbrella_shield",
    ])
  })

  it("drops unknown/garbled ids and never returns more than 3", () => {
    expect(
      parsePowerupOptions("fertilizer, sunbeam ,bogus,umbrella_shield,acid_rain"),
    ).toEqual(["fertilizer", "sunbeam", "umbrella_shield"])
  })
})

describe("FlowerPowerupVoteCards (Player Client, WP-FLB-16)", () => {
  it("renders exactly 3 cards parsed from the comma-joined offerType wire field", () => {
    const html = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"))

    expect(html).toContain('data-testid="flb-powerup-option-fertilizer"')
    expect(html).toContain('data-testid="flb-powerup-option-sunbeam"')
    expect(html).toContain('data-testid="flb-powerup-option-umbrella_shield"')
    expect(html).not.toContain('data-testid="flb-powerup-option-acid_rain"')
    // Exactly 3 radio cards, never a 4th.
    expect(html.match(/role="radio"/g)?.length).toBe(3)
  })

  it("renders the locust_swarm option card with its testid", () => {
    const html = renderCards(parsePowerupOptions("acid_rain,locust_swarm,fertilizer"))
    expect(html).toContain('data-testid="flb-powerup-option-locust_swarm"')
  })

  it("renders name and effect copy keys for all 5 possible power-up options", () => {
    const comboA = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"))
    const comboB = renderCards(parsePowerupOptions("sunbeam,umbrella_shield,acid_rain"))
    const comboC = renderCards(parsePowerupOptions("fertilizer,acid_rain,locust_swarm"))
    const combined = comboA + comboB + comboC

    for (const id of [
      "fertilizer",
      "sunbeam",
      "umbrella_shield",
      "acid_rain",
      "locust_swarm",
    ]) {
      expect(combined).toContain(`flowerBattle.powerupVote.options.${id}.name`)
      expect(combined).toContain(`flowerBattle.powerupVote.options.${id}.effect`)
    }
  })

  it("renders locked/disabled cards once the offer has expired", () => {
    const html = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"), {
      cardsDisabled: true,
      locked: true,
      cooldownSec: 0,
    })

    // All 3 option cards (not the submit button) carry the native `disabled`
    // attribute on their own opening tag — no late tap possible.
    const cardTags = html.match(/<button[^>]*data-testid="flb-powerup-option-[^"]+"[^>]*>/g)
    expect(cardTags?.length).toBe(3)
    for (const tag of cardTags ?? []) {
      expect(tag).toContain("disabled")
    }
  })

  it("marks the selected card via aria-checked and exposes the required aria attributes", () => {
    const html = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"), {
      selected: "sunbeam",
    })

    expect(html).toContain('role="radiogroup"')
    expect(html.match(/role="radio"/g)?.length).toBe(3)
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')

    const sunbeamCard = html.slice(html.indexOf('data-testid="flb-powerup-option-sunbeam"') - 200)
    expect(sunbeamCard.slice(0, 260)).toContain('aria-checked="true"')
  })

  it("renders the submit button testid and a spinner until the server answered", () => {
    const unsubmitted = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"))
    expect(unsubmitted).toContain('data-testid="flb-powerup-submit"')

    const pending = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"), {
      pending: true,
      cardsDisabled: true,
    })
    expect(pending).toContain('data-testid="flb-powerup-submit"')
    expect(pending).toContain("animate-spin")
    expect(pending).not.toContain("powerupVote.status.submitted")

    const locked = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"), {
      locked: true,
      cardsDisabled: true,
    })
    expect(locked).not.toContain("animate-spin")
    expect(locked).toContain("powerupVote.status.submitted")
  })

  it("shows its own text without a spinner when the time ran out unsubmitted", () => {
    const html = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"), {
      cardsDisabled: true,
      expired: true,
      cooldownSec: 0,
    })
    const submit = html.slice(html.indexOf('data-testid="flb-powerup-submit"'))

    expect(submit).toContain("powerupVote.status.expired")
    expect(html).not.toContain("powerupVote.status.submitted")
    expect(html).not.toContain("animate-spin")
  })

  it("renders the error visibly, outside the sr-only status region", () => {
    const html = renderCards(parsePowerupOptions("fertilizer,sunbeam,umbrella_shield"), {
      errorMessage: "Fehler",
    })
    const errorTag = /<p[^>]*data-testid="flb-powerup-error"[^>]*>/.exec(html)?.[0]

    expect(errorTag).toContain('role="alert"')
    expect(errorTag).not.toContain("sr-only")
    expect(html).toContain("Fehler</p>")
  })
})

describe("FlowerPowerupVoteCards — answer after the deadline", () => {
  it("tells a late and a missing answer apart from an expired vote", () => {
    const options = parsePowerupOptions("fertilizer,sunbeam,umbrella_shield")
    const awaiting = renderCards(options, { pending: true, awaiting: true })
    expect(awaiting).toContain("powerupVote.status.awaiting")
    expect(awaiting).toContain("animate-spin")

    const unconfirmed = renderCards(options, { unconfirmed: true })
    expect(unconfirmed).toContain("powerupVote.status.unconfirmed")
    expect(unconfirmed).not.toContain("animate-spin")
    expect(awaiting + unconfirmed).not.toContain("powerupVote.status.expired")
  })
})

describe("FlowerPowerupVote (Player Client, WP-FLB-16) — mode/offer gating", () => {
  it("renders nothing outside FlowerBattle mode, even with an active offer", () => {
    const html = renderToStaticMarkup(
      <FlowerPowerupVote
        mode="classic"
        offer={futureOffer("fertilizer,sunbeam,umbrella_shield")}
      />,
    )

    expect(html).toBe("")
  })

  it("renders nothing in FlowerBattle mode when there is no active offer", () => {
    const html = renderToStaticMarkup(<FlowerPowerupVote mode="flowerBattle" offer={null} />)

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

describe("FlowerPowerupVote (Player Client) — live vote emit", () => {
  const getItemMock = vi.fn<(_key: string) => string | null>()
  let domDocument: DomDocument

  const mountVote = (board = false, initialOffer = futureOffer("fertilizer,sunbeam,umbrella_shield")) => {
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)
    const render = (offer: PowerupOfferView) =>
      act(() => {
        root.render(createElement(FlowerPowerupVote, { mode: "flowerBattle", offer, board }))
      })
    render(initialOffer)
    return {
      render,
      isOpen: () => cardsElementRef.current !== null,
      cards: (): FlowerPowerupVoteCardsProps => {
        const element = cardsElementRef.current
        if (!element) throw new Error("Cards element was not captured")
        return element.props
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
    cardsElementRef.current = null
  })

  afterEach(() => {
    dialogRef.fading = false
    vi.useRealTimers()
    useLowLatencyStore.getState().reset()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("emits exactly one SUBMIT_POWERUP_VOTE with the offer id", () => {
    const mounted = mountVote()

    act(() => mounted.cards().onSelect("sunbeam"))
    act(() => mounted.cards().onSubmit())
    // Exactly-once: a second submit for the same offer is a guarded no-op.
    act(() => mounted.cards().onSubmit())

    expect(emitMock).toHaveBeenCalledTimes(1)
    expect(emitMock).toHaveBeenCalledWith(EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_VOTE, {
      gameId: "game-1",
      optionIndex: 1,
      playerToken: "tok-abc",
      clientMessageId: expect.any(String),
      offerId: "offer-1",
    })
    expect(mounted.cards()).toMatchObject({ pending: true, locked: false })

    answerVote({ accepted: true })
    expect(mounted.cards()).toMatchObject({ pending: false, locked: true })
    mounted.unmount()
  })

  it("never shows a denied vote as submitted", () => {
    const mounted = mountVote()

    act(() => mounted.cards().onSelect("sunbeam"))
    act(() => mounted.cards().onSubmit())
    answerVote({ accepted: false, reason: "invalid_choice" })
    expect(mounted.cards()).toMatchObject({
      locked: false,
      cardsDisabled: false,
      errorMessage: "game:flowerBattle.powerupVote.status.rejected",
    })

    act(() => mounted.cards().onSubmit())
    answerVote({ accepted: false, reason: "vote_closed" })
    expect(mounted.cards()).toMatchObject({ locked: false, expired: true })
    mounted.unmount()
  })

  it("closes on Escape without casting a vote", () => {
    const mounted = mountVote()

    act(() => dialogRef.onOpenChange?.(false))
    expect(mounted.isOpen()).toBe(false)
    expect(emitMock).not.toHaveBeenCalled()
    mounted.unmount()
  })

  it("casts no vote while it fades out after Escape", () => {
    dialogRef.fading = true
    const mounted = mountVote()

    act(() => mounted.cards().onSelect("sunbeam"))
    act(() => dialogRef.onOpenChange?.(false))
    expect(mounted.cards().cardsDisabled).toBe(true)
    act(() => mounted.cards().onSubmit())
    expect(emitMock).not.toHaveBeenCalled()
    mounted.unmount()
  })

  it("emits nothing without a stored playerToken (SEC-01) and stays unlocked", () => {
    getItemMock.mockReturnValue(null)
    const mounted = mountVote()

    act(() => mounted.cards().onSelect("sunbeam"))
    act(() => mounted.cards().onSubmit())

    expect(emitMock).not.toHaveBeenCalled()
    expect(mounted.cards().locked).toBe(false)
    expect(mounted.cards().errorMessage).toBe("game:flowerBattle.powerupVote.status.error")
    mounted.unmount()
  })

  it("powerup_vote_lasts_eleven_seconds", () => {
    vi.useFakeTimers()
    useLowLatencyStore.getState().reset()
    const mounted = mountVote()

    try {
      // No clock sync has run. The time bar still opens at 11 s.
      expect(useLowLatencyStore.getState()).toMatchObject({ offsetMs: 0, synced: false })
      expect(mounted.cards()).toMatchObject({
        cooldownSec: 11,
        totalSec: 11,
        expired: false,
      })

      act(() => void vi.advanceTimersByTime(10_900))
      expect(mounted.cards().expired).toBe(false)
      expect(mounted.cards().cooldownSec).toBeGreaterThan(0)

      act(() => void vi.advanceTimersByTime(200))
      expect(mounted.cards()).toMatchObject({ expired: true, cardsDisabled: true })
    } finally {
      mounted.unmount()
    }
  })

  it("keeps the result visible for three seconds on a fast phone", () => {
    vi.useFakeTimers()
    const serverNow = Date.now()
    vi.setSystemTime(serverNow + 9_000)
    useLowLatencyStore.getState().setOffset(serverNow - monoNow(), 20)
    usePlayerStore.getState().setStatus("SHOW_RESULT", {} as never)
    const mounted = mountVote(true, {
      ...futureOffer("fertilizer,sunbeam,umbrella_shield"), expiresAt: serverNow + POWERUP_VOTE_WINDOW_MS,
    })
    try {
      expect(VoteBoard).not.toHaveBeenCalled()
      act(() => void vi.advanceTimersByTime(3_000))
      expect(vi.mocked(VoteBoard).mock.lastCall?.[0]).toMatchObject({ clock: { seconds: 8 } })
    } finally {
      mounted.unmount()
    }
  })

  it("expires without claiming a submitted vote, then closes and reopens for the next offer", () => {
    vi.useFakeTimers()
    const mounted = mountVote()

    // No clock sync ran (offset 0): the countdown must still be the vote window.
    expect(mounted.cards().cooldownSec).toBe(POWERUP_VOTE_WINDOW_MS / 1000)
    act(() => void vi.advanceTimersByTime(POWERUP_VOTE_WINDOW_MS))
    expect(mounted.cards()).toMatchObject({
      locked: false,
      expired: true,
      cardsDisabled: true,
    })
    expect(emitMock).not.toHaveBeenCalled()

    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    expect(mounted.isOpen()).toBe(false)

    mounted.render({
      ...futureOffer("fertilizer,sunbeam,umbrella_shield"),
      id: "offer-2",
    })
    expect(mounted.cards()).toMatchObject({ expired: false, cardsDisabled: false })
    mounted.unmount()
  })

  const pauseGame = (paused: boolean) =>
    act(() => usePlayerStore.getState().setStatus(paused ? "PAUSED" : "SHOW_RESULT", {} as never))
  const resumedOffer = () => ({
    ...futureOffer("fertilizer,sunbeam,umbrella_shield"),
    expiresAt: monoNow() + 5_000,
  })

  it("leaves the pause screen free and takes the vote up again after a long pause", () => {
    vi.useFakeTimers()
    const mounted = mountVote()
    act(() => void vi.advanceTimersByTime(3_000))

    pauseGame(true)
    expect(mounted.isOpen()).toBe(false)
    act(() => void vi.advanceTimersByTime(60_000))

    pauseGame(false)
    mounted.render(resumedOffer())
    expect(mounted.cards()).toMatchObject({ expired: false, cardsDisabled: false, cooldownSec: 5 })
    act(() => void vi.advanceTimersByTime(5_000))
    expect(mounted.cards().expired).toBe(true)
    mounted.unmount()
  })

  // A phone that was offline gets no PAUSED, only the extended offer.
  it("reopens an expired vote when the server extends the same offer", () => {
    vi.useFakeTimers()
    const mounted = mountVote()
    act(() => void vi.advanceTimersByTime(POWERUP_VOTE_WINDOW_MS))
    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    expect(mounted.isOpen()).toBe(false)

    mounted.render(resumedOffer())
    expect(mounted.cards()).toMatchObject({ expired: false, cardsDisabled: false })
    mounted.unmount()
  })

  it.each(["vote", "Escape"])("stays closed after a pause once the player is done with %s", (done) => {
    vi.useFakeTimers()
    const mounted = mountVote()
    if (done === "vote") {
      act(() => mounted.cards().onSelect("sunbeam"))
      act(() => mounted.cards().onSubmit())
      answerVote({ accepted: true })
      act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    } else {
      act(() => dialogRef.onOpenChange?.(false))
    }

    pauseGame(true)
    pauseGame(false)
    mounted.render(resumedOffer())
    expect(mounted.isOpen()).toBe(false)
    mounted.unmount()
  })

  // Submits just before the deadline and lets it pass without an answer.
  const submitAtTheLastMoment = () => {
    vi.useFakeTimers()
    const mounted = mountVote()
    act(() => mounted.cards().onSelect("sunbeam"))
    act(() => void vi.advanceTimersByTime(POWERUP_VOTE_WINDOW_MS - 500))
    act(() => mounted.cards().onSubmit())
    act(() => void vi.advanceTimersByTime(500))
    return mounted
  }

  it("confirms a timely vote whose answer arrives after the deadline", () => {
    const mounted = submitAtTheLastMoment()
    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS + 500))
    expect(mounted.cards()).toMatchObject({ awaiting: true, expired: false })

    answerVote({ accepted: true })
    expect(mounted.cards()).toMatchObject({
      locked: true,
      awaiting: false,
      expired: false,
    })
    mounted.unmount()
  })

  it("stops waiting for a missing answer and closes without calling it expired", () => {
    const mounted = submitAtTheLastMoment()

    act(() => void vi.advanceTimersByTime(VOTE_ACK_GRACE_MS))
    expect(mounted.cards()).toMatchObject({
      unconfirmed: true,
      cardsDisabled: true,
      locked: false,
      expired: false,
    })

    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    expect(mounted.isOpen()).toBe(false)
    mounted.unmount()
  })

  it("keeps the full window on an unsynced phone whose clock runs 15 s ahead", () => {
    vi.useFakeTimers()
    const mounted = mountVote()
    const offer = {
      ...futureOffer("fertilizer,sunbeam,umbrella_shield"),
      id: "offer-2",
      expiresAt: Date.now() + POWERUP_VOTE_WINDOW_MS,
    }
    vi.setSystemTime(Date.now() + 15_000)
    mounted.render(offer)

    expect(mounted.cards()).toMatchObject({
      expired: false,
      cooldownSec: POWERUP_VOTE_WINDOW_MS / 1000,
    })
    mounted.unmount()
  })

  it("closes shortly after a submitted vote instead of covering the result", () => {
    vi.useFakeTimers()
    const mounted = mountVote()

    act(() => mounted.cards().onSelect("sunbeam"))
    act(() => mounted.cards().onSubmit())
    answerVote({ accepted: true })
    expect(mounted.cards()).toMatchObject({ locked: true, expired: false })

    act(() => void vi.advanceTimersByTime(VOTE_CLOSE_DELAY_MS))
    expect(mounted.isOpen()).toBe(false)
    mounted.unmount()
  })
})
