// e2e/helpers/deep-sea.ts — test helpers for deep-sea experience e2e tests.
// Mirrors the flower-battle.ts pattern (Setup, Display Verification, E2E Identity).
// Contract: docs/design/deep-sea-wps/contracts/client-contract.md §6.

import { expect, type Page } from "@playwright/test"
import quizFixture from "../fixtures/all-types-quiz.json" with { type: "json" }
import { player1Answer, player2Answer, playerJoin, waitForAnswerControl } from "./flower-battle"
import { openLiveGame } from "./live-game"

// These rounds cover the fixture's original scored question types. The poll
// between the slider and multiple choice is skipped by experience games.
export const deepSeaQuestions = quizFixture.questions.slice(0, 10).filter(({ type }) => type !== "poll")

export const openDeepSeaGame = (host: Page) => openLiveGame(host, {
  questions: quizFixture.questions.map((question) => ({ ...question, time: 60 })),
  experienceMode: "deep_sea_escape",
  autoTeams: true,
})

export async function answerDeepSeaRound(
  question: (typeof deepSeaQuestions)[number],
  players: readonly Page[],
  wrongPlayers: readonly Page[] = [],
) {
  await Promise.all(players.map(async (player) => {
    await waitForAnswerControl(player, question.type)
    await (wrongPlayers.includes(player) ? player2Answer : player1Answer)(question, player)
  }))
  await Promise.all(players.map(async (player) => {
    const result = player.getByTestId("answer-result")
    await expect(result).toBeVisible({ timeout: 20_000 })
    await expect(result.getByTestId("correct-answer-highlight"))
      .toHaveCount(wrongPlayers.includes(player) ? 0 : 1)
  }))
}

/**
 * Expected layer labels from TrenchScene (contract §3).
 * Order matches TRENCH_LAYER_LABELS array in rendering/trenchLayers.ts.
 */
const EXPECTED_DEEP_SEA_LAYER_LABELS = [
  "layer-water-gradient",
  "layer-light-rays",
  "layer-far-rock",
  "layer-bio-decor",
  "layer-predators",
  "layer-player-fish",
  "layer-bubbles",
  "layer-particles",
  "layer-foreground",
  "layer-presenter-hud",
] as const

/**
 * Verify the DeepSeaDisplay is mounted: canvas slot always, standings when
 * static fallback is active. Live Pixi path still exposes deep-sea-display.
 */
export async function verifyDeepSeaDisplay(page: Page) {
  const canvasSlot = page.getByTestId("deep-sea-canvas-slot")
  await expect(canvasSlot).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId("deep-sea-display")).toBeVisible({ timeout: 15_000 })

  const standings = page.getByTestId("deep-sea-standings")
  if (await standings.count()) {
    await expect(standings).toBeVisible({ timeout: 5_000 })
  }
}

/**
 * Extract the E2E identity from the attached deep-sea scene via the canvas probe.
 * Requires `?deepSeaE2EProbe=1` (ExperienceCanvasHost publishes handle on canvas).
 * Returns { layerLabels }; throws if not yet mounted.
 *
 * NOTE: Deep-Sea publishes under __razzoozleDeepSeaE2E, NOT __razzoozleE2EE.
 * This differs from pyramid which uses __razzoozleE2EE.
 */
export async function getDeepSeaE2EIdentity(page: Page): Promise<{
  layerLabels: string[]
}> {
  const probe = await page.evaluate(() => {
    const canvas = document.querySelector(
      '[data-testid="deep-sea-pixi-canvas"]',
    ) as (HTMLCanvasElement & { __razzoozleDeepSeaE2E?: { getE2EIdentity?: () => unknown } }) | null
    const handle = canvas?.__razzoozleDeepSeaE2E
    if (!handle) return null
    if (typeof handle.getE2EIdentity === "function") {
      return handle.getE2EIdentity() as {
        layerLabels: string[]
      }
    }
    return null
  })

  if (!probe) {
    throw new Error(
      "Deep-Sea E2E probe (__razzoozleDeepSeaE2E) not on deep-sea-pixi-canvas; " +
        "open with ?deepSeaE2EProbe=1 and wait for scene ready.",
    )
  }

  if (!Array.isArray(probe.layerLabels)) {
    throw new Error(
      `Deep-Sea E2E probe malformed: ${JSON.stringify(probe)}. ` +
        "Expected { layerLabels }.",
    )
  }

  return probe
}

