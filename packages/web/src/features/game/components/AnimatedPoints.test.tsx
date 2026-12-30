import { mount, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import type { MotionValue } from "motion/react"
import { afterEach, expect, it, vi } from "vitest"

const shown = vi.hoisted(() => {
  // motion picks its frame source at import.
  vi.stubGlobal("requestAnimationFrame", (run: (_time: number) => void) =>
    setTimeout(() => run(performance.now()), 5),
  )
  vi.stubGlobal("HTMLElement", function HTMLElement() {})
  return { value: null as MotionValue<string> | null }
})

// Everything is real except the element that prints the number.
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  motion: {
    span: ({ children }: { children: MotionValue<string> }) => {
      shown.value = children
      return null
    },
  },
}))

import AnimatedPoints from "./AnimatedPoints"

afterEach(resetHarness)

it("counts up without ever showing more than the final score", async () => {
  await mount(<AnimatedPoints from={0} to={1000} />)

  const seen: number[] = []
  const until = performance.now() + 5000
  while (seen.at(-1) !== 1000 && performance.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 5))
    seen.push(Number(shown.value!.get()))
  }

  expect(seen.at(-1)).toBe(1000)
  expect(seen).toEqual([...seen].sort((a, b) => a - b))
  // A count, not a jump: several steps on the way.
  expect(new Set(seen).size).toBeGreaterThan(5)
})
