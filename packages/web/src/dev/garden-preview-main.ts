/**
 * Dev-only garden preview for visual acceptance of the asset pipeline.
 * Open via Vite: /garden-preview.html?teams=2|4
 *
 * Production path: attachGardenPixiApplication loads textures and
 * createGardenScene wires layer sprites + team HUD under each plot.
 */

import { attachGardenPixiApplication } from "../experiences/flower-battle/attachGardenPixiApplication"
import type { ProceduralGardenScene } from "../experiences/flower-battle/rendering/GardenScene"

function readTeamCount(): number {
  try {
    const n = Number(new URLSearchParams(location.search).get("teams") ?? "4")
    if (!Number.isFinite(n)) return 4
    return Math.min(4, Math.max(2, Math.floor(n)))
  } catch {
    return 4
  }
}

/** Uniform growth stage override for screenshot gates (?stage=0..10). */
function readGrowthStage(): number | null {
  try {
    const raw = new URLSearchParams(location.search).get("stage")
    if (raw == null || raw === "") return null
    const n = Number(raw)
    if (!Number.isFinite(n)) return null
    return Math.min(10, Math.max(0, Math.floor(n)))
  } catch {
    return null
  }
}

/**
 * `&phase=game_complete` drives the scene's phase, so moments that only fire on
 * a phase flank (the winner scaling) can be seen in the preview at all. The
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
 * `&winners=0,2` specifies which teams (by 0-based index) are winners.
 * For game_complete phase testing. Defaults to first team if phase=game_complete.
 */
function readWinnerIndices(): number[] {
  try {
    const raw = new URLSearchParams(location.search).get("winners")
    if (!raw) return []
    return raw.split(",").map(Number).filter(n => Number.isFinite(n))
  } catch {
    return []
  }
}

/**
 * `&effects=sunbeam@0,acid_rain@1,umbrella_shield@2` pins power-up kinds
 * onto team indices so WP-3 presenter bursts are screenshot-testable.
 * Wire names only (acid_rain | sunbeam | umbrella_shield). Unknown ids drop.
 */
function readEffectsByTeam(): Map<number, string[]> {
  const out = new Map<number, string[]>()
  try {
    const raw = new URLSearchParams(location.search).get("effects")
    if (!raw) return out
    const known = new Set(["acid_rain", "sunbeam", "umbrella_shield"])
    for (const part of raw.split(",")) {
      const [kindRaw, idxRaw] = part.trim().split("@")
      const kind = (kindRaw ?? "").trim()
      const idx = Number(idxRaw)
      if (!known.has(kind) || !Number.isFinite(idx) || idx < 0) continue
      const list = out.get(idx) ?? []
      list.push(kind)
      out.set(idx, list)
    }
  } catch {
    // ignore malformed query
  }
  return out
}

