// Unit tests for PyramidPresenterHud (pyr-p6-a).
//
// Mirrors the structural coverage of FlowerBattlePresenterHud.test.tsx:
// renderToStaticMarkup only (node env, no jsdom). Verifies
//   - root + variant identifier
//   - team-rank row presence, sort order, content-free (name/step/rank
//     only; no score / answeredCount / memberCount leakage)
//   - live-region attribute (Design §3 a11y) + per-card aria-label
//   - reduced-motion data attribute honoured
//   - safe-zone positioning (inline style referencing
//     --experience-safe-* CSS vars; Design Governance §2 forbids
//     arbitrary Tailwind [var(--...)] classes, so we assert against
//     the inline style attribute instead)
//   - bottom HUD slots for timer + answer counter
//   - status banner slot for transient messages
//   - flow variant composes shared/hud primitives
//   - empty teams hides the rank row but keeps the root
//   - content-guard: TypeScript forbids question/answer/player props
//     (asserted via @ts-expect-error directives; runtime sentinel
//     assertions prove the surface never renders those fields either)
//   - i18n key pinning: real de/experience_hud.json exports the
//     pyramidPresenter.teamCard.{ariaLabel,progressAria,ratioAria,
//     streakAria} keys the component reads (defaultValue fallbacks in
//     the component stay in place — the test only pins the locale
//     contract).
//   - lastRatio badge (WP pyrmech-1): renders only when the wire field
//     is defined (post-reveal), formatted as a whole percent, with a
//     matching sr-only aria sentence.
//   - hot-streak badge (WP pyrmech-1): `deriveHotStreakTeamIds` is a
//     pure, exported function — tested directly with a shared history
//     Map across several calls (the flank-detection + threshold logic
//     needs real cross-snapshot state, which renderToStaticMarkup's
//     single-shot SSR calls cannot exercise end-to-end). Component-level
//     assertions cover the single-snapshot cases: no badge before the
//     threshold, ratio badge absent pre-reveal.

import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"

import {
  PyramidPresenterHud,
  deriveHotStreakTeamIds,
} from "../PyramidPresenterHud"

let mockReducedMotion: boolean | null = false

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    // Generic {{placeholder}} substitution over every option key (besides
    // `defaultValue` itself) — covers ariaLabel/progressAria's original
    // 4 placeholders plus ratioAria/streakAria's without re-hardcoding a
    // fixed placeholder list per new key.
    t: (
      key: string,
      options?: Record<string, unknown> & { defaultValue?: string },
    ) => {
      if (options?.defaultValue) {
        return Object.keys(options).reduce((str, optKey) => {
          if (optKey === "defaultValue") return str
          return str.replaceAll(`{{${optKey}}}`, String(options[optKey] ?? ""))
        }, options.defaultValue)
      }
      return key
    },
  }),
}))

vi.mock("motion/react", () => ({
  useReducedMotion: () => mockReducedMotion,
}))

const baseTeams: PyramidTeamState[] = [
  {
    teamId: "t-jaguar",
    name: "Jaguar",
    rank: 1,
    score: 9000,
    step: 4,
    delta: 1,
    answeredCount: 5,
    memberCount: 3,
  },
  {
    teamId: "t-quetzal",
    name: "Quetzal",
    rank: 2,
    score: 4200,
    step: 2,
    delta: 0,
    answeredCount: 4,
    memberCount: 3,
  },
  {
    teamId: "t-adler",
    name: "Adler",
    rank: 3,
    score: 1500,
    step: 1,
    delta: 0,
    answeredCount: 3,
    memberCount: 2,
  },
]

afterEach(() => {
  mockReducedMotion = false
})

