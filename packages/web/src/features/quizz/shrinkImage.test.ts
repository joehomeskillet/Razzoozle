import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { shrinkImage } from "./shrinkImage"

const photo = (name: string, type: string, size: number) =>
  Object.defineProperty(new File(["x"], name, { type }), "size", { value: size })

// What this browser decodes and encodes. The real one runs in editor-media.spec.ts.
const browser = { width: 0, height: 0, alpha: 255, types: ["image/jpeg", "image/webp"], bytesPerPixel: 0.1, maxEdge: Infinity }
const encoded: { width: number; height: number; type: string; quality: number }[] = []

beforeEach(() => {
  Object.assign(browser, { width: 4032, height: 3024, alpha: 255, types: ["image/jpeg", "image/webp"], bytesPerPixel: 0.1, maxEdge: Infinity })
  encoded.length = 0
  vi.stubGlobal("Image", class {
    onload = () => {}
    onerror = () => {}
    get naturalWidth() { return browser.width }
    get naturalHeight() { return browser.height }
    set src(_url: string) { queueMicrotask(() => (browser.width ? this.onload() : this.onerror())) }
  })
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage() {},
          getImageData: () => ({ data: [0, 0, 0, 255, 0, 0, 0, browser.alpha] }),
        }),
        toBlob(done: (blob: Blob | null) => void, type: string, quality: number) {
          const { width, height } = canvas
          if (Math.max(width, height) > browser.maxEdge) return done(null)
          encoded.push({ width, height, type, quality })
          const blob = new Blob(["x"], { type: browser.types.includes(type) ? type : "image/png" })
          done(Object.defineProperty(blob, "size", { value: width * height * browser.bytesPerPixel }))
        },
      }
      return canvas
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

it("brings a large photo to 2560 pixels as JPEG", async () => {
  const { file, ...result } = await shrinkImage(photo("Foto.HEUTE.PNG", "image/png", 3_000_000))
  expect(result).toEqual({ width: 2560, height: 1920, shrunk: true })
  expect(file).toMatchObject({ name: "Foto.HEUTE.jpg", type: "image/jpeg" })
  expect(encoded).toEqual([{ width: 2560, height: 1920, type: "image/jpeg", quality: 0.85 }])
})

it("leaves a picture alone that is small enough", async () => {
  Object.assign(browser, { width: 2560, height: 1440 })
  const given = photo("a.png", "image/png", 8_000_000)
  expect(await shrinkImage(given)).toEqual({ file: given, width: 2560, height: 1440, shrunk: false })
  expect(encoded).toEqual([])
})

it("only encodes a picture anew that is merely too heavy", async () => {
  Object.assign(browser, { width: 1500, height: 2000 })
  expect(await shrinkImage(photo("a.jpg", "image/jpeg", 8_000_001))).toMatchObject({ width: 1500, height: 2000, shrunk: true })
})

it("keeps transparency, also in Safari, which writes no WebP", async () => {
  browser.alpha = 254
  expect((await shrinkImage(photo("a.png", "image/png", 10))).file).toMatchObject({ name: "a.webp", type: "image/webp" })
  browser.types = ["image/jpeg"]
  expect((await shrinkImage(photo("a.png", "image/png", 10))).file).toMatchObject({ name: "a.png", type: "image/png" })
})

it("goes on until the file fits", async () => {
  browser.bytesPerPixel = 2
  const { width, height } = await shrinkImage(photo("a.jpg", "image/jpeg", 20_000_000))
  expect(width * height * 2).toBeLessThanOrEqual(8_000_000)
  expect(encoded.map((step) => step.width)).toEqual([2560, 1920])
})

it("tries smaller sizes when the browser cannot write a large one", async () => {
  browser.maxEdge = 1500
  expect(await shrinkImage(photo("a.jpg", "image/jpeg", 10))).toMatchObject({ width: 1440, height: 1080, shrunk: true })
})

it("keeps the size of a picture it can read but not write", async () => {
  const given = photo("a.jpg", "image/jpeg", 10)
  browser.maxEdge = 0
  expect(await shrinkImage(given)).toEqual({ file: given, width: 4032, height: 3024, shrunk: false })

  vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) })
  expect(await shrinkImage(given)).toEqual({ file: given, width: 4032, height: 3024, shrunk: false })
})

it("hands back a file it cannot read without a size", async () => {
  const given = photo("a.jpg", "image/jpeg", 10)
  browser.width = 0
  expect(await shrinkImage(given)).toEqual({ file: given, width: 0, height: 0, shrunk: false })
})
