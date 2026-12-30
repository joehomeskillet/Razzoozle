import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

const copy = vi.hoisted(() => ({ teams: {} as Record<string, string> }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (
      _key: string,
      options?: { defaultValue?: string; [param: string]: unknown },
    ) => {
      // Team names come from the shipped locales, German unless a test says otherwise.
      const teamId = /^game:teams\.(.+)$/.exec(_key)?.[1]
      if (teamId) {
        return copy.teams[teamId] ?? _key
      }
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

import {
  PlantTeamCard,
  plantTeamCardPropsFromTeam,
  PLANT_TEAM_CARD_MAX_GROWTH,
  PLANT_TEAM_CARD_MAX_SUN,
} from "../PlantTeamCard"
import { TEAMS } from "@razzoozle/common/constants"
import type { FlowerBattleTeamState } from "../flower-battle-scene.types"
import deGame from "../../../locales/de/game.json"
import enGame from "../../../locales/en/game.json"
import esGame from "../../../locales/es/game.json"
import frGame from "../../../locales/fr/game.json"
import itGame from "../../../locales/it/game.json"
import zhGame from "../../../locales/zh/game.json"

copy.teams = deGame.teams

const makeTeam = (
  name: string,
  growthStage: number,
  sunPoints: number,
): FlowerBattleTeamState => ({
  name,
  members: [],
  hp: 0,
  shield: 0,
  effects: [],
  growthStage,
  sunPoints,
})

describe("PlantTeamCard", () => {
  it("uses the game's threshold on presenter cards and hides the row when disabled", () => {
    const team = { ...makeTeam("red", 3, 2), sunPointsTarget: 5 }
    const enabled = renderToStaticMarkup(<PlantTeamCard {...plantTeamCardPropsFromTeam(team, 0)} />)
    expect(enabled).toContain(">40 %<")

    team.sunPointsTarget = 0
    const disabled = renderToStaticMarkup(<PlantTeamCard {...plantTeamCardPropsFromTeam(team, 0)} />)
    expect(disabled).not.toContain("Sonnenpunkte")
    expect(disabled).toContain(">3/10<")
  })

  it("puts the growth bar immediately after the stage, before effects and sun points", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard teamName="Rot" teamKey="red" growthStage={3} sunPoints={2} />,
    )
    const bar = html.indexOf('role="progressbar"')
    expect(html).toContain('data-progress-percent="30"')
    expect(html).toContain(">3/10<")
    expect(bar).toBeGreaterThan(html.indexOf(">3/10<"))
    expect(bar).toBeLessThan(html.indexOf("plant-team-card-effects"))
    expect(bar).toBeLessThan(html.indexOf(">67 %<"))
  })

  it("renders team dot, name, progress x/y, sun points label + percent and a linear bar", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="Team Blau"
        teamKey="blue"
        growthStage={2}
        sunPoints={2}
      />,
    )

    expect(html).toContain('data-testid="plant-team-card"')
    expect(html).toContain('data-testid="plant-team-card-dot"')
    expect(html).toContain('data-team-name="Team Blau"')
    expect(html).toContain('data-team-key="blue"')
    // progress x/y
    expect(html).toContain(
      `2/${PLANT_TEAM_CARD_MAX_GROWTH}`,
    )
    // sun points label
    expect(html).toContain("Sonnenpunkte")
    // percent (2/3 → 67)
    expect(html).toContain("67 %")
    // linear progress bar
    expect(html).toContain('data-testid="plant-team-card-progress"')
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuenow="2"')
    expect(html).toContain(`aria-valuemax="${PLANT_TEAM_CARD_MAX_GROWTH}"`)
  })

  it.each([
    ["red", "Fuchs"],
    ["blue", "Adler"],
    ["green", "Wolf"],
    ["yellow", "Biber"],
  ])("shows the wire team id %s as %s", (id, label) => {
    const html = renderToStaticMarkup(
      <PlantTeamCard {...plantTeamCardPropsFromTeam(makeTeam(id, 4, 0), 0)} />,
    )
    expect(html).toContain(`title="${label}">${label}</span>`)
    expect(html).toContain(`aria-label="Team ${label} `)
    // Stable identifier for tests and diagnostics stays the raw id.
    expect(html).toContain(`data-team-name="${id}"`)
  })

  it("shows 0 % when sun points are zero and 100 % when maxed", () => {
    const zero = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        growthStage={0}
        sunPoints={0}
      />,
    )
    expect(zero).toContain("0 %")

    const full = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        growthStage={PLANT_TEAM_CARD_MAX_GROWTH}
        sunPoints={PLANT_TEAM_CARD_MAX_SUN}
      />,
    )
    expect(full).toContain("100 %")
  })

  it("clamps invalid values without crashing", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        // Negative + NaN-y values must not produce NaN or layout break.
        growthStage={-50}
        sunPoints={Number.NaN}
      />,
    )
    expect(html).toContain('data-testid="plant-team-card"')
    expect(html).toContain("0 %")
    // growth stage clamps to 0
    expect(html).toContain(`0/${PLANT_TEAM_CARD_MAX_GROWTH}`)
  })

  it("falls back to a known team color when given an unknown key", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="not-a-real-team"
        growthStage={1}
        sunPoints={1}
      />,
    )
    // Falls back to TEAMS[0] (red) — no throw, dot still rendered.
    expect(html).toContain('data-team-key="red"')
    expect(html).toContain('data-testid="plant-team-card-dot"')
  })

  it("renders no layout-breaking markup for very long team names (CSS truncate handles it)", () => {
    const long = "Lorem ipsum dolor sit amet ".repeat(10)
    const html = renderToStaticMarkup(
      <PlantTeamCard teamName={long} teamKey="green" growthStage={1} sunPoints={1} />,
    )
    expect(html).toContain('data-testid="plant-team-card"')
    // The title attribute exposes the full name for screen readers / tooltips.
    expect(html).toContain(`title="${long.trim()}"`)
  })
})

