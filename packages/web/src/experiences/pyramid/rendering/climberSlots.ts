import { Container, Graphics, Text, Texture } from "pixi.js"
import type { TextStyleOptions } from "pixi.js"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"

import {
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"
import type { PyramidPalette } from "./pyramidPalette"
import type { PyramidFigureAssetAlias } from "../assets/climber-figure-aliases"

const TEAM_TINT_TOKENS = [
  "--team-red",
  "--team-blue",
  "--team-green",
  "--team-yellow",
] as const satisfies readonly CssTokenName[]

const BODY_RX = 18
const BODY_RY = 28
const HEAD_RX = 14
const HEAD_RY = 16
const LABEL_Y = -(BODY_RY + HEAD_RY + 12)
const MARKER_OFFSET_Y = -(BODY_RY + HEAD_RY + 22)
const MARKER_R = 11

type PoseConfig = {
  rotation: number
  scaleX: number
  scaleY: number
  offsetY: number
}
const POSE_CONFIG: Record<ClimberPose, PoseConfig> = {
  idle: { rotation: 0, scaleX: 1, scaleY: 1, offsetY: 0 },
  ready: { rotation: -0.08, scaleX: 1, scaleY: 1, offsetY: 1 },
  climb: { rotation: -0.2, scaleX: 1.02, scaleY: 1.02, offsetY: 2 },
  rest: { rotation: 0.14, scaleX: 0.96, scaleY: 0.96, offsetY: 2 },
  cheer: { rotation: 0, scaleX: 1.08, scaleY: 1.04, offsetY: -2 },
  final: { rotation: 0, scaleX: 1.06, scaleY: 1.02, offsetY: -1 },
}

export type ClimberPose = "idle" | "ready" | "climb" | "rest" | "cheer" | "final"

export interface ClimberSlot {
  readonly teamId: string
  readonly container: Container
  setPose(pose: ClimberPose): void
  setPosition(x: number, y: number): void
  setMarkerVisible(on: boolean): void
  destroy(): void
}

interface ClimberSlotInternal extends ClimberSlot {
  teamId: string
  pose: ClimberPose
  container: Container
  figure: Container
  body: Graphics
  head: Graphics
  marker: Graphics
  label: Text
  setTint(teamTint: number): void
  setLabel(name: string): void
}

export function createClimberSlots(
  parent: Container,
  palette: PyramidPalette,
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
  sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>,
): {
  reconcile(teamIds: ReadonlyArray<{ teamId: string; name: string }>): void
  get(teamId: string): ClimberSlot | undefined
  all(): ReadonlyArray<ClimberSlot>
  destroy(): void
} {
  // Suppress unused parameter — future W-3 will use sheets for ClimberView rendering
  void sheets

  const slotsByTeam = new Map<string, ClimberSlotInternal>()
  let orderedSlots: ClimberSlotInternal[] = []

  function resolveTeamTint(index: number): number {
    return resolveColor(TEAM_TINT_TOKENS[index % TEAM_TINT_TOKENS.length]!)
  }

  function applyPose(slot: ClimberSlotInternal): void {
    const cfg = POSE_CONFIG[slot.pose]
    slot.figure.rotation = cfg.rotation
    slot.figure.scale.set(cfg.scaleX, cfg.scaleY)
    slot.figure.position.set(0, cfg.offsetY)
  }

  function buildSlot(teamId: string, name: string): ClimberSlotInternal {
    const root = new Container()
    root.label = `climber-${teamId}`

    const figure = new Container()
    figure.label = "climber-figure"

    const body = new Graphics()
    body.label = "climber-body"

    const head = new Graphics()
    head.label = "climber-head"

    const label = new Text({
      text: "",
      style: {
        fontFamily: "inherit",
        fontSize: 18,
        fontWeight: "700",
        fill: palette.ink,
        stroke: { color: palette.ink, width: 2.5 },
        align: "center",
      } satisfies TextStyleOptions,
    })
    label.label = "climber-label"
    label.anchor.set(0.5, 1)
    label.position.set(0, LABEL_Y)

    const marker = new Graphics()
    marker.label = "climber-marker"
    marker.visible = false

    root.addChild(figure, label, marker)
    figure.addChild(body, head)

    const slot: ClimberSlotInternal = {
      teamId,
      pose: "idle",
      container: root,
      figure,
      body,
      head,
      marker,
      label,
      setTint(nextTint: number): void {
        body.clear()
        body.ellipse(0, 0, BODY_RX, BODY_RY)
        body.fill({ color: nextTint })
        body.stroke({ color: palette.ink, width: 2 })
        head.clear()
        head.ellipse(0, -(BODY_RY + HEAD_RY / 2), HEAD_RX, HEAD_RY)
        head.fill({ color: nextTint })
        head.stroke({ color: palette.ink, width: 2 })
        marker.clear()
        marker.circle(0, MARKER_OFFSET_Y, MARKER_R)
        marker.fill({ color: palette.ink, alpha: 0.2 })
        marker.stroke({ color: nextTint, width: 2.5 })
      },
      setLabel(nextName: string): void {
        slot.label.text = nextName
      },
      setPose(nextPose: ClimberPose): void {
        slot.pose = nextPose
        applyPose(slot)
      },
      setPosition(x: number, y: number): void {
        root.position.set(x, y)
      },
      setMarkerVisible(on: boolean): void {
        marker.visible = on
      },
      destroy(): void {
        if (root.parent) root.removeFromParent()
        root.destroy({ children: true })
      },
    }

    slot.setTint(resolveTeamTint(0))
    slot.setLabel(name)
    applyPose(slot)
    return slot
  }

  function reconcile(nextEntries: ReadonlyArray<{ teamId: string; name: string }>): void {
    const nextSlots: ClimberSlotInternal[] = []
    const nextTeamIds = new Set<string>()

    for (let i = 0; i < nextEntries.length; i += 1) {
      const { teamId, name } = nextEntries[i] ?? { teamId: "", name: "" }
      if (!teamId || nextTeamIds.has(teamId)) continue
      nextTeamIds.add(teamId)

      const tint = resolveTeamTint(i)
      const slot = slotsByTeam.get(teamId) ?? buildSlot(teamId, name)
      slot.setLabel(name)
      slot.setTint(tint)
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
