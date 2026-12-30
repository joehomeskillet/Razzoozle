// Unit tests for FlowerBattlePlayerStatus (WP-946-C2 / issue 979, compacted
// for WP-flb-hud-integrate / issue 1118).
//
// Pure TSX — no jsdom (vitest `node` env), renderToStaticMarkup only. Hard
// literals throughout (matches the sr-only summary / pill / effect copy
// exactly) rather than asserting on i18n key names, so a translation edit
// that changes the actual rendered copy is caught here too.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { FlowerBattlePlayerStatus as FlowerBattlePlayerStatusData } from "@razzoozle/common/types/game/socket"

import {
  FlowerBattlePlayerStatus,
  type FlowerBattleActiveEffect,
  type FlowerBattlePlayerStatusLegacyProps,
} from "./FlowerBattlePlayerStatus"

// Mock t() to return the defaultValue with {{placeholder}} interpolation —
// same behaviour real i18next would produce for these hard-literal assertions.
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

const baseLegacy: FlowerBattlePlayerStatusLegacyProps = {
  mode: "flowerBattle",
  team: "red",
  teamName: "Rot",
  growthStage: 4,
  maxGrowthStage: 10,
  sunPoints: 2,
  activeEffects: [] as FlowerBattleActiveEffect[],
}

const baseStatus = (
  overrides: Partial<FlowerBattlePlayerStatusData> = {},
): FlowerBattlePlayerStatusData => ({
  gameId: "g1",
  revision: "1",
  questionIndex: 0,
  teamId: "red",
  growthStage: 4,
  maxGrowthStage: 10,
  sunPoints: 2,
  activeEffects: [],
  victoryResolved: false,
  winnerTeamIds: [],
  isWinner: false,
  ...overrides,
})

