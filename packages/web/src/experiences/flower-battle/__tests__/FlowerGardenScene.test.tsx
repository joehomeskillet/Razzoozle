import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

vi.mock("motion/react", () => ({
  useReducedMotion: () => true,
  useMotionValue: (initial: number) => {
    let current = initial
    return {
      get: () => current,
      set: (value: number) => {
        current = value
      },
    }
  },
  animate: vi.fn(() => ({
    stop: vi.fn(),
    then: (fn: () => void) => Promise.resolve().then(fn),
  })),
  motion: {
    g: ({
      children,
      id,
      transform,
      dangerouslySetInnerHTML,
      ...rest
    }: {
      children?: React.ReactNode
      id?: string
      transform?: string
      dangerouslySetInnerHTML?: { __html: string }
      [key: string]: unknown
    }) => (
      <g id={id} transform={transform} {...rest}>
        {dangerouslySetInnerHTML ? (
          <g dangerouslySetInnerHTML={dangerouslySetInnerHTML} />
        ) : null}
        {children}
      </g>
    ),
    circle: ({
      children,
      ...rest
    }: {
      children?: React.ReactNode
      [key: string]: unknown
    }) => <circle {...rest}>{children}</circle>,
  },
}))

import { FlowerGardenScene } from "../FlowerGardenScene"
import type { FlowerBattleTeamState } from "../flower-battle-scene.types"

const makeTeam = (name: string, sunPoints = 0): FlowerBattleTeamState => ({
  name,
  members: [],
  hp: 0,
  shield: 0,
  effects: [],
  growthStage: sunPoints,
  sunPoints,
})

const renderScene = (teamCount: number, seed = 42) => {
  const teams = Array.from({ length: teamCount }, (_, index) =>
    makeTeam(`Team ${index + 1}`, index),
  )
  return renderToStaticMarkup(
    <FlowerGardenScene seed={seed} recipeVersion="1" teams={teams} />,
  )
}

