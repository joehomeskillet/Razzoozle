// Presenter Bundle Isolation — regression guard for player route.
//
// Issue #922: Player-facing $gameId.tsx MUST NOT import ParticleCanvas,
// EffectRegistry, or attachParticleCanvas. These are presenter-side only.
// This test verifies the presence constraint via source-text scanning (no
// import graph introspection, same pattern as seed-verifications in WP-43).
//
// Rationale: ParticleCanvas / EffectRegistry are heavy (GPU state, WebGL,
// event listener cycles). The player presenter should never bundle these
// dependencies (they increase payload + risk of bugs from shared state
// between player HUD and canvas lifecycle).

import { describe, expect, it } from "vitest"
import * as fs from "fs"
import * as path from "path"

const FORBIDDEN_IMPORTS = [
  "experiences/shared/effects/ParticleCanvas",
  "experiences/shared/effects/EffectRegistry",
  "attachParticleCanvas",
]

describe("Player route presenter bundle isolation", () => {
  it("does not import ParticleCanvas, EffectRegistry, or attachParticleCanvas", () => {
    const routeFile = path.resolve(
      __dirname,
      "../$gameId.tsx",
    )
    const content = fs.readFileSync(routeFile, "utf-8")

    FORBIDDEN_IMPORTS.forEach((forbidden) => {
      expect(
        content,
        `Player route must not import ${forbidden}`,
      ).not.toMatch(new RegExp(forbidden.replace(/\//g, "\\/")))
    })
  })
})
