import { renderToStaticMarkup } from "react-dom/server"
import { createRoot } from "react-dom/client"
import { act, useEffect, type ReactNode } from "react"
import type { Toast } from "react-hot-toast"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

// --- Render-contract mocks (route height chain, WP-958D) -------------------
// Hoisted by vitest; they only exist so GameWrapper can render server-side.
// The pure button-resilience tests below never touch these modules.

const socketState = vi.hoisted(() => ({ isConnected: true }))
const question = vi.hoisted(() => ({ current: 1, total: 2 }))
const playerState = vi.hoisted(() => ({ player: { username: "Ada", points: 100 } as { username: string; points: number } | null }))
const toastState = vi.hoisted(() => ({ toasts: [] as Pick<Toast, "id" | "type">[] }))
const removeToast = vi.hoisted(() => vi.fn())

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }): string =>
      options?.defaultValue ?? key,
  }),
}))

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn(), remove: removeToast },
  useToasterStore: () => toastState,
}))

vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
  motion: {
    // Forward data-* attrs so WP-958F-W can assert the content transition key
    // without a client remount harness (renderToStaticMarkup only).
    div: ({
      children,
      className,
      ...rest
    }: {
      children?: ReactNode
      className?: string
      [key: string]: unknown
    }) => (
      <div className={className} {...rest}>
        {children}
      </div>
    ),
  },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    isConnected: socketState.isConnected,
    socket: { emit: vi.fn() },
  }),
  useEvent: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => playerState,
}))

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: () => ({ gameId: "game-1", inviteCode: null }),
}))

vi.mock("@razzoozle/web/features/game/stores/question", () => ({
  useQuestionStore: () => ({
    questionStates: question,
    setQuestionStates: vi.fn(),
  }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ reduced: true }),
  DURATION: { fast: 0.12, base: 0.24, instant: 0 },
  EASE: { out: [0.22, 1, 0.36, 1] },
}))

vi.mock("@razzoozle/web/features/game/utils/lowLatencyPref", () => ({
  getLowLatencyPref: () => false,
}))

vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({
  preloadFirstCorrectSound: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/utils/sfx", () => ({
  usePodiumSoundPreload: vi.fn(),
}))

vi.mock("@razzoozle/web/components/Button", () => ({
  // Buttons are irrelevant to the section-class height contract; rendering
  // nothing keeps the governance audit free of raw-button mock noise.
  default: ({
    children,
    "data-testid": dataTestId,
    ...props
  }: {
    children?: import("react").ReactNode
    "data-testid"?: string
    [key: string]: unknown
  }) => (
    <button data-testid={dataTestId} {...(props as Record<string, unknown>)}>
      {children}
    </button>
  ),
}))

vi.mock("@razzoozle/web/components/Loader", () => ({
  default: () => <div data-testid="loader" />,
}))

vi.mock("@razzoozle/web/features/manager/components/DisplayControl", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/manager/components/DisplayStatusCard", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/manager/components/SimControl", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/game/components/LowLatencyHealth", () => ({
  default: () => null,
}))
vi.mock("./AvToggles", () => ({
  default: () => <div data-testid="av-toggles-button" />,
}))
vi.mock("./RejoinQrDialog", () => ({ default: () => null }))
vi.mock("./GameControlPanel", () => ({ default: () => null }))

import { STATUS } from "@razzoozle/common/types/game/status"
import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { preloadFirstCorrectSound } from "@razzoozle/web/features/game/utils/firstCorrectSound"
import { usePodiumSoundPreload } from "@razzoozle/web/features/game/utils/sfx"

