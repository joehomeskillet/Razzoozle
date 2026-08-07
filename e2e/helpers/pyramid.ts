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
 * Verify the PyramidDisplay is mounted: canvas slot always, standings when
 * static fallback is active. Live Pixi path still exposes pyramid-display.
 */
export async function verifyPyramidDisplay(page: Page) {
  // Canvas slot exists (whether live scene or fallback renders inside it)
  const canvasSlot = page.getByTestId("pyramid-canvas-slot")
  await expect(canvasSlot).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId("pyramid-display")).toBeVisible({ timeout: 15_000 })

  // Fallback standings only when static/error path — optional on live canvas.
  const standings = page.getByTestId("pyramid-standings")
  if (await standings.count()) {
    await expect(standings).toBeVisible({ timeout: 5_000 })
  }
}

/**
 * Extract the E2E identity from the attached pyramid scene via the canvas probe.
 * Requires `?pyramidE2EProbe=1` (ExperienceCanvasHost publishes handle on canvas).
 * Returns { revision, teamIds, layerLabels }; throws if not yet mounted.
 */
export async function getPyramidE2EIdentity(page: Page): Promise<{
  revision: number
  teamIds: string[]
  layerLabels: string[]
}> {
  const probe = await page.evaluate(() => {
    const canvas = document.querySelector(
      '[data-testid="pyramid-pixi-canvas"]',
    ) as (HTMLCanvasElement & { __razzoozleE2EE?: { getE2EIdentity?: () => unknown } }) | null
    const handle = canvas?.__razzoozleE2EE
    if (!handle) return null
    if (typeof handle.getE2EIdentity === "function") {
      return handle.getE2EIdentity() as {
        revision: number
        teamIds: string[]
        layerLabels: string[]
      }
    }
    return null
  })

  if (!probe) {
    throw new Error(
      "Pyramid E2E probe (__razzoozleE2EE) not on pyramid-pixi-canvas; " +
        "open with ?pyramidE2EProbe=1 and wait for scene ready.",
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
 * Verify that the pyramid scene's layer structure matches the contract exactly.
 * Checks exact count (10 layers) and order of layer labels.
 * When the static standings fallback is mounted, also assert row count == teamIds.
 * (Live canvas path has no pyramid-standings DOM — probe teamIds is enough.)
 */
export async function verifyLayerStructure(page: Page) {
  const identity = await getPyramidE2EIdentity(page)

  // Check exact count and order of layers (contract §3: exactly 10 layers)
  expect(identity.layerLabels).toHaveLength(
    EXPECTED_PYRAMID_LAYER_LABELS.length,
    `Expected ${EXPECTED_PYRAMID_LAYER_LABELS.length} layers, got ${identity.layerLabels.length}`,
  )

  for (let i = 0; i < EXPECTED_PYRAMID_LAYER_LABELS.length; i++) {
    const expectedLabel = EXPECTED_PYRAMID_LAYER_LABELS[i]
    expect(identity.layerLabels[i]).toBe(
      expectedLabel,
      `Layer ${i}: expected "${expectedLabel}", got "${identity.layerLabels[i]}"`,
    )
  }

  const standings = page.getByTestId("pyramid-standings")
  if (await standings.isVisible().catch(() => false)) {
    const rowCount = await standings.locator("li[data-step][data-rank]").count()
    expect(rowCount).toBe(
      identity.teamIds.length,
      `Climber count mismatch: ${rowCount} DOM rows vs ${identity.teamIds.length} teams.`,
    )
  }
}

/**
 * Verify that climbers appear in the pyramid scene in the correct number and order.
 * Checks that identity.teamIds matches expected count and that standings DOM rows
 * (if visible) correspond to the teams.
 */
export async function verifyClimbersAppear(page: Page, expectedTeamCount: number) {
  const identity = await getPyramidE2EIdentity(page)

  // Verify team count matches
  expect(identity.teamIds.length).toBe(
    expectedTeamCount,
    `Expected ${expectedTeamCount} teams, got ${identity.teamIds.length}`,
  )

  // If standings are visible, verify they match teams
  const standings = page.getByTestId("pyramid-standings")
  if (await standings.isVisible().catch(() => false)) {
    const rowCount = await standings.locator("li[data-step][data-rank]").count()
    expect(rowCount).toBe(expectedTeamCount, "Climber standings row count mismatch")
  }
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
