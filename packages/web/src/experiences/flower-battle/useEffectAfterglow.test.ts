import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createDomDocument } from "../shared/test-utils/dom-shim"
import { detectDisappearedEffects, useEffectAfterglow } from "./useEffectAfterglow"
import type { FlowerBattleActiveEffect } from "./FlowerBattlePlayerStatus"

describe("useEffectAfterglow", () => {
  let current: ReturnType<typeof useEffectAfterglow>
  let root: ReturnType<typeof createRoot>

  function Probe({ kinds }: { kinds: FlowerBattleActiveEffect[] }) {
    current = useEffectAfterglow(kinds)
    return null
  }

  // A fresh array per render, like normalizeEffectKinds produces it.
  const render = (...kinds: FlowerBattleActiveEffect[]) =>
    act(() => root.render(createElement(Probe, { kinds })))

  beforeEach(() => {
    vi.useFakeTimers()
    const doc = createDomDocument()
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", doc.defaultView)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  })

  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("drops an ended effect after 4s even when the parent keeps re-rendering", () => {
    render("acid_rain")
    render()
    expect(current.displayedEffects).toEqual(["acid_rain"])
    expect(current.isAfterglowing("acid_rain")).toBe(true)

    act(() => void vi.advanceTimersByTime(2_000))
    render()
    act(() => void vi.advanceTimersByTime(2_000))
    expect(current.displayedEffects).toEqual([])
  })

  it("shows a returning effect once, fully active, and grants a new full afterglow", () => {
    render("acid_rain")
    render()
    act(() => void vi.advanceTimersByTime(3_000))

    render("acid_rain")
    expect(current.displayedEffects).toEqual(["acid_rain"])
    expect(current.isAfterglowing("acid_rain")).toBe(false)

    render()
    act(() => void vi.advanceTimersByTime(3_000))
    expect(current.displayedEffects).toEqual(["acid_rain"])
    act(() => void vi.advanceTimersByTime(1_000))
    expect(current.displayedEffects).toEqual([])
  })

  it("keeps one effect's afterglow running while another one changes", () => {
    render("acid_rain", "sunbeam")
    render("sunbeam")
    act(() => void vi.advanceTimersByTime(2_000))
    render()
    act(() => void vi.advanceTimersByTime(2_000))
    expect(current.displayedEffects).toEqual(["sunbeam"])
  })
})

describe("detectDisappearedEffects", () => {
  it("returns empty set when no effects disappear", () => {
    const prev = ["acid_rain", "sunbeam"] as const
    const current = ["acid_rain", "sunbeam"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })

  it("detects a single disappeared effect", () => {
    const prev = ["acid_rain", "sunbeam"] as const
    const current = ["sunbeam"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.has("acid_rain")).toBe(true)
    expect(result.size).toBe(1)
  })

  it("detects multiple disappeared effects", () => {
    const prev = ["acid_rain", "sunbeam", "umbrella_shield", "locust_swarm"] as const
    const current = ["umbrella_shield"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.has("acid_rain")).toBe(true)
    expect(result.has("sunbeam")).toBe(true)
    expect(result.has("locust_swarm")).toBe(true)
    expect(result.has("umbrella_shield")).toBe(false)
    expect(result.size).toBe(3)
  })

  it("handles case where all effects disappear", () => {
    const prev = ["acid_rain", "sunbeam"] as const
    const current = [] as FlowerBattleActiveEffect[]
    const result = detectDisappearedEffects(prev, current)
    expect(result.has("acid_rain")).toBe(true)
    expect(result.has("sunbeam")).toBe(true)
    expect(result.size).toBe(2)
  })

  it("handles case where previous was empty", () => {
    const prev = [] as FlowerBattleActiveEffect[]
    const current = ["acid_rain"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })

  it("ignores new effects (only detects disappearances)", () => {
    const prev = ["acid_rain"] as const
    const current = ["acid_rain", "sunbeam", "locust_swarm"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })

  it("handles same effects in different order", () => {
    const prev = ["locust_swarm", "acid_rain"] as const
    const current = ["acid_rain", "locust_swarm"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })
})