describe("FlowerGardenScene", () => {
  it("composes hud, background and actors layer regions", () => {
    const html = renderScene(2)

    expect(html).toContain('data-testid="flower-garden-scene"')
    expect(html).toContain('data-testid="garden-zone-hud"')
    expect(html).toContain('data-testid="garden-zone-background"')
    expect(html).toContain('data-testid="garden-zone-actors"')
    expect(html).toContain('aria-label="hud layer"')
    expect(html).toContain('aria-label="background layer"')
    expect(html).toContain('aria-label="actors layer"')
  })

  it("renders a deterministic background for the same seed", () => {
    const first = renderScene(2, 9001)
    const second = renderScene(2, 9001)

    expect(first).toBe(second)
  })

  it("changes background markup when the seed changes", () => {
    const first = renderScene(2, 1)
    const second = renderScene(2, 2)

    expect(first).not.toBe(second)
  })

  it.each([2, 3, 4])("renders %i team plant slots with one PlantTeamCard each (FB-HUD4)", (teamCount) => {
    const html = renderScene(teamCount)

    for (let index = 0; index < teamCount; index += 1) {
      expect(html).toContain(`data-testid="garden-team-slot-${index}"`)
      expect(html).toContain(`data-testid="garden-plant-stage-${index}"`)
      expect(html).toContain(`data-testid="garden-plant-team-card-wrap-${index}"`)
      // Exactly one PlantTeamCard per active team — the global bottom
      // team meter is gone (FB-HUD4 / Gartenmodus-Korrektur).
      expect(html).toContain(`data-team-name="Team ${index + 1}"`)
    }
  })

  it("Farbe folgt der Kennung: the plant of a team has the petals of its id, not of its slot", () => {
    // The server sorts the teams by id.
    const ids = ["blue", "green", "red", "yellow"]
    const html = renderToStaticMarkup(
      <FlowerGardenScene seed={42} recipeVersion="1" teams={ids.map((id) => makeTeam(id, 10))} />,
    )
    const slots = html.split(/(?=data-testid="garden-team-slot-)/).slice(1)
    expect(slots.map((slot) => [
      /data-team-id="(\w+)"/.exec(slot)![1],
      [...new Set(slot.match(/--flower-battle-petal-\w+/g))].join(),
      /data-team-key="(\w+)"/.exec(slot)![1],
    ])).toEqual(ids.map((id) => [id, `--flower-battle-petal-${id}`, id]))
  })

  it("renders no global FlowerBattlePresenterHud inside the scene tree", () => {
    const html = renderScene(3)
    expect(html).not.toContain('data-testid="flower-battle-team-meters"')
    expect(html).not.toContain('data-testid="flower-battle-team-hud-0"')
  })

  it("renders a grid fallback for 5+ teams — no silent cap-at-4 (WP-D-1, SDD §20.3)", () => {
    const html = renderScene(6)
    expect(html).toContain('data-team-count="6"')
    expect(html).toContain('data-testid="garden-team-slot-5"')
    expect(html).toContain('data-slot-count="6"')
  })

  it("renders zero team slots for an empty team list (no lower bound, live 958D report)", () => {
    const html = renderScene(0)
    expect(html).toContain('data-team-count="0"')
    expect(html).toContain('data-slot-count="0"')
    expect(html).not.toContain('data-testid="garden-team-slot-0"')
  })

  it("renders exactly one team slot for a single-team game (live 958D report)", () => {
    const html = renderScene(1)
    expect(html).toContain('data-team-count="1"')
    expect(html).toContain('data-testid="garden-team-slot-0"')
    expect(html).not.toContain('data-testid="garden-team-slot-1"')
  })

  it("caps the lone slot's width in a sparse (0–1 team) layout so one plant never dwarfs the scene (WP-958D)", () => {
    const html = renderScene(1)
    const slotMatch =
      /data-testid="garden-team-slot-0"[^>]*class="([^"]*)"/.exec(html)
    expect(slotMatch).not.toBeNull()
    expect(slotMatch![1]).toMatch(/max-w-\[\d+cqw\]/)
  })

  it("leaves normal multi-team (2–4) slots uncapped — the sparse cap must not shrink them (WP-958D)", () => {
    for (const teamCount of [2, 3, 4]) {
      const html = renderScene(teamCount)
      for (let index = 0; index < teamCount; index += 1) {
        const slotMatch = new RegExp(
          `data-testid="garden-team-slot-${index}"[^>]*class="([^"]*)"`,
        ).exec(html)
        expect(slotMatch).not.toBeNull()
        expect(slotMatch![1]).not.toMatch(/max-w-/)
      }
    }
  })

  it("renders a single opaque full-scene backdrop behind hud/background/actors so app icons never show through (WP-958D)", () => {
    const html = renderScene(1)
    const backdropMatch =
      /data-testid="garden-scene-backdrop"[^>]*class="([^"]*)"/.exec(html)
    expect(backdropMatch).not.toBeNull()
    expect(backdropMatch![1]).toMatch(/\binset-0\b/)
    expect(backdropMatch![1]).not.toMatch(/bg-\S+\/\d+/)
    expect(backdropMatch![1]).toMatch(/\bbg-\S+/)

    const backdropIndex = html.indexOf('data-testid="garden-scene-backdrop"')
    const hudZoneIndex = html.indexOf('aria-label="hud layer"')
    expect(backdropIndex).toBeGreaterThan(-1)
    expect(backdropIndex).toBeLessThan(hudZoneIndex)
  })

  it("positions each slot via absolute coordinates from getTeamSlotLayout (WP-D-1)", () => {
    const html = renderScene(3)
    const slotMatch =
      /data-testid="garden-team-slot-0"[^>]*data-slot-x="([^"]+)"[^>]*data-slot-y="([^"]+)"[^>]*data-slot-w="([^"]+)"[^>]*data-slot-h="([^"]+)"/.exec(
        html,
      )
    expect(slotMatch).not.toBeNull()
    const [, x, y, w, h] = slotMatch!
    expect(Number(x)).toBeGreaterThan(0)
    expect(Number(y)).toBeGreaterThanOrEqual(0)
    expect(Number(w)).toBeGreaterThan(0)
    expect(Number(h)).toBeGreaterThan(0)
    expect(slotMatch![0]).toContain("data-slot-x")
  })

  it("re-rendering with the same teamCount keeps slot positions identical (WP-D-1)", () => {
    const first = renderScene(3, 7)
    const second = renderScene(3, 7)
    const xFirst = /data-slot-x="([^"]+)"/.exec(first)?.[1]
    const xSecond = /data-slot-x="([^"]+)"/.exec(second)?.[1]
    expect(xFirst).toBe(xSecond)
  })
})