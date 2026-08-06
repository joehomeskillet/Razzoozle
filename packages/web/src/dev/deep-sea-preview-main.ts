/**
 * Dev-only Deep-Sea trench preview for visual acceptance of the canvas mount
 * (Scene Wave 3, Task 5). Open via Vite: /deep-sea-preview.html?players=4|12|30
 *
 * Production path: attachTrenchPixiApplication resolves the theme palette
 * and wires createTrenchScene — no asset loading this wave (pattern:
 * dev/garden-preview-main.ts, minus the asset-diagnostics reporting).
 */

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

async function main(): Promise<void> {
  const canvas = document.getElementById("trench") as HTMLCanvasElement | null
  const status = document.getElementById("status")
  if (!canvas) {
    throw new Error("trench canvas missing")
  }

  const playerCount = readPlayerCount()
  const spread = readProgressSpread()
  status && (status.textContent = `init Pixi… players=${playerCount}`)

  const { scene, dispose, prefersReducedMotion } =
    await attachTrenchPixiApplication(canvas)

  // Debug handles for automated verification (read-only, dev-only) —
  // mirrors garden-preview-main.ts's __gardenScene/__gardenDispose pair.
  ;(window as Window & { __deepSeaScene?: unknown }).__deepSeaScene = scene
  ;(window as Window & { __deepSeaDispose?: () => void }).__deepSeaDispose =
    dispose

  const players = demoPlayers(playerCount, spread)
  scene.updateSnapshot({
    players,
    background: { seed: "preview", recipeVersion: 1 },
    phase: "preview",
  })

  if (status) {
    status.textContent = [
      `players=${playerCount}`,
      `spread=${spread}`,
      `reducedMotion=${prefersReducedMotion}`,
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
