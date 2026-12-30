// Experience feedback service — maps high-level cues to audio + haptic feedback.
// Reads preferences directly from stores (no hooks, works in imperative contexts).
// Handles deduplication with a short time window to prevent feedback storms.

import { type ExperienceFeedbackCue } from "@razzoozle/common/experience-kit/feedbackCue"
import { SOUND_DEFAULTS, type SoundSlot } from "@razzoozle/common/constants"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { playMedia, setMediaVolume } from "@razzoozle/web/features/game/utils/mediaPlayback"
import {
  hapticTap,
  hapticSuccess,
  hapticError,
  hapticWin,
  hapticCountdown,
  hapticAchievement,
} from "@razzoozle/web/features/game/utils/haptics"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { soundGain } from "@razzoozle/web/features/theme/preferences"

// Cue-to-{SoundSlot, HapticFn} mapping. Cues without dedicated sound slots use
// generic placeholders (show, boump) — these are known gaps in SOUND_SLOTS and
// should be replaced when new slots are added to the theme system.
const CUE_MAP: Record<
  ExperienceFeedbackCue,
  {
    soundSlot: SoundSlot
    haptic: () => void
  }
> = {
  "progress-small": {
    soundSlot: "answersSound",
    haptic: hapticTap,
  },
  "progress-large": {
    soundSlot: "show",
    haptic: hapticSuccess,
  },
  "negative-small": {
    soundSlot: "boump",
    haptic: hapticError,
  },
  "negative-large": {
    soundSlot: "boump",
    haptic: hapticError,
  },
  "powerup-ready": {
    soundSlot: "show", // placeholder: no dedicated powerup-ready slot
    haptic: hapticCountdown,
  },
  "powerup-activate": {
    soundSlot: "boump", // placeholder: no dedicated powerup-activate slot
    haptic: hapticSuccess,
  },
  "shield-block": {
    soundSlot: "boump", // placeholder: no dedicated shield-block slot
    haptic: hapticTap,
  },
  "phase-complete": {
    soundSlot: "results",
    haptic: hapticSuccess,
  },
  achievement: {
    soundSlot: "tierGold",
    haptic: () => hapticAchievement("gold"),
  },
  "game-win": {
    soundSlot: "podiumFirst",
    haptic: hapticWin,
  },
  "game-loss": {
    soundSlot: "boump",
    haptic: hapticError,
  },
}

// Deduplication window (ms): same cue fired within this window is skipped.
// Prevents feedback storms from rapid state changes.
const DEDUP_WINDOW_MS = 150

// In-module dedup map: Map<cue, lastFireTimeMs>
const lastFiredTime = new Map<ExperienceFeedbackCue, number>()

// Cached Audio objects keyed by slot, preloaded on first use.
const audioCache = new Map<SoundSlot, HTMLAudioElement | null>()

// Track whether audio unlock gesture has been performed (to bypass autoplay policy).
const activeClips = new Map<SoundSlot, () => void>()
let audioUnlocked = false

export interface FireFeedbackOptions {
  // Force bypass deduplication for this cue (useful for guaranteed feedback).
  bypassDedup?: boolean
  volume?: number
}

export const fireFeedback = (cue: ExperienceFeedbackCue, opts?: FireFeedbackOptions) => {
  // Unknown cue: silently ignore instead of crashing.
  if (!(cue in CUE_MAP)) {
    return
  }

  // Deduplication: skip if same cue fired recently (unless bypassDedup).
  if (!opts?.bypassDedup) {
    const now = performance.now()
    const last = lastFiredTime.get(cue) ?? -Infinity
    if (now - last < DEDUP_WINDOW_MS) {
      return
    }
    lastFiredTime.set(cue, now)
  }

  const { soundSlot, haptic } = CUE_MAP[cue]

  // Fire audio (if not muted).
  const stop = playAudio(soundSlot, opts?.volume)

  // Fire haptic (independently gated by haptics-enabled toggle).
  haptic()
  return stop
}

