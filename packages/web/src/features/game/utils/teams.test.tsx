import { TEAMS } from "@razzoozle/common/constants"
import { crestArt } from "@razzoozle/web/features/characters/art/crest"
import { teamArt } from "@razzoozle/web/features/characters/art/team"
import { flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { cleanup, findAll, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it, vi } from "vitest"
import { teamColor, teamDot, TeamCrest, TeamHead } from "./teams"

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
})

it("uses neutral colours for unknown team IDs in restored games", () => {
  expect(teamColor("old-team")).toEqual({
    bg: "bg-surface-3",
    text: "text-ink-muted",
    bar: "bg-ink-subtle",
    badgeText: "text-surface",
  })
  expect(teamDot("old-team")).toBeUndefined()
})

it("draws the animal of a team and nothing for an unknown one", () => {
  setupDom()
  for (const team of TEAMS) {
    render(<TeamHead team={team} className="size-12" />)
    expect(findAll(p => p.src)).toEqual([expect.objectContaining({ src: teamArt[team], alt: "", className: "size-12" })])
  }
  render(<><TeamHead team="old-team" className="old" /><TeamCrest team="old-team" className="old" /></>)
  expect(findAll(p => p.src || p.className)).toEqual([])
})

it("keeps the place of a head that does not load, so that no name moves", () => {
  setupDom()
  render(<TeamHead team="red" className="size-12" />)
  perform(() => findAll(p => p.src)[0].onError())
  expect(findAll(p => p.src)).toEqual([])
  expect(findAll(p => p.className)).toEqual([expect.objectContaining({ className: "size-12", "aria-hidden": "true" })])
})

it("paints the crest with the tokens of its team and never below 96 px", async () => {
  setupDom()
  for (const team of TEAMS) {
    const drawing = (await crestArt[team]()).default
    render(<TeamCrest team={team} className="crest" />)
    await flushAct()
    const [crest] = findAll(p => p.className?.includes("crest"))
    expect(crest["aria-hidden"]).toBe("true")
    expect(crest.className).toContain("min-w-24")
    expect(crest.dangerouslySetInnerHTML.__html).toBe(drawing)
    const colors = ["--crest", "--crest-dark", "--crest-light"].map(name => crest.style[name])
    expect(new Set(colors).size).toBe(3)
    for (const color of colors) expect(color).toMatch(new RegExp(`^var\\(--team-${team}(?:-[a-z]+)?\\)$`, "u"))
  }
})

it("shows the head in place of a crest that does not load", async () => {
  vi.spyOn(crestArt, "blue").mockRejectedValue(new Error("offline"))
  setupDom()
  render(<TeamCrest team="blue" className="crest" />)
  expect(findAll(p => p.src)).toEqual([])
  await flushAct()
  expect(findAll(p => p.src)).toEqual([expect.objectContaining({ src: teamArt.blue, alt: "" })])
})
