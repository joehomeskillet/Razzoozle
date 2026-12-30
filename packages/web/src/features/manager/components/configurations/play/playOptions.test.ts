import type { ManagerConfig } from "@razzoozle/common/types/manager"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  defaultPlayOptions,
  loadPlayOptions,
  normalizePlayOptions,
  savePlayOptions,
  summarizeOptions,
  toSelectedModes,
  type PlayOptions,
} from "./playOptions"

const config: ManagerConfig = {
  quizz: [],
  results: [],
  submissions: [],
  scoringMode: "speed",
  teamMode: true,
  klassenEnabled: true,
  endScreenModes: "full,top3,private",
  experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle",
}
const classes = [
  { id: 7, active: true },
  { id: 8, active: false },
  { id: 9 },
]
const chosen: PlayOptions = {
  scoringMode: "accuracy",
  teams: "self",
  teamCount: 3,
  leaderboard: "all",
  endScreen: "top3",
  timeLimit: true,
  roundRecap: true,
  participantCap: 25,
  experienceMode: "classic",
  classId: "7",
}

let stored: Map<string, string>
beforeEach(() => {
  stored = new Map()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe("gemerkte Wahl", () => {
  it("gemerkte Wahl gilt nach Neuladen und nur für dieses Konto", () => {
    savePlayOptions("ada", chosen)

    expect([...stored.keys()]).toEqual(["razzoozle_play_options_v1:ada"])
    expect(loadPlayOptions("ada", config, classes)).toEqual(chosen)
    expect(loadPlayOptions("bea", config, classes)).toEqual(defaultPlayOptions(config))
  })

  it("gemerkte Spielwelt nicht mehr freigeschaltet → classic; teamMode aus → teams none; Schlussbild nicht mehr erlaubt → erster erlaubter", () => {
    savePlayOptions("ada", { ...chosen, experienceMode: "pyramidClimb", teams: "auto" })

    expect(loadPlayOptions("ada", { ...config, experienceModesEnabled: "" }, classes).experienceMode).toBe("classic")
    expect(loadPlayOptions("ada", { ...config, teamMode: false }, classes).teams).toBe("none")
    expect(loadPlayOptions("ada", { ...config, endScreenModes: "private,full" }, classes).endScreen).toBe("private")
  })

  it("gemerkte Klasse inzwischen inaktiv → ohne Klasse", () => {
    const load = (classId: string, from = config) => {
      savePlayOptions("ada", { ...chosen, classId })
      return loadPlayOptions("ada", from, classes).classId
    }

    expect(load("7")).toBe("7")
    // An older server leaves `active` out.
    expect(load("9")).toBe("9")
    expect(load("8")).toBeNull()
    expect(load("404")).toBeNull()
    expect(load("7", { ...config, klassenEnabled: false })).toBeNull()
  })

  it("bewahrt die gemerkte Klasse, solange die Klassenliste noch lädt", () => {
    savePlayOptions("ada", { ...chosen, classId: "8" })
    expect(loadPlayOptions("ada", config, null).classId).toBe("8")
    expect(loadPlayOptions("ada", { ...config, klassenEnabled: false }, null).classId).toBeNull()
    expect(normalizePlayOptions({ classId: 8 }, config, null).classId).toBeNull()
    expect(normalizePlayOptions({ classId: "" }, config, null).classId).toBeNull()
  })

  it.each(["{", "null", "[]", "7", '"x"', "{}"])("kaputter Speicherinhalt → Vorgaben (%s)", (content) => {
    stored.set("razzoozle_play_options_v1:ada", content)
    expect(loadPlayOptions("ada", config, classes)).toEqual(defaultPlayOptions(config))
  })

  it("nimmt aus einem halb kaputten Speicher nur gültige Werte", () => {
    expect(normalizePlayOptions({
      ...chosen, teamCount: 5, timeLimit: "false", leaderboard: "none", participantCap: 201, scoringMode: 1,
    }, config, classes)).toEqual({
      ...chosen, teamCount: 4, timeLimit: true, leaderboard: "top5", participantCap: null, scoringMode: "speed",
    })
    expect(normalizePlayOptions({ participantCap: 2.5 }, config, classes).participantCap).toBeNull()
  })

  it("läuft ohne Speicher weiter", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("denied") },
      setItem: () => { throw new Error("full") },
    })
    expect(() => savePlayOptions("ada", chosen)).not.toThrow()
    expect(loadPlayOptions("ada", config, classes)).toEqual(defaultPlayOptions(config))
  })
})