describe("PlantTeamCard effect icons (FLB effect icon row)", () => {
  it("always mounts a fixed-height effects row, even with zero active effects", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard teamName="A" teamKey="red" growthStage={1} sunPoints={1} />,
    )
    expect(html).toContain('data-testid="plant-team-card-effects"')
    // Non-interactive status region — never a button / toolbar.
    expect(html).toContain('role="status"')
    expect(html).not.toContain('role="button"')
    // No icon spans and no sr-only summary when nothing is active.
    expect(html).not.toContain("plant-team-card-effect-umbrella-shield")
    expect(html).not.toContain("plant-team-card-effect-acid-rain")
    expect(html).not.toContain("plant-team-card-effect-sunbeam")
  })

  it("renders one icon per active effect, each with its own accessible name", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        growthStage={1}
        sunPoints={1}
        effects={["umbrella_shield", "acid_rain", "sunbeam"]}
      />,
    )
    expect(html).toContain('data-testid="plant-team-card-effect-umbrella-shield"')
    expect(html).toContain('data-testid="plant-team-card-effect-acid-rain"')
    expect(html).toContain('data-testid="plant-team-card-effect-sunbeam"')
    // Each icon is a non-interactive graphic with its own name.
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="Schutz aktiv"')
    expect(html).toContain('aria-label="Nächstes Wachstum −1"')
    expect(html).toContain('aria-label="Sonnenstrahl aktiv"')
  })

  it("renders icons in the canonical order regardless of the wire order", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        growthStage={1}
        sunPoints={1}
        effects={["sunbeam", "umbrella_shield"]}
      />,
    )
    const shieldIndex = html.indexOf("plant-team-card-effect-umbrella-shield")
    const sunbeamIndex = html.indexOf("plant-team-card-effect-sunbeam")
    expect(shieldIndex).toBeGreaterThan(-1)
    expect(sunbeamIndex).toBeGreaterThan(-1)
    expect(shieldIndex).toBeLessThan(sunbeamIndex)
  })

  it("includes an sr-only sentence naming the active effects in words", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        growthStage={1}
        sunPoints={1}
        effects={["umbrella_shield", "sunbeam"]}
      />,
    )
    expect(html).toContain("sr-only")
    expect(html).toContain("Aktive Effekte: Schutz aktiv, Sonnenstrahl aktiv")
  })

  it("drops unknown effect values defensively without crashing", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        growthStage={1}
        sunPoints={1}
        // @ts-expect-error — defensive runtime test against an unknown wire value
        effects={["not_a_real_effect", "sunbeam"]}
      />,
    )
    expect(html).toContain('data-testid="plant-team-card-effect-sunbeam"')
    expect(html).not.toContain("not_a_real_effect")
  })

  it("deduplicates repeated effect values", () => {
    const html = renderToStaticMarkup(
      <PlantTeamCard
        teamName="A"
        teamKey="red"
        growthStage={1}
        sunPoints={1}
        effects={["sunbeam", "sunbeam"]}
      />,
    )
    const count = html.split('data-testid="plant-team-card-effect-sunbeam"').length - 1
    expect(count).toBe(1)
  })
})

describe("Farbe folgt der Kennung, nicht dem Namen", () => {
  afterEach(() => {
    copy.teams = deGame.teams
  })

  it.each([
    ["de", deGame], ["en", enGame], ["es", esGame], ["fr", frGame], ["it", itGame], ["zh", zhGame],
  ])("keeps the colour of every team in %s", (_lang, game) => {
    copy.teams = game.teams
    // The server sorts the teams by id, so no slot carries the colour of its position.
    for (const [index, id] of (["blue", "green", "red", "yellow"] as const).entries()) {
      const html = renderToStaticMarkup(
        <PlantTeamCard {...plantTeamCardPropsFromTeam(makeTeam(id, 4, 1), index)} />,
      )
      expect(html).toContain(`>${game.teams[id]}</span>`)
      expect(html.match(/bg-team-\w+/g)).toEqual([`bg-team-${id}`, `bg-team-${id}`])
    }
  })

  it("gives an unknown id the colour of its slot, as the scene does", () => {
    for (const [index, key] of TEAMS.entries()) {
      expect(plantTeamCardPropsFromTeam(makeTeam("Team Quokka", 0, 0), index).teamKey).toBe(key)
    }
  })
})

describe("plantTeamCardPropsFromTeam", () => {
  it("carries the team's active effects through to the card props", () => {
    const team = makeTeam("Rot", 1, 1)
    team.effects = ["umbrella_shield", "sunbeam"]
    const props = plantTeamCardPropsFromTeam(team, 0)
    expect(props.effects).toEqual(["umbrella_shield", "sunbeam"])
  })
})
