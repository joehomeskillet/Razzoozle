import {
  cleanup,
  findAll,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const motionPref = vi.hoisted(() => ({ reduced: false }))

vi.mock("motion/react", () => ({ useReducedMotion: () => motionPref.reduced }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import CircularTimer from "./CircularTimer"

const cancel = vi.fn()
const pause = vi.fn()
const animate = vi.fn((_frames: { strokeDashoffset: number }[], _options: object) => ({ cancel, pause }))

/** Part of the ring that is gone at the start and at the end of a sweep. */
const sweep = (call: number) => {
  const [frames, options] = animate.mock.calls[call]
  const full = frames[1].strokeDashoffset
  return { from: frames[0].strokeDashoffset / full, options }
}

/** A tick from the server, `late` ms after its second. */
const tick = (seconds: number, total: number, late = 0) => {
  vi.advanceTimersByTime(1000 + late)
  render(<CircularTimer seconds={seconds} total={total} />)
}

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  const doc = document as unknown as { createElementNS: (..._args: string[]) => object }
  const create = doc.createElementNS
  doc.createElementNS = (...args) => Object.assign(create(...args), { animate })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  motionPref.reduced = false
})

it("sweeps the ring empty in one run, across slightly uneven ticks", () => {
  render(<CircularTimer seconds={10} total={10} />)
  expect(sweep(0)).toEqual({ from: 0, options: { duration: 10_000, fill: "forwards" } })

  tick(9, 10, 200)
  tick(8, 10, -300)
  tick(7, 10, 400)
  expect(animate).toHaveBeenCalledOnce()
  expect(cancel).not.toHaveBeenCalled()
})

it("starts again where the time left really is after an extension or a stalled line", () => {
  render(<CircularTimer seconds={5} total={10} />)
  expect(sweep(0).from).toBeCloseTo(0.5)

  tick(14, 20)
  expect(cancel).toHaveBeenCalledOnce()
  expect(sweep(1).from).toBeCloseTo(0.3)
  expect(sweep(1).options).toMatchObject({ duration: 14_000 })

  tick(13, 20, 900)
  expect(cancel).toHaveBeenCalledTimes(2)
  expect(sweep(2).options).toMatchObject({ duration: 13_000 })
})

it("stops the run when the timer leaves the screen", () => {
  render(<CircularTimer seconds={5} total={10} />)
  render(null)
  expect(cancel).toHaveBeenCalledOnce()
})

it("holds the ring while paused and starts again from the time left", () => {
  render(<CircularTimer seconds={5} total={10} />)
  vi.advanceTimersByTime(400)
  render(<CircularTimer seconds={5} total={10} paused />)
  expect(pause).toHaveBeenCalledOnce()
  expect(cancel).not.toHaveBeenCalled()

  render(<CircularTimer seconds={5} total={10} />)
  expect(cancel).toHaveBeenCalledOnce()
  expect(sweep(1).options).toMatchObject({ duration: 5000 })
})

it("resumes at the exact time left when the caller knows the end", () => {
  const endsAt = Date.now() + 5000
  render(<CircularTimer seconds={5} total={10} endsAt={endsAt} />)
  vi.advanceTimersByTime(400)
  render(<CircularTimer seconds={5} total={10} endsAt={endsAt} paused />)
  vi.advanceTimersByTime(300)

  render(<CircularTimer seconds={5} total={10} endsAt={endsAt} />)
  expect(sweep(1).from).toBeCloseTo(0.57)
  expect(sweep(1).options).toMatchObject({ duration: 4300 })
})

it("does not start a run while paused", () => {
  render(<CircularTimer seconds={5} total={10} paused />)
  expect(animate).not.toHaveBeenCalled()
})

it("steps per second without a sweep under reduced motion", () => {
  motionPref.reduced = true
  render(<CircularTimer seconds={5} total={10} />)
  tick(4, 10)
  expect(animate).not.toHaveBeenCalled()

  const [ring] = findAll((p) => p.strokeDashoffset !== undefined)
  expect(ring.strokeDashoffset / ring.strokeDasharray).toBeCloseTo(0.6)
})

it("ticks the number in the last quarter and never fades the dial", () => {
  const classes = () => findAll((p) => typeof p.className === "string").map((p) => p.className).join(" ")
  render(<CircularTimer seconds={5} total={10} />)
  expect(classes()).not.toContain("animate-timer-tick")

  render(<CircularTimer seconds={2} total={10} />)
  expect(classes()).toContain("animate-timer-tick")
  expect(classes()).not.toContain("animate-pulse")
})

it("sizes the dial label via circular-timer-label and --timer-size so Chrome 100 keeps a fallback without cqw", () => {
  render(<CircularTimer seconds={5} total={10} size={120} />)
  const [root] = findAll((p) => p.role === "timer")
  expect(root.style["--timer-size"]).toBe("7.5rem")

  const [label] = findAll((p) =>
    String(p.className ?? "").includes("circular-timer-label"),
  )
  expect(label).toBeDefined()
  expect(label.style?.fontSize).toBeUndefined()
})
