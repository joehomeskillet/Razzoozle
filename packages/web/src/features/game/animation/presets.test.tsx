// Unit test for the shared in-game animation hook's reduced-motion behaviour
// (presets.ts → useReveal).
//
// The store selector and external-store snapshot let these tests exercise
// the reveal presets without a DOM or React renderer.
//
// Mirrors the existing web/socket vitest conventions (describe/it/expect,
// 2-space indent, no semicolons).

import { afterEach, describe, expect, it, vi } from "vitest"
import type { Transition, Variants } from "motion/react"
import type { Theme } from "@razzoozle/common/types/theme"

let motionMode: Theme["motionMode"] = "normal"

vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => boolean) => getSnapshot(),
}))

// Mock the theme store: it's a selector hook `useThemeStore(s => s.theme.animation)`.
// Returning `undefined` animation tokens exercises the FALLBACK_TOKENS path, so the
// non-reduced spring uses the known fallback stiffness/damping.
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: <T,>(selector: (s: { theme: { animation: undefined; motionMode: Theme["motionMode"] } }) => T): T =>
    selector({ theme: { animation: undefined, motionMode } }),
}))

import { actorLand, tilePopped, useReveal } from "./presets"

// motion's variant `visible` value can be an object or keyframe array; narrow it.
const asObject = (value: unknown): Record<string, unknown> => {
  expect(typeof value).toBe("object")
  expect(value).not.toBeNull()
  return value as Record<string, unknown>
}

afterEach(() => {
  motionMode = "normal"
  vi.unstubAllGlobals()
})

describe("useReveal — reduced motion ON", () => {
  it("collapses stagger, drops rise, and falls back to instant tweens", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }))
    const reveal = useReveal()

    expect(reveal.reduced).toBe(true)

    // container: staggerChildren collapses to 0.
    const container: Variants = reveal.container(0.1, 0.5)
    const visible = asObject(container.visible)
    const transition = asObject(visible.transition)
    expect(transition.staggerChildren).toBe(0)
    expect(transition.delayChildren).toBe(0)

    // item(): opacity-only — no `y` offset in the hidden state.
    const item: Variants = reveal.item()
    const itemHidden = asObject(item.hidden)
    expect(itemHidden.opacity).toBe(0)
    expect("y" in itemHidden).toBe(false)
    expect(asObject(item.visible).opacity).toBe(1)

    // pop(): opacity-only too — no scale keyframes.
    const pop: Variants = reveal.pop()
    const popHidden = asObject(pop.hidden)
    expect(popHidden.opacity).toBe(0)
    expect("scale" in popHidden).toBe(false)
    expect("scale" in asObject(pop.visible)).toBe(false)

    // spring / snap / tween: instant duration fallback — no spring type.
    const spring: Transition = reveal.spring
    expect("type" in spring).toBe(false)
    expect((spring as { duration?: number }).duration).toBeGreaterThan(0)
    expect("type" in reveal.snap).toBe(false)

    const tween: Transition = reveal.tween()
    expect("type" in tween).toBe(false)
    expect("ease" in tween).toBe(false)
    expect((tween as { duration?: number }).duration).toBeGreaterThan(0)
  })
})

describe("useReveal — reduced motion OFF", () => {
  it("uses real springs, staggered children, and a rise offset", () => {
    const reveal = useReveal()

    expect(reveal.reduced).toBe(false)

    // spring is a genuine spring transition.
    expect((reveal.spring as { type?: string }).type).toBe("spring")
    expect((reveal.snap as { type?: string }).type).toBe("spring")

    // container: stagger preserved (fallback staggerScale === 1).
    const visible = asObject(reveal.container(0.1, 0.5).visible)
    const transition = asObject(visible.transition)
    expect(transition.staggerChildren).toBe(0.1)
    expect(transition.delayChildren).toBe(0.5)

    // item(): fade + rise — hidden carries a positive `y` offset.
    const itemHidden = asObject(reveal.item().hidden)
    expect(itemHidden.opacity).toBe(0)
    expect(itemHidden.y).toBeGreaterThan(0)

    // tween: a duration/ease tween, not a spring.
    const tween: Transition = reveal.tween()
    expect("type" in tween).toBe(false)
    expect((tween as { ease?: unknown }).ease).toBeDefined()
  })

  it("pops with a tween, because a spring drops the overshoot keyframe", () => {
    const visible = asObject(useReveal().pop(0.7, 0.18).visible)
    const { scale, opacity } = asObject(visible.transition) as Record<
      string,
      Record<string, unknown>
    >
    expect(visible.scale).toEqual([0.7, 1.08, 1])
    expect(scale).toMatchObject({ duration: 0.4, times: [0, 0.6, 1], delay: 0.18 })
    expect(opacity).toMatchObject({ duration: 0.12, delay: 0.18 })

    const land = asObject(asObject(actorLand().visible).transition)
    expect(asObject(land.scale)).toMatchObject({ times: [0, 0.6, 1] })
    expect(tilePopped.scale).toEqual([1, 1.06, 1])
    expect(tilePopped.transition).toMatchObject({ duration: 0.32 })
  })

  it("leaves the delay out unless it is given, so a parent's stagger still counts", () => {
    const visible = asObject(useReveal().pop().visible)
    for (const value of Object.values(asObject(visible.transition))) {
      expect(value).not.toHaveProperty("delay")
    }
  })

  it("caps the total stagger of a long list", () => {
    const stagger = (count?: number) =>
      asObject(
        asObject(useReveal().container(undefined, undefined, count).visible)
          .transition,
      ).staggerChildren as number

    expect(stagger()).toBe(0.06)
    expect(stagger(3)).toBe(0.06)
    expect(stagger(40) * 40).toBeCloseTo(0.4)
  })

  it("keeps normal motion without matchMedia", () => {
    const reveal = useReveal()
    expect(reveal.reduced).toBe(false)
    expect((reveal.spring as { type?: string }).type).toBe("spring")
  })
})

it("keeps opacity in calm mode and uses static reveals in off mode", () => {
  motionMode = "calm"
  expect(useReveal().item().hidden).toEqual({ opacity: 0 })
  expect(useReveal().tween()).toEqual({ duration: 0.12 })
  motionMode = "off"
  expect(useReveal().item().hidden).toEqual({})
  expect(useReveal().tween()).toEqual({ duration: 0 })
  expect(useReveal({ durationScale: 1 }).reduced).toBe(false)
})
