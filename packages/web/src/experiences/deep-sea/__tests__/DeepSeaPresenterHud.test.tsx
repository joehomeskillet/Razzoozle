// Unit tests for DeepSeaPresenterHud (Deep-Sea Fischrennen presenter HUD, dshud-1).
//
// Pure TSX — no jsdom (vitest `node` env), renderToStaticMarkup only.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"
import { DeepSeaPresenterHud } from "../DeepSeaPresenterHud"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && typeof opts === "object") {
        let result = typeof opts.defaultValue === "string" ? opts.defaultValue : key
        Object.entries(opts).forEach(([k, v]) => {
          result = result.replace(`{{${k}}}`, String(v))
        })
        return result
      }
      return key
    },
  }),
}))

describe("DeepSeaPresenterHud", () => {
  const mockPlayers: DeepSeaPlayerState[] = [
    {
      playerId: "fish-1",
      name: "Nemo",
      rank: 1,
      score: 100,
      streak: 5,
      answered: true,
      progress: 0.75,
    },
    {
      playerId: "fish-2",
      name: "Dory",
      rank: 2,
      score: 80,
      streak: 3,
      answered: false,
      progress: 0.5,
    },
  ]

  it("renders overlay variant by default", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud players={mockPlayers} />
    )
    expect(html).toContain('data-hud-variant="overlay"')
    expect(html).toContain("deep-sea-presenter-hud")
  })

  it("renders fish rank row with sorted players", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud players={mockPlayers} />
    )
    expect(html).toContain("deep-sea-rank-row-slot")
    expect(html).toContain("Nemo")
    expect(html).toContain("Dory")
  })

  it("renders countdown display when provided", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud
        players={mockPlayers}
        countdown={{ seconds: 30 }}
      />
    )
    expect(html).toContain("deep-sea-timer-slot")
  })

  it("renders answer counter when provided", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud
        players={mockPlayers}
        answerCounter={{ answered: 1, total: 2 }}
      />
    )
    expect(html).toContain("deep-sea-answer-counter-slot")
  })

  it("renders status banner when provided", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud
        players={mockPlayers}
        statusBanner={{ type: "info", message: "Rennen lädt..." }}
      />
    )
    expect(html).toContain("deep-sea-event-banner")
  })

  it("renders flow variant when specified", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud players={mockPlayers} variant="flow" />
    )
    expect(html).toContain('data-hud-variant="flow"')
  })

  it("hides rank row when no players provided", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud players={[]} />
    )
    expect(html).not.toContain("deep-sea-rank-row-slot")
  })

  it("renders fish cards with progress percentage", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud players={mockPlayers} />
    )
    expect(html).toContain("75%")
    expect(html).toContain("50%")
  })

  // final-stretch badge (WP w5-tension-w2): Sparkles badge when isFinalStretch=true.
  describe("final-stretch badge (WP w5-tension-w2)", () => {
    it("renders final-stretch badge when isFinalStretch=true", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={mockPlayers} isFinalStretch={true} />,
      )
      expect(html).toContain('data-final-stretch="true"')
      expect(html).toContain('data-testid="deep-sea-fish-final-stretch-')
    })

    it("does not render final-stretch badge when isFinalStretch=false", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={mockPlayers} isFinalStretch={false} />,
      )
      expect(html).toContain('data-final-stretch="false"')
      expect(html).not.toContain('data-testid="deep-sea-fish-final-stretch-')
    })

    it("does not render final-stretch badge when isFinalStretch is undefined", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={mockPlayers} />,
      )
      expect(html).toContain('data-final-stretch="false"')
      expect(html).not.toContain('data-testid="deep-sea-fish-final-stretch-')
    })

    it("never renders for the content-guard/empty-players fixtures", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={[]} isFinalStretch={true} />,
      )
      expect(html).not.toContain('data-testid="deep-sea-fish-final-stretch-')
    })
  })

  // hideRankPills: suppress DOM rank pills (Pixi HUD shows them instead).
  describe("hideRankPills prop (WP-1 RUNDE 4)", () => {
    it("hides rank row when hideRankPills={true}", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={mockPlayers} hideRankPills={true} />
      )
      expect(html).not.toContain("deep-sea-rank-row-slot")
      expect(html).not.toContain("Nemo")
      expect(html).not.toContain("Dory")
    })

    it("shows rank row when hideRankPills={false}", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={mockPlayers} hideRankPills={false} />
      )
      expect(html).toContain("deep-sea-rank-row-slot")
      expect(html).toContain("Nemo")
      expect(html).toContain("Dory")
    })

    it("shows rank row when hideRankPills is not specified (default)", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={mockPlayers} />
      )
      expect(html).toContain("deep-sea-rank-row-slot")
    })

    it("renders bottom-HUD even when hideRankPills={true}", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud
          players={mockPlayers}
          countdown={{ seconds: 45 }}
          answerCounter={{ answered: 2, total: 3 }}
          hideRankPills={true}
        />
      )
      expect(html).not.toContain("deep-sea-rank-row-slot")
      expect(html).toContain("deep-sea-timer-slot")
      expect(html).toContain("deep-sea-answer-counter-slot")
    })

    it("hides rank row in flow variant when hideRankPills={true}", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud
          players={mockPlayers}
          variant="flow"
          hideRankPills={true}
        />
      )
      expect(html).not.toContain("deep-sea-rank-row")
      expect(html).toContain('data-hud-variant="flow"')
    })
  })

  it("keeps the time in the row at the bottom, clear of the standings of the scene", () => {
    const html = renderToStaticMarkup(
      <DeepSeaPresenterHud
        players={mockPlayers}
        hideRankPills
        countdown={{ seconds: 12 }}
        phaseIndicator={{ current: 4, total: 8 }}
        answerCounter={{ answered: 1, total: 2 }}
      />,
    )
    const order = ["deep-sea-bottom-hud", "deep-sea-answer-counter-slot", "deep-sea-timer-slot", "hud-phase-indicator", "time-bar-track"]
      .map((id) => html.indexOf(`data-testid="${id}"`))
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(/<div data-testid="deep-sea-timer-slot"([^>]*)>/.exec(html)?.[1]).not.toContain("top:")
  })

  // Density staffelung (p1-ds-1). At 30 players the flat list drew 30 detailed
  // pills that wrapped into a full-width three-row band over the canvas.
  describe("density staffelung", () => {
    const roster = (count: number): DeepSeaPlayerState[] =>
      Array.from({ length: count }, (_, i) => ({
        playerId: `fish-${i + 1}`,
        name: `Fisch ${String(i + 1).padStart(2, "0")}`,
        rank: i + 1,
        score: 1000 - i * 10,
        streak: 0,
        answered: true,
        progress: (i + 1) / count,
      }))

    const countOf = (html: string, density: string): number =>
      html.split(`data-density="${density}"`).length - 1

    it("keeps only the top ranks detailed at 30 players", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={roster(30)} />
      )
      expect(countOf(html, "detailed")).toBe(5)
      expect(countOf(html, "compact")).toBe(7)
      expect(countOf(html, "collapsed")).toBe(18)
    })

    it("collapses the tail into a single overflow chip", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={roster(30)} />
      )
      expect(html).toContain("deep-sea-rank-overflow")
      expect(html).toContain('data-collapsed-count="18"')
      expect(html).toContain("…+18")
    })

    it("shows no overflow chip while every player fits", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={roster(12)} />
      )
      expect(html).not.toContain("deep-sea-rank-overflow")
      expect(countOf(html, "collapsed")).toBe(0)
    })

    it("keeps detailed pills for a small roster", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={roster(4)} />
      )
      expect(countOf(html, "detailed")).toBe(4)
      expect(countOf(html, "compact")).toBe(0)
    })

    // a11y: collapsing is visual only — the aria-live list keeps every player.
    it("keeps collapsed players announceable with their full label", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={roster(30)} />
      )
      expect(html).toContain("Fisch 30")
      expect(html).toContain("Rang 30")
      expect(html).toContain('data-testid="deep-sea-fish-card-fish-30"')
    })

    // HUD safe-zone: the band must never span the stage (scene stays dominant).
    it("caps the rank-row slot width", () => {
      const html = renderToStaticMarkup(
        <DeepSeaPresenterHud players={roster(30)} />
      )
      expect(html).toContain("min(46rem")
    })
  })
})
