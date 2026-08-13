// e2e/helpers/deep-sea.ts — test helpers for deep-sea experience e2e tests.
// Mirrors the flower-battle.ts pattern (Setup, Display Verification, E2E Identity).
// Contract: docs/design/deep-sea-wps/contracts/client-contract.md §6.

import { expect, type Page } from "@playwright/test"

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

import { waitForAnswerControl } from "./flower-battle"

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

/**
 * Map question type to answer control testid.
 * Covers: slider, type-answer, sentence-builder, mathematik, wortarten, sequencing.
 */
export function getAnswerControlId(qType: string): string {
  switch (qType) {
    case "slider":
      return "slider-input"
    case "type-answer":
      return "type-answer-input"
    case "sentence-builder":
      return "sentence-chunk-0"
    case "mathematik":
      return "mathematik-input"
    case "wortarten":
      return "wortarten-token-0"
    case "sequencing":
      return "sequencing-item-0"
    default:
      return "answer-btn-0"
  }
}

/**
 * Advance host to next question under deep-sea paint-over.
 * Polls for recap/responses/next-btn visibility and clicks appropriately.
 */
export async function advanceToNext(host: Page, player1: Page, nextQType: string) {
  const controlId = getAnswerControlId(nextQType)
  for (let s = 0; s < 15; s++) {
    if (await host.getByTestId("round-recap").isVisible().catch(() => false)) {
      await host.getByTestId("recap-final-advance").click({ timeout: 2_000 }).catch(() => {})
      await host.getByTestId("recap-advance").first().click({ timeout: 2_000 }).catch(() => {})
    } else if (
      (await host.getByTestId("responses-view").isVisible().catch(() => false)) ||
      ((await host.getByTestId("deep-sea-display").isVisible().catch(() => false)) &&
        (await host.getByTestId("next-btn").isEnabled().catch(() => false)))
    ) {
      await host.getByTestId("next-btn").click().catch(() => {})
    }
    if (await player1.getByTestId(controlId).isVisible().catch(() => false)) {
      return
    }
    await host.waitForTimeout(3_000)
  }
  await waitForAnswerControl(player1, nextQType)
}

/**
 * Read the current player progress value from the deep-sea HUD progress bar.
 * Returns aria-valuenow as a number (0-100).
 * Throws if element not visible.
 */
export async function readDeepSeaPlayerProgress(player: Page): Promise<number> {
  const progressBar = player.getByTestId("deep-sea-player-status-progress-bar")
  const ariaValue = await progressBar.getAttribute("aria-valuenow")
  if (!ariaValue) {
    throw new Error(
      "deep-sea-player-status-progress-bar missing aria-valuenow or element not visible",
    )
  }
  return Number(ariaValue)
}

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
