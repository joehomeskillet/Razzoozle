/**
 * GardenWeatherController tests (WP-SEASON-1B rain/snow/thunderstorm).
 */

import { Container, Graphics, Sprite } from "pixi.js"
import { describe, expect, it, vi } from "vitest"

import { GardenWeatherController } from "../GardenWeatherController"
import {
  RAIN_DROP_COUNTS,
  SNOW_FLAKE_COUNTS,
  THUNDERSTORM_MAX_LIGHTNING_EVENTS,
} from "../garden-atmosphere.constants"
import type { GardenPalette } from "../../gardenPalette"
import { createGardenScene } from "../../GardenScene"
import type { GardenPixiApplicationHandle } from "../../../garden-pixi.types"

const TEST_PALETTE: GardenPalette = {
  sky: 0x87b5e0,
  skyNight: 0x87b5e0,
  sun: 0xffd54a,
  moon: 0xffd54a,
  cloud: 0xf5f5f5,
  hillBack: 0x4a8f4a,
  hillMid: 0x5aad5a,
  bushBack: 0x3d7a3d,
  bushMid: 0x3d7a3d,
  midground: 0x3d7a3d,
  fence: 0xfaf6e8,
  grass: 0x6bbf59,
  soil: 0xc4a574,
  soilEdge: 0x8b6914,
  foreground: 0x2f6b2f,
  ink: 0x242236,
  plantStem: 0x2d6a2d,
  plantLeaf: 0x4caf50,
  plantPetal: 0xe57373,
  hillsFar: 0x4a8f4a,
  hillsNear: 0x5aad5a,
  clouds: 0xf5f5f5,
  teamMeterFrame: 0x222222,
}

function makeController(
  overrides: Partial<{
    reducedMotion: boolean
    quality: "high" | "medium" | "low" | "static"
    seed: number
  }> = {},
) {
  const container = new Container()
  const c = new GardenWeatherController({
    container,
    palette: TEST_PALETTE,
    ...overrides,
  })
  return { c, container }
}

function tick(c: { update(dtMs: number): void }, count: number, dtMs: number): void {
  for (let i = 0; i < count; i += 1) c.update(dtMs)
}

function labeled(container: Container, prefix: string): Array<Sprite | Graphics> {
  return container.children.filter(
    (ch): ch is Sprite | Graphics =>
      typeof ch.label === "string" && ch.label.startsWith(prefix),
  )
}

function fakeApp(): GardenPixiApplicationHandle & { stage: Container } {
  const stage = new Container()
  return {
    canvas: {} as HTMLCanvasElement,
    renderer: { resize: () => {}, width: 1920, height: 1080 },
    ticker: { start: () => {}, stop: () => {} },
    destroy: () => {},
    stage,
  }
}