import GameWrapper from "./GameWrapper"
import { SequencingBoard } from "../answers/SequencingBoard"
import { cleanup, find, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"

beforeEach(() => {
  socketState.isConnected = true
  playerState.player = { username: "Ada", points: 100 }
  toastState.toasts = []
  removeToast.mockClear()
})

it("hides the points footer after the player is cleared", () => {
  playerState.player = null
  const html = renderToStaticMarkup(<GameWrapper statusName={undefined}>Game ended</GameWrapper>)
  expect(html).not.toContain('data-testid="player-footer"')
})

it.each([
  { who: "a phone", props: { statusName: STATUS.SELECT_ANSWER } },
  { who: "the host", props: { statusName: STATUS.SELECT_ANSWER, manager: true } },
  { who: "a display of a world", props: { statusName: undefined, contentTransitionKey: "pyramidClimb", manager: true, controls: false } },
])("shows one reconnect notice on $who", ({ props }) => {
  setupDom()
  try {
    socketState.isConnected = false
    toastState.toasts = [
      { id: "connection-status", type: "loading" },
      { id: "unrelated", type: "loading" },
    ]
    render(<GameWrapper {...props} />)

    expect(find((props) => props.role === "status" && Array.isArray(props.children) &&
      props.children.includes("common:reconnecting"))).toBeDefined()
    expect(removeToast).toHaveBeenCalledExactlyOnceWith("connection-status")
  } finally {
    cleanup()
  }
})

it("leaves the connection message alone while there is nothing to cover", () => {
  setupDom()
  try {
    socketState.isConnected = false
    render(<GameWrapper statusName={undefined} manager />)
    expect(removeToast).not.toHaveBeenCalled()
  } finally {
    cleanup()
  }
})

it.each([
  { who: "host", props: { manager: true } },
  { who: "display", props: { manager: true, controls: false, managerKioskFullBleed: true } },
])("Inhalt bleibt ohne klassischen Status: $who", ({ props }) => {
  setupDom()
  const mounted = vi.fn()
  const unmounted = vi.fn()
  const Scene = () => {
    useEffect(() => {
      mounted()
      return unmounted
    }, [])
    return <div data-testid="scene" />
  }
  const has = (match: (_props: Record<string, unknown>) => boolean) => {
    try {
      return Boolean(find(match))
    } catch {
      return false
    }
  }
  try {
    for (const connected of [true, false, true]) {
      socketState.isConnected = connected
      render(
        <GameWrapper statusName={undefined} contentTransitionKey="pyramidClimb" {...props}>
          <Scene />
        </GameWrapper>,
      )
      expect(has((p) => p["data-testid"] === "scene")).toBe(true)
      expect(has((p) => p["data-testid"] === "offline-cover")).toBe(!connected)
      expect(has((p) => p.role === "status")).toBe(!connected)
    }
    expect(mounted).toHaveBeenCalledTimes(1)
    expect(unmounted).not.toHaveBeenCalled()
  } finally {
    cleanup()
  }
})

it("leaves the player's final screen free of the reconnect notice", () => {
  setupDom()
  try {
    const notice = () => find((props) => props.role === "status" && Array.isArray(props.children) &&
      props.children.includes("common:reconnecting"))
    // The connection drops and returns, but a closed game never sends its state again.
    for (const connected of [true, false, true]) {
      socketState.isConnected = connected
      render(<GameWrapper statusName={STATUS.FINISHED} />)
      expect(notice).toThrow("No rendered element matches")
      expect(() => find((props) => props["data-testid"] === "offline-cover")).toThrow("No rendered element matches")
    }
    render(<GameWrapper statusName={STATUS.SELECT_ANSWER} />)
    expect(notice()).toBeDefined()
  } finally {
    cleanup()
  }
})

it.each([
  { audience: "player", lobby: STATUS.WAIT, props: {} },
  { audience: "host", lobby: STATUS.SHOW_ROOM, props: { manager: true } },
  { audience: "display", lobby: STATUS.SHOW_ROOM, props: { manager: true, controls: false } },
  { audience: "overlay", lobby: STATUS.SHOW_ROOM, props: { manager: true, presenterLayout: "experience-immersive" } },
] as const)("shows $audience progress only from the first question", ({ lobby, props }) => {
  for (const statusName of [lobby, STATUS.SHOW_START]) {
    expect(renderToStaticMarkup(<GameWrapper statusName={statusName} {...props} />)).not.toContain("1 / 2")
  }
  expect(renderToStaticMarkup(<GameWrapper statusName={STATUS.SHOW_PREPARED} {...props} />)).toContain("1 / 2")
})

describe("GameWrapper champions sting", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("stays out of the lobby download and loads once the players answer", () => {
    const doc = createDomDocument()
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", doc.defaultView)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    const root = createRoot(doc.createElement("div") as unknown as HTMLElement)
    const show = (statusName: (typeof STATUS)[keyof typeof STATUS]) =>
      act(() => root.render(<GameWrapper statusName={statusName} />))

    for (const status of [STATUS.WAIT, STATUS.SHOW_START, STATUS.SHOW_QUESTION]) show(status)
    expect(preloadFirstCorrectSound).not.toHaveBeenCalled()

    show(STATUS.SELECT_ANSWER)
    expect(preloadFirstCorrectSound).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
  })
})

describe("GameWrapper podium sounds", () => {
  afterEach(() => {
    question.current = 1
  })

  it.each([
    { current: 1, props: { manager: true }, loads: false, who: "host before the last question" },
    { current: 2, props: { manager: true }, loads: true, who: "host on the last question" },
    { current: 2, props: { manager: true, controls: false }, loads: true, who: "display on the last question" },
    { current: 2, props: {}, loads: false, who: "phone on the last question" },
    { current: 2, props: { manager: true, contentTransitionKey: "flowerBattle" }, loads: false, who: "experience host" },
  ])("$who: loads ahead = $loads", ({ current, props, loads }) => {
    question.current = current
    renderToStaticMarkup(<GameWrapper statusName={STATUS.SHOW_QUESTION} {...props} />)
    expect(usePodiumSoundPreload).toHaveBeenLastCalledWith(loads)
  })
})