function teamSnapshots(
  count: number,
  stage: number | null,
  effectsByTeam?: Map<number, string[]>,
) {
  const names = ["Violett", "Blau", "Orange", "Grün"]
  // Growth spread across 0..MAX_GROWTH(=10) — matches live experience range.
  const growth = [2, 6, 10, 8]
  return Array.from({ length: count }, (_, i) => ({
    name: names[i] ?? `Team ${i + 1}`,
    growthStage: stage ?? growth[i] ?? 6,
    ...(effectsByTeam?.has(i)
      ? { effects: effectsByTeam.get(i) }
      : {}),
  }))
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

/**
 * All five macro stages must be selected to prove all 14 Fluent aliases.
 * Stage 2 is required: stages 2–4 are the only users of shared sprout.
 */
export const PREVIEW_PLANT_DIAGNOSTIC_STAGES = [1, 2, 5, 8, 10] as const

async function waitForPlantTransitions(
  procedural: ProceduralGardenScene,
  maxFrames = 120,
): Promise<void> {
  for (let frame = 0; frame < maxFrames; frame += 1) {
    if (procedural.arePlantTransitionsSettled()) return
    await nextFrame()
  }
  throw new Error(`plant transition did not settle within ${maxFrames} frames`)
}

function countSceneTeamHuds(procedural: ProceduralGardenScene): number {
  const layer = procedural.layers?.presenterHud
  if (!layer?.children) return 0
  return layer.children.filter(
    (c) => typeof c.label === "string" && c.label.startsWith("team-hud-"),
  ).length
}

async function main(): Promise<void> {
  const canvas = document.getElementById("garden") as HTMLCanvasElement | null
  const status = document.getElementById("status")
  if (!canvas) {
    throw new Error("garden canvas missing")
  }

  const teamCount = readTeamCount()
  let stageOverride = readGrowthStage()
  status && (status.textContent = `init Pixi… teams=${teamCount}`)

  const { scene, dispose, prefersReducedMotion } =
    await attachGardenPixiApplication(canvas)
  const procedural = scene as ProceduralGardenScene

  // Debug handles for automated layout verification (read-only, dev-only) —
  // mirrors deep-sea-preview-main.ts's __deepSeaScene/__deepSeaDispose pair.
  ;(window as Window & { __gardenScene?: unknown }).__gardenScene = procedural
  ;(window as Window & { __gardenDispose?: () => void }).__gardenDispose =
    dispose
  // Mirror the GardenBattleCanvasHost E2E probe so diagnostics work here too.
  if (typeof procedural.getE2EIdentity === "function") {
    Object.defineProperty(canvas, "__razzoozleGardenE2E", {
      configurable: true,
      enumerable: false,
      value: {
        getE2EIdentity: () => procedural.getE2EIdentity(),
        getLayoutDiagnostics: () => procedural.getLayoutDiagnostics(),
      },
    })
  }

  // Force a full-size layout pass so anchors match the canvas client size.
  if (typeof procedural.updateLayout === "function") {
    procedural.updateLayout(
      Math.max(1, canvas.clientWidth || 1920),
      Math.max(1, canvas.clientHeight || 1080),
    )
  }

  // Exercise every macro texture through the real production view. Diagnostics
  // accumulate only aliases selected by visible Sprites; final snapshot below
  // restores the requested visual fixture before declaring screenshot-ready.
  for (const stage of PREVIEW_PLANT_DIAGNOSTIC_STAGES) {
    procedural.updateSnapshot({
      teams: teamSnapshots(teamCount, stage),
      phase: "preview-diagnostics",
    })
    await waitForPlantTransitions(procedural)
  }

  const wantedPhase = readPhase()
  const winnerIndices = readWinnerIndices()
  const effectsByTeam = readEffectsByTeam()

  // For game_complete phase, ALL demo teams must be at full growth stage so
  // the winner scaling (1.1×) and winner face read clearly on the screenshot
  // gate — at seedling stage the scaling is invisible (Sämlinge, Sieg unsichtbar).
  // Unconditional override: any user `?stage=` is ignored here, since the
  // game_complete fixture's whole point is the finale bloom.
  if (wantedPhase === "game_complete") {
    stageOverride = 10
  }

  // Growth/winners first (no power-up effects) so plant transitions settle
  // before the WP-3 burst edge-triggers — otherwise a long settle window
  // can burn through the ~0.9 s one-shot lifetime before shot-series fires.
  const teamsBase = teamSnapshots(teamCount, stageOverride)
  const teamsWithEffects = teamSnapshots(teamCount, stageOverride, effectsByTeam)

  // Derive winner team names from indices (stable team identity matching snapshots).
  const winnerNames = winnerIndices
    .filter(i => i >= 0 && i < teamsBase.length)
    .map(i => teamsBase[i]!.name)

  // For game_complete phase, default to first team as winner if not specified.
  const winnerTeamIds =
    wantedPhase === "game_complete" && winnerNames.length === 0
      ? [teamsBase[0]!.name]
      : winnerNames.length > 0
        ? winnerNames
        : undefined

  // Apply the final phase snapshot directly. The winner-scaling edge still
  // fires synchronously — `lastWinnerTeamIds` starts empty (never set in the
  // diagnostic loop above), so `winnersChanged` becomes true on the first
  // game_complete snapshot that carries `winnerTeamIds`. No setTimeout: the
  // 400 ms gap in the old code made Playwright screenshots land on the
  // pre-scaling "preview" state, hiding the victory.
  procedural.updateSnapshot({
    teams: teamsBase,
    phase: wantedPhase,
    winnerTeamIds,
  })

  await waitForPlantTransitions(procedural)

  // Edge-trigger power-up bursts only after plants are settled so the
  // fade-in → scale-up → glow window is still live for shot-series.
  if (effectsByTeam.size > 0) {
    procedural.updateSnapshot({
      teams: teamsWithEffects,
      phase: wantedPhase,
      winnerTeamIds,
    })
  }

  await nextFrame()
  await nextFrame()

  // Update status with scene parameters immediately after phase transition (pattern: pyramid-preview-main.ts).
  if (status) {
    const effectsLabel =
      effectsByTeam.size > 0
        ? [...effectsByTeam.entries()]
            .map(([i, kinds]) => `${kinds.join("+")}@${i}`)
            .join(",")
        : null
    status.textContent = [
      `teams=${teamCount}`,
      `stage=${stageOverride ?? "mixed"}`,
      `reducedMotion=${prefersReducedMotion}`,
      `phase=${readPhase()}`,
      ...(winnerTeamIds ? [`winners=${winnerTeamIds.join(",")}`] : []),
      ...(effectsLabel ? [`effects=${effectsLabel}`] : []),
    ].join("\n")
  }

  const hudMounted = countSceneTeamHuds(procedural)

  const diag = procedural.assetDiagnostics
  const winDiag = (
    window as Window & {
      __razzoozleGardenAssets?: {
        loadedAliases?: string[]
        missingAliases?: string[]
        usedSpriteAliases?: string[]
        failedUrls?: string[]
      }
    }
  ).__razzoozleGardenAssets

  const loaded =
    diag?.loadedAliases?.length ?? winDiag?.loadedAliases?.length ?? 0
  const missing = diag?.missingAliases ?? winDiag?.missingAliases ?? []
  const used = diag?.usedSpriteAliases ?? winDiag?.usedSpriteAliases ?? []
  const failed = diag?.failedUrls ?? winDiag?.failedUrls ?? []
  const layout = procedural.getLayoutDiagnostics()

  const readyPayload = {
    teams: teamCount,
    stage: stageOverride,
    reducedMotion: prefersReducedMotion,
    loaded,
    sprites: used.length,
    missing: missing.length,
    failed: failed.length,
    hudMounted,
    anchorsInside: layout.allAnchorsInsideVisibleRect,
    plantsInside: layout.allPlantsInsideVisibleRect,
    diagnosticStages: [...PREVIEW_PLANT_DIAGNOSTIC_STAGES],
    usedSpriteAliases: [...used],
  }

  // Ready flag for Playwright screenshot gate.
  const win = window as Window & {
    __gardenPreviewReady?: boolean
    __gardenPreviewDiag?: typeof readyPayload
    __gardenDispose?: () => void
  }
  win.__gardenPreviewDiag = readyPayload
  win.__gardenPreviewReady = true
  win.__gardenDispose = dispose
}

main().catch((err) => {
  const status = document.getElementById("status")
  if (status) {
    status.textContent = `ERROR: ${err instanceof Error ? err.message : String(err)}`
  }
  console.error(err)
  ;(
    window as Window & { __gardenPreviewReady?: boolean }
  ).__gardenPreviewReady = false
})
