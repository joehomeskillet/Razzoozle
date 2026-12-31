import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (
      key: string,
      options?: {
        defaultValue?: string
        teamName?: string
        powerUp?: string
        season?: string
        weather?: string
      },
    ) => {
      if (options?.defaultValue) {
        return options.defaultValue
          .replace("{{teamName}}", options.teamName ?? "")
          .replace("{{powerUp}}", options.powerUp ?? "")
          .replace("{{season}}", options.season ?? "")
          .replace("{{weather}}", options.weather ?? "")
      }
      return key
    },
  }),
}))

import { FlowerBattlePresenterHud } from "../FlowerBattlePresenterHud"
import type { FlowerBattleTeamState } from "../flower-battle-scene.types"

const makeTeam = (
  name: string,
  sunPoints: number,
  effects: FlowerBattleTeamState["effects"] = [],
): FlowerBattleTeamState => ({
  name,
  members: [],
  hp: 0,
  shield: 0,
  effects,
  growthStage: sunPoints,
  sunPoints,
})

const baseTeams: FlowerBattleTeamState[] = [
  makeTeam("Rot", 2, ["sunbeam"]),
  makeTeam("Blau", 1, ["umbrella_shield"]),
]

describe("FlowerBattlePresenterHud", () => {
  it("renders no row without a clock, a counter or weather (overlay default)", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
      />,
    )

    expect(html).toContain('data-testid="flower-battle-presenter-hud"')
    expect(html).toContain('data-hud-variant="overlay"')
    expect(html).not.toContain('data-testid="flower-battle-top-row"')
    // Overlay composes primitives directly — no ExperienceHud shell.
    expect(html).not.toContain('data-testid="experience-hud"')
    // Team cards live under each plant. No team-meters / team-hud testids.
    expect(html).not.toContain('data-testid="flower-battle-team-meters"')
    expect(html).not.toContain('data-testid="flower-battle-team-hud-0"')
    expect(html).not.toContain('data-testid="flower-battle-team-hud-1"')
    expect(html).not.toContain('data-testid="flower-battle-timer-slot"')
    expect(html).not.toContain('data-testid="flower-battle-answer-counter-slot"')
    // WP-2 replaces nested phase chip with in-card dot/name header.
    expect(html).not.toContain('data-testid="hud-phase-indicator"')
  })

  it("flow variant keeps ExperienceHud shell and natural height (WP-994)", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        variant="flow"
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
      />,
    )

    expect(html).toContain('data-hud-variant="flow"')
    expect(html).toContain('data-testid="experience-hud"')
    // Flow variant must not reintroduce a global team-meters grid.
    expect(html).not.toContain('data-testid="flower-battle-team-meters"')
    expect(html).not.toContain('data-testid="flower-battle-team-hud-0"')

    const rootMatch =
      /data-testid="flower-battle-presenter-hud"[^>]*class="([^"]*)"/.exec(html)
    expect(rootMatch).not.toBeNull()
    const rootClass = rootMatch![1]
    expect(rootClass).toContain("flex")
    expect(rootClass).toContain("flex-col")
    expect(rootClass).toContain("w-full")
    // Natural content height — do not claim 100% of the display stage.
    expect(rootClass.split(/\s+/)).not.toContain("h-full")
  })

  it("overlay variant fills the stage and places timer + answer counter absolutely", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
        countdown={{ seconds: 30 }}
        answerCounter={{ answered: 3, total: 10 }}
      />,
    )

    const rootMatch =
      /data-testid="flower-battle-presenter-hud"[^>]*class="([^"]*)"/.exec(html)
    expect(rootMatch).not.toBeNull()
    expect(rootMatch![1]).toContain("relative")
    expect(rootMatch![1]).toContain("h-full")
    // FB-HUD4: the HUD root is transparent (no shared panel background).
    expect(rootMatch![1]).toContain("bg-transparent")
    expect(html).toContain('data-testid="hud-answer-counter"')
    expect(html).toContain("3/10")
  })

  it("puts the question and time bar above the answer counter, clear of the team cards", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
        phaseIndicator={{ current: 5, total: 12 }}
        countdown={{ seconds: 30 }}
        answerCounter={{ answered: 1, total: 4 }}
      />,
    )

    const row = /data-testid="flower-battle-top-row"[^>]*class="([^"]*)"/.exec(html)![1]
    expect(row).toContain("top-[var(--experience-safe-top")
    expect(row).not.toContain("bottom-")
    expect(html).toContain('data-testid="hud-phase-indicator"')
    const order = ["flower-battle-timer-slot", "hud-phase-indicator", "time-bar-track", "flower-battle-answer-counter-slot"]
      .map((id) => html.indexOf(`data-testid="${id}"`))
    expect(order).toEqual([...order].sort((a, b) => a - b))

    expect(html).toContain('data-testid="flower-battle-timer-slot"')
    expect(html).toContain('data-testid="hud-countdown-display"')
    expect(html).toContain("30")
    expect(html).toContain("30 s")
    expect(html).toContain('data-testid="flower-battle-answer-counter-slot"')
    expect(html).toContain('data-testid="hud-answer-counter"')
    expect(html).toContain("1/4")
  })

  it("does not render sun-point meters (FB-HUD4 moved them into PlantTeamCard)", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
      />,
    )

    // RoundProgress primitive is no longer mounted by the presenter HUD.
    expect(html).not.toContain('data-testid="hud-round-progress"')
    // The aria-valuenow values that lived on the old meters are gone.
    expect(html).not.toContain('aria-valuenow="67"')
    expect(html).not.toContain('aria-valuenow="33"')
  })

  it("does not render powerup status icons in the global HUD (FB-HUD4 moved them to PlantTeamCard)", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
      />,
    )

    // Powerup status effects live under the per-plant card now, not the
    // global HUD. The presenter HUD no longer mounts FlowerPowerupStatusIcons.
    expect(html).not.toContain('data-testid="flower-powerup-status-icons"')
    expect(html).not.toContain('data-testid="flower-powerup-status-sunbeam"')
    expect(html).not.toContain(
      'data-testid="flower-powerup-status-umbrella-shield"',
    )
    // And the a11y text they used to render is gone too.
    expect(html).not.toContain("Schutz aktiv")
    expect(html).not.toContain("Nächstes Wachstum +1")
  })

  it("announces an active power-up choice via StatusBanner", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
        powerUpChoiceMessage="Team Rot wählt Sonnenstrahl"
      />,
    )

    expect(html).toContain('data-testid="hud-status-banner"')
    expect(html).toContain("Team Rot wählt Sonnenstrahl")
  })

  it("does not render question-text testid (content-free presenter HUD)", () => {
    const html = renderToStaticMarkup(
      <FlowerBattlePresenterHud
        teams={baseTeams}
        sunPoints={{ red: 2, blue: 1 }}
        powerUp={{ type: "sunbeam", teamName: "Rot" }}
        powerUpChoiceMessage="Team Rot wählt Sonnenstrahl"
      />,
    )

    expect(html).not.toContain('data-testid="question-text"')
  })

  // The picture does not follow the season yet, so the season alone is not named.
  describe("season/weather row, only while weather has an effect", () => {
    it("overlay: chaotic + no activeWeather → row absent, the picture shows no season", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
          season={{ mode: "chaotic", current: "summer" }}
        />,
      )
      expect(html).not.toContain('data-testid="flower-battle-season-row"')
      expect(html).not.toContain('data-testid="flower-battle-top-row"')
      expect(html).not.toContain("Sommer")
    })

    it("overlay: balanced + no activeWeather → row absent (D3 visual-only path hides)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
          season={{ mode: "balanced", current: "autumn" }}
        />,
      )
      expect(html).not.toContain('data-testid="flower-battle-season-row"')
      expect(html).not.toContain("Herbst")
    })

    it("overlay: balanced + activeWeather set → row renders with both season and weather", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
          season={{
            mode: "balanced",
            current: "summer",
            activeWeather: { kind: "thunderstorm", roundsRemaining: 2 },
          }}
        />,
      )
      expect(html).toContain('data-testid="flower-battle-season-row"')
      expect(html).toContain('data-season-mode="balanced"')
      expect(html).toContain('data-season-kind="summer"')
      expect(html).toContain('data-weather-kind="thunderstorm"')
      expect(html).toContain("Sommer")
      expect(html).toContain("Gewitter")
      expect(html).toContain("·</span>")
      expect(html).toContain(
        "Season Sommer, aktuelles Wetter: Gewitter.",
      )
    })

    it.each(["sunbeam", "acid_rain", "umbrella_shield", "fertilizer", "snow"] as const)(
      "hides %s because it does not affect growth",
      (kind) => {
        const html = renderToStaticMarkup(
          <FlowerBattlePresenterHud
            season={{ mode: "balanced", current: "winter", activeWeather: { kind, roundsRemaining: 1 } }}
          />,
        )
        expect(html).not.toContain('data-testid="flower-battle-season-row"')
      },
    )

    it("overlay: mode off → row absent regardless of weather payload", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
          season={{
            mode: "off",
            current: "finale",
            activeWeather: { kind: "thunderstorm", roundsRemaining: 1 },
          }}
        />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-season-row"',
      )
      expect(html).not.toContain("Frühlingserwachen")
      expect(html).not.toContain("Gewitter")
    })

    it("overlay: season prop omitted → row absent (no baseline regressions)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
        />,
      )
      expect(html).not.toContain('data-testid="flower-battle-season-row"')
      // Existing root + variant identifier still present.
      expect(html).toContain('data-testid="flower-battle-presenter-hud"')
      expect(html).toContain('data-hud-variant="overlay"')
    })

    it("flow: chaotic + activeWeather → row renders inside flex-col (before ExperienceHud)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          variant="flow"
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
          season={{
            mode: "chaotic",
            current: "spring",
            activeWeather: { kind: "rain", roundsRemaining: 1 },
          }}
        />,
      )
      expect(html).toContain('data-hud-variant="flow"')
      expect(html).toContain('data-testid="flower-battle-season-row"')
      expect(html).toContain('data-season-mode="chaotic"')
      expect(html).toContain('data-season-kind="spring"')
      expect(html).toContain("Frühling")
      // Season row must come BEFORE ExperienceHud in the flow layout.
      const rowIdx = html.indexOf('data-testid="flower-battle-season-row"')
      const expIdx = html.indexOf('data-testid="experience-hud"')
      expect(rowIdx).toBeGreaterThan(-1)
      expect(expIdx).toBeGreaterThan(-1)
      expect(rowIdx).toBeLessThan(expIdx)
    })

    it("flow: mode off → row absent (D3 hides, even with activeWeather)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          variant="flow"
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
          season={{
            mode: "off",
            current: "finale",
            activeWeather: { kind: "rain", roundsRemaining: 1 },
          }}
        />,
      )
      expect(html).toContain('data-hud-variant="flow"')
      expect(html).not.toContain('data-testid="flower-battle-season-row"')
    })

    it("flow: balanced + activeWeather → row renders with both labels and middle-dot", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePresenterHud
          variant="flow"
          teams={baseTeams}
          sunPoints={{ red: 2, blue: 1 }}
          season={{
            mode: "balanced",
            current: "autumn",
            activeWeather: { kind: "rain", roundsRemaining: 1 },
          }}
        />,
      )
      expect(html).toContain('data-testid="flower-battle-season-row"')
      expect(html).toContain('data-season-kind="autumn"')
      expect(html).toContain('data-weather-kind="rain"')
      expect(html).toContain("Herbst")
      expect(html).toContain("Regen")
      expect(html).toContain("·</span>")
    })
  })
})
