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
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}))

import TeamLeaderboard, { TeamStrip } from "./TeamLeaderboard"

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

it("shows no line of teams without a team", () => {
  expect(renderToStaticMarkup(<TeamStrip standings={[]} />)).toBe("")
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

it("shows no bar for a team without points", () => {
  const targets = (...points: number[]) => {
    animated.length = 0
    renderToStaticMarkup(
      <TeamLeaderboard standings={points.map((value, i) => ({ teamId: ["red", "blue"][i], points: value, playerCount: 2 }))} />,
    )
    return animated.filter((props) => !props.exit).map((props) => props.animate)
  }
  expect(targets(200, 0)).toEqual([{ x: "0%" }, { x: "-100%" }])
  expect(targets(0, 0)).toEqual([{ x: "-100%" }, { x: "-100%" }])
})

it("uses each team's contrast token on its rank circle and formats points without locale commas", () => {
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

  expect(html).toContain(">25’000<")
  expect(html).not.toContain("25,000")
  expect(html).toContain("bg-team-red text-team-red-contrast")
  expect(html).toContain("bg-team-blue text-team-blue-contrast")
  expect(html).toContain("bg-team-green text-team-green-contrast")
  expect(html).toContain("bg-team-yellow text-team-yellow-contrast")
})