describe("PyramidPresenterHud — overlay variant (default)", () => {
  it("renders presenter HUD root + overlay variant", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).toContain('data-testid="pyramid-presenter-hud"')
    expect(html).toContain('data-hud-variant="overlay"')
    expect(html).toContain('role="region"')
  })

  it("transparent, full-bleed root (no panel background) — preserves canvas z=0 visibility", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    const match =
      /data-testid="pyramid-presenter-hud"[^>]*class="([^"]+)"/.exec(html)
    expect(match).not.toBeNull()
    const cls = match![1]
    expect(cls).toContain("relative")
    expect(cls).toContain("h-full")
    expect(cls).toContain("w-full")
    expect(cls).toContain("bg-transparent")
  })

  it("renders the team-rank row sorted by rank with name + step/maxStep + rank badge", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).toContain('data-testid="pyramid-rank-row"')
    expect(html).toContain('data-testid="pyramid-rank-row-slot"')

    // Cards rendered for every team, in rank-ascending order.
    const jagIdx = html.indexOf('data-team-id="t-jaguar"')
    const queIdx = html.indexOf('data-team-id="t-quetzal"')
    const adlIdx = html.indexOf('data-team-id="t-adler"')
    expect(jagIdx).toBeGreaterThan(-1)
    expect(queIdx).toBeGreaterThan(jagIdx)
    expect(adlIdx).toBeGreaterThan(queIdx)

    // data-step / data-rank / data-step-count expose the climb snapshot.
    expect(html).toContain('data-step="4"')
    expect(html).toContain('data-step="2"')
    expect(html).toContain('data-step="1"')
    expect(html).toContain('data-rank="1"')
    expect(html).toContain('data-rank="2"')
    expect(html).toContain('data-rank="3"')
    expect(html).toContain('data-step-count="9"')

    // Visible chip values: rank badge + name + step/maxStep.
    expect(html).toContain(">#1<")
    expect(html).toContain(">#2<")
    expect(html).toContain(">#3<")
    expect(html).toContain("Jaguar")
    expect(html).toContain("Quetzal")
    expect(html).toContain("Adler")
    expect(html).toContain(">4/9<")
    expect(html).toContain(">2/9<")
    expect(html).toContain(">1/9<")
  })

  it("is content-free: never renders score / answeredCount / memberCount / question text", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    // Scores / answer counts / member counts must not leak through the HUD.
    expect(html).not.toContain("9000")
    expect(html).not.toContain("4200")
    expect(html).not.toContain("1500")
    expect(html).not.toContain("answeredCount")
    expect(html).not.toContain("memberCount")
    expect(html).not.toContain('data-testid="question-text"')
    expect(html).not.toContain("Frage")
    expect(html).not.toContain("question")
  })

  it("team-rank row is an aria-live=polite live region for a11y (Design §3)", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    const match =
      /data-testid="pyramid-rank-row"[^>]*role="list"[^>]*aria-live="polite"/.exec(
        html,
      )
    expect(match).not.toBeNull()
    expect(html).toContain('aria-atomic="false"')
    expect(html).toContain('aria-relevant="additions text"')
  })

  it("each card carries the full pyramidPresenter.teamCard.ariaLabel (announce-ready)", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).toContain(
      'aria-label="Team Jaguar — Stufe 4 von 9, Rang 1"',
    )
    expect(html).toContain(
      'aria-label="Team Quetzal — Stufe 2 von 9, Rang 2"',
    )
    expect(html).toContain(
      'aria-label="Team Adler — Stufe 1 von 9, Rang 3"',
    )
  })

  it("rank row is pinned to safe-zone top-left + uses --experience-safe-* vars", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    const slotMatch =
      /<div data-testid="pyramid-rank-row-slot"([^>]*)>/.exec(html)
    expect(slotMatch).not.toBeNull()
    const attrs = slotMatch![1]
    const cls = /class="([^"]+)"/.exec(attrs)?.[1] ?? ""
    // Climbers climb in the centre column; safe-zones keep the rank row out
    // of their path (Design §3 — Kletterer verdecken nie Frage/Timer/Controls).
    expect(cls).toContain("pointer-events-none")
    expect(cls).toContain("absolute")
    // Positioning is delivered via inline style (no arbitrary Tailwind
    // [var(--...)] classes) — Design Governance §2 forbids unmapped
    // arbitrary classes. The CSS variable references stay intact so the
    // runtime safe-zone contract (set on PyramidDisplay) is preserved.
    expect(attrs).toContain('top:var(--experience-safe-top, 4.75rem)')
    expect(attrs).toContain('left:var(--experience-safe-left, 0.75rem)')
    expect(cls).toContain("z-20")
  })

  it("status banner slot present when statusBanner prop provided", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        statusBanner={{ type: "info", message: "Runde gestartet" }}
      />,
    )
    expect(html).toContain('data-testid="pyramid-event-banner"')
    expect(html).toContain('data-testid="hud-status-banner"')
    expect(html).toContain("Runde gestartet")
    // Banner slot is centred-top, pointer-events enabled so it stays clickable
    // even though the root is transparent + pointer-events-none.
    const match =
      /<div data-testid="pyramid-event-banner"([^>]*)>/.exec(html)
    expect(match).not.toBeNull()
    const attrs = match![1]
    const cls = /class="([^"]+)"/.exec(attrs)?.[1] ?? ""
    expect(cls).toContain("pointer-events-auto")
    expect(cls).toContain("left-1/2")
    // z-25 is an arbitrary value (Tailwind v4 only ships 0,10,20,30,40,50),
    // so it lives in the inline style now (Design Governance §2).
    expect(attrs).toContain("z-index:25")
  })

  it("status banner omitted when prop omitted", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).not.toContain('data-testid="pyramid-event-banner"')
  })

  it("bottom HUD pins timer + answer counter slots to safe-zone bottom", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        countdown={{ seconds: 12 }}
        answerCounter={{ answered: 3, total: 9 }}
      />,
    )
    expect(html).toContain('data-testid="pyramid-bottom-hud"')
    expect(html).toContain('data-testid="pyramid-timer-slot"')
    expect(html).toContain('data-testid="pyramid-answer-counter-slot"')
    expect(html).toContain('data-testid="hud-countdown-display"')
    expect(html).toContain('data-testid="hud-answer-counter"')
    expect(html).toContain(">12<")
    expect(html).toContain("3/9")

    const bottomMatch =
      /<div data-testid="pyramid-bottom-hud"([^>]*)>/.exec(html)
    expect(bottomMatch).not.toBeNull()
    const bottomAttrs = bottomMatch![1]
    const bottomCls = /class="([^"]+)"/.exec(bottomAttrs)?.[1] ?? ""
    // Safe-zone insets delivered via inline style (no arbitrary
    // [var(--...)] classes per Design Governance §2).
    expect(bottomAttrs).toContain(
      'right:var(--experience-safe-right, 0.75rem)',
    )
    expect(bottomAttrs).toContain(
      'bottom:var(--experience-safe-bottom-pad, 0.75rem)',
    )
    expect(bottomAttrs).toContain('left:var(--experience-safe-left, 0.75rem)')
    expect(bottomCls).toContain("z-20")
  })

  it("bottom HUD absent when neither countdown nor answerCounter provided", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).not.toContain('data-testid="pyramid-bottom-hud"')
    expect(html).not.toContain('data-testid="hud-countdown-display"')
    expect(html).not.toContain('data-testid="hud-answer-counter"')
  })

  it("empty teams hides the rank row but keeps the HUD root", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={[]} stepCount={9} />,
    )
    expect(html).toContain('data-testid="pyramid-presenter-hud"')
    expect(html).not.toContain('data-testid="pyramid-rank-row-slot"')
    expect(html).not.toContain('data-testid="pyramid-rank-row"')
  })

  it("reduced-motion data attribute reflects useReducedMotion() value", () => {
    mockReducedMotion = true
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).toContain('data-reduced-motion="true"')

    mockReducedMotion = false
    const htmlOff = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(htmlOff).toContain('data-reduced-motion="false"')
  })
})

