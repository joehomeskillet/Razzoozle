import { expect, it } from "vitest"
import { teamColor, teamDot } from "./teams"

it("uses neutral colours for unknown team IDs in restored games", () => {
  expect(teamColor("old-team")).toEqual({
    bg: "bg-surface-3",
    text: "text-ink-muted",
    bar: "bg-ink-subtle",
    badgeText: "text-surface",
  })
  expect(teamDot("old-team")).toBeUndefined()
})
