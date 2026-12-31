import type { Player, Superlative } from "@razzoozle/common/types/game"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import {
  createDomDocument,
  type DomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { gestureArt } from "@razzoozle/web/features/characters/art/gesture"
import { recapArt } from "@razzoozle/web/features/characters/art/recap"
import { storyVictory } from "@razzoozle/web/features/characters/art/story"
import { trophyArt } from "@razzoozle/web/features/characters/art/trophy"
import { ICON_PATHS } from "@razzoozle/web/features/game/achievements/iconRegistry"
import { GameAudienceContext } from "@razzoozle/web/features/game/audience"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import enGame from "@razzoozle/web/locales/en/game.json"
import { createInstance } from "i18next"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import RecapSequence from "./RecapSequence"
import Leaderboard from "./states/Leaderboard"
import Prepared from "./states/Prepared"

const motionPref = vi.hoisted(() => ({ reduced: true }))

vi.mock("@tanstack/react-router", () => ({ useRouterState: () => "stage" }))

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>()
  const { createElement } = await import("react")
  const element = (tag: string) => ({
    animate, exit: _exit, initial: _initial, layout: _layout,
    transition: _transition, variants: _variants, ...props
  }: Record<string, unknown>) =>
    createElement(tag, { ...props, "data-animate": JSON.stringify(animate) })

  return {
    ...actual,
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
    motion: { div: element("div"), h2: element("h2"), section: element("section"),
      span: element("span"), svg: element("svg") },
    useReducedMotion: () => motionPref.reduced,
  }
})

vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", () => ({
  fireFeedback: vi.fn(),
}))

vi.mock("./AnimatedPoints", () => ({
  default: ({ to }: { to: number }) => <span>{to}</span>,
}))

const i18n = createInstance()
let root: Root
let container: DomElement