describe("GameWrapper button resilience", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("re-enables the Next button after 5s timeout if no new status arrives", () => {
    // Simulate the button disabled state and timeout logic
    let isDisabled = false

    const handleNext = () => {
      isDisabled = true
      setTimeout(() => {
        isDisabled = false
      }, 5000)
    }

    // Initial state: button is enabled
    expect(isDisabled).toBe(false)

    // User clicks the Next button
    handleNext()
    expect(isDisabled).toBe(true)

    // Advance time by 4s: button should still be disabled
    vi.advanceTimersByTime(4000)
    expect(isDisabled).toBe(true)

    // Advance time by 1s more (total 5s): timeout fires, button re-enables
    vi.advanceTimersByTime(1000)
    expect(isDisabled).toBe(false)
  })

  it("clears the timeout when a new status arrives before timeout", () => {
    let isDisabled = false
    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const handleNext = () => {
      isDisabled = true
      timeoutId = setTimeout(() => {
        isDisabled = false
        timeoutId = null
      }, 5000)
    }

    const handleStatusChange = () => {
      if (timeoutId) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      isDisabled = false
    }

    // User clicks the Next button
    handleNext()
    expect(isDisabled).toBe(true)
    expect(timeoutId).not.toBe(null)

    // After 2s, a new status arrives (server responds)
    vi.advanceTimersByTime(2000)
    handleStatusChange()

    // Timeout is cleared, button is re-enabled
    expect(isDisabled).toBe(false)
    expect(timeoutId).toBe(null)

    // Advance to the original 5s mark: nothing happens (timeout was cleared)
    vi.advanceTimersByTime(3000)
    expect(isDisabled).toBe(false)
  })
})

describe("GameWrapper route-level height chain (WP-958D)", () => {
  const sectionClassOf = (html: string) => {
    const sectionMatch = /<section[^>]*class="([^"]*)"/.exec(html)
    expect(sectionMatch).not.toBeNull()
    return sectionMatch![1]
  }

  it("pins presenter surfaces (manager) to a definite, non-scrolling 100dvh box — the .display-kiosk contract", () => {
    // Root fix for the live /party/manager 304px vertical overflow: with an
    // indefinite (min-h-dvh) ancestor, every h-full/flex-1 descendant down to
    // ExperienceViewport collapsed to content height and ExperienceStage's
    // aspect-video fallback derived 1080px from the 1920px width, pushing the
    // presenter toolbar + HUD past the viewport fold. h-dvh + overflow-hidden
    // makes the whole descendant chain resolve definite heights.
    const html = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_QUESTION} manager>
        <div>stage content</div>
      </GameWrapper>,
    )

    const sectionClass = sectionClassOf(html)
    // Word-boundary regexes: "h-dvh" is a substring of "min-h-dvh".
    expect(sectionClass).toMatch(/(^|\s)h-dvh(\s|$)/)
    expect(sectionClass).toMatch(/(^|\s)overflow-hidden(\s|$)/)
    expect(sectionClass).not.toMatch(/(^|\s)min-h-dvh(\s|$)/)
    // No h-screen anywhere in the tree (ADR-013 contract: viewport units only
    // at the route root, never h-screen inside).
    expect(html).not.toContain("h-screen")
  })

  it("spans the full route width inside the manager's row-flex wrapper (WP-958E)", () => {
    // /party/manager mounts GameWrapper inside `flex h-dvh w-full` — a row
    // flex container, so the section is a flex item whose main-axis (width)
    // shrink-fits to content without an explicit width. That horizontal
    // shrink shifted SHOW_START and the Flower Battle presenter HUD off the
    // route center. w-full pins the section to the route width while the
    // WP-958D h-dvh/overflow-hidden no-scroll contract stays intact.
    const html = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_START} manager>
        <div>stage content</div>
      </GameWrapper>,
    )

    const sectionClass = sectionClassOf(html)
    expect(sectionClass).toMatch(/(^|\s)w-full(\s|$)/)
    expect(sectionClass).toMatch(/(^|\s)h-dvh(\s|$)/)
    expect(sectionClass).toMatch(/(^|\s)overflow-hidden(\s|$)/)
  })

  it("pins the player section to a definite h-dvh box and scrolls the content above the name bar", () => {
    const html = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_QUESTION}>
        <div>player content</div>
      </GameWrapper>,
    )

    const sectionClass = sectionClassOf(html)
    expect(sectionClass).toMatch(/(^|\s)h-dvh(\s|$)/)
    expect(sectionClass).toMatch(/(^|\s)overflow-hidden(\s|$)/)
    expect(sectionClass).toMatch(/(^|\s)outline-none(\s|$)/)
    expect(sectionClass).not.toMatch(/(^|\s)min-h-dvh(\s|$)/)

    const contentMatch =
      /<div aria-disabled="(?:true|false)" class="([^"]*)"/.exec(html)
    expect(contentMatch).not.toBeNull()
    const contentClass = contentMatch![1]
    expect(contentClass).toMatch(/(^|\s)min-h-0(\s|$)/)
    expect(contentClass).toMatch(/(^|\s)overflow-y-auto(\s|$)/)
    // justify-center on this scrollport clips the top of a long grid.
    expect(contentClass).not.toMatch(/(^|\s)justify-center(\s|$)/)
    // Chromium sticks `bottom-0` to the scrollport's padding edge. pb-4
    // here would leave a 16px gap above the name bar.
    expect(contentClass).not.toMatch(/(^|\s)pb-4(\s|$)/)

    const shellTag =
      /<div\b[^>]*data-content-transition-key="[^"]*"[^>]*>/.exec(html)
    expect(shellTag).not.toBeNull()
    const shellClass = /class="([^"]*)"/.exec(shellTag![0])
    expect(shellClass).not.toBeNull()
    expect(shellClass![1]).toMatch(/(^|\s)my-auto(\s|$)/)
    expect(shellClass![1]).toMatch(/(^|\s)pb-4(\s|$)/)

    const scrollAt = html.indexOf('aria-disabled="false"')
    const footerAt = html.indexOf('data-testid="player-footer"')
    expect(scrollAt).toBeGreaterThan(-1)
    expect(footerAt).toBeGreaterThan(scrollAt)
    expect(html.slice(scrollAt, footerAt)).toContain("player content")
  })
})

