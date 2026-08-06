// Unit tests for PyramidPresenterHud (pyr-p6-a).
//
// Mirrors the structural coverage of FlowerBattlePresenterHud.test.tsx:
// renderToStaticMarkup only (node env, no jsdom). Verifies
//   - root + variant identifier
//   - team-rank row presence, sort order, content-free (name/step/rank
//     only; no score / answeredCount / memberCount leakage)
//   - live-region attribute (Design §3 a11y) + per-card aria-label
//   - reduced-motion data attribute honoured
//   - safe-zone positioning (slot uses --experience-safe-* CSS vars)
//   - bottom HUD slots for timer + answer counter
//   - status banner slot for transient messages
//   - flow variant composes shared/hud primitives
//   - empty teams hides the rank row but keeps the root
//   - content-guard: TypeScript forbids question/answer/player props
//     (asserted via @ts-expect-error directives; runtime asserts the
//     surface never renders those fields either)

import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"

import { PyramidPresenterHud } from "../PyramidPresenterHud"

let mockReducedMotion: boolean | null = false

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (
      key: string,
      options?: {
        defaultValue?: string
        name?: string
        step?: number | string
        maxStep?: number | string
        rank?: number | string
      },
    ) => {
      if (options?.defaultValue) {
        return options.defaultValue
          .replace("{{name}}", String(options.name ?? ""))
          .replace("{{step}}", String(options.step ?? ""))
          .replace("{{maxStep}}", String(options.maxStep ?? ""))
          .replace("{{rank}}", String(options.rank ?? ""))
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
      /data-testid="pyramid-rank-row-slot"[^>]*class="([^"]+)"/.exec(html)
    expect(slotMatch).not.toBeNull()
    const cls = slotMatch![1]
    // Climbers climb in the centre column; safe-zones keep the rank row out
    // of their path (Design §3 — Kletterer verdecken nie Frage/Timer/Controls).
    expect(cls).toContain("pointer-events-none")
    expect(cls).toContain("absolute")
    expect(cls).toContain("top-[var(--experience-safe-top")
    expect(cls).toContain("left-[var(--experience-safe-left")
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
      /data-testid="pyramid-event-banner"[^>]*class="([^"]+)"/.exec(html)
    expect(match).not.toBeNull()
    expect(match![1]).toContain("pointer-events-auto")
    expect(match![1]).toContain("left-1/2")
    expect(match![1]).toContain("z-[25]")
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
      /data-testid="pyramid-bottom-hud"[^>]*class="([^"]+)"/.exec(html)
    expect(bottomMatch).not.toBeNull()
    expect(bottomMatch![1]).toContain("right-[var(--experience-safe-right")
    expect(bottomMatch![1]).toContain("bottom-[var(--experience-safe-bottom-pad")
    expect(bottomMatch![1]).toContain("z-20")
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
  it("rejects question content structurally", () => {
    const jsx = (
      <PyramidPresenterHud
        teams={baseTeams}
        stepCount={9}
        // @ts-expect-error — Frageinhalte sind auf dem Presenter-HUD strukturell verboten
        question="Welche Stufe hat Team Jaguar?"
      />
    )
    expect(renderToStaticMarkup(jsx)).toContain(
      'data-testid="pyramid-presenter-hud"',
    )
  })

  it("rejects answer payloads structurally", () => {
    const jsx = (
      // @ts-expect-error — Antworttexte sind auf dem Presenter-HUD strukturell verboten
      <PyramidPresenterHud teams={baseTeams} stepCount={9} answers={["4"]} />
    )
    expect(renderToStaticMarkup(jsx)).toContain('data-testid="pyramid-rank-row"')
  })

  it("rejects player payloads structurally", () => {
    const jsx = (
      // @ts-expect-error — Player-Daten sind auf dem Presenter-HUD strukturell verboten
      <PyramidPresenterHud teams={baseTeams} stepCount={9} playerData={{ id: "p1" }} />
    )
    expect(renderToStaticMarkup(jsx)).toContain('data-testid="pyramid-presenter-hud"')
  })
})