beforeAll(async () => {
  await i18n.init({ lng: "en", resources: { en: { game: enGame } } })
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ achievements: [] }),
  }))
  const doc = createDomDocument()
  const createElement = doc.createElement
  Object.assign(doc, {
    createTextNode: (nodeValue: string) => ({ nodeValue, nodeType: 3, parentNode: null }),
    createElementNS: (_namespace: string, tag: string) => createElement(tag),
    createElement: (tag: string) => Object.assign(createElement(tag), {
      insertBefore(this: DomElement, child: DomElement, sibling: DomElement) {
        child.parentNode?.removeChild(child)
        child.parentNode = this
        this.children.splice(this.children.indexOf(sibling), 0, child)
      },
    }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  motionPref.reduced = true
  act(() => root.unmount())
  useThemeStore.setState({ theme: DEFAULT_THEME })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function render(child: ReactNode) {
  return act(async () => root.render(<I18nextProvider i18n={i18n}>{child}</I18nextProvider>))
}

function find(root: DomElement, attribute: string, value: string): DomElement | undefined {
  if (root.getAttribute(attribute) === value) return root
  return root.children
    .filter((node): node is DomElement => (node as DomElement).nodeType === 1)
    .map((node) => find(node, attribute, value))
    .find(Boolean)
}

function textOf(node: unknown): string {
  if (!node) return ""
  const { textContent, nodeValue, children } = node as {
    textContent?: string
    nodeValue?: string
    children?: unknown[]
  }
  return textContent || nodeValue || children?.map(textOf).join("") || ""
}

it("omits row badges only while three columns fit and keeps the trophy banner", async () => {
  const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  Object.assign(window, { matchMedia: () => media })
  const leaderboard: Player[] = Array.from({ length: 40 }, (_, i) => ({
    id: String(i), clientId: String(i), username: `Kid${i}`, connected: true,
    points: 40 - i, streak: 5, achievements: ["streak_5"],
  }))
  await render(<Leaderboard data={{ oldLeaderboard: leaderboard, leaderboard, view: "all" }} />)
  act(() => vi.advanceTimersByTime(1400))
  expect(textOf(find(container, "data-testid", "leaderboard-banner-slot"))).toContain("Kid0")
  for (const id of ["leaderboard-streak", "leaderboard-row-achievements"]) {
    expect(find(container, "data-testid", id)).toBeUndefined()
  }
  media.matches = false
  act(() => media.addEventListener.mock.calls[0][1]())
  for (const id of ["leaderboard-streak", "leaderboard-row-achievements"]) {
    expect(find(container, "data-testid", id)).toBeDefined()
  }
})

it("shows the current places and both directions after the leaderboard reorders", async () => {
  const player = (username: string, points: number): Player => ({
    id: username, clientId: username, username, connected: true, points, streak: 0,
  })
  const oldLeaderboard = [player("Ada", 300), player("Bo", 200), player("Cy", 100)]
  const leaderboard = [player("Cy", 500), player("Bo", 400), oldLeaderboard[0]]
  await render(<Leaderboard data={{ oldLeaderboard, leaderboard }} />)
  const row = (name: string) => find(container, "data-testid", `leaderboard-row-${name}`)!

  expect(textOf(row("Ada"))).toContain("Place 1")
  expect(textOf(row("Cy"))).toContain("Place 3")
  expect(textOf(find(row("Ada"), "aria-hidden", "true"))).toBe("1")
  expect(find(row("Cy"), "role", "status")).toBeUndefined()

  act(() => vi.advanceTimersByTime(800))

  expect(textOf(row("Cy"))).toContain("Place 1")
  expect(textOf(row("Ada"))).toContain("Place 3")
  expect(textOf(find(row("Ada"), "aria-hidden", "true"))).toBe("3")
  expect(textOf(find(row("Cy"), "aria-label", "2 up"))).toContain("▲2")
  expect(textOf(find(row("Ada"), "aria-label", "2 down"))).toContain("▼2")
  expect(find(row("Bo"), "role", "status")).toBeUndefined()
})

// The row and the empty fields as asserted in rust/server/src/socket/display.rs: a display
// gets null where the type only knows a missing field.
it.each(["presenter", "display"] as const)("shows a ranking whose empty fields are null (%s)", async (audience) => {
  const row = { id: "1", username: "Alice", points: 300, streak: 0, avatar: null, achievements: null }
  const data = {
    oldLeaderboard: [row], leaderboard: [row], teamStandings: null, autoAdvanceMs: null, roundRecap: null,
  }
  const show = (ranking: object) => render(
    <GameAudienceContext.Provider value={audience}>
      <Leaderboard data={ranking as never} />
    </GameAudienceContext.Provider>,
  )
  await show(data)
  act(() => vi.advanceTimersByTime(1400))
  expect(textOf(find(container, "data-testid", "leaderboard-row-Alice"))).toContain("300")
  expect(find(container, "data-testid", "leaderboard-banner-slot")).toBeUndefined()

  // One player with a trophy next to one without.
  await show({ ...data, leaderboard: [{ ...row, id: "2", username: "Bo", achievements: ["first_correct"] }, row] })
  act(() => vi.advanceTimersByTime(1400))
  expect(textOf(find(container, "data-testid", "leaderboard-banner-slot"))).toBe("Bo wins the trophy “First correct answer”")
})

it("reserves the banner's place from the start and flashes only the climber", async () => {
  motionPref.reduced = false
  const player = (username: string, points: number, achievements?: string[]): Player => ({
    id: username, clientId: username, username, connected: true, points, streak: 0,
    achievements,
  })
  const oldLeaderboard = [player("Ada", 100), player("Cy", 0)]
  const leaderboard = [player("Cy", 200, ["streak_5"]), oldLeaderboard[0]]
  await render(<Leaderboard data={{ oldLeaderboard, leaderboard }} />)
  const slot = () => find(container, "data-testid", "leaderboard-banner-slot")!
  const flash = (name: string) =>
    find(
      find(container, "data-testid", `leaderboard-row-${name}`)!,
      "data-testid",
      "climber-flash",
    )

  // Rank, name and points in one main row, with the inline badge container
  // reserved on Cy from the start (no separate second block line below).
  const rowEl = (name: string) =>
    find(container, "data-testid", `leaderboard-row-${name}`)!
  expect(rowEl("Cy").children.length).toBe(1)
  expect(rowEl("Ada").children.length).toBe(1)
  expect(find(rowEl("Cy"), "data-testid", "leaderboard-row-achievements")).toBeDefined()
  expect(find(rowEl("Ada"), "data-testid", "leaderboard-row-achievements")).toBeUndefined()
  expect(slot().children).toHaveLength(0)
  expect(flash("Cy")).toBeUndefined()

  act(() => vi.advanceTimersByTime(800))
  expect(flash("Cy")).toBeDefined()
  expect(flash("Ada")).toBeUndefined()
  // Chrome 100 has no color-mix(): a tinted class would paint the row solid there.
  expect(flash("Cy")!.getAttribute("class")?.split(" ")).toContain("bg-rank-up")
  expect(JSON.parse(flash("Cy")!.getAttribute("data-animate")!)).toEqual({ opacity: [0, 0.25, 0] })

  act(() => vi.advanceTimersByTime(600))
  expect(textOf(slot())).toBe("Cy wins the trophy “5 correct in a row”")
})

it("names every trophy of the round in turn, the highest first", async () => {
  const player = (username: string, points: number, achievements?: string[]): Player => ({
    id: username, clientId: username, username, connected: true, points, streak: 0,
    achievements,
  })
  const leaderboard = [
    player("Cy", 300, ["first_correct", "unknown_id"]),
    player("Ada", 200, ["first_correct", "streak_5"]),
    player("Bo", 100),
  ]
  const slot = () => find(container, "data-testid", "leaderboard-banner-slot")!
  await render(<Leaderboard data={{ oldLeaderboard: leaderboard, leaderboard }} />)

  act(() => vi.advanceTimersByTime(1400))
  expect(textOf(slot())).toBe("Ada wins the trophy “5 correct in a row”")
  act(() => vi.advanceTimersByTime(3000))
  expect(textOf(slot())).toBe("Cy wins the trophy “First correct answer”")
  act(() => vi.advanceTimersByTime(3000))
  expect(textOf(slot())).toBe("Ada wins the trophy “First correct answer”")
  act(() => vi.advanceTimersByTime(30_000))
  expect(textOf(slot())).toBe("Ada wins the trophy “First correct answer”")

  // The next round starts with an empty line and its own first trophy.
  await render(<Leaderboard data={{ oldLeaderboard: leaderboard, leaderboard: [player("Bo", 900, ["climber"]), ...leaderboard.slice(0, 2)] }} />)
  expect(slot().children).toHaveLength(0)
  act(() => vi.advanceTimersByTime(1400))
  expect(textOf(slot())).toBe("Ada wins the trophy “5 correct in a row”")
})

it.each([[4, "and 1 more trophy"], [24, "and 21 more trophies"]])("names three of %i trophies and counts the rest", async (count, rest) => {
  const leaderboard: Player[] = Array.from({ length: count }, (_, i) => ({
    id: String(i), clientId: String(i), username: `P${i + 1}`, connected: true, points: 900 - i, streak: 0, achievements: ["first_correct"],
  }))
  const slot = () => find(container, "data-testid", "leaderboard-banner-slot")!
  await render(<Leaderboard data={{ oldLeaderboard: leaderboard, leaderboard }} />)

  act(() => vi.advanceTimersByTime(1400))
  for (const name of ["P1", "P2", "P3"]) {
    expect(textOf(slot())).toBe(`${name} wins the trophy “First correct answer”`)
    act(() => vi.advanceTimersByTime(3000))
  }
  expect(textOf(slot())).toBe(rest)
  act(() => vi.advanceTimersByTime(30_000))
  expect(textOf(slot())).toBe(rest)
})

it("shows the awarded trophy drawing with its translated name in the banner", async () => {
  const player = (username: string, points: number, achievements?: string[]): Player => ({
    id: username, clientId: username, username, connected: true, points, streak: 0,
    achievements,
  })
  const oldLeaderboard = [player("Ada", 100), player("Cy", 0)]
  const leaderboard = [player("Cy", 200, ["sharpshooter"]), oldLeaderboard[0]]
  await render(<Leaderboard data={{ oldLeaderboard, leaderboard }} />)

  act(() => vi.advanceTimersByTime(1400))

  const banner = find(find(container, "data-testid", "leaderboard-banner-slot")!, "role", "status")!
  expect(find(banner, "src", trophyArt.sharpshooter)).toBeDefined()
  expect(textOf(banner)).toContain(enGame.achievements.sharpshooter.name)
})

it.each(["choice", "sentence-builder", "sequencing"] as const)(
  "renders the %s preview on a white hairline panel",
  async (type) => {
    await render(<Prepared data={{ type, questionNumber: 3, totalAnswers: 4 }} />)
    const section = container.children[0] as DomElement
    const [heading, preview] = section.children as DomElement[]

    expect(textOf(heading)).toBe("Question 3")
    expect(preview.getAttribute("class")?.split(" ")).toEqual(expect.arrayContaining([
      "bg-surface", "border-hairline", "rounded-theme",
    ]))
  },
)

it("holds the podium cue for two seconds before it hands over", async () => {
  const onComplete = vi.fn()
  await render(<RecapSequence superlatives={[]} onComplete={onComplete} />)

  act(() => vi.advanceTimersByTime(1999))
  expect(onComplete).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(onComplete).toHaveBeenCalledOnce()
})

it("explains the hardest question using its number and the share of correct answers", async () => {
  await render(<RecapSequence superlatives={[
    { key: "hardest_question", winnerName: "#1", value: 63 },
  ]} />)

  expect(textOf(container)).toContain("Question 1")
  expect(textOf(container)).toContain("63% of answers were correct")
  expect(textOf(container)).not.toContain("#")
})

it("updates the visible and announced award counter until the final cue", async () => {
  const superlatives: Superlative[] = [
    { key: "fastest_finger", winnerName: "Ada", value: 2500 },
    { key: "most_correct", winnerName: "Bo", value: 8 },
  ]
  await render(<RecapSequence superlatives={superlatives} autoAdvanceMs={1000} />)

  expect(textOf(container)).toContain("1 / 2")
  expect(textOf(container)).toContain("Award 1 of 2")

  act(() => vi.advanceTimersByTime(1000))
  expect(textOf(container)).toContain("2 / 2")
  expect(textOf(container)).toContain("Award 2 of 2")

  act(() => vi.advanceTimersByTime(1000))
  expect(textOf(container)).not.toContain("2 / 2")
  expect(textOf(container)).toContain(enGame.recap.podiumCue)
})

it.each(["off", "reduced"] as const)("keeps the award glyph when characters are %s", async (characterMode) => {
  useThemeStore.setState({ theme: { ...DEFAULT_THEME, characterMode } })
  await render(<RecapSequence superlatives={[{ key: "fastest_finger", winnerName: "Ada", value: 2500 }]} />)
  expect(find(container, "src", recapArt.fastest_finger)).toBeUndefined()
  expect(find(container, "d", ICON_PATHS.bolt)).toBeDefined()
})

it("preloads the next motif and victory gesture without delaying the recap", async () => {
  const load = vi.spyOn(gestureArt.victory, "load").mockReturnValue(new Promise(() => {}))
  const preload = vi.fn()
  const doc = document as unknown as DomDocument
  const createElement = doc.createElement
  vi.spyOn(doc, "createElement").mockImplementation((tag) => {
    const element = createElement(tag)
    return tag === "img" ? Object.defineProperty(element, "src", { set: preload }) : element
  })
  const onComplete = vi.fn()
  const content = (
    <GameAudienceContext.Provider value="presenter">
      <RecapSequence
        superlatives={[
          { key: "most_correct", winnerName: "Ada", value: 8 },
          { key: "fastest_finger", winnerName: "Bo", value: 2500 },
        ]}
        autoAdvanceMs={1000}
        onComplete={onComplete}
      />
    </GameAudienceContext.Provider>
  )
  await render(content)
  expect(textOf(container)).toContain("Ada")
  expect(textOf(container)).not.toContain("Bo")
  expect(preload).toHaveBeenCalledWith(recapArt.fastest_finger)
  expect(load).toHaveBeenCalledOnce()

  act(() => vi.advanceTimersByTime(1000))
  expect(textOf(container)).toContain("Bo")
  act(() => vi.advanceTimersByTime(1000))
  expect(textOf(container)).toContain(enGame.recap.podiumCue)
  act(() => vi.advanceTimersByTime(1999))
  expect(onComplete).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(onComplete).toHaveBeenCalledOnce()
})

it.each([false, true])("shows the podium glyph when the art fails (resumed: %s)", async (resumed) => {
  const load = vi.spyOn(gestureArt.victory, "load").mockRejectedValue(new Error("offline"))
  await render(
    <GameAudienceContext.Provider value="display">
      <RecapSequence superlatives={[]} progress={resumed ? { step: 0, paused: true } : null} />
    </GameAudienceContext.Provider>,
  )
  const still = find(container, "src", resumed ? storyVictory : gestureArt.victory.still)!
  expect(still).toBeDefined()
  expect(load.mock.calls.length).toBe(resumed ? 0 : 1)
  const slot = still.parentNode!
  const [, props] = Object.entries(still).find(([key]) => key.startsWith("__reactProps$"))!
  act(() => (props as unknown as { onError: () => void }).onError())
  expect(find(slot, "d", ICON_PATHS.emoji_events)).toBeDefined()
})

it("keeps the round cue glyph and uses a still when the final cue resumes", async () => {
  const load = vi.spyOn(gestureArt.victory, "load")
  const round = <RecapSequence roundAwards={[]} />
  await render(<GameAudienceContext.Provider value="display">{round}</GameAudienceContext.Provider>)
  expect(find(container, "d", ICON_PATHS.emoji_events)).toBeDefined()
  expect(load).not.toHaveBeenCalled()

  await render(
    <GameAudienceContext.Provider value="display">
      <RecapSequence
        key="resumed"
        superlatives={[{ key: "most_correct", winnerName: "Ada", value: 8 }]}
        progress={{ step: 1, paused: false }}
      />
    </GameAudienceContext.Provider>,
  )
  expect(find(container, "src", storyVictory)).toBeDefined()
  expect(load).not.toHaveBeenCalled()
})