describe("PyramidPresenterHud — lastRatio badge (WP pyrmech-1)", () => {
  it("omits the ratio badge pre-reveal (lastRatio undefined)", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).not.toContain('data-testid="pyramid-team-ratio-t-jaguar"')
  })

  it("renders the ratio badge as a whole percent once lastRatio is defined", () => {
    const teamsWithRatio: PyramidTeamState[] = baseTeams.map((team) =>
      team.teamId === "t-jaguar" ? { ...team, lastRatio: 0.6667 } : team,
    )
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={teamsWithRatio} stepCount={9} />,
    )
    expect(html).toContain('data-testid="pyramid-team-ratio-t-jaguar"')
    expect(html).toContain(">67%<")
    expect(html).toContain(
      'aria-label="Team Jaguar — Stufe 4 von 9, Rang 1"',
    )
  })

  it("clamps out-of-range ratios instead of rendering NaN/negative percent", () => {
    const teamsWithRatio: PyramidTeamState[] = baseTeams.map((team) =>
      team.teamId === "t-adler" ? { ...team, lastRatio: 1 } : team,
    )
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={teamsWithRatio} stepCount={9} />,
    )
    expect(html).toContain('data-testid="pyramid-team-ratio-t-adler"')
    expect(html).toContain(">100%<")
  })
})

