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

const characters = vi.hoisted(() => ({ mode: "full" }))
vi.mock("@razzoozle/web/features/characters/useCharacters", () => ({
  useCharacters: (place: string) => place === "moment" ? characters.mode : "wrong place",
}))

import { teamArt } from "@razzoozle/web/features/characters/art/team"
import { teamColor } from "@razzoozle/web/features/game/utils/teams"
import TeamLeaderboard, { TeamStrip } from "./TeamLeaderboard"

const render = (props?: Partial<ComponentProps<typeof TeamLeaderboard>>) =>
  renderToStaticMarkup(
    <TeamLeaderboard
      {...props}
      standings={props?.standings ?? [
        { teamId: "red", points: 200, playerCount: 2 },
        { teamId: "blue", points: 100, playerCount: 2 },
      ]}
    />,
  )

beforeEach(() => {
  animated.length = 0
  characters.mode = "full"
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

it("shows the rank as a plain digit in the colour of the team and formats points without locale commas", () => {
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
  for (const [index, id] of (["red", "blue", "green", "yellow"] as const).entries()) {
    const classes = new RegExp(`<span class="([^"]*)">${index + 1}</span>`, "u").exec(html)![1].split(" ")
    expect(classes).toContain(teamColor(id).text)
    expect(classes.filter((name) => /^(?:bg-|rounded)/u.test(name))).toEqual([])
  }
})

const teams = ["red", "blue", "green"].map((teamId, i) => ({ teamId, points: 300 - i * 100, playerCount: 2 }))
it("puts the animal of each team before its name", () => {
  const html = render({ standings: [...teams, { teamId: "old-team", points: 0, playerCount: 1 }] }).replaceAll("&#x27;", "'")
  const order = teams.flatMap(({ teamId }) => [`src="${teamArt[teamId as "red"]}" alt=""`, `game:teams.${teamId}`]).map((part) => html.indexOf(part))
  expect(order).not.toContain(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  // A team of a restored game that has no animal keeps its row.
  expect(html.match(/<img /gu)).toHaveLength(3)
  expect(html).toContain("game:teams.old-team")
  expect(html).not.toContain('data-testid="winning-team-animal"')
  characters.mode = "off"
  expect(render({ standings: teams })).not.toContain("<img ")
})

it("gives a sole winner a larger animal on its team colour", () => {
  const winners = (standings: ComponentProps<typeof TeamLeaderboard>["standings"]) =>
    [...render({ standings, stage: true, winnerCrest: true }).matchAll(/data-testid="winning-team-animal" class="[^"]*bg-team-([a-z]+)/gu)].map(([, team]) => team)
  expect(winners(teams)).toEqual(["red"])
  expect(winners(teams.map((team) => ({ ...team, points: 0 })))).toEqual([])
  // A shared first place is no reason to praise one team alone.
  expect(winners(teams.map((team, i) => ({ ...team, points: i < 2 ? 300 : 100 })))).toEqual([])
  // Flower Battle: the height of the flower decides, the server sends the rank.
  expect(winners(teams.map((team, i) => ({ ...team, growthStage: [6, 9, 9][i], rank: [3, 1, 2][i] })))).toEqual(["blue"])
  expect(winners(teams.map((team, i) => ({ ...team, points: 0, growthStage: [4, 2, 1][i], rank: i + 1 })))).toEqual(["red"])
  characters.mode = "off"
  expect(winners(teams)).toEqual([])
})

it("leaves the small line of teams without animals", () => {
  expect(renderToStaticMarkup(<TeamStrip standings={teams} />)).not.toContain("<img ")
})

it("lets teams with equal points share a place, in the list and in the line", () => {
  const tied = ["blue", "red", "green"].map((teamId, i) => ({ teamId, points: i < 2 ? 500 : 100, playerCount: 2 }))
  const places = (html: string) => [...html.matchAll(/<span class="[^"]*tabular-nums[^"]*">(\d)<\/span>/gu)].map(([, place]) => place)
  for (const stage of [false, true]) {
    expect(places(render({ standings: tied, stage }))).toEqual(["1", "1", "3"])
    expect(places(renderToStaticMarkup(<TeamStrip standings={tied} stage={stage} />))).toEqual(["1", "1", "3"])
  }
})
