import { EVENTS } from "@razzoozle/common/constants"
import type { SharedResult } from "@razzoozle/common/types/game"
import { gestureArt } from "@razzoozle/web/features/characters/art/gesture"
import { recapArt } from "@razzoozle/web/features/characters/art/recap"
import {
  cleanup,
  click,
  button,
  findAll,
  fire,
  hasText,
  render as renderDom,
  setupDom,
  socketContextMock,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { avatarArt } from "@razzoozle/web/features/characters/art/avatar"
import bee from "@razzoozle/web/assets/rz/avatar/rz-avatar-zoo-bee.svg?raw"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import SharePage, { shouldFireAwardReveal } from "./SharePage"

// SSR regression suite for WP-KIT-14 (issue 917) — SharePage.tsx used to
// lazy-load react-confetti with React.lazy + Suspense directly in its JSX.
// That pattern is gone: the share page now dispatches a one-shot
// "award-reveal" celebration via the shared adapter
// (experiences/shared/celebration) from a useEffect instead. This suite is
// deliberately minimal (render-structure smoke test + the trigger predicate
// as a pure logic test), mirroring Podium.test.tsx.
//
// `result` is only ever set from a socket event (after mount),
// so under renderToStaticMarkup the component only ever reaches its loading
// branch — that's the one render-structure assertion this suite can make
// without a DOM/effect runtime.

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && typeof opts.defaultValue === "string") {
        return opts.defaultValue as string
      }
      return key
    },
    i18n: { language: "de" },
  }),
}))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useRouterState: () => "phone",
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContextMock } = await import(
    "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
  )
  const connect = vi.fn()
  return { ...socketContextMock, useSocket: () => ({ ...socketContextMock.useSocket(), connect }) }
})

vi.mock("@razzoozle/web/experiences/shared/celebration/ConfettiAdapter", () => ({
  dispatchCelebration: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/components/TrophySticker", () => ({
  default: () => null,
}))

// __APP_VERSION__ is a vite `define` build-time global (see vite.config.ts) —
// vitest.config.ts (the plain-node test runner) doesn't provide it. Stubbed
// here only because Background.tsx (unrelated to this migration) reads it.
beforeEach(() => { vi.stubGlobal("__APP_VERSION__", "0.0.0-test") })

const render = () => renderToStaticMarkup(<SharePage id="share-1" />)

it("offers retry on timeout, and accepts late data from a cached server", async () => {
  vi.useFakeTimers()
  setupDom()
  try {
    await renderDom(<SharePage id="share-1" />)
    expect(hasText("common:home")).toBe(false)
    await act(() => { vi.advanceTimersByTime(6000) })
    expect(hasText("results:share.notFound")).toBe(false)
    expect(hasText("results:share.timeout")).toBe(true)
    const retry = button("common:offlinePage.retry")
    click(retry)
    expect(vi.mocked(socketContextMock.useSocket().socket.emit).mock.calls
      .filter(([event, id]) => event === EVENTS.RESULTS.GET_SHARED && id === "share-1")).toHaveLength(2)
    await act(() => { vi.advanceTimersByTime(6000) })
    await fire(EVENTS.RESULTS.SHARED_DATA, { id: "share-1", subject: "Quiz", players: [] })
    expect(hasText("results:share.timeout")).toBe(false)
    expect(hasText("results:share.copyLink")).toBe(true)
  } finally {
    cleanup()
    vi.useRealTimers()
  }
})

it("only reports a missing result for the matching server reply", async () => {
  setupDom()
  try {
    await renderDom(<SharePage id="share-1" />)
    await fire(EVENTS.RESULTS.SHARED_NOT_FOUND, "other-result")
    expect(hasText("results:share.notFound")).toBe(false)
    await fire(EVENTS.RESULTS.SHARED_NOT_FOUND, "share-1")
    expect(hasText("results:share.notFound")).toBe(true)
    // Raz and Zoo search for the missing result, and only for that one.
    expect(findAll((props) => props["aria-hidden"] === "true" && props["data-figures"] === "duo")).toHaveLength(1)
  } finally {
    cleanup()
  }
})