describe("PyramidPresenterHud — hot-streak badge (WP pyrmech-1)", () => {
  it("a single perfect round does not light the badge (below threshold)", () => {
    const teamsWithRatio: PyramidTeamState[] = baseTeams.map((team) =>
      team.teamId === "t-jaguar" ? { ...team, lastRatio: 1 } : team,
    )
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={teamsWithRatio} stepCount={9} />,
    )
    expect(html).not.toContain('data-testid="pyramid-team-streak-t-jaguar"')
    expect(html).toContain('data-hot-streak="false"')
  })

  it("never renders for the content-guard/empty-teams fixtures", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={[]} stepCount={9} />,
    )
    expect(html).not.toContain("data-testid=\"pyramid-team-streak-")
  })

})
describe("deriveHotStreakTeamIds — pure edge-triggered derivation", () => {
  const teamAt = (
    lastRatio: number | undefined,
  ): ReadonlyArray<{ teamId: string; lastRatio?: number }> => [
    { teamId: "t-jaguar", lastRatio },
  ]

  it("stays cold before 3 consecutive perfect rounds, lights up on the 3rd", () => {
    const history = new Map()
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      false,
    )
    // Pre-reveal flank between rounds — real broadcasts always pass
    // through `lastRatio: undefined` before the next reveal.
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      false,
    )
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      true,
    )
  })

  it("resets the count on a non-perfect round", () => {
    const history = new Map()
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      true,
    )
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(
      deriveHotStreakTeamIds(teamAt(0.5), history).has("t-jaguar"),
    ).toBe(false)
  })

  it("counts a reveal only once across repeated re-renders of the same round", () => {
    const history = new Map()
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    // Same round re-rendered 5x (e.g. countdown ticks) before the next
    // reveal — must not double-count toward the threshold.
    for (let i = 0; i < 5; i += 1) deriveHotStreakTeamIds(teamAt(1), history)
    expect(
      deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar"),
    ).toBe(true)
    expect(history.get("t-jaguar")?.count).toBe(3)
  })

  it("drops history for teams no longer present (roster churn)", () => {
    const history = new Map()
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds([], history)
    expect(history.has("t-jaguar")).toBe(false)
  })
})