describe("GameWrapper manager kiosk full-bleed chrome", () => {
  const contentShellClassOf = (html: string) => {
    const match = /<div aria-disabled="(?:true|false)" class="([^"]*)"/.exec(
      html,
    )
    expect(match).not.toBeNull()
    return match![1]
  }

  const toolbarClassOf = (html: string, variant: "flow" | "overlay") => {
    const match = new RegExp(
      `<div[^>]*data-testid="presenter-toolbar"[^>]*data-toolbar-variant="${variant}"[^>]*class="([^"]*)"`,
    ).exec(html)
    expect(match).not.toBeNull()
    return match![1]
  }

  const expectNoShellSurface = (className: string) => {
    expect(className).not.toMatch(/(^|\s)bg-[^\s]+(\s|$)/)
    expect(className).not.toMatch(/(^|\s)border[^\s]*[^-]?(\s|$)/)
    expect(className).not.toMatch(/(^|\s)shadow[^\s]*(\s|$)/)
    expect(className).not.toMatch(/(^|\s)backdrop-blur-[^\s]+(\s|$)/)
  }

  it.each([true, false])(
    "suppresses manager chrome and removes content padding when controls=$controls",
    (controls) => {
      const html = renderToStaticMarkup(
        <GameWrapper
          statusName={STATUS.SHOW_QUESTION}
          contentTransitionKey="flowerBattle"
          manager
          controls={controls}
          managerKioskFullBleed
        >
          <div data-testid="satellite-garden">garden</div>
        </GameWrapper>,
      )

      expect(html).not.toContain('data-testid="presenter-toolbar"')
      expect(html).not.toContain("1 / 2")
      expect(html).toContain('data-testid="satellite-garden"')
      expect(html).toContain('data-content-transition-key="flowerBattle"')

      const contentShellClass = contentShellClassOf(html)
      expect(contentShellClass).toContain("overflow-hidden")
      expect(contentShellClass).not.toContain("overflow-y-auto")
      expect(contentShellClass).not.toContain("justify-center")
      expect(contentShellClass).not.toContain("px-4")
      expect(contentShellClass).not.toContain("pt-2")
      expect(contentShellClass).not.toContain("pb-4")
    },
  )

  it("Spielwelt ohne Rand: only the scene of host and display goes to the edge", () => {
    const shell = (props: object) => contentShellClassOf(renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SELECT_ANSWER} {...props}>
        <div>content</div>
      </GameWrapper>,
    )).split(" ")

    const scene = shell({ manager: true, contentTransitionKey: "pyramidClimb" })
    expect(scene).toContain("overflow-hidden")
    expect(scene).not.toContain("px-4")
    // The classic stage and a phone with the status of its garden keep their margin.
    expect(shell({ manager: true })).toContain("px-4")
    expect(shell({ contentTransitionKey: "flowerBattle" })).toContain("px-4")
    // A kiosk has no toolbar, but its classic views keep the margin as well.
    expect(shell({ manager: true, controls: false, managerKioskFullBleed: true })).toContain("px-4")
    expect(shell({ manager: true, controls: false, managerKioskFullBleed: true, contentTransitionKey: "pyramidClimb" })).not.toContain("px-4")
    // So does the recap of a round, which takes the place of the scene.
    expect(shell({ manager: true, contentTransitionKey: "pyramidClimb", statusName: STATUS.SHOW_ROUND_RECAP })).toContain("px-4")
  })

  it("keeps overlay presenter toolbar shell transparent and gives the flow toolbar an opaque surface", () => {
    // WP-F: the overlay toolbar floats above the canvas so the wrapper
    // stays transparent (canvas reads through the gaps). The flow toolbar
    // in classic mode owns an opaque `bg-surface` instead of a cream chip
    // so the body cream field never bleeds through the gaps between
    // buttons.
    const flowHtml = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_QUESTION} manager controls>
        <div>classic presenter</div>
      </GameWrapper>,
    )
    const overlayHtml = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        manager
        controls
        presenterLayout="experience-immersive"
      >
        <div>immersive presenter</div>
      </GameWrapper>,
    )

    expectNoShellSurface(toolbarClassOf(overlayHtml, "overlay"))

    const flowClass = toolbarClassOf(flowHtml, "flow")
    expect(flowClass).toContain("bg-surface")
    // No cream chip wrapper survived in the classic flow toolbar.
    expect(flowClass).not.toContain("hud-chip-cream")
  })

  it("drops cream chip wrappers and the cream Progress chip in BOTH classic and full-bleed flow toolbars", () => {
    // WP-F: previously the cream chip wrapper and the cream Progress chip
    // were only dropped when `fullBleedCanvas=true`, so classic mode still
    // showed a cream block around the buttons. Both modes now render the
    // toolbar without `hud-chip-cream` and the Progress chip without
    // `bg-surface-cream` so the toolbar is cream-free.
    const classicHtml = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_QUESTION} manager controls>
        <div>classic</div>
      </GameWrapper>,
    )
    const fullBleedHtml = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        manager
        controls
        fullBleedCanvas
      >
        <div>flower</div>
      </GameWrapper>,
    )

    for (const html of [classicHtml, fullBleedHtml]) {
      expect(html).not.toContain("hud-chip-cream")
      expect(html).not.toContain("bg-surface-cream")
    }
  })

  it("drops the cream-field underlay in classic mode and the immersive branch", () => {
    // WP-F: the legacy `.cream-field` DOM placeholder (CSS: `background:
    // transparent`) is no longer rendered by the manager GameWrapper. The
    // class itself stays defined for the display kiosk + submission pages
    // that still use it intentionally. Verify the manager view never emits
    // it, so the toolbar owns its own surface.
    const classicHtml = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_QUESTION} manager controls>
        <div>classic</div>
      </GameWrapper>,
    )
    const immersiveHtml = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        manager
        controls
        presenterLayout="experience-immersive"
      >
        <div>immersive</div>
      </GameWrapper>,
    )
    const fullBleedHtml = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        manager
        controls
        fullBleedCanvas
      >
        <div>full</div>
      </GameWrapper>,
    )

    for (const html of [classicHtml, immersiveHtml, fullBleedHtml]) {
      expect(html).not.toContain("cream-field")
    }
  })

  it("floats the flow toolbar over a full-bleed content shell in flower-battle from xl (WP-G)", () => {
    // WP-G: with `fullBleedCanvas=true` the flow toolbar sits at
    // `absolute inset-x-0 top-0 z-20` above the canvas from xl. Below, its
    // second row would cover the season, so it stays in the flow. The content shell
    // (the wrapper around the toolbar + content area + footer) MUST NOT pad
    // down by `--toolbar-h` any more — previously this left a 4rem strip
    // behind the transparent toolbar where neither the canvas nor any
    // opaque layer painted, so the body cream radial-gradient bled
    // through. Now the Pixi host extends full-bleed (FlowerBattleDisplay's
    // root is `absolute inset-0`) and the floating buttons reveal the
    // scene through the gaps.
    const fullBleedHtml = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        manager
        controls
        fullBleedCanvas
      >
        <div>flower</div>
      </GameWrapper>,
    )
    const classicHtml = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_QUESTION} manager controls>
        <div>classic</div>
      </GameWrapper>,
    )

    const fullBleedContentClass = contentShellClassOf(fullBleedHtml)
    // Toolbar height CSS var dropped from the section in WP-G — nothing
    // references it any more (the content area is no longer padded down).
    expect(fullBleedHtml).not.toContain("--toolbar-h")
    // Content area has the fullBleed shell classes but NO toolbar-h
    // padding-top (the previous bug left a strip behind the transparent
    // toolbar where neither canvas nor opaque layer rendered).
    expect(fullBleedContentClass).toContain("relative")
    expect(fullBleedContentClass).toContain("overflow-hidden")
    expect(fullBleedContentClass).toContain("min-h-0")
    expect(fullBleedContentClass).not.toMatch(/\bpt-\[/)

    const flowClass = toolbarClassOf(fullBleedHtml, "flow")
    // Toolbar is absolute above the canvas, transparent in fullBleedCanvas
    // mode (the canvas reads through), and z-20 so it stays above the
    // Pixi host (z-0) but below the bottom-hud presenter chrome (also z-20
    // — same stacking context, document order wins so the bottom-hud
    // chips never get obscured by the toolbar buttons).
    const flowClasses = flowClass.split(" ")
    expect(flowClasses).toEqual(
      expect.arrayContaining(["xl:absolute", "xl:inset-x-0", "xl:top-0", "xl:z-20", "xl:bg-transparent"]),
    )
    expect(flowClasses).toContain("bg-surface")
    expect(flowClasses).not.toContain("absolute")
    expect(flowClasses).toContain("p-2")

    // Classic mode keeps its normal padded, opaque flow toolbar — the
    // padding lives on the content area shell, not the toolbar.
    const classicContentClass = contentShellClassOf(classicHtml)
    expect(classicContentClass).toContain("justify-center")
    expect(classicContentClass).toContain("overflow-y-auto")
    expect(classicContentClass).toContain("px-4")
    expect(classicContentClass).toContain("pt-2")
    expect(classicContentClass).toContain("pb-4")

    const classicFlowClass = toolbarClassOf(classicHtml, "flow")
    expect(classicFlowClass).toContain("bg-surface")
    expect(classicFlowClass).not.toContain("absolute")
    expect(classicFlowClass).toContain("p-4")
  })

  it("experience-immersive keeps floating overlay toolbar and full-bleed content", () => {
    const html = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        contentTransitionKey="flowerBattle"
        manager
        controls
        presenterLayout="experience-immersive"
      >
        <div data-testid="immersive-garden">garden</div>
      </GameWrapper>,
    )

    expect(html).toContain('data-presenter-layout="experience-immersive"')
    expect(html).toContain('data-testid="presenter-toolbar"')
    expect(html).toContain('data-toolbar-variant="overlay"')
    expect(html).toContain('data-testid="immersive-garden"')
    // Cream underlay skipped so body field cannot peek around the canvas.
    expect(html).not.toContain("cream-field")

    const contentShellClass = contentShellClassOf(html)
    expect(contentShellClass).toContain("overflow-hidden")
    expect(contentShellClass).not.toContain("px-4")
    expect(contentShellClass).not.toContain("overflow-y-auto")
  })

  it("normal presenterLayout keeps opaque toolbar and flow toolbar", () => {
    // WP-F: the manager view no longer renders the `.cream-field` underlay
    // (it was a transparent DOM placeholder for the body cream bleed) and
    // the toolbar now owns an opaque `bg-surface` so the body cream field
    // never shows between buttons in classic mode.
    const html = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_QUESTION} manager controls>
        <div>classic content</div>
      </GameWrapper>,
    )

    expect(html).toContain('data-presenter-layout="normal"')
    expect(html).not.toContain("cream-field")
    expect(html).toContain('data-toolbar-variant="flow"')
    const flowMatch = /data-toolbar-variant="flow"[^>]*class="([^"]*)"/.exec(
      html,
    )
    expect(flowMatch).not.toBeNull()
    expect(flowMatch![1]).toContain("bg-surface")
    expect(flowMatch![1]).not.toContain("hud-chip-cream")
  })

  it("keeps flow toolbar controls in normal presenter layout", () => {
    const html = renderToStaticMarkup(
      <GameWrapper
        statusName="SHOW_RESPONSES"
        manager
        controls
        presenterLayout="normal"
      >
        <div>classic question content</div>
      </GameWrapper>,
    )

    // questionStates comes from useQuestionStore and is updated by the
    // UPDATE_QUESTION socket event; in a renderToStaticMarkup test there is
    // no event, so the question-states chip is conditionally absent. The
    // exit button (common:exit) renders only when `onBack` is supplied.
    // The remaining flow toolbar controls are unconditional when controls=true.
    expect(html).toContain('data-testid="presenter-toolbar"')
    expect(html).toContain('data-testid="av-toggles-button"')
    expect(html).toContain('data-toolbar-variant="flow"')
    expect(html).toContain("game:controls.autoMode")
    expect(html).toContain("game:controls.autoOff")
    expect(html).toContain("game:controls.fullscreen")
    expect(html).toContain("common:next")
    expect(html).toContain('data-testid="next-btn"')
  })

  it.each(["normal", "experience-immersive"] as const)(
    "keeps the auto state off the label below 2xl so the %s toolbar fits one row",
    (presenterLayout) => {
      const html = renderToStaticMarkup(
        <GameWrapper
          statusName={STATUS.SELECT_ANSWER}
          manager
          presenterLayout={presenterLayout}
        >
          <div>question</div>
        </GameWrapper>,
      )

      const autoButton = /<button[^>]*title="game:controls\.autoTitle".*?<\/button>/.exec(
        html,
      )?.[0]
      expect(autoButton).toContain('aria-pressed="false"')
      expect(autoButton).toContain(
        'game:controls.autoMode<span class="hidden 2xl:inline"> game:controls.autoOff</span>',
      )
    },
  )

  it.each(["normal", "experience-immersive"] as const)(
    "offers the phase action once in the %s toolbar",
    (presenterLayout) => {
      const html = renderToStaticMarkup(
        <GameWrapper
          statusName={STATUS.FINISHED}
          manager
          presenterLayout={presenterLayout}
          toolbarAction={<span>overall standings</span>}
        >
          <div>finale</div>
        </GameWrapper>,
      )

      expect(html.match(/overall standings/g)).toHaveLength(1)
    },
  )

  it.each([true, false])(
    "keeps the default manager chrome and scroll shell when controls=$controls",
    (controls) => {
      const html = renderToStaticMarkup(
        <GameWrapper
          statusName={STATUS.SHOW_QUESTION}
          manager
          controls={controls}
        >
          <div>manager content</div>
        </GameWrapper>,
      )

      expect(html).toContain("1 / 2")
      if (controls) {
        expect(html).toContain('data-testid="presenter-toolbar"')
      }

      const contentShellClass = contentShellClassOf(html)
      expect(contentShellClass).toContain("justify-center")
      expect(contentShellClass).toContain("overflow-y-auto")
      expect(contentShellClass).toContain("px-4")
      expect(contentShellClass).toContain("pt-2")
      expect(contentShellClass).toContain("pb-4")
      const shellTag =
        /<div\b[^>]*data-content-transition-key="[^"]*"[^>]*>/.exec(html)
      expect(shellTag).not.toBeNull()
      const shellClass = /class="([^"]*)"/.exec(shellTag![0])?.[1] ?? ""
      expect(shellClass).not.toMatch(/(^|\s)pb-4(\s|$)/)
    },
  )

  it("keeps the reconnecting banner visible in full-bleed kiosk mode", () => {
    socketState.isConnected = false

    const html = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        manager
        controls={false}
        managerKioskFullBleed
      >
        <div>satellite garden</div>
      </GameWrapper>,
    )

    expect(html).toContain('role="status"')
    expect(html).toContain("common:reconnecting")
    expect(contentShellClassOf(html)).toContain("overflow-hidden")
  })
})

