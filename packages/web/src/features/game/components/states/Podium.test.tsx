import { afterEach, describe, expect, it, vi } from "vitest"
import { act, StrictMode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { paint } from "@razzoozle/web/__tests__/legacyPaint"
import { contrastRatio, hexToRgb } from "@razzoozle/web/features/manager/components/console/contrast"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { dispatchCelebration } from "@razzoozle/web/experiences/shared/celebration/ConfettiAdapter"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { ACHIEVEMENT_META } from "@razzoozle/web/features/game/utils/achievements"
import {
  cleanup,
  findAll,
  perform,
  render as renderDom,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { mount, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import Podium, {
  deriveApparitionFromElapsed,
  shouldFireGameWinCelebration,
} from "./Podium"

// SSR regression suite for WP-KIT-14 (issue 917) — Podium.tsx used to
// lazy-load react-confetti with React.lazy + Suspense directly in its JSX.
// That pattern is gone: the podium now dispatches a one-shot celebration via
// the shared adapter (experiences/shared/celebration) from a useEffect
// instead. This suite is deliberately minimal (render-structure smoke test +
// the trigger predicate as a pure logic test).
//
// Extended for WP-KIT-15 (issue 918): the celebration kind was raised from
// the generic "award-reveal" placeholder to the semantic "game-win" kind
// (shouldFireAwardReveal renamed to shouldFireGameWinCelebration to match —
// its condition is unchanged), and the apparition/timing counter that used
// to be a raw setInterval was replaced with the Kit-Timeline abstraction
// (issue 910, useExperienceTimeline) — deriveApparitionFromElapsed is the new
// pure mapping from elapsed phase time to the podium's 4 reveal steps,
// covered below as its own logic-test suite (same rationale as the trigger
// predicate: `apparition` never advances past its initial state under
// renderToStaticMarkup, so this can only be exercised as a pure function).

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && typeof opts.defaultValue === "string") {
        return opts.defaultValue as string
      }
      return key
    },
  }),
}))

vi.mock("@tanstack/react-router", () => ({ useRouterState: () => "stage" }))

const motionPref = vi.hoisted(() => ({ reduced: false }))

vi.mock("@razzoozle/web/features/game/animation/presets", async (original) => ({
  ...(await original<object>()),
  useReveal: () => ({
    container: () => ({}),
    item: () => ({}),
    spring: {},
    snap: {},
    pop: () => ({}),
    reduced: motionPref.reduced,
  }),
}))

// The setting of the page, on top of what the system says.
const pageMotion = vi.hoisted(() => ({ reduced: false }))
vi.mock("@razzoozle/web/features/theme/preferences", async (original) => {
  const real = await original<{ isMotionReduced: () => boolean }>()
  return { ...real, isMotionReduced: () => pageMotion.reduced || real.isMotionReduced() }
})

// The real one needs a canvas and outlives the test.
vi.mock("@razzoozle/web/experiences/shared/celebration/ConfettiAdapter", () => ({
  dispatchCelebration: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/components/AchievementMedal", () => ({
  default: ({ id }: { id: string }) => <span role="img" aria-label={id} />,
}))

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

vi.mock("@razzoozle/web/features/game/stores/sound", () => ({
  useSoundStore: (selector: (s: { muted: boolean }) => unknown) =>
    selector({ muted: false }),
}))

vi.mock("@razzoozle/web/features/game/utils/sfx", async (original) => ({
  ...(await original<object>()),
  useSoundUrl: (slot: string) => slot,
  usePodiumSoundPreload: () => {},
}))

const audio = vi.hoisted(() => ({ play: vi.fn(), stop: vi.fn() }))
// Like the real hook, the function only changes with the clip.
vi.mock("@razzoozle/web/features/game/utils/useSfx", async () => {
  const { useCallback } = await import("react")
  return {
    useSfx: (url: string) =>
      useCallback(() => {
        audio.play(url)
        return audio.stop
      }, [url]),
  }
})

type Finished = ManagerStatusDataMap["FINISHED"]

