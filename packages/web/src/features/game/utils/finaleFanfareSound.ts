// Ascending major chord fanfare for game completion (WP #33a).
// Plays once when the finale screen mounts. Uses native Audio API and preloads
// on demand (not game-start like firstCorrectSound, since the finale is async).
// Gracefully degrades in SSR/Node.js environments where Audio is unavailable.
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { SOUND_DEFAULTS } from "@razzoozle/common/constants"

let audio: HTMLAudioElement | null = null
// The fanfare asset is optional and may 404. Track load failure so we can skip
// playback silently instead of letting the browser surface an uncaught error.
let loadFailed = false

export const preloadFinaleFanfareSound = () => {
  // Defensive: Audio is unavailable in SSR/Node.js environments. Only create
  // the element if the browser Audio constructor is available (matches pattern
  // from firstCorrectSound.ts).
  if (!audio && typeof Audio !== "undefined") {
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
  if (useSoundStore.getState().muted || (typeof document !== "undefined" && document.hidden)) {
    return
  }

  preloadFinaleFanfareSound()

  if (audio && !loadFailed) {
    audio.currentTime = 0
    void audio.play().catch(() => {
      // Ignore autoplay rejection and missing-asset (404) rejections — the
      // fanfare is optional and must degrade silently.
    })
    return () => audio?.pause()
  }
}