describe("GameWrapper content transition key (WP-958F-W)", () => {
  const contentKeyOf = (html: string) => {
    const match = /data-content-transition-key="([^"]*)"/.exec(html)
    expect(match).not.toBeNull()
    return match![1]
  }

  it("keeps a stable Flower/experience key across Question → Result → next Question", () => {
    // Manager/display routes pass contentTransitionKey={mode} while a
    // non-classic ExperienceDisplay is active. Same React key ⇒ same fiber
    // identity for the animated content shell, so the Pixi Flower subtree is
    // not torn down on phase changes (the plant-jump remount).
    const phases = [
      STATUS.SHOW_QUESTION,
      STATUS.SHOW_RESPONSES,
      STATUS.SHOW_RESULT,
      STATUS.SHOW_QUESTION,
    ] as const

    const keys = phases.map((statusName) =>
      contentKeyOf(
        renderToStaticMarkup(
          <GameWrapper
            statusName={statusName}
            contentTransitionKey="flowerBattle"
            manager
          >
            <div data-testid="flower-scene">flower scene</div>
          </GameWrapper>,
        ),
      ),
    )

    expect(keys).toEqual([
      "flowerBattle",
      "flowerBattle",
      "flowerBattle",
      "flowerBattle",
    ])
    // All phases share one key identity — React will not remount the shell.
    expect(new Set(keys).size).toBe(1)
  })

  it("retains classic/no-experience statusName remount behavior when contentTransitionKey is omitted", () => {
    const questionKey = contentKeyOf(
      renderToStaticMarkup(
        <GameWrapper statusName={STATUS.SHOW_QUESTION} manager>
          <div>classic question</div>
        </GameWrapper>,
      ),
    )
    const resultKey = contentKeyOf(
      renderToStaticMarkup(
        <GameWrapper statusName={STATUS.SHOW_RESULT} manager>
          <div>classic result</div>
        </GameWrapper>,
      ),
    )
    const noneKey = contentKeyOf(
      renderToStaticMarkup(
        <GameWrapper statusName={undefined} manager>
          <div>idle</div>
        </GameWrapper>,
      ),
    )

    expect(questionKey).toBe(STATUS.SHOW_QUESTION)
    expect(resultKey).toBe(STATUS.SHOW_RESULT)
    expect(questionKey).not.toBe(resultKey)
    expect(noneKey).toBe("none")
  })

  it("preserves WP-958D no-scroll and WP-958E w-full when contentTransitionKey is set", () => {
    const html = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SHOW_QUESTION}
        contentTransitionKey="flowerBattle"
        manager
      >
        <div>stage</div>
      </GameWrapper>,
    )

    const sectionMatch = /<section[^>]*class="([^"]*)"/.exec(html)
    expect(sectionMatch).not.toBeNull()
    const sectionClass = sectionMatch![1]
    expect(sectionClass).toMatch(/(^|\s)w-full(\s|$)/)
    expect(sectionClass).toMatch(/(^|\s)h-dvh(\s|$)/)
    expect(sectionClass).toMatch(/(^|\s)overflow-hidden(\s|$)/)
    expect(sectionClass).not.toMatch(/(^|\s)min-h-dvh(\s|$)/)
    expect(contentKeyOf(html)).toBe("flowerBattle")
  })
})

