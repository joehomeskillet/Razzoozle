import { expect, it } from "vitest"

const files = import.meta.glob<Record<string, unknown>>("../locales/*/*.json", { eager: true, import: "default" })

function strings(value: unknown, path: string): [string, string][] {
  if (typeof value === "string") return [[path, value]]
  return Object.entries(value as object).flatMap(([key, child]) => strings(child, `${path}.${key}`))
}

function offenders(lng: string, word: RegExp, namespaces?: string[]) {
  return Object.entries(files).flatMap(([file, content]) => {
    const [locale, name] = file.split("/").slice(-2)
    const ns = name.replace(".json", "")
    if (locale !== lng || (namespaces && !namespaces.includes(ns))) return []
    return strings(content, ns).filter(([, value]) => word.test(value)).map(([key, value]) => `${key}: ${value}`)
  })
}

it.each([
  ["es", /cuestionario/i],
  ["fr", /quizz(?![\w/])/i],
])("%s_has_one_word_for_quiz", (lng, other) => {
  expect(offenders(lng, other)).toEqual([])
})

// Screens of the teacher. errors:game.playerNotFound is read on the phone of the player.
it.each([
  ["en", /\b(players?|children|child|learners?)\b/i],
  ["es", /jugador|estudiante|niñ[oa]|alumnado/i],
  ["fr", /joueu|enfant/i],
  ["it", /giocator|student[ei]\b|bambin/i],
  ["zh", /玩家|孩子/],
])("%s_has_one_word_for_learners", (lng, other) => {
  const found = offenders(lng, other, ["manager", "quizz", "errors"])
  expect(found.filter((line) => !line.startsWith("errors.game.playerNotFound:"))).toEqual([])
})

it("es_uses_introduce_and_añadir", () => {
  expect(offenders("es", /\b(?:agreg|ingres)/i, ["manager", "errors", "game"])).toEqual([])
})

it("fr_uses_singular_informal_address_in_the_editor_and_manager", () => {
  expect(offenders("fr", /\b(?:indiquez|saisissez|relancez|vérifiez|vous|votre|vos)\b/i, ["manager", "quizz"])).toEqual([])
})

it.each([
  ["de", /stufen?/i],
  ["en", /steps?/i],
  ["es", /escal(?:ón|ones)/i],
  ["fr", /marches?/i],
  ["it", /gradin[oi]/i],
  ["zh", /层/],
])("%s_uses_one_word_for_a_pyramid_step", (lng, step) => {
  const game = strings(files[`../locales/${lng}/game.json`], "game")
  const hud = strings(files[`../locales/${lng}/experience_hud.json`], "experience_hud")
  const names = [...game, ...hud].filter(([key]) =>
    /^game\.pyramidPlayerStatus\.(?:srSummary|stufenLabel|stepDelta)/.test(key) ||
    /\.(?:phone\.finish\.step|phone\.result\.pyramid|pyramidPresenter\.teamCard\.ariaLabel|pyramid\.item\.push-down\.description|pyramid\.targetPicker\.description)$/.test(key),
  )
  expect(names.length).toBeGreaterThanOrEqual(7)
  expect(names.filter(([, value]) => !step.test(value))).toEqual([])
  if (lng === "it") expect(names.filter(([, value]) => /\bteam\b/i.test(value.replace(/\{\{[^}]+\}\}/g, "")))).toEqual([])
})

it.each([
  ["de", /spielwelt(?:en)?/i],
  ["en", /game worlds?/i],
  ["es", /mundos? de juego/i],
  ["fr", /univers de jeu/i],
  ["it", /mond[oi] di gioco/i],
  ["zh", /游戏世界/],
])("%s_uses_one_name_for_game_worlds", (lng, world) => {
  const manager = strings(files[`../locales/${lng}/manager.json`], "manager")
  const names = manager.filter(([key]) =>
    /\.(?:experienceMode\.(?:label|lockedHint)|experienceModes(?:Title|Description|Enabled|Disabled)|worldTeams)$/.test(key),
  )
  expect(names).toHaveLength(7)
  expect(names.filter(([, value]) => !world.test(value))).toEqual([])
})

it.each(["de", "en", "es", "fr", "it"])("%s_single_solution_has_no_numeral", (lng) => {
  expect(offenders(lng, /\{\{total\}\}/).filter((line) => line.startsWith("game.phone.finish.studyCount_one:"))).toEqual([])
})

it.each(["de", "es", "fr", "it"])("%s_quotes_with_guillemets", (lng) => {
  expect(offenders(lng, /[‹›]/, ["manager"]).filter((line) => line.startsWith("manager.design.resetText:"))).toEqual([])
})
