import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"
import { DeepSeaPlayerStatus } from "../DeepSeaPlayerStatus"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      if (key.includes("srSummary")) {
        return `${options?.name}: ${options?.progressPercent}\u00a0% Fortschritt, Rang ${options?.rank}, ${options?.score} Punkte.`
      }
      if (key.includes("unknownPlayer")) {
        return "Unbekannter Fisch"
      }
      if (key.includes("rank.")) {
        return `${options?.rank}. Platz`
      }
      return options?.defaultValue ?? key
    },
  }),
}))

function playerState(overrides: Partial<DeepSeaPlayerState> = {}): DeepSeaPlayerState {
  return {
    playerId: "player-1",
    name: "Finn der Fisch",
    avatar: "fish-01",
    teamId: undefined,
    rank: 3,
    score: 150,
    streak: 2,
    answered: true,
    progress: 0.65,
    ...overrides,
  }
}

describe("DeepSeaPlayerStatus (Player Client)", () => {
  it("renders nothing when playerState is undefined", () => {
    const html = renderToStaticMarkup(createElement(DeepSeaPlayerStatus))
    expect(html).toBe("")
  })

  it("renders player name and stats", () => {
    const html = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState() }),
    )
    expect(html).toContain("Finn der Fisch")
    expect(html).toContain("deep-sea-player-status")
  })

  it("names the child instead of an unknown fish in the spoken summary", () => {
    const { name: _name, ...playerStatus } = playerState()
    const html = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerStatus: { ...playerStatus, gameId: "game-1" } as never, playerName: "Mia" }),
    )
    expect(html).toContain("Mia: 65")
    expect(html).not.toContain("Unbekannter Fisch")
    // The name bar already shows it, so only the summary carries it.
    expect(html).not.toContain("deep-sea-player-status-name")
  })

  it("displays rank pill with rank value", () => {
    const html = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState() }),
    )
    expect(html).toContain("deep-sea-player-status-rank-pill")
  })

  it("displays score pill with score value", () => {
    const html = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState() }),
    )
    expect(html).toContain("deep-sea-player-status-score-pill")
  })

  it("includes progress bar", () => {
    const html = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState() }),
    )
    expect(html).toContain("deep-sea-player-status-progress-bar")
    expect(html).toContain('aria-valuenow="65"') // 0.65 * 100 = 65
  })

  it("displays streak pill only when streak > 0", () => {
    const htmlNoStreak = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState({ streak: 0 }) }),
    )
    expect(htmlNoStreak).not.toContain("deep-sea-player-status-streak-pill")

    const htmlWithStreak = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState({ streak: 5 }) }),
    )
    expect(htmlWithStreak).toContain("deep-sea-player-status-streak-pill")
  })

  it("clamps progress into [0, 1]", () => {
    const html = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState({ progress: 1.5 }) }),
    )
    // Progress > 1 should be clamped to 1, so aria-valuenow should be 100
    expect(html).toContain('aria-valuenow="100"')
  })

  it("has proper accessibility attributes", () => {
    const html = renderToStaticMarkup(
      createElement(DeepSeaPlayerStatus, { playerState: playerState() }),
    )
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuemin="0"')
    expect(html).toContain('aria-valuemax="100"')
  })
})
