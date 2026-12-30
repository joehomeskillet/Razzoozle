import { Container } from "pixi.js"
import type { Texture } from "pixi.js"
import { TEAMS } from "@razzoozle/common/constants"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"

import {
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"
import type { PyramidFigureAssetAlias } from "../assets/climber-figure-aliases"
import { ClimberView, type ClimberFigureMode } from "./ClimberView"
import type { PyramidPalette } from "./pyramidPalette"

const TEAM_TINT_TOKENS = [
  "--team-red",
  "--team-blue",
  "--team-green",
  "--team-yellow",
] as const satisfies readonly CssTokenName[]

/** Text on the team colour, set by `applyTheme` for whatever colour the teams have. */
const TEAM_TEXT_TOKENS = [
  "--team-red-contrast",
  "--team-blue-contrast",
  "--team-green-contrast",
  "--team-yellow-contrast",
] as const satisfies readonly CssTokenName[]

/**
 * Non-color a11y marker per team index (Design §3 — shape beyond tint),
 * same triangle/diamond/circle/square idiom as AnswerButton's `ShapeIcon`
 * (`colorIndex % 4`), paired 1:1 with `TEAM_TINT_TOKENS`.
 */
const TEAM_SYMBOL_GLYPHS = ["▲", "◆", "●", "■"] as const

export type ClimberPose =
  "idle" | "ready" | "climb" | "rest" | "cheer" | "final"

export interface ClimberSlot {
  readonly teamId: string
  readonly container: Container
  readonly view: ClimberView
  setPose(pose: ClimberPose): void
  setPosition(x: number, y: number): void
  setMarkerVisible(on: boolean): void
  setLastRatio(ratio: number | undefined): void
  destroy(): void
}

interface ClimberSlotInternal extends ClimberSlot {
  teamId: string
  container: Container
  view: ClimberView
}

export function createClimberSlots(
  parent: Container,
  palette: PyramidPalette,
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
  sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>,
  figureMode: ClimberFigureMode = "masked",
  reducedMotion = false,
  nameSize?: number,
): {
  reconcile(teamIds: ReadonlyArray<{ teamId: string; name: string }>): void
  get(teamId: string): ClimberSlot | undefined
  all(): ReadonlyArray<ClimberSlot>
  /** Font size of the names in the units of the scene. */
  setNameSize(size: number): void
  destroy(): void
} {
  let currentNameSize = nameSize
  const slotsByTeam = new Map<string, ClimberSlotInternal>()
  let orderedSlots: ClimberSlotInternal[] = []

  function resolveTeamTint(index: number): number {
    return resolveColor(TEAM_TINT_TOKENS[index % TEAM_TINT_TOKENS.length]!)
  }

  function resolveTeamSymbol(index: number): string {
    return TEAM_SYMBOL_GLYPHS[index % TEAM_SYMBOL_GLYPHS.length]!
  }

  function buildSlot(
    teamId: string,
    name: string,
    tint: number,
    symbol: string,
    teamIndex: number,
  ): ClimberSlotInternal {
    const view = new ClimberView({
      teamTint: tint,
      teamName: name,
      teamSymbol: symbol,
      ink: palette.ink,
      palette,
      sheets,
      teamIndex,
      figureMode,
      reducedMotion,
      nameSize: currentNameSize,
    })
    view.root.label = `climber-${teamId}`

    return {
      teamId,
      container: view.root,
      view,
      setPose(nextPose: ClimberPose): void {
        view.setPose(nextPose)
      },
      setPosition(x: number, y: number): void {
        view.root.position.set(x, y)
      },
      setMarkerVisible(on: boolean): void {
        view.setMarkerVisible(on)
      },
      setLastRatio(ratio: number | undefined): void {
        view.setLastRatio(ratio)
      },
      destroy(): void {
        if (view.root.parent) view.root.removeFromParent()
        view.destroy()
      },
    }
  }

  function reconcile(
    nextEntries: ReadonlyArray<{ teamId: string; name: string }>,
  ): void {
    const nextSlots: ClimberSlotInternal[] = []
    const nextTeamIds = new Set<string>()

    for (let i = 0; i < nextEntries.length; i += 1) {
      const { teamId, name } = nextEntries[i] ?? { teamId: "", name: "" }
      if (!teamId || nextTeamIds.has(teamId)) continue
      nextTeamIds.add(teamId)

      const canonical = TEAMS.findIndex((id) => id === teamId)
      const teamIndex = canonical < 0 ? i : canonical
      const tint = resolveTeamTint(teamIndex)
      const symbol = resolveTeamSymbol(teamIndex)
      const slot =
        slotsByTeam.get(teamId) ?? buildSlot(teamId, name, tint, symbol, teamIndex)
      slot.view.setLabel(name)
      slot.view.setTeamTint(tint, resolveColor(TEAM_TEXT_TOKENS[teamIndex % TEAM_TEXT_TOKENS.length]!))
      slot.view.setTeamSymbol(symbol)
      slot.container.label = `climber-${teamId}`
      slotsByTeam.set(teamId, slot)
      if (slot.container.parent !== parent) {
        parent.addChild(slot.container)
      } else {
        parent.removeChild(slot.container)
        parent.addChild(slot.container)
      }
      nextSlots.push(slot)
    }

    for (const slot of orderedSlots) {
      if (!nextTeamIds.has(slot.teamId)) {
        slot.destroy()
        slotsByTeam.delete(slot.teamId)
      }
    }

    orderedSlots = nextSlots
  }

  return {
    reconcile,
    get(teamId: string): ClimberSlot | undefined {
      return slotsByTeam.get(teamId)
    },
    all(): ReadonlyArray<ClimberSlot> {
      return orderedSlots.slice()
    },
    setNameSize(size: number): void {
      currentNameSize = size
      for (const slot of orderedSlots) slot.view.setNameSize(size)
    },
    destroy(): void {
      for (const slot of orderedSlots) {
        slot.destroy()
        slotsByTeam.delete(slot.teamId)
      }
      orderedSlots = []
      slotsByTeam.clear()
    },
  }
}
