/**
 * Dev-only Deep-Sea trench preview for visual acceptance of the canvas mount
 * (Scene Wave 3, Task 5). Open via Vite: /deep-sea-preview.html?players=4|12|30
 *
 * Production path: attachTrenchPixiApplication resolves the theme palette
 * and wires createTrenchScene — no asset loading this wave (pattern:
 * dev/garden-preview-main.ts, minus the asset-diagnostics reporting).
 */

// DOM HUD unmounted (WP-1 blocker) — re-enable with mountHud(players) below.
// import { createElement } from "react"
// import { createRoot } from "react-dom/client"
// import { DeepSeaPresenterHud } from "../experiences/deep-sea/DeepSeaPresenterHud"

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
 * the wire.
 */
function readPhase(): string {
  try {
    return new URLSearchParams(location.search).get("phase") ?? "preview"
  } catch {
    return "preview"
  }
}

/** Deterministic 0..1 pseudo-random value from an integer seed (no Math.random — repeatable screenshots). */
function seededFraction(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

/**
 * Deterministic demo roster: names `Fisch 01..N`, progress seeded/spread
 * across [0,1], a few players carrying streak>=3 / lastCorrect true+false /
 * mixed answered state (proves aura, shake, and idle-fish rendering paths).
 */
function demoPlayers(count: number, spread: boolean): DeepSeaPlayerState[] {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1
    const progress = spread
      ? n / count
      : Math.min(0.98, seededFraction(n * 7 + 1))
    const streak = n % 4 === 0 ? 3 + (n % 3) : n % 3
    const answered = n % 5 !== 0
    const lastCorrect = answered ? n % 3 !== 0 : undefined
    return {
      playerId: `preview-${n}`,
      name: `Fisch ${String(n).padStart(2, "0")}`,
      rank: n,
      score: Math.round(progress * 1000),
      streak,
      answered,
      lastCorrect,
      progress,
    } satisfies DeepSeaPlayerState
  })
}

/**
 * Mount the presenter HUD (React) above the canvas. The HUD renders the SAME
 * `players` roster the scene receives, so rank/score/name/progress stay in
 * sync between canvas and DOM (dshud-1 binding into the capture harness).
 * WP-1 blocker: DOM overlay unmounted — Pixi PresenterHud is the sole HUD.
 */
// function mountHud(players: DeepSeaPlayerState[]): void {
//   const hudEl = document.getElementById("hud")
//   if (!hudEl) return
//   createRoot(hudEl).render(
//     createElement(DeepSeaPresenterHud, { players, variant: "overlay" }),
//   )
// }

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

  const { scene, dispose, prefersReducedMotion } =
    await attachTrenchPixiApplication(canvas)

  // Debug handles for automated verification (read-only, dev-only) —
  // mirrors garden-preview-main.ts's __gardenScene/__gardenDispose pair.
  ;(window as Window & { __deepSeaScene?: unknown }).__deepSeaScene = scene
  ;(window as Window & { __deepSeaDispose?: () => void }).__deepSeaDispose =
    dispose

  const players = demoPlayers(playerCount, spread)
  // Presenter HUD above the canvas (WP dsprev-1) — same roster as the scene.
  // WP-1 blocker: unmount DOM overlay; Pixi PresenterHud on layer-presenter-hud is the sole HUD.
  // mountHud(players)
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
    const raceDurationMs = 15000 // 15 seconds for full progression

    const animateRace = (now: number) => {
      const elapsed = Math.min(now - startTime, raceDurationMs)
      const raceProgress = elapsed / raceDurationMs

      // Increment each player's progress by the same deterministic ratio.
      const racingPlayers = players.map((player) => {
        const newProgress = Math.min(
          0.99,
          player.progress + (1 - player.progress) * raceProgress,
        )
        return {
          ...player,
          progress: newProgress,
          score: Math.round(newProgress * 1000),
        }
      })

      scene.updateSnapshot({ ...base, players: racingPlayers, phase: wantedPhase })

      if (elapsed < raceDurationMs) {
        requestAnimationFrame((t) => animateRace(t))
      }
    }

    requestAnimationFrame((t) => animateRace(t))
  }

  if (status) {
    status.textContent = [
      `players=${playerCount}`,
      `spread=${spread}`,
      `race=${raceMode}`,
      `reducedMotion=${prefersReducedMotion}`,
      `phase=${readPhase()}`,
    ].join("\n")
  }

  // Ready flag for Playwright screenshot gate.
  const win = window as Window & {
    __deepSeaPreviewReady?: boolean
  }
  win.__deepSeaPreviewReady = true
}

main().catch((err) => {
  const status = document.getElementById("status")
  if (status) {
    status.textContent = `ERROR: ${err instanceof Error ? err.message : String(err)}`
  }
  console.error(err)
  ;(
    window as Window & { __deepSeaPreviewReady?: boolean }
  ).__deepSeaPreviewReady = false
})
