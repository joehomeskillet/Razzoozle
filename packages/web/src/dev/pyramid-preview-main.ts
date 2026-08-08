/**
 * Dev-only Pyramid preview for visual acceptance of the canvas mount
 * (Pyramid Wave, Task F1). Open via Vite: /pyramid-preview.html?teams=2&steps=9&progressPattern=1
 *
 * Production path: attachPyramidPixiApplication resolves the theme palette
 * and wires createPyramidScene — no asset loading this wave (pattern:
 * dev/deep-sea-preview-main.ts).
 */

import { attachPyramidPixiApplication } from "../experiences/pyramid/attachPyramidPixiApplication"
import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"

function readTeamCount(): number {
  try {
    const n = Number(new URLSearchParams(location.search).get("teams") ?? "2")
    if (!Number.isFinite(n)) return 2
    return Math.min(4, Math.max(1, Math.floor(n)))
  } catch {
    return 2
  }
}

function readStepCount(): number {
  try {
    const n = Number(new URLSearchParams(location.search).get("steps") ?? "9")
    if (!Number.isFinite(n)) return 9
    return Math.min(15, Math.max(1, Math.floor(n)))
  } catch {
    return 9
  }
}

/** `&progressPattern=1` spreads deterministic progress across the full [0,1] range. */
function readProgressPattern(): boolean {
  try {
    return new URLSearchParams(location.search).get("progressPattern") === "1"
  } catch {
    return false
  }
}

/**
 * `&phase=game_complete` drives the scene's phase, so moments that only fire on
 * a phase flank (the winner crowning) can be seen in the preview at all. The
 * wire enum is snake_case-serialized; pass the value exactly as it comes off
 * the wire.
 */
function readPhase(): string {
  try {
    return new URLSearchParams(location.search).get("phase") ?? "preview"
  } catch {
    return "preview"
  }
}

/**
 * `&figure=vector|sprite|mask|masked` selects the climber figure render mode.
 * Defaults to 'sprite' (mayafig-3 whole-body team-colored sprite). Unknown
 * values fall back to 'sprite' rather than throwing — preview is a permissive
 * visual acceptance harness.
 * - 'sprite': mayafig-3 (whole-body team-colored sprites, pose+team)
 * - 'mask': mayamask-1 (pose-independent team masks, team only)
 * - 'masked': mayamask-2 (masked whole-body sprites, pose+team)
 * - 'vector': pyrpol-6 (vector shapes, fallback)
 */
function readFigureMode(): "vector" | "sprite" | "mask" | "masked" {
  try {
    const raw = new URLSearchParams(location.search).get("figure")
    if (raw === "vector" || raw === "sprite" || raw === "mask" || raw === "masked") return raw
    return "sprite"
  } catch {
    return "sprite"
  }
}

/** Deterministic 0..1 pseudo-random value from an integer seed (no Math.random — repeatable screenshots). */
function seededFraction(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

/** Team names: Rot, Blau, Grün, Gelb */
const TEAM_NAMES = ["Rot", "Blau", "Grün", "Gelb"]

/**
 * Deterministic demo roster: teams [Rot/Blau/Grün/Gelb], step/score seeded
 * across provided counts, mixed team states (proves rendering paths for
 * different step positions + score variations).
 */
function demoTeams(teamCount: number, stepCount: number): PyramidTeamState[] {
  return Array.from({ length: teamCount }, (_, i) => {
    const n = i + 1
    const step = Math.min(stepCount - 1, Math.floor(seededFraction(n * 5 + 2) * stepCount))
    const delta = n % 3 === 0 ? 1 : n % 2 === 0 ? -1 : 0
    const score = Math.round(seededFraction(n * 7 + 3) * 10000)
    const answeredCount = Math.floor(seededFraction(n * 11 + 5) * (step + 1))
    const memberCount = 2 + (n % 3)
    const lastRatio = n % 5 === 0 ? seededFraction(n * 13 + 7) : undefined
    return {
      teamId: `preview-team-${n}`,
      name: TEAM_NAMES[i % TEAM_NAMES.length],
      rank: n,
      score,
      step,
      delta,
      answeredCount,
      memberCount,
      lastRatio,
    } satisfies PyramidTeamState
  })
}

async function main(): Promise<void> {
  const canvas = document.getElementById("pyramid") as HTMLCanvasElement | null
  const status = document.getElementById("status")
  if (!canvas) {
    throw new Error("pyramid canvas missing")
  }

  const teamCount = readTeamCount()
  const stepCount = readStepCount()
  const progressPattern = readProgressPattern()
  const figureMode = readFigureMode()
  status && (status.textContent = `init Pixi… teams=${teamCount} steps=${stepCount} figure=${figureMode}`)

  const { scene, dispose, prefersReducedMotion } =
    await attachPyramidPixiApplication(canvas, { figureMode })

  // Debug handles for automated verification (read-only, dev-only) —
  // mirrors deep-sea-preview-main.ts's __deepSeaScene/__deepSeaDispose pair.
  ;(window as Window & { __pyramidScene?: unknown }).__pyramidScene = scene
  ;(window as Window & { __pyramidDispose?: () => void }).__pyramidDispose =
    dispose

  const teams = demoTeams(teamCount, stepCount)
  const base = {
    teamSteps: teams,
    stepCount,
    background: { seed: "preview", recipeVersion: 1 },
  }
  const wantedPhase = readPhase()
  // Moments that fire on a phase FLANK (the winner crowning on game_complete)
  // need an actual transition — starting straight in the target phase produces
  // no edge and nothing would be visible. So always settle on "preview" first,
  // then step to the requested phase.
  scene.updateSnapshot({ ...base, phase: "preview" })
  if (wantedPhase !== "preview") {
    setTimeout(() => scene.updateSnapshot({ ...base, phase: wantedPhase }), 400)
  }

  if (status) {
    status.textContent = [
      `teams=${teamCount}`,
      `steps=${stepCount}`,
      `progressPattern=${progressPattern}`,
      `reducedMotion=${prefersReducedMotion}`,
      `phase=${readPhase()}`,
      `figure=${figureMode}`,
    ].join("\n")
  }

  // Ready flag for Playwright screenshot gate.
  const win = window as Window & {
    __pyramidPreviewReady?: boolean
  }
  win.__pyramidPreviewReady = true
}

main().catch((err) => {
  const status = document.getElementById("status")
  if (status) {
    status.textContent = `ERROR: ${err instanceof Error ? err.message : String(err)}`
  }
  console.error(err)
  ;(
    window as Window & { __pyramidPreviewReady?: boolean }
  ).__pyramidPreviewReady = false
})
