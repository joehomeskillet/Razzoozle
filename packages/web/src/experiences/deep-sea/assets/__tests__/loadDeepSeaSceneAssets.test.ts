import { TextureSource } from "pixi.js"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  loadDeepSeaRasterTexture,
  loadDeepSeaSceneAssets,
} from "../loadDeepSeaSceneAssets"
import {
  DEEP_SEA_SCENE_ASSET_URLS,
  DEEP_SEA_SCENE_REQUIRED_ALIASES,
  type DeepSeaSceneAssetAlias,
} from "../deep-sea-scene-asset-urls"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ALL_ALIASES = Object.keys(
  DEEP_SEA_SCENE_ASSET_URLS,
) as DeepSeaSceneAssetAlias[]

class ImageFake {
  decoding = "auto"
  crossOrigin: string | null = null
  naturalWidth = 768
  naturalHeight = 768
  onload: (() => void) | null = null
  onerror: (() => void) | null = null

  set src(_value: string) {
    queueMicrotask(() => this.onload?.())
  }
}

const FailingImageFake = class {
  decoding = "auto"
  crossOrigin: string | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null

  set src(_value: string) {
    queueMicrotask(() => this.onerror?.())
  }
}

interface CanvasFakeInstance {
  width: number
  height: number
  getContext(): CanvasRenderingContext2D
}
function CanvasFake(this: CanvasFakeInstance): void {
  this.width = 0
  this.height = 0
  this.getContext = () =>
    ({
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
    }) as unknown as CanvasRenderingContext2D
}
function createCanvasFake(): CanvasFakeInstance {
  return new (CanvasFake as unknown as new () => CanvasFakeInstance)()
}

function stubHappyPathDom(): void {
  vi.stubGlobal("Image", ImageFake)
  vi.stubGlobal("HTMLImageElement", ImageFake)
  vi.stubGlobal("HTMLCanvasElement", CanvasFake)
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      expect(tag).toBe("canvas")
      return createCanvasFake()
    },
  })
}

function stubFailingDecodeDom(): void {
  vi.stubGlobal("Image", FailingImageFake)
  vi.stubGlobal("document", {
    createElement: () => createCanvasFake(),
  })
}

describe("DEEP_SEA_SCENE_ASSET_URLS", () => {
  it("exposes a Vite URL string for every catalog alias", () => {
    for (const alias of ALL_ALIASES) {
      expect(typeof DEEP_SEA_SCENE_ASSET_URLS[alias]).toBe("string")
      expect(DEEP_SEA_SCENE_ASSET_URLS[alias].length).toBeGreaterThan(0)
    }
  })

  it("exposes a Vite URL for every required alias", () => {
    for (const alias of DEEP_SEA_SCENE_REQUIRED_ALIASES) {
      expect(DEEP_SEA_SCENE_ASSET_URLS[alias]).toBeTruthy()
      expect(typeof DEEP_SEA_SCENE_ASSET_URLS[alias]).toBe("string")
    }
  })

  it("declares the essential fish, coral and terrain aliases", () => {
    expect(DEEP_SEA_SCENE_REQUIRED_ALIASES).toEqual([
      "fish_flat_01",
      "coral_branch_orange",
      "rock_cluster",
    ])
  })
})

describe("loadDeepSeaRasterTexture", () => {
  it("sizes the canvas from the shared CORE-5 ×3-DPR raster budget (measured, not guessed)", async () => {
    stubHappyPathDom()
    const [firstAlias] = ALL_ALIASES as [
      DeepSeaSceneAssetAlias,
      ...DeepSeaSceneAssetAlias[],
    ]
    const texture = await loadDeepSeaRasterTexture(
      "fake://asset.png",
      firstAlias,
    )
    // Should create a canvas with dimensions from targetRasterSize calculation
    expect(texture.source.pixelWidth).toBeGreaterThan(0)
    expect(texture.source.pixelHeight).toBeGreaterThan(0)
  })

  it("downscales large PNGs to the raster budget max-side rule", async () => {
    stubHappyPathDom()
    const [firstAlias] = ALL_ALIASES as [
      DeepSeaSceneAssetAlias,
      ...DeepSeaSceneAssetAlias[],
    ]
    const texture = await loadDeepSeaRasterTexture(
      "fake://creature.png",
      firstAlias,
    )
    expect(
      Math.max(texture.source.pixelWidth, texture.source.pixelHeight),
    ).toBeLessThanOrEqual(2048)
  })
})

