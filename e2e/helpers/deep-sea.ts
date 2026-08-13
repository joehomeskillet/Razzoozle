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
  // Canvas slot exists (whether live scene or fallback renders inside it)
  const canvasSlot = page.getByTestId("deep-sea-canvas-slot")
  await expect(canvasSlot).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId("deep-sea-display")).toBeVisible({ timeout: 15_000 })

  // Standings fallback only when static/error path — optional on live canvas.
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
      `Deep-Sea E2E probe malformed: \${JSON.stringify(probe)}. ` +
        "Expected { layerLabels }.",
    )
  }

  return probe
}

/**
 * Verify that the deep-sea scene's layer structure matches the contract.
 * Checks that all expected layer labels are present in the returned identity.
 * Verifies exactly 10 layers in correct order.
 */
export async function verifyLayerStructure(page: Page) {
  const identity = await getDeepSeaE2EIdentity(page)

  // Check exact count and order of layers
  expect(identity.layerLabels).toHaveLength(
    EXPECTED_DEEP_SEA_LAYER_LABELS.length,
    `Expected \${EXPECTED_DEEP_SEA_LAYER_LABELS.length} layers, got \${identity.layerLabels.length}`,
  )

  for (let i = 0; i < EXPECTED_DEEP_SEA_LAYER_LABELS.length; i++) {
    const expectedLabel = EXPECTED_DEEP_SEA_LAYER_LABELS[i]
    expect(identity.layerLabels[i]).toBe(
      expectedLabel,
      `Layer \${i}: expected "\${expectedLabel}", got "\${identity.layerLabels[i]}"`,
    )
  }

  const standings = page.getByTestId("deep-sea-standings")
  if (await standings.isVisible().catch(() => false)) {
    // Count creatures/fish rows if standings are shown (optional on live canvas)
    const rowCount = await standings.locator("li[data-step][data-rank]").count()
    expect(rowCount).toBeGreaterThan(0, "Standings should have at least one row when visible.")
  }
}