const basePlayer = (username: string, points: number) => ({
  id: username,
  clientId: username,
  connected: true,
  username,
  points,
  streak: 0,
})

const base: Finished = {
  subject: "Quiz Night",
  top: [basePlayer("Alice", 300), basePlayer("Bob", 200), basePlayer("Cleo", 100)],
  autoMode: false,
  endScreen: "full",
}

const render = (data: Partial<Finished> = {}) =>
  renderToStaticMarkup(<Podium stickers data={{ ...base, ...data }} />)

describe("Podium standings toggle", () => {
  afterEach(async () => {
    await resetHarness()
    useManagerStore.setState({ terminalView: null })
  })

  it("shows shared places and skips the next place in the presenter standings", async () => {
    useManagerStore.setState({ terminalView: "recap_leaderboard" })
    setupDom()
    try {
      await renderDom(
        <Podium data={{ ...base, top: [basePlayer("Alice", 300), basePlayer("Bob", 300), basePlayer("Cleo", 100)] }} />,
      )
      const rowsAt = (rank: number) =>
        findAll((props) => props["data-testid"] === `final-standings-row-${rank}`)
      expect(rowsAt(1)).toHaveLength(2)
      expect(rowsAt(2)).toHaveLength(0)
      expect(rowsAt(3)).toHaveLength(1)
    } finally {
      await cleanup()
    }
  })

  it("plays one winner cue via Web Audio and stops it on the standings", async () => {
    motionPref.reduced = true
    try {
      await mount(<StrictMode><Podium data={base} /></StrictMode>)
      expect(audio.play).toHaveBeenCalledExactlyOnceWith("podiumFirst")
      expect(audio.stop).not.toHaveBeenCalled()
      await act(async () => useManagerStore.setState({ terminalView: "recap_leaderboard" }))
      expect(audio.stop).toHaveBeenCalledOnce()
      await act(async () => useManagerStore.setState({ terminalView: "final_results" }))
      expect(audio.play).toHaveBeenCalledOnce()
    } finally {
      motionPref.reduced = false
    }
  })

  // Fewer than three players skip the staged reveal: the last step comes at once.
  const pair = { ...base, top: base.top.slice(0, 2) }
  const showView = (terminalView: "recap_leaderboard" | "final_results") =>
    act(async () => useManagerStore.setState({ terminalView }))

  it("fires no confetti over the standings, nor later on the way back", async () => {
    useManagerStore.setState({ terminalView: "recap_leaderboard" })
    await mount(<Podium data={pair} />)
    await showView("final_results")
    expect(dispatchCelebration).not.toHaveBeenCalled()
    expect(audio.play).not.toHaveBeenCalled()
  })

  it("clears running confetti when the host opens the standings", async () => {
    await mount(<StrictMode><Podium data={pair} /></StrictMode>)
    expect(dispatchCelebration).toHaveBeenCalledOnce()
    const { signal } = vi.mocked(dispatchCelebration).mock.calls[0]![0]
    expect(signal?.aborted).toBe(false)

    await showView("recap_leaderboard")
    expect(signal?.aborted).toBe(true)
    await showView("final_results")
    expect(dispatchCelebration).toHaveBeenCalledOnce()
  })

  it("pauses automatic medals for reduced motion and a hidden tab", async () => {
    const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    vi.stubGlobal("matchMedia", () => media)
    vi.useFakeTimers()
    const starts = vi.spyOn(globalThis, "setInterval")
    const stops = vi.spyOn(globalThis, "clearInterval")
    const achievements = ["first_correct", "participation", "lucky_guess", "speed_demon"]
    motionPref.reduced = true
    try {
      const top = [{ ...basePlayer("Alice", 300), achievements }]
      await mount(<Podium data={{ ...base, autoMode: true, top }} />)
      expect(starts).not.toHaveBeenCalledWith(expect.any(Function), 3000)
      media.matches = false
      media.addEventListener.mock.calls[0]![1]()
      expect(starts).toHaveBeenCalledWith(expect.any(Function), 3000)
      const timer = starts.mock.results.at(-1)!.value
      Object.assign(document, { hidden: true })
      const visibility = vi.mocked(document).addEventListener.mock.calls.find(([name]) => name === "visibilitychange")
      const onVisibility = visibility![1] as () => void
      onVisibility()
      expect(stops).toHaveBeenCalledWith(timer)
      expect(starts).toHaveBeenCalledTimes(1)
    } finally {
      motionPref.reduced = false
      starts.mockRestore()
      stops.mockRestore()
    }
  })

  it("keeps automatic medals still when the page turns motion off", async () => {
    vi.useFakeTimers()
    const starts = vi.spyOn(globalThis, "setInterval")
    const achievements = ["first_correct", "participation", "lucky_guess", "speed_demon"]
    pageMotion.reduced = true
    try {
      await mount(<Podium data={{ ...base, autoMode: true, top: [{ ...basePlayer("Alice", 300), achievements }] }} />)
      expect(starts).not.toHaveBeenCalledWith(expect.any(Function), 3000)
    } finally {
      pageMotion.reduced = false
      starts.mockRestore()
      vi.useRealTimers()
    }
  })

  it("returns to the same podium without enabling the heading entrance again", async () => {
    const root = await mount(<Podium data={base} />)
    const wrapper = root.children[0] as DomElement
    const podium = wrapper.children[0] as DomElement
    const heading = podium.children[0] as DomElement
    expect(heading.tagName).toBe("H2")
    expect(heading.getAttribute("class")).toContain("anim-show")

    await act(async () => useManagerStore.setState({ terminalView: "recap_leaderboard" }))
    expect(wrapper.getAttribute("class")).toBe("hidden")

    await act(async () => useManagerStore.setState({ terminalView: "final_results" }))
    expect(wrapper.children[0]).toBe(podium)
    expect(podium.children[0]).toBe(heading)
    expect(heading.getAttribute("class")).not.toContain("anim-show")
  })
})