// Perform audio unlock on first user gesture (click, keydown, etc.)
// Loading is silent. A browser may still require a gesture for playback.
// False while sound is off: the caller then has to try again on a later gesture.
export const unlockAudio = () => {
  if (audioUnlocked) return true
  if (!soundGain()) return false

  audioUnlocked = true

  // Preload all sound slots once to warm up audio context.
  const slots: SoundSlot[] = Object.keys(CUE_MAP).map((cue) => CUE_MAP[cue as ExperienceFeedbackCue].soundSlot)
  const uniqueSlots = Array.from(new Set(slots))

  uniqueSlots.forEach((slot) => {
    playAudio(slot, 0.6, true)
  })
  return true
}

// Play audio from the sound slot. Falls back to SOUND_DEFAULTS if theme override
// is absent or null. Respects the global mute toggle.
export const playAudio = (slot: SoundSlot, volume = 0.6, preloadOnly = false) => {
  const scaledVolume = volume * soundGain()
  if (!scaledVolume || typeof Audio === "undefined" || useSoundStore.getState().muted) {
    return
  }

  // Fetch URL from theme or defaults.
  const theme = useThemeStore.getState().theme
  const url = theme.sounds?.[slot] ?? SOUND_DEFAULTS[slot]

  if (!url) {
    return
  }

  // Reuse cached Audio if available; create + cache on first use.
  let audio = audioCache.get(slot)
  if (!audio) {
    audio = new Audio(url)
    audio.addEventListener("error", () => {
      // Load failure: mark as null so we don't retry repeatedly.
      audioCache.set(slot, null)
    })
    audio.load()
    audioCache.set(slot, audio)
  }

  // Skip playback if load failed (null in cache).
  if (!audio) {
    return
  }

  // Play: reset time and fire, with error logging for diagnosis.
  if (preloadOnly || (typeof document !== "undefined" && document.visibilityState === "hidden")) return
  activeClips.get(slot)?.()
  const clip = audio
  const doc = globalThis.document
  const syncGain = () => {
    const gain = soundGain()
    if (!gain || useSoundStore.getState().muted) {
      detach()
      clip.pause()
    } else {
      setMediaVolume(clip, volume * gain)
    }
  }
  const unsubscribeTheme = useThemeStore.subscribe(syncGain)
  const unsubscribeMute = useSoundStore.subscribe(syncGain)
  const detach = () => {
    unsubscribeTheme()
    unsubscribeMute()
    doc?.removeEventListener("visibilitychange", stop)
    activeClips.delete(slot)
    clip.onended = null
  }
  const stop = () => {
    if (clip.onended !== detach) return
    detach()
    if (doc?.hidden || clip.paused || typeof requestAnimationFrame === "undefined") {
      clip.pause()
      return
    }
    const start = performance.now()
    const fade = () => {
      if (clip.onended !== null) return
      const t = Math.min(1, (performance.now() - start) / 120)
      setMediaVolume(clip, volume * soundGain() * (1 - t))
      if (t < 1) requestAnimationFrame(fade)
      else clip.pause()
    }
    requestAnimationFrame(fade)
  }
  activeClips.set(slot, detach)
  clip.onended = detach
  doc?.addEventListener("visibilitychange", stop)
  setMediaVolume(audio, scaledVolume)
  audio.currentTime = 0
  void playMedia(audio).catch((err) => {
    // Log error for diagnosis (autoplay policy, 404, NotAllowedError, etc.)
    if (clip.onended === detach) detach()
    console.warn(`[audio] play rejected for slot="${slot}"`, err?.name, err?.message)
  })
  return stop
}

// Exported for testing: clear all dedup and audio state.
export const __clearCache__ = () => {
  for (const detach of activeClips.values()) detach()
  lastFiredTime.clear()
  audioCache.clear()
  audioUnlocked = false
}
