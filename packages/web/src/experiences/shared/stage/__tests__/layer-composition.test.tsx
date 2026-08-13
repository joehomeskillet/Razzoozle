// Layer Composition — regression guard for Experience-Stage z-index ordering.
//
// Issue 922 SDD 30: When all 5 ExperienceLayer roles (background, actors,
// effects, hud, overlay) are rendered together within an ExperienceStage,
// the z-index values MUST follow the order defined in z-index.ts, and the
// effects layer MUST retain pointer-events-none in composition (not lost by
// CSS cascade or neighboring Layers).
//
// This test complements ExperienceLayer.test.tsx (which tests individual
// layers in isolation) by verifying the full composition behavior.
//
// Rationale: Cross-component z-index ordering is easy to break during
// refactors. A test that renders all 5 layers together ensures future
// changes to ExperienceStage or z-index.ts don't silently reorder them.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ExperienceStage } from "../ExperienceStage"
import { ExperienceLayer } from "../ExperienceLayer"
import type { ExperienceLayerName } from "../z-index"
import { EXPERIENCE_Z_INDEX } from "../z-index"

describe("ExperienceStage Layer Composition", () => {
  it("renders all 5 layer types together with correct z-index ordering", () => {
    const layers: ExperienceLayerName[] = [
      "background",
      "actors",
      "effects",
      "hud",
      "overlay",
    ]

    const html = renderToStaticMarkup(
      <ExperienceStage>
        {layers.map((layerName) => (
          <ExperienceLayer key={layerName} name={layerName}>
            {layerName} content
          </ExperienceLayer>
        ))}
      </ExperienceStage>,
    )

    // Verify all aria-labels are present
    layers.forEach((layerName) => {
      expect(html).toContain(`aria-label="${layerName} layer"`)
    })

    // Extract z-index values in order they appear in markup
    const zIndexMatches = html.match(/style="z-index:(\d+)"/g) || []
    const zIndexValues = zIndexMatches.map((match) =>
      parseInt(match.match(/\d+/)![0], 10),
    )

    // Verify z-index values are in ascending order (1, 2, 3, 4, 5)
    const expectedZIndexes = layers.map((name) => EXPERIENCE_Z_INDEX[name])
    expect(zIndexValues).toEqual(expectedZIndexes)

    // Verify monotonic increase (each z-index > previous)
    for (let i = 1; i < zIndexValues.length; i++) {
      expect(zIndexValues[i]).toBeGreaterThan(zIndexValues[i - 1])
    }
  })

  it("preserves pointer-events-none on effects layer within full composition", () => {
    const html = renderToStaticMarkup(
      <ExperienceStage>
        <ExperienceLayer name="background">Background</ExperienceLayer>
        <ExperienceLayer name="actors">Actors</ExperienceLayer>
        <ExperienceLayer name="effects">Effects</ExperienceLayer>
        <ExperienceLayer name="hud">HUD</ExperienceLayer>
        <ExperienceLayer name="overlay">Overlay</ExperienceLayer>
      </ExperienceStage>,
    )

    // Verify effects layer element contains both aria-label and pointer-events-none
    // (flexible pattern: both attributes must be present in the effects layer tag,
    // independent of attribute order)
    expect(html).toContain('aria-label="effects layer"')
    expect(html).toContain("pointer-events-none")
    
    // Extract the specific effects div to ensure pointer-events-none is on the
    // effects layer specifically, not inherited from parent
    const effectsMatch = html.match(
      /<div[^>]*aria-label="effects layer"[^>]*>/,
    )
    expect(effectsMatch).toBeTruthy()
    expect(effectsMatch?.[0]).toContain("pointer-events-none")
  })
})
