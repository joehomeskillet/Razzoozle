/**
 * AssetPlantView contract tests (Fluent-derived production plant path).
 * Node env + real Pixi Containers/Sprites; no WebGL Application required.
 */

import { Container, Graphics, Sprite, Texture } from "pixi.js"
import { describe, expect, it } from "vitest"

import {
  plantMacroStageForGrowth,
  TEAM_PLANT_KEYS,
  type PlantStageTextures,
} from "../../assets/loadGardenSceneAssets"
import { AssetPlantView } from "../AssetPlantView"

function makeTexture(label: string): Texture {
  return new Texture({ source: Texture.WHITE.source, label })
}

function makeStages(prefix = "plant"): PlantStageTextures {
  return {
    seedling: makeTexture(`${prefix}-seedling`),
    sprout: makeTexture(`${prefix}-sprout`),
    bud: makeTexture(`${prefix}-bud`),
    halfBloom: makeTexture(`${prefix}-half-bloom`),
    fullBloom: makeTexture(`${prefix}-full-bloom`),
  }
}

function makePlantWithPot(prefix = "plant") {
  const stages = makeStages(prefix)
  const potTexture = makeTexture(`${prefix}-pot`)
  const options = { stages, potTexture, reducedMotion: true }
  return {
    plant: new AssetPlantView(options),
    potTexture,
    stages,
  }
}

function requireSprite(root: Container, label: string): Sprite {
  const child = root.getChildByLabel(label, true)
  expect(child, label).toBeInstanceOf(Sprite)
  if (!(child instanceof Sprite)) {
    throw new Error(`expected ${label} to be a Sprite`)
  }
  return child
}

function descendants(root: Container): Container[] {
  const result: Container[] = []
  const visit = (parent: Container): void => {
    for (const child of parent.children) {
      result.push(child)
      visit(child)
    }
  }
  visit(root)
  return result
}

/** Locates a descendant Sprite carrying a specific texture (crossfade probe). */
function findSpriteWithTexture(
  root: Container,
  texture: Texture,
  exclude?: Sprite,
): Sprite | undefined {
  return descendants(root).find(
    (node): node is Sprite =>
      node instanceof Sprite && node !== exclude && node.texture === texture,
  )
}

/** One PixiJS ticker.deltaTime unit (~1 at 60fps, matching GardenScene's
 * `plant.update(ticker.deltaTime)` call site). Tests advance time only
 * through repeated `update(FRAME_DELTA)` calls — never real timers. */
const FRAME_DELTA = 1

function stepFrames(plant: AssetPlantView, frames: number): void {
  for (let i = 0; i < frames; i += 1) plant.update(FRAME_DELTA)
}

describe("TEAM_PLANT_KEYS", () => {
  it("maps team slots 0-3 to the fixed species order", () => {
    expect([...TEAM_PLANT_KEYS]).toEqual(["violet", "blue", "orange", "green"])
  })
})

describe("plantMacroStageForGrowth", () => {
  it.each([
    [0, "seedling"],
    [1, "seedling"],
    [2, "sprout"],
    [3, "sprout"],
    [4, "sprout"],
    [5, "bud"],
    [6, "bud"],
    [7, "halfBloom"],
    [8, "halfBloom"],
    [9, "fullBloom"],
    [10, "fullBloom"],
  ] as const)("growth %i -> %s", (growth, expected) => {
    expect(plantMacroStageForGrowth(growth)).toBe(expected)
  })

  it("clamps out-of-range values", () => {
    expect(plantMacroStageForGrowth(-3)).toBe("seedling")
    expect(plantMacroStageForGrowth(99)).toBe("fullBloom")
  })
})

