// e2e/helpers/pyramid.ts — test helpers for pyramid experience e2e tests.
// Mirrors the flower-battle.ts pattern (Setup, Display Verification, E2E Identity).
// Contract: docs/design/pyramid-wps/contracts/client-contract.md §6.

import { expect, type Page } from "@playwright/test"

/**
 * Expected layer labels from PyramidScene (contract §3).
 * Order matches PYRAMID_LAYER_LABELS array in rendering/pyramidLayers.ts.
 */
const EXPECTED_PYRAMID_LAYER_LABELS = [
  "layer-sky",
  "layer-sun",
  "layer-jungle-far",
  "layer-jungle-mid",
  "layer-pyramid",
  "layer-glyph-decor",
  "layer-team-climbers",
  "layer-jungle-foreground",
  "layer-particles",
  "layer-presenter-hud",
] as const

/**
 * Verify the PyramidDisplay is mounted and the fallback standings are visible
 * (when canvas is unavailable). Checks for both the canvas slot and the
 * fallback DOM structure (pyramid-standings list with data-step/data-rank).
 */
export async function verifyPyramidDisplay(page: Page) {
  // Canvas slot exists (whether live scene or fallback renders inside it)
  const canvasSlot = page.getByTestId("pyramid-canvas-slot")
  await expect(canvasSlot).toBeVisible({ timeout: 30_000 })

  // Fallback standings list (renders when scene is not ready)
  const standings = page.getByTestId("pyramid-standings")
  await expect(standings).toBeVisible({ timeout: 15_000 })
}

/**
 * Extract the E2E identity from the attached pyramid scene via the probe window.
 * Returns { revision, teamIds, layerLabels } if available; throws if not yet mounted.
 * Pattern: DeepSeaDisplay uses __razzoozleE2EE probe for scene identity.
 */
export async function getPyramidE2EIdentity(page: Page): Promise<{
  revision: number
  teamIds: string[]
  layerLabels: string[]
}> {
  const probe = await page.evaluate(() => {
    const w = window as any
    return w.__razzoozleE2EE ? { ...w.__razzoozleE2EE } : null
  })

  if (!probe) {
    throw new Error(
      "Pyramid E2E probe (__razzoozleE2EE) not mounted on window; " +
        "scene may not be ready or pyramid-canvas-slot is missing.",
    )
  }

  if (!probe.revision || !Array.isArray(probe.teamIds) || !Array.isArray(probe.layerLabels)) {
    throw new Error(
      `Pyramid E2E probe malformed: ${JSON.stringify(probe)}. ` +
        "Expected { revision, teamIds, layerLabels }.",
    )
  }

  return probe
}

/**
 * Verify that the pyramid scene's layer structure matches the contract.
 * Checks that all expected layer labels are present in the returned identity.
 * Throws if expected layers are missing or if climber slots don't match teamIds count.
 */
export async function verifyLayerStructure(page: Page) {
  const identity = await getPyramidE2EIdentity(page)

  // Check that all contract layers are present
  for (const expectedLabel of EXPECTED_PYRAMID_LAYER_LABELS) {
    expect(identity.layerLabels).toContain(expectedLabel)
  }

  // Verify climber slots match: DOM should have li elements with data-step and
  // data-rank, one per team (from the standings fallback).
  const standingsRows = page
    .getByTestId("pyramid-standings")
    .locator("li[data-step][data-rank]")
  const rowCount = await standingsRows.count()

  expect(rowCount).toBe(
    identity.teamIds.length,
    `Climber count mismatch: ${rowCount} DOM rows vs ${identity.teamIds.length} teams.`,
  )
}

/**
 * Wait for all climbers in the pyramid scene to settle (stop animating).
 * Polls the scene's E2E identity revision for stability as a settlement heuristic:
 * if the revision number doesn't change between two consecutive polls (with a
 * delay), no new snapshots are being applied, indicating climber animations
 * have completed. Uses the flower-battle.ts counted-loop pattern with .catch().
 *
 * PyramidScene.areClimbersSettled() is internal; not exposed via E2E probe.
 * This helper monitors revision stability instead (contract §5 + experienceE2EProbe.ts).
 */
export async function waitForClimbersSettled(page: Page, timeoutMs = 10_000) {
  let lastRevision: number | null = null

  // Counted loop pattern (flower-battle.ts:395–423); loop up to 50 iterations
  // with 200ms wait between each, allowing up to 10s total before timeout.
  for (let s = 0; s < 50; s++) {
    try {
      const identity = await getPyramidE2EIdentity(page).catch(() => null)
      if (!identity) {
        // Scene not yet mounted; keep polling
        await page.waitForTimeout(200)
        continue
      }

      // Check if revision is stable (same as last poll)
      if (lastRevision === identity.revision && lastRevision !== null) {
        // Two consecutive identical revisions → no new snapshots applied → settled
        return
      }

      lastRevision = identity.revision
    } catch {
      // Probe error; keep polling (safe error recovery pattern)
    }

    await page.waitForTimeout(200)
  }

  // Fallback: if loop exhausted without revision stability, throw diagnostic error.
  const maxIterations = 50
  const pollDelayMs = 200
  const totalTimeMs = maxIterations * pollDelayMs
  throw new Error(
    `waitForClimbersSettled: revision not stable after ${totalTimeMs}ms ` +
      `(last revision: ${lastRevision}). Climbers may still be animating or ` +
      `snapshot updates are continuing.`,
  )
}