describe("Podium badge carousel", () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    motionPref.reduced = false
  })

  const badges = () =>
    findAll((p) => p.role === "img" && p["aria-label"]).map((p) => p["aria-label"]).join()

  it.each([
    { reduced: false, moves: true },
    { reduced: true, moves: false },
  ])("moves on its own only with motion (reduced: $reduced)", ({ reduced, moves }) => {
    vi.useFakeTimers()
    setupDom()
    motionPref.reduced = reduced
    const achievements = Object.keys(ACHIEVEMENT_META).slice(0, 5)
    renderDom(
      <Podium
        data={{ ...base, autoMode: true, top: [{ ...basePlayer("Alice", 300), achievements }] }}
      />,
    )
    const before = badges()
    expect(before).not.toBe("")
    perform(() => void vi.advanceTimersByTime(3000))
    expect(badges() !== before).toBe(moves)
  })

  it("draws no medal for a retired trophy from an older result", () => {
    setupDom()
    const achievements = ["perfect_round", "streak_5"]
    renderDom(<Podium data={{ ...base, top: [{ ...basePlayer("Alice", 300), achievements }] }} />)

    expect(badges()).toBe("streak_5")
  })
})

describe("Podium (SSR regression, WP-KIT-14 / WP-KIT-15)", () => {
  it("renders the podium structure without throwing (react-confetti's lazy+Suspense pattern is gone)", () => {
    const html = render()
    expect(html).toContain('data-testid="podium"')
    expect(html).toContain("Quiz Night")
    expect(html).toContain("Alice")
    expect(html).toContain("Bob")
    expect(html).toContain("Cleo")
  })

  it("skips the staged reveal under reduced motion: the podium is complete at once", () => {
    // The sticker buttons only mount at the last reveal step.
    const lastStep = "game:recap.sticker.create"
    expect(render()).not.toContain(lastStep)

    motionPref.reduced = true
    try {
      expect(render()).toContain(lastStep)
    } finally {
      motionPref.reduced = false
    }
  })

  it("hides the winner's name until the last step and cheers in a box of its own", () => {
    // The CSS cheer replaces any transform on its own element, so the name's
    // entrance scale has to sit on the parent.
    const name = /<p data-testid="podium-winner-name"[^>]*opacity:0[^>]*><span class="([^"]*)">Alice<\/span><\/p>/
    expect(name.exec(render())?.[1]).toMatch(/^line-clamp-2(?!.*anim-balanced)/)

    motionPref.reduced = true
    try {
      expect(name.exec(render())?.[1]).toMatch(/^line-clamp-2 .*anim-balanced$/)
    } finally {
      motionPref.reduced = false
    }
  })

  it("starts the title's entrance only once the award recap is over", () => {
    const title = /<h2 class="[^"]*anim-show[^"]*">Quiz Night<\/h2>/
    const superlatives = [{ key: "fastest_finger", winnerName: "Alice", value: 1200 }] as const
    expect(render()).toMatch(title)
    expect(render({ recap: { superlatives: [...superlatives] } })).not.toMatch(title)
  })

  it("uses the winner's avatar even outside the top three and respects an explicit award image", () => {
    const winner = { ...basePlayer("Dana", 80), avatar: "/dana.png" }
    const award = { key: "most_correct", winnerName: winner.username, value: 3 } as const
    const card = (winnerAvatar?: string) =>
      render({
        top: [...base.top, winner],
        endScreen: "top3",
        recap: { superlatives: [{ ...award, winnerAvatar }] },
      }).split('data-testid="recap-sequence"')[1].split("</section>")[0]
    expect(card()).toContain('src="/dana.png"')
    expect(card("/award.png")).toContain('src="/award.png"')
  })

  it.each([
    ["most_correct", 3, "3×"],
    ["fastest_finger", 1500, "1.5\u00a0s"],
    ["biggest_climber", 2, "+2"],
    ["comeback_kid", 4, "+4"],
  ] as const)("shows the unit of %s on the award", (key, value, label) => {
    const html = render({ recap: { superlatives: [{ key, winnerName: "Alice", value }] } })
    expect(html).toContain(`>${label}</p>`)
  })

  it("does not hide the podium behind the award recap under reduced motion", () => {
    const recap: Finished["recap"] = {
      superlatives: [{ key: "fastest_finger", winnerName: "Alice", value: 1200 }],
    }
    const podiumTag = /<section data-testid="podium"[^>]*>/
    const animated = render({ recap })
    expect(animated).toContain('data-testid="recap-sequence"')
    expect((podiumTag.exec(animated))?.[0]).toMatch(/\bhidden\b/)

    motionPref.reduced = true
    try {
      const html = render({ recap })
      expect(html).not.toContain('data-testid="recap-sequence"')
      expect(html).toContain("game:recap.sticker.create")
      const podium = (podiumTag.exec(html))?.[0]
      expect(podium).not.toMatch(/\bhidden\b/)
      expect(podium).toMatch(/\bflex\b/)
    } finally {
      motionPref.reduced = false
    }
  })

  it("renders the single-winner layout without throwing", () => {
    const html = render({ top: [basePlayer("Solo", 500)] })
    expect(html).toContain("Solo")
  })

  it("keeps ranks 4+ readable without color-mix() (Chrome 100 / iOS 16.0)", async () => {
    const html = render({
      top: [
        basePlayer("Alice", 500),
        basePlayer("Bob", 400),
        basePlayer("Cleo", 300),
        basePlayer("Dan", 200),
        basePlayer("Eve", 100),
      ],
      endScreen: "full",
    })
    const rowTag = /<div[^>]*data-ranking-row[^>]*>/.exec(html)?.[0] ?? ""
    const rowClass = /class="([^"]*)"/.exec(rowTag)?.[1] ?? ""
    const afterRow = html.slice(html.indexOf(rowTag) + rowTag.length)
    const rankTag = /<span[^>]*>/.exec(afterRow)?.[0] ?? ""
    const rankClass = /class="([^"]*)"/.exec(rankTag)?.[1] ?? ""

    const rowPaint = await paint(rowClass, true)
    const rankPaint = await paint(rankClass, true)
    expect(hexToRgb(rowPaint["background-color"] ?? "")).not.toBeNull()
    expect(hexToRgb(rankPaint.color ?? "")).not.toBeNull()
    expect(contrastRatio(rankPaint.color, rowPaint["background-color"])).toBeGreaterThanOrEqual(4.5)
    expect(html).not.toContain("#4")
  })

  it("shows the ranks on a small screen as plain digits in the text colour of their steps", () => {
    const html = render()
    for (const rank of [1, 2, 3]) {
      const [, step, digit] = new RegExp(
        `<div class="([^"]*)"><div[^>]*><p data-testid="podium-medal" data-rank="${rank}"[^>]* class="([^"]*)">${rank}</p></div>`,
      ).exec(html)!
      expect(step).toContain("text-accent-contrast-text")
      expect(digit!.split(" ").filter((name) => /^(?:bg|border|rounded|shadow)/.test(name))).toEqual([])
    }
  })

  it("never mounts a react-confetti/canvas element during SSR (the reveal effect never runs server-side)", () => {
    const html = render()
    expect(html).not.toContain("<canvas")
  })

  it("renders without throwing now that usePodiumAnimation reads the Kit-Timeline hook (issue 910) instead of a raw setInterval", () => {
    // useExperienceTimeline's own ticking effect never runs under SSR either
    // (same reasoning as the celebration effect below), so this mainly
    // guards against a module-load-time crash from the new imports
    // (useLowLatencyStore, monoNow, useExperienceTimeline, fireFeedback).
    expect(() => render()).not.toThrow()
  })
})