describe("AssetPlantView", () => {
  it("keeps the same root container across stage changes", () => {
    const plant = new AssetPlantView({ stages: makeStages() })
    const root = plant.root
    plant.setGrowthStage(1)
    plant.setGrowthStage(5)
    plant.setGrowthStage(9)
    plant.setGrowthStage(10)
    expect(plant.root).toBe(root)
  })

  it("swaps distinct stage textures on one stable sprite", () => {
    const stages = makeStages()
    const plant = new AssetPlantView({ stages })
    const sprite = requireSprite(plant.root, "plant-sprite")

    const stableSprite = sprite
    for (const [growth, expected] of [
      [1, stages.seedling],
      [2, stages.sprout],
      [5, stages.bud],
      [7, stages.halfBloom],
      [9, stages.fullBloom],
    ] as const) {
      plant.setGrowthStage(growth)
      expect(requireSprite(plant.root, "plant-sprite")).toBe(stableSprite)
      expect(sprite.texture).toBe(expected)
      expect(sprite.visible).toBe(true)
    }
  })

  it("hides the sprite at growth 0, shows it from growth 1", () => {
    const plant = new AssetPlantView({ stages: makeStages() })
    const sprite = requireSprite(plant.root, "plant-sprite")
    plant.setGrowthStage(0)
    expect(sprite.visible).toBe(false)
    plant.setGrowthStage(1)
    expect(sprite.visible).toBe(true)
  })

  it("never applies a team tint to the full-color sprite", () => {
    const plant = new AssetPlantView({ stages: makeStages() })
    plant.setGrowthStage(10)
    const sprite = requireSprite(plant.root, "plant-sprite")
    expect(sprite.tint).toBe(0xffffff)
  })

  it("advances the macro stage with growth", () => {
    const plant = new AssetPlantView({ stages: makeStages() })
    expect(plant.getMacroStage()).toBe("seedling")
    plant.setGrowthStage(3)
    expect(plant.getMacroStage()).toBe("sprout")
    plant.setGrowthStage(5)
    expect(plant.getMacroStage()).toBe("bud")
    plant.setGrowthStage(8)
    expect(plant.getMacroStage()).toBe("halfBloom")
    plant.setGrowthStage(10)
    expect(plant.getMacroStage()).toBe("fullBloom")
  })

  it("reducedMotion settles the transition immediately without update ticks", () => {
    const plant = new AssetPlantView({
      stages: makeStages(),
      reducedMotion: true,
    })
    plant.setGrowthStage(10)
    // No update() call — with reducedMotion the transition is already done.
    const sprite = requireSprite(plant.root, "plant-sprite")
    expect(sprite.alpha).toBe(1)
  })

  it("uses stable semantic pot and body sprites in render order", () => {
    const { plant } = makePlantWithPot()
    const pot = requireSprite(plant.root, "plant-pot-sprite")
    const body = requireSprite(plant.root, "plant-sprite")

    expect(plant.root.children.indexOf(pot)).toBeLessThan(
      plant.root.children.indexOf(body),
    )
  })

  it("contains no face sprite in the high-quality path", () => {
    const { plant } = makePlantWithPot()
    plant.setGrowthStage(10)

    const faceSprites = plant.root
      .getChildrenByLabel(/face/i, true)
      .filter((child) => child instanceof Sprite)
    expect(faceSprites).toEqual([])
  })

  it("uses no Graphics parts for the pot or plant body", () => {
    const { plant } = makePlantWithPot()
    plant.setGrowthStage(10)

    expect(
      descendants(plant.root).filter((node) => node instanceof Graphics),
    ).toEqual([])
  })

  it("hides the pot at growth 0 and shows it at every visible stage", () => {
    const { plant } = makePlantWithPot()
    const pot = requireSprite(plant.root, "plant-pot-sprite")

    expect(pot.visible).toBe(false)
    for (let growth = 1; growth <= 10; growth += 1) {
      plant.setGrowthStage(growth)
      expect(pot.visible, `growth ${growth}`).toBe(true)
    }
  })

  it("keeps pot identity and transform stable while the body grows", () => {
    const { plant, stages } = makePlantWithPot()
    const root = plant.root
    const pot = requireSprite(root, "plant-pot-sprite")
    const body = requireSprite(root, "plant-sprite")
    plant.setGrowthStage(1)

    const stableRootTransform = {
      pivotX: root.pivot.x,
      pivotY: root.pivot.y,
      scaleX: root.scale.x,
      scaleY: root.scale.y,
      x: root.position.x,
      y: root.position.y,
    }
    const stablePotTransform = {
      anchorX: pot.anchor.x,
      anchorY: pot.anchor.y,
      scaleX: pot.scale.x,
      scaleY: pot.scale.y,
      x: pot.position.x,
      y: pot.position.y,
    }
    const stableBody = body
    const stableBodyAnchor = { x: body.anchor.x, y: body.anchor.y }
    const initialBodyScale = body.scale.x
    const initialBodyTexture = body.texture

    for (const growth of [5, 8, 10]) {
      plant.setGrowthStage(growth)
      expect(plant.root, `growth ${growth}`).toBe(root)
      expect(requireSprite(root, "plant-pot-sprite"), `growth ${growth}`).toBe(
        pot,
      )
      expect(requireSprite(root, "plant-sprite"), `growth ${growth}`).toBe(
        stableBody,
      )
      expect(
        { x: body.anchor.x, y: body.anchor.y },
        `body anchor growth ${growth}`,
      ).toEqual(stableBodyAnchor)
      expect(
        {
          pivotX: root.pivot.x,
          pivotY: root.pivot.y,
          scaleX: root.scale.x,
          scaleY: root.scale.y,
          x: root.position.x,
          y: root.position.y,
        },
        `root growth ${growth}`,
      ).toEqual(stableRootTransform)
      expect(
        {
          anchorX: pot.anchor.x,
          anchorY: pot.anchor.y,
          scaleX: pot.scale.x,
          scaleY: pot.scale.y,
          x: pot.position.x,
          y: pot.position.y,
        },
        `pot growth ${growth}`,
      ).toEqual(stablePotTransform)
    }

    expect(body.scale.x).toBeGreaterThan(initialBodyScale)
    expect(body.texture).not.toBe(initialBodyTexture)
    expect(body.texture).toBe(stages.fullBloom)
  })

  it("destroy is idempotent", () => {
    const { plant } = makePlantWithPot()
    plant.setGrowthStage(10)
    requireSprite(plant.root, "plant-pot-sprite")
    plant.destroy()
    expect(() => plant.destroy()).not.toThrow()
  })

  it("does not destroy shared loaded textures with the view", () => {
    const { plant, potTexture, stages } = makePlantWithPot("shared")
    plant.setGrowthStage(10)
    expect(requireSprite(plant.root, "plant-pot-sprite").texture).toBe(
      potTexture,
    )

    plant.destroy()

    for (const texture of [...Object.values(stages), potTexture]) {
      expect(texture.destroyed, texture.label).toBe(false)
    }
  })

  // --- WP-MOTION contract: idle sway, spring stage-change, crossfade -------

  describe("idle sway (motion contract #1)", () => {
    it("keeps animating after the stage transition has already settled (no early-out)", () => {
      const plant = new AssetPlantView({ stages: makeStages() })
      plant.setGrowthStage(1) // seedling: same macro as construction, transition already settled
      const sprite = requireSprite(plant.root, "plant-sprite")

      const seenRotations = new Set<number>()
      for (let frame = 0; frame < 90; frame += 1) {
        plant.update(FRAME_DELTA)
        seenRotations.add(sprite.rotation)
      }

      expect(seenRotations.size).toBeGreaterThan(1)
    })

    it("bounds sway rotation and skew within the contract limits", () => {
      const plant = new AssetPlantView({ stages: makeStages() })
      plant.setGrowthStage(10) // fullBloom: largest sway amplitude tier
      const sprite = requireSprite(plant.root, "plant-sprite")
      stepFrames(plant, 40) // let the spring transition settle first

      for (let frame = 0; frame < 180; frame += 1) {
        plant.update(FRAME_DELTA)
        expect(
          Math.abs(sprite.rotation),
          `frame ${frame} rotation`,
        ).toBeLessThanOrEqual(0.045)
        expect(
          Math.abs(sprite.skew.x),
          `frame ${frame} skew.x`,
        ).toBeLessThanOrEqual(0.02)
      }
    })

    it("scales sway amplitude with the macro stage (seedling ~40% of full bloom)", () => {
      const seedlingPlant = new AssetPlantView({ stages: makeStages("seed") })
      const bloomPlant = new AssetPlantView({ stages: makeStages("bloom") })
      seedlingPlant.setGrowthStage(1) // seedling, no macro transition to settle
      bloomPlant.setGrowthStage(10) // fullBloom, triggers a macro transition

      const seedlingSprite = requireSprite(seedlingPlant.root, "plant-sprite")
      const bloomSprite = requireSprite(bloomPlant.root, "plant-sprite")

      // Warm both instances through the same tick count so their internal
      // clocks stay aligned, and let bloomPlant's spring transition settle.
      for (let frame = 0; frame < 60; frame += 1) {
        seedlingPlant.update(FRAME_DELTA)
        bloomPlant.update(FRAME_DELTA)
      }

      const ratios: number[] = []
      for (let frame = 0; frame < 120; frame += 1) {
        seedlingPlant.update(FRAME_DELTA)
        bloomPlant.update(FRAME_DELTA)
        if (Math.abs(bloomSprite.rotation) > 1e-4) {
          ratios.push(seedlingSprite.rotation / bloomSprite.rotation)
        }
      }

      expect(ratios.length).toBeGreaterThan(20)
      const avgRatio = ratios.reduce((sum, r) => sum + r, 0) / ratios.length
      expect(avgRatio).toBeCloseTo(0.4, 1)
    })

    it("gives instances with a different swayPhase distinct rotation at the same simulated instant", () => {
      const plantA = new AssetPlantView({
        stages: makeStages("a"),
        swayPhase: 0,
      })
      const plantB = new AssetPlantView({
        stages: makeStages("b"),
        swayPhase: 1.7,
      })
      plantA.setGrowthStage(10)
      plantB.setGrowthStage(10)
      const spriteA = requireSprite(plantA.root, "plant-sprite")
      const spriteB = requireSprite(plantB.root, "plant-sprite")

      let sawDifference = false
      for (let frame = 0; frame < 120; frame += 1) {
        plantA.update(FRAME_DELTA)
        plantB.update(FRAME_DELTA)
        if (Math.abs(spriteA.rotation - spriteB.rotation) > 1e-4) {
          sawDifference = true
          break
        }
      }

      expect(sawDifference).toBe(true)
    })
  })

  describe("spring stage-change (motion contract #2)", () => {
    it("overshoots the settled scale on a macro transition, then eases back within ~1.5s", () => {
      const springPlant = new AssetPlantView({ stages: makeStages("spring") })
      const settledReference = new AssetPlantView({
        stages: makeStages("ref"),
        reducedMotion: true,
      })
      springPlant.setGrowthStage(10)
      settledReference.setGrowthStage(10)

      const springSprite = requireSprite(springPlant.root, "plant-sprite")
      const referenceScale = requireSprite(
        settledReference.root,
        "plant-sprite",
      ).scale.x

      springPlant.update(FRAME_DELTA) // one frame into the transition
      const earlyScale = springSprite.scale.x
      expect(
        Math.abs(earlyScale - referenceScale),
        "should still be mid-transition shortly after the macro change",
      ).toBeGreaterThan(0.5)

      let maxScale = springSprite.scale.x
      let sawScaleDropAfterPeak = false
      for (let frame = 0; frame < 90; frame += 1) {
        // ~1.5s total, well past the ~520ms nominal spring duration
        springPlant.update(FRAME_DELTA)
        if (springSprite.scale.x > maxScale) {
          maxScale = springSprite.scale.x
        } else if (springSprite.scale.x < maxScale) {
          sawScaleDropAfterPeak = true
        }
      }

      expect(
        maxScale,
        "expected the scale to overshoot the settled value",
      ).toBeGreaterThan(referenceScale)
      expect(maxScale).toBeLessThanOrEqual(referenceScale * 1.06)
      expect(
        sawScaleDropAfterPeak,
        "scale should pendulum back down after the peak, not ramp monotonically",
      ).toBe(true)

      const relativeError =
        Math.abs(springSprite.scale.x - referenceScale) / referenceScale
      expect(
        relativeError,
        "settled scale should converge to the reduced-motion reference",
      ).toBeLessThan(0.01)
    })
  })

  describe("crossfade (motion contract #3)", () => {
    it("fades the outgoing texture out on a second sprite while the incoming one fades in", () => {
      const stages = makeStages()
      const plant = new AssetPlantView({ stages })
      plant.setGrowthStage(1) // seedling, no transition yet
      const mainSprite = requireSprite(plant.root, "plant-sprite")
      expect(mainSprite.texture).toBe(stages.seedling)

      plant.setGrowthStage(2) // macro change: seedling -> sprout, triggers crossfade
      expect(mainSprite.texture).toBe(stages.sprout)

      const outgoing = findSpriteWithTexture(
        plant.root,
        stages.seedling,
        mainSprite,
      )
      expect(outgoing, "expected an outgoing crossfade sprite").toBeDefined()
      expect(outgoing?.visible).toBe(true)

      const outgoingAlphaStart = outgoing!.alpha
      const incomingAlphaStart = mainSprite.alpha
      stepFrames(plant, 15)

      expect(outgoing!.alpha).toBeLessThan(outgoingAlphaStart)
      expect(mainSprite.alpha).toBeGreaterThan(incomingAlphaStart)
    })

    it("does not restart the incoming sprite's fade at the legacy 0.5 alpha", () => {
      const stages = makeStages()
      const plant = new AssetPlantView({ stages })
      plant.setGrowthStage(1)
      const mainSprite = requireSprite(plant.root, "plant-sprite")

      plant.setGrowthStage(2) // macro change, no update() ticks yet
      expect(mainSprite.alpha).not.toBe(0.5)
    })
  })

  describe("reducedMotion (motion contract #4)", () => {
    it("suppresses rotation, skew, overshoot, and crossfade; swaps texture immediately at alpha 1", () => {
      const stages = makeStages()
      const plant = new AssetPlantView({ stages, reducedMotion: true })
      plant.setGrowthStage(1)
      plant.setGrowthStage(10) // seedling -> fullBloom macro jump
      const sprite = requireSprite(plant.root, "plant-sprite")

      expect(sprite.texture).toBe(stages.fullBloom)
      expect(sprite.alpha).toBe(1)
      expect(sprite.rotation).toBe(0)
      expect(sprite.skew.x).toBe(0)

      const outgoing = findSpriteWithTexture(
        plant.root,
        stages.seedling,
        sprite,
      )
      expect(
        outgoing,
        "reducedMotion must not spawn a crossfade sprite",
      ).toBeUndefined()

      const settledScale = sprite.scale.x
      for (let frame = 0; frame < 60; frame += 1) {
        plant.update(FRAME_DELTA)
        expect(sprite.rotation, `frame ${frame}`).toBe(0)
        expect(sprite.skew.x, `frame ${frame}`).toBe(0)
        expect(sprite.scale.x, `frame ${frame}`).toBe(settledScale)
      }
    })
  })

  describe("growth stage 0 (motion contract #5)", () => {
    it("keeps the pot and plant hidden with no sway applied at growth 0", () => {
      const stages = makeStages()
      const potTexture = makeTexture("stage0-pot")
      const plant = new AssetPlantView({ stages, potTexture })
      const pot = requireSprite(plant.root, "plant-pot-sprite")
      const sprite = requireSprite(plant.root, "plant-sprite")

      expect(pot.visible).toBe(false)
      expect(sprite.visible).toBe(false)

      for (let frame = 0; frame < 60; frame += 1) {
        plant.update(FRAME_DELTA)
        expect(sprite.rotation, `frame ${frame}`).toBe(0)
        expect(sprite.skew.x, `frame ${frame}`).toBe(0)
        expect(sprite.visible, `frame ${frame}`).toBe(false)
        expect(pot.visible, `frame ${frame}`).toBe(false)
      }
    })
  })

  describe("destroy cleanup (motion contract #6)", () => {
    it("destroys both the main sprite and an in-flight crossfade sprite", () => {
      const stages = makeStages()
      const plant = new AssetPlantView({ stages })
      plant.setGrowthStage(1)
      plant.setGrowthStage(2) // macro change: spawns an outgoing crossfade sprite
      const sprite = requireSprite(plant.root, "plant-sprite")
      const outgoing = findSpriteWithTexture(
        plant.root,
        stages.seedling,
        sprite,
      )
      expect(
        outgoing,
        "expected an in-flight outgoing crossfade sprite",
      ).toBeDefined()

      plant.destroy()

      expect(sprite.destroyed).toBe(true)
      expect(outgoing?.destroyed).toBe(true)
    })
  })
})