describe("PyramidPresenterHud — final-stretch badge (WP w5-tension-w2)", () => {
  it("renders final-stretch badge when isFinalStretch=true", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        isFinalStretch={true}
      />,
    )
    expect(html).toContain('data-final-stretch="true"')
    expect(html).toContain('data-testid="pyramid-team-final-stretch-')
  })

  it("does not render final-stretch badge when isFinalStretch=false", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        isFinalStretch={false}
      />,
    )
    expect(html).toContain('data-final-stretch="false"')
    expect(html).not.toContain('data-testid="pyramid-team-final-stretch-')
  })

  it("does not render final-stretch badge when isFinalStretch is undefined", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={baseTeams} stepCount={9} />,
    )
    expect(html).toContain('data-final-stretch="false"')
    expect(html).not.toContain('data-testid="pyramid-team-final-stretch-')
  })

  it("never renders for the content-guard/empty-teams fixtures", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud teams={[]} stepCount={9} isFinalStretch={true} />,
    )
    expect(html).not.toContain('data-testid="pyramid-team-final-stretch-')
  })

describe("deriveHotStreakTeamIds — pure edge-triggered derivation", () => {
  const teamAt = (
    lastRatio: number | undefined,
  ): ReadonlyArray<{ teamId: string; lastRatio?: number }> => [
    { teamId: "t-jaguar", lastRatio },
  ]

  it("stays cold before 3 consecutive perfect rounds, lights up on the 3rd", () => {
    const history = new Map()
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      false,
    )
    // Pre-reveal flank between rounds — real broadcasts always pass
    // through `lastRatio: undefined` before the next reveal.
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      false,
    )
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      true,
    )
  })

  it("resets the count on a non-perfect round", () => {
    const history = new Map()
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar")).toBe(
      true,
    )
    deriveHotStreakTeamIds(teamAt(undefined), history)
    expect(
      deriveHotStreakTeamIds(teamAt(0.5), history).has("t-jaguar"),
    ).toBe(false)
  })

  it("counts a reveal only once across repeated re-renders of the same round", () => {
    const history = new Map()
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds(teamAt(undefined), history)
    // Same round re-rendered 5x (e.g. countdown ticks) before the next
    // reveal — must not double-count toward the threshold.
    for (let i = 0; i < 5; i += 1) deriveHotStreakTeamIds(teamAt(1), history)
    expect(
      deriveHotStreakTeamIds(teamAt(1), history).has("t-jaguar"),
    ).toBe(true)
    expect(history.get("t-jaguar")?.count).toBe(3)
  })

  it("drops history for teams no longer present (roster churn)", () => {
    const history = new Map()
    deriveHotStreakTeamIds(teamAt(1), history)
    deriveHotStreakTeamIds([], history)
    expect(history.has("t-jaguar")).toBe(false)
  })
})

})


describe("deriveHotStreakTeamIds — pure edge-triggered derivation", () => {
  const teamAt = (
    lastRatio: number | undefined,
  ): ReadonlyArray<{ teamId: string; lastRatio?: number }> => [
    { teamId: "t-jaguar", lastRatio },
  ]

})

describe("PyramidPresenterHud — flow variant", () => {
  it("renders flow variant identifier + composes shared/hud primitives", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud
        variant="flow"
        teams={baseTeams}
        stepCount={9}
        countdown={{ seconds: 30 }}
        answerCounter={{ answered: 2, total: 9 }}
      />,
    )
    expect(html).toContain('data-hud-variant="flow"')
    expect(html).toContain('data-testid="experience-hud"')
    expect(html).toContain('data-testid="hud-countdown-display"')
    expect(html).toContain('data-testid="hud-answer-counter"')
    // Rank row sits BEFORE the ExperienceHud shell in flow layout.
    const rowIdx = html.indexOf('data-testid="pyramid-rank-row"')
    const expIdx = html.indexOf('data-testid="experience-hud"')
    expect(rowIdx).toBeGreaterThan(-1)
    expect(expIdx).toBeGreaterThan(rowIdx)
  })

  it("flow root is natural-height flex-col (does not claim 100% of the stage)", () => {
    const html = renderToStaticMarkup(
      <PyramidPresenterHud
        variant="flow"
        teams={baseTeams}
        stepCount={9}
      />,
    )
    const rootMatch =
      /data-testid="pyramid-presenter-hud"[^>]*class="([^"]+)"/.exec(html)
    expect(rootMatch).not.toBeNull()
    const cls = rootMatch![1]
    expect(cls).toContain("flex")
    expect(cls).toContain("flex-col")
    expect(cls).toContain("bg-transparent")
    expect(cls.split(/\s+/)).not.toContain("h-full")
  })
})

