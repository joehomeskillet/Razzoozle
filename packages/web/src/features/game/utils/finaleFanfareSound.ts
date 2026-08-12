// Ascending major chord fanfare for game completion (WP #33a).
// Plays once when the finale screen mounts. Uses native Audio API and preloads
// on demand (not game-start like firstCorrectSound, since the finale is async).
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { SOUND_DEFAULTS } from "@razzoozle/common/constants"

let audio: HTMLAudioElement | null = null
let loadFailed = false

export const preloadFinaleFanfareSound = () => {
  if (!audio) {
    const soundUrl = SOUND_DEFAULTS.finaleFanfare
    audio = new Audio(soundUrl)
    audio.preload = "auto"
    audio.volume = 0.7
    // Swallow load/404 errors: the fanfare is optional, no console spam.
    audio.addEventListener("error", () => {
      loadFailed = true
    })
    audio.load()
  }
}

export const playFinaleFanfareSound = () => {
  // Respect the global mute toggle. Read straight from the store (this is a
  // plain module fn, not a hook) so it stays in sync with the useSound calls.
  if (useSoundStore.getState().muted) {
    return
  }

  preloadFinaleFanfareSound()

  if (audio && !loadFailed) {
    audio.currentTime = 0
    void audio.play().catch(() => {
      // Ignore autoplay rejection and missing-asset (404) rejections — the
      // fanfare is optional and must degrade silently.
    })
  }
}
