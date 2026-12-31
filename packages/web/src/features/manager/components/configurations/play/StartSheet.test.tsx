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

describe("StartSheet", () => {
  it("nennt das gewählte Quiz mit Fragenzahl, sonst das nächste Spiel", () => {
    expect(html()).toMatch(/<h2[^>]*>Brüche<\/h2>/)
    expect(html()).toContain("manager:selectQuizz.meta.questions=12")
    const empty = html({}, config, { id: "", subject: "", questionCount: 0 })
    expect(empty).toMatch(/<h2[^>]*>manager:quizList\.choose<\/h2>/)
    // Everything works without a quiz: the choice counts for the next game.
    expect(empty).not.toContain('disabled=""')
  })

  it("fasst die Teamwahl zusammen und lässt die Detailwahl im Dialog", () => {
    expect(group(html(), "teams")).toBeUndefined()
    expect(html({ teams: "self" })).toContain("manager:play.short.teamsSelf")
    expect(html({ experienceMode: "pyramidClimb" })).toContain("manager:play.short.teamsAuto")
    expect(html({ experienceMode: "flowerBattle" }, { ...config, teamMode: false })).toContain("manager:play.short.teamsAuto")
    expect(html()).not.toContain("manager:play.short.teams")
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
      inputs.find(({ value }) => value === "all")?.onChange()
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ leaderboard: "all", endScreen: "full" }))
    } finally {
      await resetHarness()
    }
  })
})