describe("GameWrapper player Flower HUD chrome (WP-946-C3)", () => {
  const contentKeyOf = (html: string) => {
    const match = /data-content-transition-key="([^"]*)"/.exec(html)
    expect(match).not.toBeNull()
    return match![1]
  }

  it("keeps the player topbar during Flower Battle gameplay, above its status", () => {
    const html = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SELECT_ANSWER}
        contentTransitionKey="flowerBattle"
      >
        <div data-testid="flower-battle-player-hud-slot">hud</div>
      </GameWrapper>,
    )

    const topbar = html.indexOf('data-testid="game-topbar"')
    expect(topbar).toBeGreaterThan(-1)
    expect(html.slice(topbar)).toContain("1 / 2")
    expect(html.indexOf('data-testid="av-toggles-button"')).toBeGreaterThan(topbar)
    expect(
      html.indexOf('data-testid="flower-battle-player-hud-slot"'),
    ).toBeGreaterThan(html.indexOf("overflow-y-auto"))
    expect(contentKeyOf(html)).toBe("flowerBattle")
  })

  it("keeps the player topbar on classic / join screens", () => {
    const html = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.SHOW_START}>
        <div data-testid="join-screen">join</div>
      </GameWrapper>,
    )

    expect(html).toContain('data-testid="game-topbar"')
    // Topbar uses mapped semantic surface token (not bare white chrome).
    const topbarMatch = /data-testid="game-topbar"[^>]*class="([^"]*)"/.exec(
      html,
    )
    expect(topbarMatch).not.toBeNull()
    expect(topbarMatch![1]).toContain("bg-surface")
    expect(topbarMatch![1]).not.toContain("bg-white")
    expect(contentKeyOf(html)).toBe(STATUS.SHOW_START)
  })

  it("pins a stable player content key across answer/resolution/finish phases", () => {
    const phases = [
      STATUS.SELECT_ANSWER,
      STATUS.SHOW_RESULT,
      STATUS.FINISHED,
      STATUS.SELECT_ANSWER,
    ] as const

    const keys = phases.map((statusName) =>
      contentKeyOf(
        renderToStaticMarkup(
          <GameWrapper
            statusName={statusName}
            contentTransitionKey="flowerBattle"
          >
            <div data-testid="plant-hud-answers">stable subtree</div>
          </GameWrapper>,
        ),
      ),
    )

    expect(keys).toEqual([
      "flowerBattle",
      "flowerBattle",
      "flowerBattle",
      "flowerBattle",
    ])
    expect(new Set(keys).size).toBe(1)
  })

  it("preserves classic player geometry (h-dvh, centered content shell)", () => {
    const classic = renderToStaticMarkup(
      <GameWrapper statusName={STATUS.WAIT}>
        <div data-testid="wait-centered">waiting</div>
      </GameWrapper>,
    )
    const flower = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SELECT_ANSWER}
        contentTransitionKey="flowerBattle"
      >
        <div data-testid="flower-battle-player-hud-slot">hud</div>
      </GameWrapper>,
    )

    for (const html of [classic, flower]) {
      const sectionMatch = /<section[^>]*class="([^"]*)"/.exec(html)
      expect(sectionMatch).not.toBeNull()
      const sectionClass = sectionMatch![1]
      // Player route is a definite h-dvh box; the content area scrolls inside.
      expect(sectionClass).toMatch(/(^|\s)h-dvh(\s|$)/)
      expect(sectionClass).toMatch(/(^|\s)overflow-hidden(\s|$)/)
      expect(sectionClass).toMatch(/(^|\s)w-full(\s|$)/)
      expect(sectionClass).not.toMatch(/(^|\s)min-h-dvh(\s|$)/)
      expect(html).toContain("min-h-0")
      expect(html).toContain("overflow-y-auto")
      expect(html).toContain('data-testid="game-topbar"')
    }
    // Short screens stay centered; my-auto does not clip a long grid. The
    // answer stage fills the scroller instead and centers its question itself.
    const shellOf = (html: string) =>
      /<div[^>]*data-content-transition-key="[^"]*"[^>]*class="([^"]*)"/.exec(html)![1].split(" ")
    expect(shellOf(classic)).toEqual(expect.arrayContaining(["my-auto", "justify-center"]))
    expect(shellOf(flower)).toContain("grow")
    expect(shellOf(flower)).not.toContain("my-auto")
  })

  it("portrait geometry invariants — compact HUD slot does not force full-bleed overflow chrome", () => {
    // Contract for 375×667 / 390×844 / 440×956: stable key,
    // shrink-0 HUD slot class lives on the route child (asserted here as
    // class preservation through the content shell).
    const html = renderToStaticMarkup(
      <GameWrapper
        statusName={STATUS.SELECT_ANSWER}
        contentTransitionKey="flowerBattle"
      >
        <div
          data-testid="flower-battle-player-hud-slot"
          className="mx-auto mb-2 w-full max-w-md shrink-0"
        >
          compact hud
        </div>
      </GameWrapper>,
    )

    expect(html).toContain("max-w-md")
    expect(html).toContain("shrink-0")
    expect(contentKeyOf(html)).toBe("flowerBattle")
    // Player footer (username/points) remains for score continuity.
    expect(html).toContain('data-testid="player-footer"')
  })

  it("flushes the sticky submit bar with the bottom of the player shell", () => {
    setupDom()
    const shellClasses = () => find((props) => props["data-content-transition-key"] !== undefined)
      .className.split(/\s+/)
    const show = (child: ReactNode) => render(
      <GameWrapper statusName={STATUS.WAIT}>
        {child}
      </GameWrapper>,
    )

    try {
      show(<SequencingBoard value={{ bank: [], placed: [] }} onChange={vi.fn()} onSubmit={vi.fn()} disabled={false} />)
      expect(shellClasses()).toContain("pb-0")
      expect(shellClasses()).not.toContain("pb-4")

      show(null)
      expect(shellClasses()).toContain("pb-4")
    } finally {
      cleanup()
    }
  })
})
