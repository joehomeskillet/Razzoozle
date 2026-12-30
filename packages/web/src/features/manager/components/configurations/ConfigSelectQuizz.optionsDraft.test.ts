import { describe, expect, it } from "vitest"

import {
  applyOptionsDraft,
  buildOptionsDraft,
  hasOptionsDraftChanges,
  withKlassenModeSelection,
  type OptionsDraft,
} from "./ConfigSelectQuizz.optionsDraft"
import type { PlayOptions } from "./play/playOptions"

const OPTIONS: PlayOptions = {
  scoringMode: "speed",
  teams: "none",
  teamCount: 4,
  leaderboard: "top5",
  endScreen: "full",
  timeLimit: true,
  roundRecap: false,
  participantCap: null,
  experienceMode: "classic",
  classId: "7",
}
const BASE = buildOptionsDraft(OPTIONS, true)

describe("buildOptionsDraft — opening the dialog copies the options in force", () => {
  it("copies every option and adds the class switch and the sound", () => {
    expect(BASE).toEqual({ ...OPTIONS, klassenMode: true, sound: true })
    expect(buildOptionsDraft({ ...OPTIONS, classId: null }, false)).toMatchObject({ klassenMode: false, sound: false })
  })

  it("returns an independent object — editing the draft never mutates the source (Abbrechen safety)", () => {
    const draft = buildOptionsDraft(OPTIONS, true)
    draft.scoringMode = "accuracy"
    draft.timeLimit = false
    expect(OPTIONS.scoringMode).toBe("speed")
    expect(OPTIONS.timeLimit).toBe(true)
  })
})

describe("withKlassenModeSelection", () => {
  it("keeps the selected class when Klassen-Modus stays on and clears it when it is turned off", () => {
    expect(withKlassenModeSelection(BASE, true)).toEqual(BASE)
    expect(withKlassenModeSelection(BASE, false)).toEqual({ ...BASE, klassenMode: false, classId: null })
    expect(BASE).toMatchObject({ klassenMode: true, classId: "7" })
  })
})

describe("hasOptionsDraftChanges — only warn when draft differs (mgr-1)", () => {
  it("returns false for an untouched draft", () => {
    expect(hasOptionsDraftChanges(buildOptionsDraft(OPTIONS, true), BASE)).toBe(false)
  })

  it.each<Partial<OptionsDraft>>([
    { scoringMode: "accuracy" },
    { teams: "self" },
    { teamCount: 2 },
    { leaderboard: "all" },
    { endScreen: "top3" },
    { timeLimit: false },
    { roundRecap: true },
    { participantCap: 40 },
    { participantCap: "" },
    { experienceMode: "pyramidClimb" },
    { klassenMode: false },
    { classId: "99" },
    { sound: false },
  ])("returns true when only %j differs", (change) => {
    expect(hasOptionsDraftChanges({ ...BASE, ...change }, BASE)).toBe(true)
  })
})

describe("applyOptionsDraft — Übernehmen returns the options to put in force", () => {
  it("returns the edited options without the fields of the dialog", () => {
    const edited = { ...BASE, timeLimit: false, teamCount: 2, leaderboard: "all", participantCap: 50, sound: false } as const
    expect(applyOptionsDraft(edited)).toStrictEqual({
      ...OPTIONS, timeLimit: false, teamCount: 2, leaderboard: "all", participantCap: 50,
    })
  })

  it("returns nothing for an invalid cap or a class list without a class", () => {
    expect(applyOptionsDraft({ ...BASE, participantCap: "0" })).toBeNull()
    expect(applyOptionsDraft({ ...BASE, classId: null })).toBeNull()
    expect(applyOptionsDraft({ ...BASE, klassenMode: false, classId: null })).toMatchObject({ classId: null })
  })
})
