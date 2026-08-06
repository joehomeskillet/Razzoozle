import { TextureSource } from "pixi.js"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  loadPyramidRasterTexture,
  loadPyramidSceneAssets,
} from "../loadPyramidSceneAssets"
import {
  PYRAMID_SCENE_ASSET_URLS,
  PYRAMID_SCENE_REQUIRED_ALIASES,
} from "../pyramid-scene-asset-urls"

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

describe("PYRAMID_SCENE_ASSET_URLS", () => {
  it("exposes a Vite URL for every required alias", () => {
    for (const alias of PYRAMID_SCENE_REQUIRED_ALIASES) {
      expect(PYRAMID_SCENE_ASSET_URLS[alias]).toBeTruthy()
      expect(typeof PYRAMID_SCENE_ASSET_URLS[alias]).toBe("string")
    }
  })
})

describe("loadPyramidRasterTexture", () => {
  it("sizes the canvas from the shared CORE-5 ×3-DPR raster budget (measured, not guessed)", async () => {
    stubHappyPathDom()
    const texture = await loadPyramidRasterTexture(
      "fake://glyph.png",
      "glyph_quetzalcoatl_symbol_01",
    )
    // glyph_ budget entry: maxSide = min(256*3, 2048) = 768; source is 768x768.
    expect(texture.source.pixelWidth).toBe(768)
    expect(texture.source.pixelHeight).toBe(768)
  })

  it("downscales a figure PNG to the generic 512 max-side fallback rule", async () => {
    stubHappyPathDom()
    const texture = await loadPyramidRasterTexture(
      "fake://figure.png",
      "figure_climber_pose_01",
    )
    expect(Math.max(texture.source.pixelWidth, texture.source.pixelHeight)).toBe(512)
  })
})

describe("loadPyramidSceneAssets", () => {
  it("loads every vendor PNG, marks complete, and hydrates layers + figures", async () => {
    stubHappyPathDom()
    const loaded = await loadPyramidSceneAssets()

    expect(loaded.diagnostics.missingAliases).toEqual([])
    expect(loaded.diagnostics.failedUrls).toEqual([])
    expect(loaded.complete).toBe(true)
    expect(loaded.layers.glyphMotif).toBeDefined()
    expect(loaded.figures.climberPose).toBeDefined()
    expect(loaded.figures.chiefDancer).toBeDefined()
    expect(loaded.figures.rainDancer).toBeDefined()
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

    const loaded = await loadPyramidSceneAssets()

    expect(loaded.complete).toBe(false)
    expect(loaded.diagnostics.missingAliases).toContain(
      "glyph_quetzalcoatl_symbol_01",
    )
    expect(loaded.layers.glyphMotif).toBeUndefined()
  })

  it("releases only its own uncached textures once", async () => {
    stubHappyPathDom()
    const sharedResource = createCanvasFake()
    sharedResource.width = 64
    sharedResource.height = 64
    const sharedSource = TextureSource.from(
      sharedResource as unknown as HTMLCanvasElement,
    )
    const destroySharedSource = vi.spyOn(sharedSource, "destroy")
    vi.spyOn(TextureSource, "from").mockReturnValue(sharedSource)

    const loaded = await loadPyramidSceneAssets()
    loaded.release?.()
    loaded.release?.()

    expect(destroySharedSource).toHaveBeenCalledTimes(1)
  })
})
