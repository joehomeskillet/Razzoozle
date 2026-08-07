// Unit tests for TrenchSeaPresenterHud (Deep-Sea Fischrennen presenter HUD, dshud-1).
//
// Pure TSX — no jsdom (vitest `node` env), renderToStaticMarkup only.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"
import { TrenchSeaPresenterHud } from "../TrenchSeaPresenterHud"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && typeof opts === "object") {
        let result = opts.defaultValue || key
        if (typeof result === "string") {
          Object.entries(opts).forEach(([k, v]) => {
            result = result.replace(`{{${k}}}`, String(v))
          })
        }
        return result
      }
      return key
    },
  }),
}))

describe("TrenchSeaPresenterHud", () => {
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
      <TrenchSeaPresenterHud players={mockPlayers} />
    )
    expect(html).toContain('data-hud-variant="overlay"')
    expect(html).toContain("deep-sea-presenter-hud")
  })

  it("renders fish rank row with sorted players", () => {
    const html = renderToStaticMarkup(
      <TrenchSeaPresenterHud players={mockPlayers} />
    )
    expect(html).toContain("deep-sea-rank-row-slot")
    expect(html).toContain("Nemo")
    expect(html).toContain("Dory")
  })

  it("renders countdown display when provided", () => {
    const html = renderToStaticMarkup(
      <TrenchSeaPresenterHud
        players={mockPlayers}
        countdown={{ secondsLeft: 30 }}
      />
    )
    expect(html).toContain("deep-sea-timer-slot")
  })

  it("renders answer counter when provided", () => {
    const html = renderToStaticMarkup(
      <TrenchSeaPresenterHud
        players={mockPlayers}
        answerCounter={{ answered: 1, total: 2 }}
      />
    )
    expect(html).toContain("deep-sea-answer-counter-slot")
  })

  it("renders status banner when provided", () => {
    const html = renderToStaticMarkup(
      <TrenchSeaPresenterHud
        players={mockPlayers}
        statusBanner={{ type: "info", message: "Rennen lädt..." }}
      />
    )
    expect(html).toContain("deep-sea-event-banner")
  })

  it("renders flow variant when specified", () => {
    const html = renderToStaticMarkup(
      <TrenchSeaPresenterHud players={mockPlayers} variant="flow" />
    )
    expect(html).toContain('data-hud-variant="flow"')
  })

  it("hides rank row when no players provided", () => {
    const html = renderToStaticMarkup(
      <TrenchSeaPresenterHud players={[]} />
    )
    expect(html).not.toContain("deep-sea-rank-row-slot")
  })

  it("renders fish cards with progress percentage", () => {
    const html = renderToStaticMarkup(
      <TrenchSeaPresenterHud players={mockPlayers} />
    )
    expect(html).toContain("75%")
    expect(html).toContain("50%")
  })
})
