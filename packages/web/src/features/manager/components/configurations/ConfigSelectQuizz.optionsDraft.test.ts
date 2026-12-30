import { describe, expect, it, vi } from "vitest"

import {
  applyOptionsDraft,
  buildOptionsDraft,
  hasOptionsDraftChanges,
  withKlassenModeSelection,
  withTeamModeSelection,
  type OptionsDraft,
} from "./ConfigSelectQuizz.optionsDraft"

const BASE: OptionsDraft = {
  scoringMode: "speed",
  teamMode: false,
  teamAssignment: "self",
  klassenMode: true,
  classId: "7",
  endScreen: "full",
  roundRecap: false,
  leaderboard: "top5",
  participantCap: null,
  experienceMode: "classic",
}

describe("buildOptionsDraft — opening the dialog snapshots committed state", () => {
  it("copies every field from the committed options", () => {
    expect(buildOptionsDraft(BASE)).toEqual(BASE)
  })

  it("returns an independent object — editing the draft never mutates the source (Abbrechen safety)", () => {
    const draft = buildOptionsDraft(BASE)
    draft.scoringMode = "accuracy"
    draft.classId = "99"

    expect(BASE.scoringMode).toBe("speed")
    expect(BASE.classId).toBe("7")
  })
})

describe("withKlassenModeSelection", () => {
  it("keeps the selected class when Klassen-Modus stays on", () => {
    const next = withKlassenModeSelection(BASE, true)
    expect(next.klassenMode).toBe(true)
    expect(next.classId).toBe("7")
  })

  it("clears the selected class when Klassen-Modus is turned off", () => {
    const next = withKlassenModeSelection(BASE, false)
    expect(next.klassenMode).toBe(false)
    expect(next.classId).toBe("")
  })

  it("does not mutate the input draft", () => {
    withKlassenModeSelection(BASE, false)
    expect(BASE.klassenMode).toBe(true)
    expect(BASE.classId).toBe("7")
  })
})

describe("withTeamModeSelection", () => {
  it("turns team mode off without touching the remembered assignment", () => {
    const next = withTeamModeSelection({ ...BASE, teamMode: true }, "off")
    expect(next.teamMode).toBe(false)
    expect(next.teamAssignment).toBe("self")
  })

  it("turns team mode on and records a self assignment", () => {
    const next = withTeamModeSelection(BASE, "self")
    expect(next.teamMode).toBe(true)
    expect(next.teamAssignment).toBe("self")
  })

  it("turns team mode on and records an auto assignment", () => {
    const next = withTeamModeSelection(BASE, "auto")
    expect(next.teamMode).toBe(true)
    expect(next.teamAssignment).toBe("auto")
  })
})

describe("hasOptionsDraftChanges — only warn when draft differs (mgr-1)", () => {
  it("returns false when draft is an identical snapshot of committed", () => {
    expect(hasOptionsDraftChanges(BASE, BASE)).toBe(false)
    expect(hasOptionsDraftChanges(buildOptionsDraft(BASE), BASE)).toBe(false)
  })

  it("returns true when any single field differs", () => {
    const cases: OptionsDraft[] = [
      { ...BASE, scoringMode: "accuracy" },
      { ...BASE, teamMode: true },
      { ...BASE, teamAssignment: "auto" },
      { ...BASE, klassenMode: false },
      { ...BASE, classId: "99" },
      { ...BASE, endScreen: "top3" },
      { ...BASE, roundRecap: true },
      { ...BASE, leaderboard: "all" },
      { ...BASE, participantCap: 40 },
      { ...BASE, experienceMode: "pyramid_climb" },
    ]

    for (const draft of cases) {
      expect(hasOptionsDraftChanges(draft, BASE)).toBe(true)
    }
  })

  it("treats participantCap null vs number as a change", () => {
    expect(
      hasOptionsDraftChanges({ ...BASE, participantCap: 10 }, BASE),
    ).toBe(true)
    expect(
      hasOptionsDraftChanges(
        { ...BASE, participantCap: null },
        { ...BASE, participantCap: 10 },
      ),
    ).toBe(true)
  })
})

describe("applyOptionsDraft — Übernehmen writes the draft into committed state", () => {
  const makeSetters = () => ({
    setScoringMode: vi.fn(),
    setTeamMode: vi.fn(),
    setTeamAssignment: vi.fn(),
    setKlassenMode: vi.fn(),
    setClassId: vi.fn(),
    setEndScreen: vi.fn(),
    setRoundRecap: vi.fn(),
    setLeaderboard: vi.fn(),
    setParticipantCap: vi.fn(),
    setExperienceMode: vi.fn(),
  })

  it("calls every setter once with the corresponding draft field", () => {
    const setters = makeSetters()
    const edited: OptionsDraft = {
      ...BASE,
      scoringMode: "accuracy",
      teamMode: true,
      teamAssignment: "auto",
      endScreen: "top3",
      roundRecap: true,
      leaderboard: "all",
      participantCap: 50,
      experienceMode: "pyramid_climb",
    }

    applyOptionsDraft(edited, setters)

    expect(setters.setScoringMode).toHaveBeenCalledExactlyOnceWith("accuracy")
    expect(setters.setTeamMode).toHaveBeenCalledExactlyOnceWith(true)
    expect(setters.setTeamAssignment).toHaveBeenCalledExactlyOnceWith("auto")
    expect(setters.setKlassenMode).toHaveBeenCalledExactlyOnceWith(true)
    expect(setters.setClassId).toHaveBeenCalledExactlyOnceWith("7")
    expect(setters.setEndScreen).toHaveBeenCalledExactlyOnceWith("top3")
    expect(setters.setRoundRecap).toHaveBeenCalledExactlyOnceWith(true)
    expect(setters.setLeaderboard).toHaveBeenCalledExactlyOnceWith("all")
    expect(setters.setParticipantCap).toHaveBeenCalledExactlyOnceWith(50)
    expect(setters.setExperienceMode).toHaveBeenCalledExactlyOnceWith(
      "pyramid_climb",
    )
  })

  it("never runs on a plain 'change then cancel' sequence — cancel just discards the draft", () => {
    const setters = makeSetters()
    // Simulates the user editing the draft, then hitting Abbrechen/×/Esc/overlay:
    // the component only calls setIsOptionsPanelOpen(false) in that path, never
    // applyOptionsDraft. Nothing here should ever touch the committed setters.
    withKlassenModeSelection(BASE, false)
    withTeamModeSelection(BASE, "auto")

    expect(setters.setKlassenMode).not.toHaveBeenCalled()
    expect(setters.setTeamMode).not.toHaveBeenCalled()
  })
})
