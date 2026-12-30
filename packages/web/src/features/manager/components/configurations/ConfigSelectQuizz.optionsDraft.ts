import type { LeaderboardMode } from "@razzoozle/common/types/game/socket"
import type { ExperienceModeKey } from "./ConfigSelectQuizz"
import type { ParticipantCapDraft } from "./ParticipantCapSetting"

/**
 * Draft-state pure logic for the "Spieloptionen" dialog (star-brand.md
 * Dialog-Muster / Owner-Entscheid 2026-08-04): the dialog edits a local
 * snapshot of the start-options and only writes it back to the committed
 * config state when the manager clicks "Optionen übernehmen". Extracted out
 * of ConfigSelectQuizz.tsx so the commit/rollback semantics stay testable
 * without a DOM (this repo's web tests run under a plain node environment,
 * see vitest.config.ts).
 */
export interface OptionsDraft {
  scoringMode: "speed" | "accuracy"
  teamMode: boolean
  teamAssignment: "self" | "auto"
  klassenMode: boolean
  classId: string
  endScreen: string
  roundRecap: boolean
  leaderboard: LeaderboardMode
  participantCap: ParticipantCapDraft
  experienceMode: ExperienceModeKey
}

/** Snapshot the currently committed options into a fresh, independent draft. */
export const buildOptionsDraft = (committed: OptionsDraft): OptionsDraft => ({
  scoringMode: committed.scoringMode,
  teamMode: committed.teamMode,
  teamAssignment: committed.teamAssignment,
  klassenMode: committed.klassenMode,
  classId: committed.classId,
  endScreen: committed.endScreen,
  roundRecap: committed.roundRecap,
  leaderboard: committed.leaderboard,
  participantCap: committed.participantCap,
  experienceMode: committed.experienceMode,
})

/**
 * True when the in-dialog draft differs from the last committed options.
 * Used to gate the "Änderungen verwerfen?" warning (mgr-1) so a plain open/
 * close without edits never prompts.
 */
export const hasOptionsDraftChanges = (
  draft: OptionsDraft,
  committed: OptionsDraft,
): boolean =>
  draft.scoringMode !== committed.scoringMode ||
  draft.teamMode !== committed.teamMode ||
  draft.teamAssignment !== committed.teamAssignment ||
  draft.klassenMode !== committed.klassenMode ||
  draft.classId !== committed.classId ||
  draft.endScreen !== committed.endScreen ||
  draft.roundRecap !== committed.roundRecap ||
  draft.leaderboard !== committed.leaderboard ||
  draft.participantCap !== committed.participantCap ||
  draft.experienceMode !== committed.experienceMode

/**
 * Applies the "Klassen-Modus" segmented choice to a draft. Turning it off
 * also clears the selected class — mirrors the reset effect that used to
 * run against the live `klassenMode` state before the draft existed.
 */
export const withKlassenModeSelection = (
  draft: OptionsDraft,
  enabled: boolean,
): OptionsDraft => ({
  ...draft,
  klassenMode: enabled,
  classId: enabled ? draft.classId : "",
})

/**
 * Applies the team-mode segmented choice ("off" | "self" | "auto") to a
 * draft. Picking "off" only disables team mode; picking an assignment turns
 * team mode on and records which assignment was chosen.
 */
export const withTeamModeSelection = (
  draft: OptionsDraft,
  selection: "off" | "self" | "auto",
): OptionsDraft =>
  selection === "off"
    ? { ...draft, teamMode: false }
    : { ...draft, teamMode: true, teamAssignment: selection }

/** Committed-state setters the "Optionen übernehmen" action writes into. */
export interface OptionsDraftSetters {
  setScoringMode: (value: OptionsDraft["scoringMode"]) => void
  setTeamMode: (value: boolean) => void
  setTeamAssignment: (value: OptionsDraft["teamAssignment"]) => void
  setKlassenMode: (value: boolean) => void
  setClassId: (value: string) => void
  setEndScreen: (value: string) => void
  setRoundRecap: (value: boolean) => void
  setLeaderboard: (value: OptionsDraft["leaderboard"]) => void
  setParticipantCap: (value: number | null) => void
  setExperienceMode: (value: OptionsDraft["experienceMode"]) => void
}

/**
 * Commits every draft field to its committed-state setter. This is the ONLY
 * path that writes draft edits into the live config used by `handleSubmit`.
 * Cancel/×/Esc/overlay only call this after the manager confirms "Übernehmen"
 * on the discard-changes warning; plain "Verwerfen" closes without calling it.
 */
export const applyOptionsDraft = (
  draft: OptionsDraft,
  setters: OptionsDraftSetters,
): boolean => {
  if (typeof draft.participantCap === "string") return false

  setters.setScoringMode(draft.scoringMode)
  setters.setTeamMode(draft.teamMode)
  setters.setTeamAssignment(draft.teamAssignment)
  setters.setKlassenMode(draft.klassenMode)
  setters.setClassId(draft.classId)
  setters.setEndScreen(draft.endScreen)
  setters.setRoundRecap(draft.roundRecap)
  setters.setLeaderboard(draft.leaderboard)
  setters.setParticipantCap(draft.participantCap)
  setters.setExperienceMode(draft.experienceMode)
  return true
}