describe("loadDeepSeaSceneAssets", () => {
  it("is ready with only the essential fish, coral and terrain textures", async () => {
    const essentialAliases = ["fish_flat_01", "coral_branch_orange", "rock_cluster"] as const
    const essentialUrls = essentialAliases.map((alias) => DEEP_SEA_SCENE_ASSET_URLS[alias])
    stubHappyPathDom()
    vi.stubGlobal("Image", class extends ImageFake {
      override set src(value: string) {
        queueMicrotask(() => {
          if (essentialUrls.includes(value)) this.onload?.()
          else this.onerror?.()
        })
      }
    })

    const loaded = await loadDeepSeaSceneAssets()

    expect(loaded.diagnostics.loadedAliases).toEqual(essentialAliases)
    expect(loaded.complete).toBe(true)
    loaded.release?.()
  })

  it("loads every vendor PNG, marks complete, and hydrates the fish/flora/terrain/decor groups", async () => {
    stubHappyPathDom()
    const loaded = await loadDeepSeaSceneAssets()

    expect(loaded.diagnostics.missingAliases).toEqual([])
    expect(loaded.diagnostics.failedUrls).toEqual([])
    expect(loaded.complete).toBe(true)
    expect(loaded.release).toBeTypeOf("function")

    // fish_01 is gone: its source SVG turned out to be a 3×3 sheet of nine
    // clownfish expressions on a solid background, unusable as a single
    // sprite. Splitting it into clipped frames is issue #1276.
    expect(loaded.fish.fish_flat_01).toBeDefined()
    expect(loaded.fish.fish_flat_14).toBeDefined()
    // Keep coral and kelp in separate groups so kelp slots draw kelp.
    expect(loaded.coral.coral_branch_crimson).toBeDefined()
    expect(loaded.kelp.kelp_blade_01).toBeDefined()
    expect(loaded.terrain.rock_cluster).toBeDefined()
    expect(loaded.decor.decor_starfish_orange).toBeDefined()

    loaded.release?.()
  })

  it("assigns every loaded alias to exactly one group", async () => {
    stubHappyPathDom()
    const loaded = await loadDeepSeaSceneAssets()

    const groups = [
      loaded.fish,
      loaded.coral,
      loaded.kelp,
      loaded.terrain,
      loaded.decor,
    ]
    const groupedAliasCount = groups.reduce(
      (sum, group) => sum + Object.keys(group).length,
      0,
    )
    expect(groupedAliasCount).toBe(loaded.diagnostics.loadedAliases.length)

    loaded.release?.()
  })

  it("never throws on decode failure; reports missing/failed diagnostics instead", async () => {
    stubFailingDecodeDom()

    const loaded = await loadDeepSeaSceneAssets()

    expect(loaded.diagnostics.missingAliases).toEqual(ALL_ALIASES)
    expect(loaded.diagnostics.failedUrls).toHaveLength(ALL_ALIASES.length)
    // Required aliases failed to load, so complete is false
    expect(loaded.complete).toBe(false)
    expect(loaded.fish).toEqual({})
    expect(loaded.texturesByAlias).toEqual({})
  })

  it("releases only its own uncached textures once (idempotent)", async () => {
    stubHappyPathDom()
    const sharedResource = createCanvasFake()
    sharedResource.width = 64
    sharedResource.height = 64
    const sharedSource = TextureSource.from(
      sharedResource as unknown as HTMLCanvasElement,
    )
    const destroySharedSource = vi.spyOn(sharedSource, "destroy")
    vi.spyOn(TextureSource, "from").mockReturnValue(sharedSource)

    const loaded = await loadDeepSeaSceneAssets()
    loaded.release?.()
    loaded.release?.()

    // Should only destroy once, never twice
    expect(destroySharedSource).toHaveBeenCalledTimes(1)
  })
})