it("labels the native share action on a device that supports it", async () => {
  setupDom()
  const share = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("navigator", { share })
  const href = "https://fixture.invalid/r/share-1"
  Object.assign(window, { location: { href } })
  try {
    await renderDom(<SharePage id="share-1" />)
    await fire(EVENTS.RESULTS.SHARED_DATA, { id: "share-1", subject: "Quiz", players: [] })
    const shareButton = button("results:share.shareLink")
    await act(async () => shareButton.onClick())
    expect(share).toHaveBeenCalledExactlyOnceWith({ title: "Quiz", url: href })
  } finally {
    cleanup()
  }
})

describe("SharePage (SSR regression, WP-KIT-14)", () => {
  it("renders the loading state without throwing (react-confetti's lazy+Suspense pattern is gone)", () => {
    const html = render()
    expect(html).toContain("results:share.loading")
  })

  it("never mounts a react-confetti/canvas element during SSR (the reveal effect never runs server-side)", () => {
    const html = render()
    expect(html).not.toContain("<canvas")
  })
})

describe("shouldFireAwardReveal (Confetti-Trigger-Bedingung)", () => {
  // `result` only ever transitions null -> object via a socket event, which
  // never fires under renderToStaticMarkup, so the trigger condition can
  // only be exercised as a pure function here — not through a component
  // render (mirrors Podium.test.tsx's rationale).
  it("fires once a result is loaded and motion is not reduced", () => {
    expect(shouldFireAwardReveal(true, false)).toBe(true)
  })

  it("does not fire before a result is loaded", () => {
    expect(shouldFireAwardReveal(false, false)).toBe(false)
  })

  it("does not fire when motion is reduced, even with a loaded result", () => {
    expect(shouldFireAwardReveal(true, true)).toBe(false)
  })

  it("treats a null reducedMotion (initial framer-motion value) as not-reduced", () => {
    expect(shouldFireAwardReveal(true, null)).toBe(true)
  })
})

it.each(["dicebear:people:ada", "dicebear:zoo:bee", "dicebear:zoo:bee.b3.l2.c1.m"])("shows a saved %s in the shared recap below the wordmark", async (winnerAvatar) => {
  const result: SharedResult = {
    id: "share-1",
    subject: "Quiz",
    date: "2026-12-25",
    players: [],
    recap: { superlatives: [{ key: "most_correct", winnerName: "Ada", winnerAvatar, value: 3 }] },
  }
  setupDom()
  try {
    vi.stubGlobal("fetch", async () => new Response(bee))
    await renderDom(<SharePage id={result.id} />)
    await fire(EVENTS.RESULTS.SHARED_DATA, result)

    expect(hasText("Auszeichnungen")).toBe(true)
    await act(() => vi.dynamicImportSettled())
    const src = winnerAvatar === "dicebear:zoo:bee"
      ? avatarArt.find(a => a.costume === "bee")!.src
      : expect.stringContaining("data:image/svg+xml")
    expect(findAll(p => p.src).map(p => p.src)).toContainEqual(src)
    const page = findAll(({ className }) => className?.startsWith?.("relative flex h-dvh"))[0]
    const [logo, content] = page.children.flat()
    expect(logo.type).toBe("h1")
    expect(content.props?.className?.split(" ")).toContain("relative")
  } finally {
    cleanup()
  }
})

it("plays a masked shared recap with its supplied name and no victory gesture", async () => {
  const result: SharedResult = {
    id: "share-1",
    subject: "Quiz",
    date: "2026-12-25",
    players: [],
    recap: { superlatives: [{ key: "most_correct", winnerName: "Person 1", value: 3 }] },
  }
  setupDom()
  const load = vi.spyOn(gestureArt.victory, "load")
  try {
    await renderDom(<SharePage id={result.id} />)
    await fire(EVENTS.RESULTS.SHARED_DATA, result)

    const images = findAll(({ src }) => src === recapArt.most_correct)
    expect(images.map(({ alt }) => alt)).toEqual([""])
    expect(hasText("Person 1")).toBe(true)
    expect(findAll(({ src, alt }) => !!src && alt === "Person 1")).toHaveLength(0)

    const next = button("game:recap.advance")
    await act(() => next.onClick())
    expect(hasText("Und jetzt: Das Podium")).toBe(true)
    expect(load).not.toHaveBeenCalled()
    const finish = button("game:recap.advance")
    await act(() => finish.onClick())
    expect(hasText("results:share.copyLink")).toBe(true)
  } finally {
    cleanup()
    load.mockRestore()
  }
})