describe("Vorgaben und feste Werte", () => {
  it("Vorgaben: ohne Teams, vier Teams, beste fünf, erstes erlaubtes Schlussbild, mit Zeitlimit", () => {
    expect(defaultPlayOptions({ ...config, endScreenModes: "top3,private" })).toEqual({
      scoringMode: "speed", teams: "none", teamCount: 4, leaderboard: "top5", endScreen: "top3",
      timeLimit: true, roundRecap: false, participantCap: null, experienceMode: "classic", classId: null,
    })
    expect(defaultPlayOptions({ ...config, scoringMode: "accuracy" }).scoringMode).toBe("accuracy")
    expect(defaultPlayOptions({ ...config, endScreenModes: undefined }).endScreen).toBe("full")
    expect(defaultPlayOptions({ ...config, endScreenModes: "" }).endScreen).toBe("full")
  })

  it("Pyramide und Blüten-Battle setzen Teams auf Automatisch, Tiefsee auf Ohne, ohne Zeitlimit zählt nur die Richtigkeit", () => {
    const teams = (experienceMode: PlayOptions["experienceMode"], from: PlayOptions["teams"]) =>
      normalizePlayOptions({ ...chosen, experienceMode, teams: from }, config, classes).teams

    expect(teams("pyramidClimb", "none")).toBe("auto")
    expect(teams("flowerBattle", "self")).toBe("auto")
    expect(teams("deepSeaEscape", "self")).toBe("none")
    expect(teams("classic", "self")).toBe("self")
    expect(normalizePlayOptions({ ...chosen, scoringMode: "speed", timeLimit: false }, config, classes).scoringMode)
      .toBe("accuracy")
  })
})

describe("toSelectedModes", () => {
  const modes = (options: Partial<PlayOptions>, from: ManagerConfig = config) =>
    toSelectedModes(normalizePlayOptions({ ...defaultPlayOptions(from), ...options }, from, classes), from)

  it("lässt weg, was der Server nicht angeboten hat", () => {
    expect(modes({}, { quizz: [], results: [], submissions: [] })).toStrictEqual({ leaderboard: "top5", endScreen: "full" })
  })

  it("sendet das Schlussbild immer, auch wenn die Konfiguration keine Auswahl nennt", () => {
    expect(modes({ endScreen: "private" }, { ...config, endScreenModes: undefined }).endScreen).toBe("private")
    expect(modes({ endScreen: "private" }, { ...config, endScreenModes: "full" }).endScreen).toBe("full")
  })

  it("sendet Rangliste und Rückblick nur im klassischen Spiel", () => {
    expect(modes({ leaderboard: "all", roundRecap: true })).toMatchObject({ leaderboard: "all", roundRecap: true })
    const world = modes({ leaderboard: "all", roundRecap: true, experienceMode: "flowerBattle" })
    expect(world).toMatchObject({ experienceMode: "flowerBattle", teamMode: true, teamAssignment: "auto", teamCount: 4 })
    expect(world).not.toHaveProperty("leaderboard")
    expect(world).not.toHaveProperty("roundRecap")
  })

  it("nennt Klasse und Höchstzahl nur, wenn sie gewählt sind", () => {
    expect(modes({})).toMatchObject({ klassen: false, teamMode: false })
    expect(modes({})).not.toHaveProperty("participantCap")
    expect(modes({ classId: "7", participantCap: 25 })).toMatchObject({ klassen: true, participantCap: 25 })
  })
})

describe("summarizeOptions", () => {
  const i18n = createInstance()
  beforeEach(() => i18n.init({ lng: "de", ns: ["manager"], resources: { de: { manager } }, interpolation: { escapeValue: false } }))

  it("nennt alle Werte in einem Satz", () => {
    expect(summarizeOptions(defaultPlayOptions(config), i18n.t))
      .toBe("Klassisch, Tempo zählt, ohne Teams, beste fünf, alle Plätze, mit Zeitlimit")
    expect(summarizeOptions({ ...chosen, timeLimit: false }, i18n.t)).toBe(
      "Klassisch, nur die Richtigkeit zählt, 3 Teams zum Wählen, ganze Zwischenrangliste, beste drei, ohne Zeitlimit, Rückblick nach jeder Frage, höchstens 25 Personen, mit Klassenliste",
    )
  })

  it("nennt auf Wunsch nur einen Teil und nichts, was in der Spielwelt nicht gilt", () => {
    expect(summarizeOptions(chosen, i18n.t, ["teams", "endScreen"])).toBe("3 Teams zum Wählen, beste drei")
    expect(summarizeOptions({ ...chosen, experienceMode: "pyramidClimb", teams: "auto" }, i18n.t, ["experienceMode", "teams", "leaderboard", "roundRecap"]))
      .toBe("Maya-Pyramide, 3 Teams automatisch")
  })

  it("nennt die Team-Regel der Spielwelt auch bei ausgeschaltetem Team-Modus", () => {
    const withoutTeams = { ...config, teamMode: false }
    const summary = (experienceMode: PlayOptions["experienceMode"]) =>
      summarizeOptions(normalizePlayOptions({ ...chosen, experienceMode }, withoutTeams, classes), i18n.t, ["teams"])

    // The server forms four teams on its own there: no number is sent.
    expect(summary("pyramidClimb")).toBe("4 Teams automatisch")
    expect(summary("flowerBattle")).toBe("4 Teams automatisch")
    expect(summary("deepSeaEscape")).toBe("ohne Teams")
    expect(summary("classic")).toBe("ohne Teams")
  })
})
