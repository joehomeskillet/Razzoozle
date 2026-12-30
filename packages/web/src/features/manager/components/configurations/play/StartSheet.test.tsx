import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { mount, resetHarness } from "../testHarness"
import { defaultPlayOptions, normalizePlayOptions, type PlayOptions } from "./playOptions"
import { StartSheet } from "./StartSheet"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) => options?.count === undefined ? key : `${key}=${options.count}`,
  }),
}))

const config: ManagerConfig = {
  quizz: [], results: [], submissions: [],
  scoringMode: "speed",
  teamMode: true,
  endScreenModes: "full,top3,private",
  experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle",
}
const sheet = (patch: Partial<PlayOptions> = {}, from = config, quiz = { id: "q", subject: "Brüche", questionCount: 12 }) => (
  <StartSheet
    quiz={quiz.id ? quiz : null}
    options={normalizePlayOptions({ ...defaultPlayOptions(from), ...patch }, from, [])}
    config={from}
    onChange={onChange}
    onOpenAll={onOpenAll}
  />
)
const onChange = vi.fn()
const onOpenAll = vi.fn()
const html = (...args: Parameters<typeof sheet>) => renderToStaticMarkup(sheet(...args))
const group = (markup: string, id: string) =>
  new RegExp(`<fieldset[^>]*data-testid="start-sheet-${id}"[\\s\\S]*?</fieldset>`).exec(markup)?.[0]
const checked = (markup = "") => /<input[^>]*checked=""[^>]*value="([^"]*)"/.exec(markup)?.[1]

describe("StartSheet", () => {
  it("nennt das gewählte Quiz mit Fragenzahl, sonst das nächste Spiel", () => {
    expect(html()).toMatch(/<h2[^>]*>Brüche<\/h2>/)
    expect(html()).toContain("manager:selectQuizz.meta.questions=12")
    const empty = html({}, config, { id: "", subject: "", questionCount: 0 })
    expect(empty).toMatch(/<h2[^>]*>manager:play\.nextGame<\/h2>/)
    // Everything works without a quiz: the choice counts for the next game.
    expect(empty).not.toContain('disabled=""')
  })

  it("Anzahl Teams steht nur mit Teams da, ohne Team-Modus auch keine Teams", () => {
    expect(group(html(), "team-count")).toBeUndefined()
    expect(checked(group(html({ teams: "self", teamCount: 2 }), "team-count"))).toBe("2")
    const withoutTeams = html({ teams: "self" }, { ...config, teamMode: false })
    expect(withoutTeams).not.toContain("start-sheet-team")
  })

  it("Pyramide: Teams stehen fest auf Automatisch, mit worldTeams", () => {
    const markup = html({ experienceMode: "pyramidClimb" })
    const teams = group(markup, "teams")
    expect(teams).toMatch(/<fieldset[^>]* disabled=""/)
    expect(checked(teams)).toBe("auto")
    const note = /aria-describedby="([^"]+)"/.exec(teams ?? "")?.[1]
    expect(markup).toMatch(new RegExp(`<p id="${note}"[^>]*>manager:play.worldTeams</p>`))
    expect(html()).not.toContain("manager:play.worldTeams")
  })

  it("nennt die Teams einer Spielwelt im Satz, wenn die Zeile dafür fehlt", () => {
    const off = { ...config, teamMode: false }
    expect(html({ experienceMode: "flowerBattle" }, off)).toContain("manager:play.short.teamsAuto")
    expect(html({ experienceMode: "flowerBattle" }, off)).not.toContain("start-sheet-team")
    expect(html({}, off)).not.toContain("manager:play.short.teams")
    expect(html({ experienceMode: "flowerBattle" })).not.toContain("manager:play.short.teams")
  })

  it("zeigt in einer Spielwelt keine Zwischenrangliste und bei einem Schlussbild keine Wahl", () => {
    expect(group(html(), "leaderboard")).toBeDefined()
    expect(group(html({ experienceMode: "flowerBattle" }), "leaderboard")).toBeUndefined()
    expect(group(html(), "end-screen")).toBeDefined()
    expect(group(html({}, { ...config, endScreenModes: "private" }), "end-screen")).toBeUndefined()
  })

  it("meldet jede Änderung sofort mit allen übrigen Werten", async () => {
    const container = await mount(sheet({ teams: "self", teamCount: 3 }))
    const inputs: { value: unknown; onChange: () => void }[] = []
    const collect = (node: object) => {
      const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))
      const props = key && Reflect.get(node, key)
      if (props?.type === "radio") inputs.push(props)
      for (const child of (Reflect.get(node, "children") as object[] | undefined) ?? []) collect(child)
    }
    collect(container)
    try {
      inputs.find(({ value }) => value === "top3")?.onChange()
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ endScreen: "top3", teams: "self", teamCount: 3 }))
      inputs.find(({ value }) => value === 2)?.onChange()
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ teamCount: 2, endScreen: "full" }))
    } finally {
      await resetHarness()
    }
  })
})