describe("shouldFireGameWinCelebration (Confetti-Trigger-Bedingung, Reduced-Gate)", () => {
  // apparition never advances past its initial value under
  // renderToStaticMarkup (the effect driving it in usePodiumAnimation never
  // runs during SSR), so the trigger condition can only be exercised as a
  // pure function here — not through a component render.
  it("fires once apparition reaches 4 and motion is not reduced", () => {
    expect(shouldFireGameWinCelebration(4, false)).toBe(true)
  })

  it("does not fire before apparition reaches 4", () => {
    expect(shouldFireGameWinCelebration(0, false)).toBe(false)
    expect(shouldFireGameWinCelebration(3, false)).toBe(false)
  })

  it("does not fire when motion is reduced, even at apparition 4 (reduced-motion gate)", () => {
    expect(shouldFireGameWinCelebration(4, true)).toBe(false)
  })
})

describe("deriveApparitionFromElapsed (Kit-Timeline step mapping, issue 910)", () => {
  // Hard literals matching the 4x2000ms cadence usePodiumAnimation used
  // before this migration (Three at step 1, Second at 2, SnearRoll at 3,
  // First at 4) — same delays, now measured as elapsed time.
  it("stays at step 0 until the first 2000ms boundary", () => {
    expect(deriveApparitionFromElapsed(0)).toBe(0)
    expect(deriveApparitionFromElapsed(1999)).toBe(0)
  })

  it("advances one step per 2000ms boundary", () => {
    expect(deriveApparitionFromElapsed(2000)).toBe(1)
    expect(deriveApparitionFromElapsed(3999)).toBe(1)
    expect(deriveApparitionFromElapsed(4000)).toBe(2)
    expect(deriveApparitionFromElapsed(5999)).toBe(2)
    expect(deriveApparitionFromElapsed(6000)).toBe(3)
    expect(deriveApparitionFromElapsed(7999)).toBe(3)
    expect(deriveApparitionFromElapsed(8000)).toBe(4)
  })

  it("clamps at step 4 for any elapsed time beyond the full cadence", () => {
    expect(deriveApparitionFromElapsed(20_000)).toBe(4)
    expect(deriveApparitionFromElapsed(Number.MAX_SAFE_INTEGER)).toBe(4)
  })

  it("is defensive against non-finite or negative elapsed values (clock-skew guard)", () => {
    expect(deriveApparitionFromElapsed(Number.NaN)).toBe(0)
    expect(deriveApparitionFromElapsed(Number.POSITIVE_INFINITY)).toBe(0)
    expect(deriveApparitionFromElapsed(-500)).toBe(0)
  })
})
