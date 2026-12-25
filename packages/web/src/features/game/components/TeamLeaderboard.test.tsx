import { createElement, type ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { motion } from "motion/react"
import { beforeEach, expect, it, vi } from "vitest"

type Props = ComponentProps<typeof motion.div>
const animated = vi.hoisted(() => [] as Props[])

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>()
  return {
    ...actual,
    motion: {
      div: (props: Props) => {
        animated.push(props)
        return createElement(actual.motion.div, props)
      },
    },
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import TeamLeaderboard from "./TeamLeaderboard"

const render = () =>
  renderToStaticMarkup(
    <TeamLeaderboard
      standings={[
        { teamId: "red", points: 200, playerCount: 2 },
        { teamId: "blue", points: 100, playerCount: 2 },
      ]}
    />,
  )

beforeEach(() => {
  animated.length = 0
})

// A row that waited for its container's variant stayed at opacity 0 for good.
it("lets every team row start its own entrance", () => {
  render()
  const rows = animated.filter((props) => props.exit)
  expect(rows).toHaveLength(2)
  for (const row of rows) {
    expect(row).toMatchObject({ initial: "hidden", animate: "visible" })
  }
})

it("pushes the team bars in instead of animating their width", () => {
  const bars = render().match(/<div class="h-3 [^>]*>/g)
  expect(bars).toHaveLength(2)
  for (const bar of bars!) {
    expect(bar).toContain("translateX(-100%)")
    expect(bar).not.toContain("width")
  }

  const targets = animated.filter((props) => !props.exit).map((props) => props.animate)
  expect(targets).toEqual([{ x: "0%" }, { x: "-50%" }])
})

it("uses dark ink on green/yellow rank circles and formats points without locale commas", () => {
  const html = renderToStaticMarkup(
    <TeamLeaderboard
      standings={[
        { teamId: "red", points: 25000, playerCount: 3 },
        { teamId: "blue", points: 24500, playerCount: 3 },
        { teamId: "green", points: 24000, playerCount: 3 },
        { teamId: "yellow", points: 23500, playerCount: 3 },
      ]}
    />,
  )

  expect(html).toContain(">25000<")
  expect(html).not.toContain("25,000")
  expect(html).toContain("bg-[var(--team-red)] text-white")
  expect(html).toContain("bg-[var(--team-blue)] text-white")
  expect(html).toContain("bg-[var(--team-green)] text-[color:var(--color-field-ink)]")
  expect(html).toContain("bg-[var(--team-yellow)] text-[color:var(--color-field-ink)]")
})