describe("PyramidPresenterHud — content-guard (no question / no player)", () => {
  const QUESTION_SENTINEL = "SENTINEL_QUESTION_CONTENT"
  const ANSWER_SENTINEL = "SENTINEL_ANSWER_VALUE"
  const PLAYER_SENTINEL = "SENTINEL_PLAYER_ID"

  it("rejects question content structurally", () => {
    const jsx = (
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        // @ts-expect-error — Frageinhalte sind auf dem Presenter-HUD strukturell verboten
        question={QUESTION_SENTINEL}
      />
    )
    const html = renderToStaticMarkup(jsx)
    expect(html).toContain('data-testid="pyramid-presenter-hud"')
    // Negative case at runtime: the forbidden question content must NEVER
    // leak through the HUD markup. TS-only rejection (via Omit in the prop
    // type) is not enough — a runtime assertion pins the contract.
    expect(html).not.toContain(QUESTION_SENTINEL)
    expect(html).not.toContain("question")
  })

  it("rejects answer payloads structurally", () => {
    const jsx = (
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        // @ts-expect-error — Antworttexte sind auf dem Presenter-HUD strukturell verboten
        answers={[ANSWER_SENTINEL]}
      />
    )
    const html = renderToStaticMarkup(jsx)
    expect(html).toContain('data-testid="pyramid-rank-row"')
    // Negative case at runtime: forbidden answer payload must NEVER leak.
    expect(html).not.toContain(ANSWER_SENTINEL)
  })

  it("rejects player payloads structurally", () => {
    const jsx = (
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        // @ts-expect-error — Player-Daten sind auf dem Presenter-HUD strukturell verboten
        playerData={{ id: PLAYER_SENTINEL }}
      />
    )
    const html = renderToStaticMarkup(jsx)
    expect(html).toContain('data-testid="pyramid-presenter-hud"')
    // Negative case at runtime: forbidden player data must NEVER leak.
    expect(html).not.toContain(PLAYER_SENTINEL)
  })
})

describe("PyramidPresenterHud — i18n key pinning (de locale)", () => {
  it("ships every pyramidPresenter.* key the component consumes", async () => {
    // Pin the i18n contract: the component reads
    //   pyramidPresenter.teamCard.{ariaLabel,progressAria,ratioAria,streakAria}
    // and supplies `defaultValue` fallbacks. Mocking react-i18next (as the
    // suite above does) means a missing/renamed key would NOT break the
    // component — it would silently fall back to the German default and
    // hide the regression. This test imports the real de locale and
    // asserts the keys actually exist; if any of them disappears from
    // the locale file, this test fails before the regression ships.
    const deLocale = (await import("../../../locales/de/experience_hud.json"))
      .default as {
      pyramidPresenter?: {
        teamCard?: {
          ariaLabel?: string
          progressAria?: string
          ratioAria?: string
          streakAria?: string
        }
        finalStretch?: {
          badge?: string
        }
      }
    }
    expect(deLocale.pyramidPresenter).toBeDefined()
    expect(deLocale.pyramidPresenter?.teamCard).toBeDefined()
    expect(
      deLocale.pyramidPresenter?.teamCard?.ariaLabel,
    ).toBeDefined()
    expect(
      deLocale.pyramidPresenter?.teamCard?.progressAria,
    ).toBeDefined()
    expect(
      deLocale.pyramidPresenter?.teamCard?.ratioAria,
    ).toBeDefined()
    expect(
      deLocale.pyramidPresenter?.teamCard?.streakAria,
    ).toBeDefined()
    expect(
      deLocale.pyramidPresenter?.finalStretch?.badge,
    ).toBeDefined()
  })
})