/**
 * Wait for the deep-sea scene to be fully ready and the E2E probe to be published.
 * Polls the scene's E2E identity to ensure it's accessible. This is a race-condition
 * guard: even though verifyDeepSeaDisplay waits for the canvas slot, the scene
 * initialization may still be in progress. This function polls until the probe is
 * accessible or times out.
 *
 * Counted loop pattern (flower-battle.ts style); polls up to 50 iterations with
 * 200ms wait between each, allowing up to 10s total before timeout.
 */
export async function waitForDeepSeaSceneReady(page: Page) {
  for (let s = 0; s < 50; s++) {
    try {
      await getDeepSeaE2EIdentity(page)
      // Scene is ready, probe is accessible
      return
    } catch {
      // Scene not yet ready; keep polling
      await page.waitForTimeout(200)
    }
  }
  // Final attempt: if still not ready, throw
  await getDeepSeaE2EIdentity(page)
}

/**
 * Verify that the deep-sea scene's layer structure matches the contract.
 * Checks that all expected layer labels are present in the returned identity.
 * Verifies exactly 10 layers in correct order.
 */
export async function verifyLayerStructure(page: Page) {
  const identity = await getDeepSeaE2EIdentity(page)

  expect(identity.layerLabels).toHaveLength(
    EXPECTED_DEEP_SEA_LAYER_LABELS.length,
    `Expected ${EXPECTED_DEEP_SEA_LAYER_LABELS.length} layers, got ${identity.layerLabels.length}`,
  )

  for (let i = 0; i < EXPECTED_DEEP_SEA_LAYER_LABELS.length; i++) {
    const expectedLabel = EXPECTED_DEEP_SEA_LAYER_LABELS[i]
    expect(identity.layerLabels[i]).toBe(
      expectedLabel,
      `Layer ${i}: expected "${expectedLabel}", got "${identity.layerLabels[i]}"`,
    )
  }

  const standings = page.getByTestId("deep-sea-standings")
  if (await standings.isVisible().catch(() => false)) {
    const rowCount = await standings.locator("li[data-step][data-rank]").count()
    expect(rowCount).toBeGreaterThan(0, "Standings should have at least one row when visible.")
  }
}

// WP-1: Helper-Contract-Freeze — new exports for expanded e2e coverage

/** Viewport sizes for testing presenter HUD responsiveness. */
export const DEEP_SEA_VIEWPORT_MATRIX = [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const

/** Viewport size that triggers overflow UI (deep-sea-rank-overflow fallback). */
export const DEEP_SEA_OVERFLOW_VIEWPORT = { width: 1024, height: 768 } as const

/**
 * Set deep_sea experience mode via RadioGroup or Select.
 * Mirrors flower-battle helper pattern.
 */
export async function setExperienceModDeepSea(host: Page) {
  if (await host.getByTestId("experience-mode-group").isVisible().catch(() => false)) {
    await host
      .locator('#experience-mode-group input[type="radio"][value="deep_sea_escape"]')
      .check()
    return
  }
  const select = host.getByTestId("experience-mode-select")
  await expect(select).toBeVisible({ timeout: 10_000 })
  await select.selectOption("deep_sea_escape")
}

export { advanceToLeaderboardAndNext as advanceToNext } from "./flower-battle"

const statuses = new WeakMap<Page, { score: number; progress: number }>()

/** Joins and notes what the server tells this phone about its fish. The phone shows only its place. */
export async function joinDeepSea(player: Page, pin: string, username: string) {
  statuses.set(player, { score: 0, progress: 0 })
  player.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => {
    const frame = String(payload)
    if (!/^42\["player:(?:deepSeaStatus|successReconnect)",/.test(frame)) return
    const [, data] = JSON.parse(frame.slice(2))
    const status = data.deepSeaPlayerStatus ?? data
    if (typeof status.progress === "number") statuses.set(player, status)
  }))
  await playerJoin(player, pin, username)
}

export const readDeepSeaPlayerScore = (player: Page) => statuses.get(player)?.score ?? 0

/** How far the fish of this phone has come, in percent. */
export const readDeepSeaPlayerProgress = async (player: Page) => Math.round((statuses.get(player)?.progress ?? 0) * 100)

/**
 * Assert that question-text is not rendered on display.
 * Checks both testid count and body text for forbidden snippets.
 */
export async function assertQuestionTextAbsent(
  display: Page,
  forbiddenSnippets: string[],
) {
  await expect(display.getByTestId("question-text")).toHaveCount(0)
  const body = await display.locator("body").innerText()
  for (const snippet of forbiddenSnippets) {
    expect(body).not.toContain(snippet)
  }
}