describe("FlowerBattlePlayerStatus", () => {
  it("shows the game's threshold in the pill and the screen-reader summary", () => {
    const status = { ...baseStatus({ sunPoints: 4 }), sunPointsTarget: 5 }
    const html = renderToStaticMarkup(<FlowerBattlePlayerStatus status={status} />)
    expect(html).toContain("4/5")
    expect(html).toContain("Sonnen 4 von 5.")
  })

  it("leaves sun points out of both displays when power-ups are off", () => {
    const status = { ...baseStatus(), sunPointsTarget: 0 }
    const html = renderToStaticMarkup(<FlowerBattlePlayerStatus status={status} />)
    expect(html).not.toContain("flower-battle-player-status-sun-pill")
    expect(html).not.toContain("Sonnen")
    expect(html).toContain("Blütenfortschritt 4 von 10.")
  })

  describe("legacy props (deprecated compatibility)", () => {
    it("renders team dot + name, growth pill, and sun pill", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus {...baseLegacy} />,
      )
      expect(html).toContain('data-testid="flower-battle-player-status"')
      expect(html).toContain('data-testid="flower-battle-player-status-dot"')
      expect(html).toContain(">Rot<")
      expect(html).toContain(
        'data-testid="flower-battle-player-status-growth-pill"',
      )
      expect(html).toContain("Blüte 4/10")
      expect(html).toContain(
        'data-testid="flower-battle-player-status-sun-pill"',
      )
      expect(html).toContain("2/3")
    })

    it("carries the full state in a single sr-only sentence", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus {...baseLegacy} />,
      )
      expect(html).toContain(
        "Team Rot. Blütenfortschritt 4 von 10. Sonnen 2 von 3.",
      )
      expect(html).toContain("sr-only")
    })

    it("renders the umbrella_shield status chip with its label", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          {...baseLegacy}
          activeEffects={["umbrella_shield"]}
        />,
      )
      expect(html).toContain("☂ Schutz aktiv")
      expect(html).toContain(
        'data-testid="flower-battle-effect-umbrella-shield"',
      )
    })

    it("renders the acid_rain status chip with its label", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          {...baseLegacy}
          activeEffects={["acid_rain"]}
        />,
      )
      expect(html).toContain("☁ Nächstes Wachstum −1")
      expect(html).toContain('data-testid="flower-battle-effect-acid-rain"')
    })

    it("renders the locust_swarm status chip with its label", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          {...baseLegacy}
          activeEffects={["locust_swarm"]}
        />,
      )
      expect(html).toContain("⚠ Kein Wachstum diese Runde")
      expect(html).toContain('data-testid="flower-battle-effect-locust-swarm"')
    })

    it("renders the sunbeam status chip with its label", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          {...baseLegacy}
          activeEffects={["sunbeam"]}
        />,
      )
      expect(html).toContain("☀ Nächstes Wachstum +1")
      expect(html).toContain('data-testid="flower-battle-effect-sunbeam"')
    })

    it("renders no status chip when no effect is active", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus {...baseLegacy} />,
      )
      expect(html).not.toContain("flower-battle-effect-")
      expect(html).not.toContain("Schutz aktiv")
      expect(html).not.toContain("Wachstum −1")
      expect(html).not.toContain("Wachstum +1")
    })

    it("renders multiple simultaneously active effect chips", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          {...baseLegacy}
          activeEffects={["umbrella_shield", "sunbeam"]}
        />,
      )
      expect(html).toContain("☂ Schutz aktiv")
      expect(html).toContain("☀ Nächstes Wachstum +1")
      expect(html).not.toContain("Wachstum −1")
    })

    it("renders null for a foreign experience mode", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus {...baseLegacy} mode="pyramidClimb" />,
      )
      expect(html).toBe("")
    })

    it("renders null for classic (no experience mode)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus {...baseLegacy} mode="classic" />,
      )
      expect(html).toBe("")
    })

    it("clamps sun points display at the max threshold", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus {...baseLegacy} sunPoints={99} />,
      )
      expect(html).toContain("3/3")
      expect(html).toContain("Sonnen 3 von 3")
    })

    it("legacy compile/render compatibility — Answers-shaped call still mounts", () => {
      // Mirrors packages/web/.../Answers.tsx call site (flat props).
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          mode="flowerBattle"
          team="blue"
          teamName="Blau"
          growthStage={1}
          maxGrowthStage={10}
          sunPoints={0}
          activeEffects={[]}
        />,
      )
      expect(html).toContain('data-testid="flower-battle-player-status"')
      expect(html).toContain('role="status"')
      expect(html).toContain('aria-live="polite"')
      expect(html).toContain(">Blau<")
      expect(html).toContain("Blüte 1/10")
      // sunPoints 0 → sun pill hidden, but still announced for screen readers.
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-sun-pill"',
      )
      expect(html).toContain("Sonnen 0 von 3")
    })
  })

  describe("typed status prop (preferred)", () => {
    it("renders human team label (not raw teamId) plus growth/sun pills", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({ teamId: "green", growthStage: 5, sunPoints: 1 })}
        />,
      )
      // WP-946-C3: never surface raw wire id "green" as the human team name.
      expect(html).toContain(">Wolf<")
      expect(html).not.toContain(">green<")
      expect(html).toContain("Blüte 5/10")
      expect(html).toContain("1/3")
      expect(html).toContain('role="status"')
      expect(html).toContain('aria-live="polite"')
    })

    it("does not render the FlowerPlant illustration (compact HUD, WP-flb-hud-integrate)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus status={baseStatus({ growthStage: 7 })} />,
      )
      expect(html).not.toContain("flower-plant-stage-")
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-plant"',
      )
    })

    it("typed object effects — uses effect.kind for chip labels", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({
            activeEffects: [
              { kind: "umbrella_shield", remainingQuestions: 2 },
              { kind: "sunbeam", expiresAfterQuestionId: 4 },
            ],
          })}
        />,
      )
      expect(html).toContain("☂ Schutz aktiv")
      expect(html).toContain("☀ Nächstes Wachstum +1")
      expect(html).toContain('data-effect-kind="umbrella_shield"')
      expect(html).toContain('data-effect-kind="sunbeam"')
      expect(html).toContain(
        'data-testid="flower-battle-effect-umbrella-shield"',
      )
      expect(html).toContain('data-testid="flower-battle-effect-sunbeam"')
      // Must not invent/serialize extra effect fields into the DOM.
      expect(html).not.toContain("remainingQuestions")
      expect(html).not.toContain("expiresAfterQuestionId")
    })

    it("renders multiple typed object effects including acid_rain", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({
            activeEffects: [
              {
                kind: "acid_rain",
                sourceTeamId: "blue",
                expiresAfterQuestionId: 3,
              },
              { kind: "umbrella_shield", remainingQuestions: 1 },
              { kind: "sunbeam", expiresAfterQuestionId: 3 },
            ],
          })}
        />,
      )
      expect(html).toContain("☁ Nächstes Wachstum −1")
      expect(html).toContain("☂ Schutz aktiv")
      expect(html).toContain("☀ Nächstes Wachstum +1")
      expect(html).toContain('data-effect-kind="acid_rain"')
    })

    it("null team → no team row, neutral sr-only sentence, pills still show", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus status={baseStatus({ teamId: null })} />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-dot"',
      )
      expect(html).not.toContain("Team red")
      expect(html).not.toContain("Team null")
      expect(html).toContain("Blütenfortschritt 4 von 10. Sonnen 2 von 3.")
      expect(html).not.toContain("Team ")
      expect(html).toContain("Blüte 4/10")
      expect(html).toContain("2/3")
    })

    it("zero growth and zero sun → both pills hidden, sr-only sentence still full", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({
            growthStage: -4,
            sunPoints: -1,
            maxGrowthStage: 10,
          })}
        />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-growth-pill"',
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-sun-pill"',
      )
      expect(html).toContain("Blütenfortschritt 0 von 10. Sonnen 0 von 3.")
    })

    it("numeric clamp — growthStage and sunPoints pill values", () => {
      const high = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({
            growthStage: 99,
            sunPoints: 50,
            maxGrowthStage: 10,
          })}
        />,
      )
      expect(high).toContain("Blüte 10/10")
      expect(high).toContain("3/3")
    })

    it("clamps growthStage against maxGrowthStage (not only global stage max)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({
            growthStage: 99,
            maxGrowthStage: 5,
            sunPoints: 0,
          })}
        />,
      )
      expect(html).toContain("Blüte 5/5")
      expect(html).not.toContain("Blüte 10/5")
      expect(html).not.toContain("Blüte 99/5")
    })

    it("unknown teamId stays neutral — never prints the raw id as a team name", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({ teamId: "team-uuid-abc" as unknown as string })}
        />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-dot"',
      )
      expect(html).not.toContain("team-uuid-abc")
      expect(html).toContain("Blüte 4/10")
    })

    // Issue 982 / wp-b813aed8d3fc: teamColor()/teamDot() are only defined
    // for known colour keys. An unknown team id must stay semantically
    // neutral (ink text, no dot), never the raw gray teamColor fallback.
    it("unknown team is semantically neutral — no gray fallback classes, no dot", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus({ teamId: "team-uuid-abc" as unknown as string })}
        />,
      )
      expect(html).toContain("text-ink")
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-dot"',
      )
      expect(html).not.toContain("bg-gray-100")
      expect(html).not.toContain("text-gray-800")
      expect(html).not.toContain("bg-gray-400")
    })

    it("known team renders the team dot and truncatable name with a title", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus status={baseStatus({ teamId: "red" })} />,
      )
      expect(html).toContain('data-testid="flower-battle-player-status-dot"')
      expect(html).toContain('title="Fuchs"')
      expect(html).toContain("truncate")
    })

    it("long team name still renders via the legacy explicit-name path with truncation styling", () => {
      const longName = "Die Unaufhaltsamen Sonnenblumen-Ritter vom Ostgarten"
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          mode="flowerBattle"
          team="yellow"
          teamName={longName}
          growthStage={2}
          maxGrowthStage={10}
          sunPoints={1}
          activeEffects={[]}
        />,
      )
      expect(html).toContain(`title="${longName}"`)
      expect(html).toContain("truncate")
    })
  })

  // WP-SEASON-1C: season/weather pill on the typed/status arm only, gated by
  // owner-decision D3 visibility (mode !== "off" AND (chaotic OR weather)).
  describe("season/weather pill (WP-SEASON-1C, owner-decision D3)", () => {
    it("chaotic + no activeWeather → pill renders with season name only", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus()}
          season={{ mode: "chaotic", current: "summer" }}
        />,
      )
      expect(html).toContain(
        'data-testid="flower-battle-player-status-season-pill"',
      )
      expect(html).toContain('data-season-mode="chaotic"')
      expect(html).toContain('data-season-kind="summer"')
      // React omits attributes with undefined values, so data-weather-kind
      // is absent (not rendered as empty string) when activeWeather is unset.
      expect(html).not.toContain('data-weather-kind="snow"')
      expect(html).not.toContain('data-weather-kind="thunderstorm"')
      // Season name only — no middle-dot separator visible text.
      expect(html).toContain("Sommer")
      // Sr-only aria sentence for no-weather variant.
      expect(html).toContain("Season Sommer, kein aktives Wetter.")
    })

    it("balanced + no activeWeather → pill absent (D3 visual-only path hides)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus()}
          season={{ mode: "balanced", current: "autumn" }}
        />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-season-pill"',
      )
      expect(html).not.toContain("Herbst")
    })

    it("balanced + activeWeather set → pill renders with both season and weather", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus()}
          season={{
            mode: "balanced",
            current: "winter",
            activeWeather: { kind: "snow", roundsRemaining: 2 },
          }}
        />,
      )
      expect(html).toContain(
        'data-testid="flower-battle-player-status-season-pill"',
      )
      expect(html).toContain('data-season-mode="balanced"')
      expect(html).toContain('data-season-kind="winter"')
      expect(html).toContain('data-weather-kind="snow"')
      expect(html).toContain("Winter")
      expect(html).toContain("Schnee")
      expect(html).toContain(
        "Season Winter, aktuelles Wetter: Schnee.",
      )
    })

    it("mode off → pill absent regardless of weather payload", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus
          status={baseStatus()}
          season={{
            mode: "off",
            current: "finale",
            activeWeather: { kind: "thunderstorm", roundsRemaining: 1 },
          }}
        />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-season-pill"',
      )
      expect(html).not.toContain("Frühlingserwachen")
      expect(html).not.toContain("Gewitter")
    })

    it("season prop omitted → pill absent (no baseline regressions)", () => {
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus status={baseStatus()} />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-season-pill"',
      )
      // Existing pills still render — no regressions on the typed baseline.
      expect(html).toContain('data-testid="flower-battle-player-status"')
      // baseStatus() defaults to teamId "red" → human team label "Fuchs".
      expect(html).toContain(">Fuchs<")
      expect(html).toContain("Blüte 4/10")
    })

    it("legacy arm (deprecated flat props) → pill never renders even if seasonal payload were spread", () => {
      // Belt-and-braces: the season prop is only on the typed interface, so
      // passing it to a legacy-shape call cannot even compile. Verify the
      // legacy arm itself never produces the pill.
      const html = renderToStaticMarkup(
        <FlowerBattlePlayerStatus {...baseLegacy} />,
      )
      expect(html).not.toContain(
        'data-testid="flower-battle-player-status-season-pill"',
      )
    })
  })
})
