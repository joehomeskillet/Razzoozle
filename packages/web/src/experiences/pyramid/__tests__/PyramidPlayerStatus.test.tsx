// Unit tests for PyramidPlayerStatus (WP-pyr-p6-b1).
//
// Pure TSX — no jsdom (vitest `node` env), renderToStaticMarkup only.
// Hard literals throughout (matches rendered copy) to catch copy translation
// edits. Mirrors FlowerBattlePlayerStatus test patterns (issue 979, 1118).

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"

import { PyramidPlayerStatus } from "../PyramidPlayerStatus"

// Mock t() to return the defaultValue with {{placeholder}} interpolation.
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (
      _key: string,
      options?: { defaultValue?: string; [param: string]: unknown },
    ) => {
      if (!options?.defaultValue) {
        return _key
      }
      return Object.entries(options).reduce(
        (str, [k, v]) =>
          k === "defaultValue" ? str : str.replaceAll(`{{${k}}}`, String(v)),
        options.defaultValue,
      )
    },
  }),
}))

const baseTeamState = (
  overrides: Partial<PyramidTeamState> = {},
): PyramidTeamState => ({
  teamId: "red",
  name: "Rot",
  rank: 1,
  score: 450,
  step: 4,
  delta: 25,
  answeredCount: 8,
  memberCount: 10,
  ...overrides,
})

