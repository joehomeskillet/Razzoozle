/**
 * Dev-only Deep-Sea trench preview for visual acceptance of the canvas mount
 * (Scene Wave 3, Task 5). Open via Vite: /deep-sea-preview.html?players=4|12|30
 *
 * Production path: attachTrenchPixiApplication resolves the theme palette
 * and wires createTrenchScene — no asset loading this wave (pattern:
 * dev/garden-preview-main.ts, minus the asset-diagnostics reporting).
 */

import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { DeepSeaPresenterHud } from "../experiences/deep-sea/DeepSeaPresenterHud"

import "../i18n"
import { attachTrenchPixiApplication } from "../experiences/deep-sea/attachTrenchPixiApplication"
import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"

function readPlayerCount(): number {
  try {
    const n = Number(new URLSearchParams(location.search).get("players") ?? "8")
    if (!Number.isFinite(n)) return 8
    return Math.min(30, Math.max(1, Math.floor(n)))
  } catch {
    return 8
  }
}

/** `&progressSpread=1` spreads deterministic progress across the full [0,1] range. */
function readProgressSpread(): boolean {
  try {
    return new URLSearchParams(location.search).get("progressSpread") === "1"
  } catch {
    return false
  }
}

/** `&race=1` enables race mode: player progress increments deterministically over time. */
function readRaceMode(): boolean {
  try {
    return new URLSearchParams(location.search).get("race") === "1"
  } catch {
    return false
  }
}

/**
 * `&phase=game_complete` drives the scene's phase, so moments that only fire on
 * a phase flank (the winner celebration) can be seen in the preview at all. The
 * wire enum is snake_case-serialized; pass the value exactly as it comes off
 * the game:experience envelope (e.g., `game_in_progress`, `game_paused`,
 * `game_complete`). Defaults to `preview`.
 */
function readPhase(): "preview" | "game_in_progress" | "game_paused" | "game_complete" {
  const p = new URLSearchParams(location.search).get("phase")
  switch (p) {
    case "game_complete":
    case "game_in_progress":
    case "game_paused":
      return p
    default:
      return "preview"
  }
}

/**
 * Generate deterministic player roster for preview harness.
 * Each player has name (Fisch 01, Fisch 02, …), rank (1–N), score (increasing),
 * and progress spread across [0, 1].
 */
function demoPlayers(playerCount: number, spread = false): DeepSeaPlayerState[] {
  const players: DeepSeaPlayerState[] = []
  for (let i = 1; i <= playerCount; i++) {
    players.push({
      playerId: `preview-${i}`,
      name: `Fisch ${String(i).padStart(2, "0")}`,
      rank: i,
      score: 420 + (30 - i) * 10,
      streak: 0,
      answered: false,
      progress: spread ? i / playerCount : 0.42,
    })
  }
  return players
}

/**
 * Mount the presenter HUD (React) above the canvas. The HUD renders the SAME
 * `players` roster the scene receives, so rank/score/name/progress stay in
 * sync between canvas and DOM (dshud-1 binding into the capture harness).
 * Rank pills hidden (Pixi PresenterHud shows them); timer + answer counter remain.
 */
function mountHud(players: DeepSeaPlayerState[]): void {
  const hudEl = document.getElementById("hud")
  if (!hudEl) return
  createRoot(hudEl).render(
    createElement(DeepSeaPresenterHud, {
      players,
      variant: "overlay",
      hideRankPills: true,
    }),
  )
}

async function main(): Promise<void> {
  const canvas = document.getElementById("trench") as HTMLCanvasElement | null
  const status = document.getElementById("status")
  if (!canvas) {
    throw new Error("trench canvas missing")
  }

  const playerCount = readPlayerCount()
  const spread = readProgressSpread()
  const raceMode = readRaceMode()
  status && (status.textContent = `init Pixi… players=${playerCount}`)

  const { scene, dispose } =
    await attachTrenchPixiApplication(canvas)

  // Debug handles for automated verification (read-only, dev-only) —
  // mirrors garden-preview-main.ts's __gardenScene/__gardenDispose pair.
  ;(window as Window & { __deepSeaScene?: unknown }).__deepSeaScene = scene
  ;(window as Window & { __deepSeaDispose?: () => void }).__deepSeaDispose =
    dispose

  const players = demoPlayers(playerCount, spread)
  // Presenter HUD above the canvas (WP dsprev-1) — same roster as the scene.
  // Rank pills hidden; timer + answer counter render in DOM.
  mountHud(players)
  const base = {
    players,
    background: { seed: "preview", recipeVersion: 1 },
  }
  const wantedPhase = readPhase()
  // Moments that fire on a phase FLANK (the winner celebration on game_complete)
  // need an actual transition — starting straight in the target phase produces
  // no edge and nothing would be visible. So always settle on "preview" first,
  // then step to the requested phase.
  scene.updateSnapshot({ ...base, phase: "preview" })
  if (wantedPhase !== "preview") {
    setTimeout(() => scene.updateSnapshot({ ...base, phase: wantedPhase }), 400)
  }

  // Race mode: animate player progress from 0 to 1 over 15 seconds (deterministic, no randomness).
  if (raceMode) {
    const startTime = performance.now()
    const raceDuration = 15000 // 15s
    const raceInterval = setInterval(() => {
      const now = performance.now()
      const progress = Math.min(1, (now - startTime) / raceDuration)
      const racedPlayers = players.map((p) => ({
        ...p,
        progress,
      }))
      scene.updateSnapshot({ ...base, players: racedPlayers, phase: wantedPhase })
      if (progress >= 1) {
        clearInterval(raceInterval)
      }
    }, 50)
  }

  status && (status.textContent = `✔ scene ready (${playerCount} players, phase: ${wantedPhase})`)
}

main().catch((error) => {
  const status = document.getElementById("status")
  console.error("[deep-sea-preview] init failed:", error)
  status && (status.textContent = `✗ ${error?.message ?? String(error)}`)
})