describe("GardenWeatherController", () => {
  it("activates a rain drop pool on setWeather('rain')", () => {
    const { c, container } = makeController({ quality: "high", seed: 0x5ea50 })
    expect(c.getActiveDropCount()).toBe(0)
    c.setWeather("rain")
    expect(c.getActiveDropCount()).toBe(RAIN_DROP_COUNTS.high)
    const drops = labeled(container, "weather-rain-drop-")
    expect(drops.length).toBe(RAIN_DROP_COUNTS.high)
    expect(drops.every((d) => d.visible)).toBe(true)
    c.destroy()
  })

  it("activates a snow flake pool on setWeather('snow')", () => {
    const { c, container } = makeController({ quality: "high", seed: 0x5ea50 })
    c.setWeather("snow")
    expect(c.getActiveDropCount()).toBe(SNOW_FLAKE_COUNTS.high)
    const flakes = labeled(container, "weather-snow-flake-")
    expect(flakes.length).toBe(SNOW_FLAKE_COUNTS.high)
    expect(flakes.every((d) => d.visible)).toBe(true)
    c.destroy()
  })

  it("rain drops fall over time and recycle past the bottom", () => {
    const { c, container } = makeController({ quality: "high", seed: 0xabc })
    c.setWeather("rain")
    const drops = labeled(container, "weather-rain-drop-") as Sprite[]
    const before = drops.map((d) => d.y)
    tick(c, 30, 50)
    const after = drops.map((d) => d.y)
    // At least some drops should have moved downward (or wrapped).
    const moved = after.some((y, i) => Math.abs(y - before[i]!) > 1)
    expect(moved).toBe(true)
    expect(c.getActiveDropCount()).toBe(RAIN_DROP_COUNTS.high)
    c.destroy()
  })

  it("low/static quality has zero rain/snow density", () => {
    for (const quality of ["low", "static"] as const) {
      const { c } = makeController({ quality, seed: 1 })
      c.setWeather("rain")
      expect(c.getActiveDropCount()).toBe(0)
      c.setWeather("snow")
      expect(c.getActiveDropCount()).toBe(0)
      c.destroy()
    }
  })

  it("reducedMotion: rain is static-visible and does not move", () => {
    const { c, container } = makeController({
      reducedMotion: true,
      quality: "high",
      seed: 0x11,
    })
    c.setWeather("rain")
    const drops = labeled(container, "weather-rain-drop-") as Sprite[]
    expect(drops.length).toBeGreaterThan(0)
    expect(drops.every((d) => d.visible)).toBe(true)
    const before = drops.map((d) => ({ x: d.x, y: d.y }))
    tick(c, 60, 50)
    for (let i = 0; i < before.length; i += 1) {
      expect(drops[i]!.x).toBeCloseTo(before[i]!.x, 9)
      expect(drops[i]!.y).toBeCloseTo(before[i]!.y, 9)
    }
    c.destroy()
  })

  it("reducedMotion: snow is static-visible and does not move", () => {
    const { c, container } = makeController({
      reducedMotion: true,
      quality: "high",
      seed: 0x22,
    })
    c.setWeather("snow")
    const flakes = labeled(container, "weather-snow-flake-") as Sprite[]
    expect(flakes.every((d) => d.visible)).toBe(true)
    const before = flakes.map((d) => ({ x: d.x, y: d.y }))
    tick(c, 60, 50)
    for (let i = 0; i < before.length; i += 1) {
      expect(flakes[i]!.x).toBeCloseTo(before[i]!.x, 9)
      expect(flakes[i]!.y).toBeCloseTo(before[i]!.y, 9)
    }
    c.destroy()
  })

  it("reducedMotion thunderstorm: bolt visible, no sky pulse", () => {
    const { c, container } = makeController({
      reducedMotion: true,
      quality: "high",
      seed: 0x33,
    })
    c.setWeather("thunderstorm")
    const bolt = container.children.find((ch) => ch.label === "weather-lightning-bolt")
    const pulse = container.children.find((ch) => ch.label === "weather-sky-pulse")
    expect(bolt?.visible).toBe(true)
    expect(pulse?.visible).toBe(false)
    expect(c.getLightningEventCount()).toBe(0)
    tick(c, 200, 50)
    expect(c.getLightningEventCount()).toBe(0)
    expect(bolt?.visible).toBe(true)
    c.destroy()
  })

  it("hard-caps lightning events at 2 per thunderstorm activation", () => {
    const { c } = makeController({ quality: "high", seed: 0x44 })
    c.setWeather("thunderstorm")
    // 20 seconds of updates — schedule is first ~1.2–2.5s + gap ~3.5–5.5s.
    tick(c, 400, 50)
    expect(c.getLightningEventCount()).toBe(THUNDERSTORM_MAX_LIGHTNING_EVENTS)
    // Further time must not fire a third event.
    tick(c, 400, 50)
    expect(c.getLightningEventCount()).toBe(THUNDERSTORM_MAX_LIGHTNING_EVENTS)
    c.destroy()
  })

  it("resets the lightning counter on a fresh thunderstorm activation", () => {
    const { c } = makeController({ quality: "high", seed: 0x55 })
    c.setWeather("thunderstorm")
    tick(c, 400, 50)
    expect(c.getLightningEventCount()).toBe(2)
    c.setWeather(null)
    c.setWeather("thunderstorm")
    expect(c.getLightningEventCount()).toBe(0)
    tick(c, 400, 50)
    expect(c.getLightningEventCount()).toBe(2)
    c.destroy()
  })

  it("destroy is idempotent and clears weather children it owns", () => {
    const { c, container } = makeController({ quality: "high" })
    c.setWeather("rain")
    expect(container.children.length).toBeGreaterThan(0)
    c.destroy()
    expect(container.children.length).toBe(0)
    expect(() => c.destroy()).not.toThrow()
    expect(() => c.setWeather("snow")).not.toThrow()
    expect(() => c.update(16)).not.toThrow()
  })

  it("coexists with pre-existing wind-line siblings without removing them", () => {
    const container = new Container()
    const windLine = new Graphics()
    windLine.label = "wind-line-0"
    container.addChild(windLine)
    const c = new GardenWeatherController({
      container,
      palette: TEST_PALETTE,
      quality: "high",
    })
    c.setWeather("rain")
    expect(container.children.some((ch) => ch.label === "wind-line-0")).toBe(true)
    c.destroy()
    // destroy removes only weather-owned children; wind-line stays.
    expect(container.children.some((ch) => ch.label === "wind-line-0")).toBe(true)
  })
})