describe("PyramidPlayerStatus (Player Client)", () => {
  describe("null/undefined teamState", () => {
    it("renders null when teamState is undefined", () => {
      const html = renderToStaticMarkup(<PyramidPlayerStatus />)
      expect(html).toBe("")
    })

    it("renders null when teamState is undefined explicitly", () => {
      const html = renderToStaticMarkup(<PyramidPlayerStatus teamState={undefined} />)
      expect(html).toBe("")
    })
  })

  describe("team dot + name rendering", () => {
    it("renders team dot, name, step, and rank pills for known team", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState()} />,
      )
      expect(html).toContain('data-testid="pyramid-player-status"')
      expect(html).toContain('data-testid="pyramid-player-status-dot"')
      expect(html).toContain(">Rot<")
      expect(html).toContain('data-testid="pyramid-player-status-step-pill"')
      expect(html).toContain("Stufe 4/10")
      expect(html).toContain('data-testid="pyramid-player-status-rank-pill"')
      expect(html).toContain("1. Platz")
    })

    it("carries the full state in a single sr-only sentence", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState()} />,
      )
      expect(html).toContain(
        "Team Rot. Stufe 4 von 10, Rang 1.",
      )
      expect(html).toContain("sr-only")
      expect(html).toContain('role="status"')
      expect(html).toContain('aria-live="polite"')
    })

    it("keeps the answer counter out of the live region", () => {
      const region = (answeredCount: number) =>
        /role="status"[^>]*>([^<]*)</.exec(renderToStaticMarkup(
          <PyramidPlayerStatus teamState={baseTeamState({ answeredCount })} />,
        ))?.[1]
      expect(region(3)).toContain("450 Punkte.")
      // Otherwise a screen reader repeats the sentence with every answer of the team.
      expect(region(4)).toBe(region(3))
    })

    it("renders known team with human label, never raw teamId", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ teamId: "blue", name: "Blau" })} />,
      )
      expect(html).toContain(">Blau<")
      expect(html).not.toContain(">blue<")
      expect(html).toContain("Team Blau")
    })

    it("renders score pill always (even if 0)", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ score: 0 })} />,
      )
      expect(html).toContain('data-testid="pyramid-player-status-score-pill"')
      expect(html).toContain("0 Punkte")
    })

    it("renders delta pill only if non-zero (positive delta)", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ delta: 15 })} />,
      )
      expect(html).toContain('data-testid="pyramid-player-status-delta-pill"')
      expect(html).toContain("+15")
    })

    it("renders delta pill only if non-zero (negative delta)", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ delta: -10 })} />,
      )
      expect(html).toContain('data-testid="pyramid-player-status-delta-pill"')
      expect(html).toContain("-10")
    })

    it("omits delta pill when delta is exactly zero", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ delta: 0 })} />,
      )
      expect(html).not.toContain(
        'data-testid="pyramid-player-status-delta-pill"',
      )
    })

    it("renders answered count ratio with visible label and aria-label", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ answeredCount: 7, memberCount: 10 })} />,
      )
      expect(html).toContain('data-testid="pyramid-player-status-answered-count"')
      expect(html).toContain("7/10 geantwortet")
      expect(html).toContain('aria-label="7 von 10 im Team haben geantwortet"')
    })
  })

  describe("clamping and validation", () => {
    it("clamps step to maxStep when step exceeds maxStep", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus
          teamState={baseTeamState({ step: 99 })}
          maxStep={10}
        />,
      )
      expect(html).toContain("Stufe 10/10")
      expect(html).not.toContain("Stufe 99/10")
    })

    it("clamps negative step to 0", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ step: -5 })} />,
      )
      expect(html).toContain("Stufe 0/10")
    })

    it("clamps rank to minimum 1", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ rank: -100 })} />,
      )
      expect(html).toContain("1. Platz")
    })

    it("handles non-finite numbers gracefully (defaults to safe values)", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus
          teamState={baseTeamState({
            step: NaN,
            rank: Infinity,
            score: -Infinity,
            delta: undefined as unknown as number,
          })}
        />,
      )
      expect(html).toContain("Stufe 0/10")
      expect(html).toContain("1. Platz")
      expect(html).toContain("0 Punkte")
    })
  })

  describe("rank label formatting", () => {
    it("renders '1. Platz' for rank 1", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ rank: 1 })} />,
      )
      expect(html).toContain("1. Platz")
    })

    it("renders '2. Platz' for rank 2", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ rank: 2 })} />,
      )
      expect(html).toContain("2. Platz")
    })

    it("renders '3. Platz' for rank 3", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ rank: 3 })} />,
      )
      expect(html).toContain("3. Platz")
    })

    it("renders '15. Platz' for rank > 3", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ rank: 15 })} />,
      )
      expect(html).toContain("15. Platz")
    })
  })

  describe("null/unknown teamId handling", () => {
    it("null teamId → no team row, neutral sr-only sentence, pills still show", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ teamId: null as unknown as string })} />,
      )
      expect(html).not.toContain('data-testid="pyramid-player-status-dot"')
      expect(html).not.toContain("Team red")
      expect(html).not.toContain("Team null")
      expect(html).toContain("Stufe 4 von 10, Rang 1.")
      expect(html).toContain("Stufe 4/10")
      expect(html).toContain("1. Platz")
    })

    it("unknown teamId stays neutral — never prints raw id as team name", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus
          teamState={baseTeamState({ teamId: "team-uuid-abc" as unknown as string })}
        />,
      )
      expect(html).not.toContain('data-testid="pyramid-player-status-dot"')
      expect(html).not.toContain("team-uuid-abc")
      expect(html).toContain("Stufe 4/10")
      expect(html).toContain("1. Platz")
    })

    it("unknown team is semantically neutral — no dot, text-ink only", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus
          teamState={baseTeamState({ teamId: "team-unknown" as unknown as string })}
        />,
      )
      expect(html).toContain("text-ink")
      expect(html).not.toContain(
        'data-testid="pyramid-player-status-dot"',
      )
    })

    it("known team renders the team dot and truncatable name with title", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ teamId: "green", name: "Grün" })} />,
      )
      expect(html).toContain('data-testid="pyramid-player-status-dot"')
      expect(html).toContain('title="Grün"')
      expect(html).toContain("truncate")
    })
  })

  describe("custom maxStep prop", () => {
    it("respects custom maxStep for step pill", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus
          teamState={baseTeamState({ step: 6 })}
          maxStep={15}
        />,
      )
      expect(html).toContain("Stufe 6/15")
      expect(html).not.toContain("Stufe 6/10")
    })

    it("clamps step against custom maxStep", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus
          teamState={baseTeamState({ step: 50 })}
          maxStep={20}
        />,
      )
      expect(html).toContain("Stufe 20/20")
      expect(html).not.toContain("Stufe 50/20")
    })
  })

  describe("delta styling based on sign", () => {
    it("positive delta uses status-online colors", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ delta: 50 })} />,
      )
      expect(html).toContain("bg-status-online-bg")
      expect(html).toContain("text-status-online-text")
    })

    it("negative delta uses status-offline colors", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState({ delta: -25 })} />,
      )
      expect(html).toContain("bg-status-offline-bg")
      expect(html).toContain("text-status-offline-text")
    })
  })

  describe("accessibility & data attributes", () => {
    it("has role status and aria-live polite", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState()} />,
      )
      expect(html).toContain('role="status"')
      expect(html).toContain('aria-live="polite"')
    })

    it("pill elements have data-testid for testing", () => {
      const html = renderToStaticMarkup(
        <PyramidPlayerStatus teamState={baseTeamState()} />,
      )
      expect(html).toContain('data-testid="pyramid-player-status"')
      expect(html).toContain('data-testid="pyramid-player-status-step-pill"')
      expect(html).toContain('data-testid="pyramid-player-status-rank-pill"')
      expect(html).toContain('data-testid="pyramid-player-status-score-pill"')
    })
  })
})
