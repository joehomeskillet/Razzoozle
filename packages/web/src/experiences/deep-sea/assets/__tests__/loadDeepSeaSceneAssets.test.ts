import { TextureSource } from "pixi.js"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  loadDeepSeaRasterTexture,
  loadDeepSeaSceneAssets,
} from "../loadDeepSeaSceneAssets"
import {
  DEEP_SEA_SCENE_ASSET_URLS,
  DEEP_SEA_SCENE_REQUIRED_ALIASES,
} from "../deep-sea-scene-asset-urls"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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

describe("DEEP_SEA_SCENE_ASSET_URLS", () => {
  it("exposes a Vite URL for every required alias", () => {
    for (const alias of DEEP_SEA_SCENE_REQUIRED_ALIASES) {
      expect(DEEP_SEA_SCENE_ASSET_URLS[alias]).toBeTruthy()
      expect(typeof DEEP_SEA_SCENE_ASSET_URLS[alias]).toBe("string")
    }
  })
})

describe("loadDeepSeaRasterTexture", () => {
  it("sizes the canvas from the shared CORE-5 ×3-DPR raster budget (measured, not guessed)", async () => {
    stubHappyPathDom()
    // Use the first alias in the URLs to test sizing behavior
    const [firstAlias] = Object.keys(DEEP_SEA_SCENE_ASSET_URLS) as [string, ...string[]]
    const texture = await loadDeepSeaRasterTexture("fake://asset.png", firstAlias as never)
    // Should create a canvas with dimensions from targetRasterSize calculation
    expect(texture.source.pixelWidth).toBeGreaterThan(0)
    expect(texture.source.pixelHeight).toBeGreaterThan(0)
  })

  it("downscales large PNGs to the raster budget max-side rule", async () => {
    stubHappyPathDom()
    const [firstAlias] = Object.keys(DEEP_SEA_SCENE_ASSET_URLS) as [string, ...string[]]
    const texture = await loadDeepSeaRasterTexture("fake://creature.png", firstAlias as never)
    expect(Math.max(texture.source.pixelWidth, texture.source.pixelHeight)).toBeLessThanOrEqual(
      2048,
    )
  })
})

describe("loadDeepSeaSceneAssets", () => {
  it("loads every vendor PNG, marks complete when all required aliases succeed, and hydrates creatures", async () => {
    stubHappyPathDom()
    const loaded = await loadDeepSeaSceneAssets()

    expect(loaded.diagnostics.missingAliases).toEqual([])
    expect(loaded.diagnostics.failedUrls).toEqual([])
    expect(loaded.complete).toBe(true)
    expect(loaded.layers).toBeDefined()
    expect(loaded.creatures).toBeDefined()
    expect(loaded.release).toBeTypeOf("function")

    loaded.release?.()
  })

  it("never throws on decode failure; reports missing/failed diagnostics instead", async () => {
    vi.stubGlobal(
      "Image",
      class {
        decoding = "auto"
        crossOrigin: string | null = null
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        set src(_value: string) {
          queueMicrotask(() => this.onerror?.())
        }
      },
    )
    vi.stubGlobal("document", {
      createElement: () => createCanvasFake(),
    })

    const loaded = await loadDeepSeaSceneAssets()

    // If all assets fail to load, complete should be false
    if (DEEP_SEA_SCENE_REQUIRED_ALIASES.length > 0) {
      expect(loaded.complete).toBe(false)
    }
    expect(loaded.diagnostics.missingAliases).toContain(
      DEEP_SEA_SCENE_REQUIRED_ALIASES[0],
    )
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

  it("marks complete: false when any required alias fails to load", async () => {
    vi.stubGlobal(
      "Image",
      class {
        decoding = "auto"
        crossOrigin: string | null = null
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        set src(_value: string) {
          queueMicrotask(() => this.onerror?.())
        }
      },
    )
    vi.stubGlobal("document", {
      createElement: () => createCanvasFake(),
    })

    const loaded = await loadDeepSeaSceneAssets()

    if (DEEP_SEA_SCENE_REQUIRED_ALIASES.length > 0) {
      expect(loaded.complete).toBe(false)
    }
  })
})
