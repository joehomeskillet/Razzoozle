import type { ParticipantCapDraft } from "./ParticipantCapSetting"
import type { PlayOptions } from "./play/playOptions"

/**
 * Draft of the "Spieloptionen" dialog (star-brand.md Dialog-Muster /
 * Owner-Entscheid 2026-08-04): the dialog edits a copy of the options. Only
 * "Optionen übernehmen" hands it back; closing with changes asks first.
 */
export interface OptionsDraft extends Omit<PlayOptions, "participantCap"> {
  participantCap: ParticipantCapDraft
  /** On before a class is chosen. A game needs both, see applyOptionsDraft. */
  klassenMode: boolean
  /** Sound on the projector. Lives in the sound store, not in the options. */
  sound: boolean
}

/** A fresh, independent draft of the options in force. */
export const buildOptionsDraft = (options: PlayOptions, sound: boolean): OptionsDraft => ({
  ...options,
  klassenMode: options.classId !== null,
  sound,
})

/**
 * True when the draft differs from the options in force. Gates the question
 * before closing (mgr-1), so opening and closing without edits never asks.
 */
export const hasOptionsDraftChanges = (draft: OptionsDraft, committed: OptionsDraft): boolean =>
  (Object.keys(committed) as (keyof OptionsDraft)[]).some((key) => draft[key] !== committed[key])

/** Turning the class list off also clears the selected class. */
export const withKlassenModeSelection = (draft: OptionsDraft, enabled: boolean): OptionsDraft => ({
  ...draft,
  klassenMode: enabled,
  classId: enabled ? draft.classId : null,
})

/** The options to put in force, or null while the draft is incomplete. */
export const applyOptionsDraft = ({ klassenMode, sound: _sound, ...draft }: OptionsDraft): PlayOptions | null => {
  const { participantCap } = draft
  if (typeof participantCap === "string" || (klassenMode && draft.classId === null)) return null
  return { ...draft, participantCap }
}