it("shows the Flower Battle team ranks alongside the individual podium", async () => {
  const result: SharedResult = {
    id: "share-1",
    subject: "Quiz",
    date: "2026-12-25",
    players: [{ username: "Ada", points: 900, rank: 1 }],
    recap: {
      superlatives: [],
      flowerBattleStandings: [
        { teamId: "blue", points: 80, playerCount: 1, growthStage: 8, rank: 1 },
        { teamId: "red", points: 900, playerCount: 1, growthStage: 5, rank: 2 },
      ],
    },
  }
  setupDom()
  // The team list measures its pictures, and this DOM has no layout.
  const { theme } = useThemeStore.getState()
  useThemeStore.setState({ theme: { ...theme, characterMode: "off" } })
  try {
    await renderDom(<SharePage id={result.id} />)
    await fire(EVENTS.RESULTS.SHARED_DATA, result)
    const teams = findAll((props) => props["data-testid"] === "team-leaderboard")
    expect(teams).toHaveLength(1)
    const [, teamList] = teams[0].children
    const rows = teamList.props.children.props.children
    expect(rows.map(({ key }: { key: string }) => key)).toEqual(["blue", "red"])
    expect(hasText("Blue")).toBe(true)
    expect(hasText("Red")).toBe(true)
    expect(hasText("Ada")).toBe(true)
  } finally {
    useThemeStore.setState({ theme })
    cleanup()
  }
})

it("renders the same rank for a four-way tie in a legacy shared result", async () => {
  const result: SharedResult = {
    id: "share-1",
    subject: "Quiz",
    date: "2026-12-25",
    players: ["Ada", "Bo", "Cy", "Di"].map((username, index) => ({
      username, points: 0, rank: index + 1,
    })),
  }
  setupDom()
  try {
    await renderDom(<SharePage id={result.id} />)
    await fire(EVENTS.RESULTS.SHARED_DATA, result)

    // One main action per page. Its fill follows the theme and may be light.
    const primary = findAll((props) => props.className?.includes?.("bg-brand-primary"))
    expect(primary.map(({ href }) => href)).toEqual(["/"])
    for (const { className } of primary) expect(className).toContain("text-primary-contrast-text")

    const places = findAll(({ children }) => Array.isArray(children) && children[1] === "." && typeof children[0] === "number")
    expect(places.map(({ children }) => children[0])).toEqual([1, 1, 1, 1])
    expect(findAll((props) => props.className?.includes?.("bg-accent text-accent-contrast-text"))).toHaveLength(4)
  } finally {
    cleanup()
  }
})

it("shared_page_keeps_names_and_points", async () => {
  const names = ["Ada", "Bo", "Cy", "Di", "Eli"]
  const result: SharedResult = {
    id: "share-1",
    subject: "Quiz",
    date: "2026-12-25",
    players: names.map((username, index) => ({ username, points: 1_000_000 - index, rank: index + 1 })),
  }
  setupDom()
  try {
    await renderDom(<SharePage id={result.id} />)
    await fire(EVENTS.RESULTS.SHARED_DATA, result)

    for (const name of names) expect(hasText(name)).toBe(true)
    for (const score of ["1’000’000", "999’999", "999’998", "999’997", "999’996"]) {
      expect(findAll(({ children }) => children === score)).toHaveLength(1)
    }
    expect(button("results:share.copyLink")).toBeTruthy()
    expect(button("results:share.createSticker")).toBeTruthy()
    expect(hasText("results:share.playSelf")).toBe(true)
    expect(hasText("results:share.hostYourOwn")).toBe(true)
  } finally {
    cleanup()
  }
})

it("renders the combined dated title without a separate uppercase eyebrow", async () => {
  const result: SharedResult = {
    id: "share-1",
    subject: "Quiz",
    date: "2026-12-25",
    players: [{ username: "Ada", points: 100, rank: 1 }],
  }
  setupDom()
  try {
    await renderDom(<SharePage id={result.id} />)
    await fire(EVENTS.RESULTS.SHARED_DATA, result)

    expect(hasText("results:share.datedTitle")).toBe(true)
    expect(hasText("results:share.title")).toBe(false)
    expect(findAll((props) => typeof props.className === "string" && props.className.includes("uppercase"))).toHaveLength(0)
  } finally {
    cleanup()
  }
})