describe("GardenScene weather snapshot wiring", () => {
  it("updateSnapshot season.weather toggles the controller without throwing", () => {
    const setSpy = vi.spyOn(GardenWeatherController.prototype, "setWeather")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    const anchorsBefore = scene.getPlotAnchors().map((a) => ({ x: a.x, y: a.y }))

    scene.updateSnapshot({
      teams: [
        { name: "A", growthStage: 2 },
        { name: "B", growthStage: 3 },
      ],
      season: { weather: "rain" },
    })
    expect(setSpy).toHaveBeenCalledWith("rain")
    const callCountAfterRain = setSpy.mock.calls.length

    // Same weather again — no re-set (edge-trigger).
    scene.updateSnapshot({
      teams: [
        { name: "A", growthStage: 2 },
        { name: "B", growthStage: 3 },
      ],
      season: { weather: "rain" },
    })
    expect(setSpy.mock.calls.length).toBe(callCountAfterRain)

    scene.updateSnapshot({
      teams: [
        { name: "A", growthStage: 2 },
        { name: "B", growthStage: 3 },
      ],
      season: { weather: null },
    })
    expect(setSpy).toHaveBeenCalledWith(null)

    // Anchors must not recompute when team count is stable.
    const anchorsAfter = scene.getPlotAnchors()
    expect(anchorsAfter.length).toBe(anchorsBefore.length || 2)
    scene.destroy()
    setSpy.mockRestore()
  })

  it("production-like atmosphere.prefersReducedMotion wires static thunderstorm bolt", () => {
    // attachGardenPixiApplication historically only set atmosphere.prefersReducedMotion
    // (not the top-level CreateGardenSceneOptions flag). Scene must honour that path
    // so GardenWeatherController gets reducedMotion:true and draws a persistent bolt.
    const app = fakeApp()
    const scene = createGardenScene(app, {
      palette: TEST_PALETTE,
      atmosphere: { prefersReducedMotion: true },
    })
    scene.updateSnapshot({
      teams: [
        { name: "A", growthStage: 4 },
        { name: "B", growthStage: 5 },
      ],
      season: { weather: "thunderstorm" },
    })
    const weather = scene.layers.weather
    const bolt = weather.children.find((ch) => ch.label === "weather-lightning-bolt")
    const pulse = weather.children.find((ch) => ch.label === "weather-sky-pulse")
    expect(bolt?.visible).toBe(true)
    expect(pulse?.visible).toBe(false)
    scene.destroy()
  })
})
