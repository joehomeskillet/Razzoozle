// "We are the champions" sting for the first player to answer correctly.
// Uses the native Web Audio API (no extra dep) and preloads on game start so it
// plays instantly when the result arrives.
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { soundGain } from "@razzoozle/web/features/theme/preferences"
import { SOUND_DEFAULTS } from "@razzoozle/common/constants"
import { loadClip } from "./useSfx"

export const preloadFirstCorrectSound = () => {
  // Respect the global mute toggle. Read straight from the store (this is a
  // plain module fn, not a hook) so it stays in sync with the useSound calls.
  if (useSoundStore.getState().muted || !soundGain()) return
  // Share the context that useAudioUnlock wakes before a result arrives by socket.
  // Use the standard podiumFirst sound from SOUND_DEFAULTS (/sounds/first.mp3)
  // The chime asset is optional and may 404. The clip cache tracks load failure
  // so the next screen can retry without surfacing an uncaught error.
  void loadClip(SOUND_DEFAULTS.podiumFirst).catch(() => {})
}
