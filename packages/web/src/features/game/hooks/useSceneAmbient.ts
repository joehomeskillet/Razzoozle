/**
 * useSceneAmbient — loops a low-volume ambient track under the experience
 * scenes (Garden / Pyramid / DeepSea). Music sits BELOW the cue sounds
 * (`fireFeedback` uses ~0.6 volume), so this hook pins volume to 0.25 and
 * honours the global `useSoundStore.muted` toggle — when muted, the track
 * is paused instead of just ducked, so a player who toggled sound off
 * really gets silence.
 *
 * Why a hook and not a module-scope Audio singleton like
 * `firstCorrectSound.ts`? Three reasons the brief requires it:
 *   1. Different scenes own different ambient URLs, and a hook receives
 *      its `src` as a prop — a module singleton would have to juggle all
 *      three paths and stop the wrong one on route changes.
 *   2. The global mute toggle has to be observed in real time, not just
 *      read once at preload. A hook subscribes to `useSoundStore.muted`;
 *      a module fn would need its own subscription plumbing.
 *   3. Browser autoplay policy: `play()` is rejected before the first user
 *      gesture, so the hook needs to attach a one-shot `pointerdown` /
 *      `keydown` listener that retries playback the moment the user
 *      interacts. The retry has to be torn down on unmount (a leaked
 *      global listener would start playing the wrong scene's track after
 *      a route change).
 *
 * Audio is created inside the effect, not at module import, so the
 * network request is deferred until the scene actually mounts — a
 * preset/lobby route never warms the cache unnecessarily.
 */
import { useEffect, useRef } from "react"

import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { playMedia, releaseMediaAudio, setMediaVolume } from "@razzoozle/web/features/game/utils/mediaPlayback"
import { soundGain, useSoundGain } from "@razzoozle/web/features/theme/preferences"

/** Volume ceiling. Music lies under the cue sounds (`fireFeedback` = 0.6). */
const AMBIENT_VOLUME = 0.25

/**
 * Attempt to start playback; on rejection (autoplay-blocked, asset 404,
 * etc.) arm a one-shot user-gesture retry. Returns a cleanup fn the
 * caller MUST invoke on unmount — otherwise the next scene's track would
 * resume on a stale audio element after a route change.
 *
 * Idempotent on re-invocation: each `{ once: true }` listener auto-removes
 * itself after firing, so duplicate arms just become duplicate redundant
 * retries that resolve harmlessly.
 */
export function attemptPlay(audio: HTMLAudioElement): () => void {
  const canPlay = () => soundGain() && !useSoundStore.getState().muted
  if (!canPlay()) return () => {}
  let cancelled = false
  let cleanup: (() => void) | null = null
  void playMedia(audio).then(() => {
    if (cleanup) {
      cleanup()
      cleanup = null
    }
  }).catch(() => {
    // Stopped before playback began: pause() rejects the pending play().
    if (cancelled) return
    // Autoplay-blocked (or 404). Arm a one-shot gesture retry. Kept on
    // `window` because the audio element lives outside the React tree.
    let detached = false
    const detach = () => {
      if (detached) return
      detached = true
      window.removeEventListener("pointerdown", onGesture)
      window.removeEventListener("keydown", onGesture)
    }
    const onGesture = () => {
      detach()
      if (!canPlay()) return
      void playMedia(audio).catch(() => {
        // Still rejected (e.g. asset gone). Stay silent.
      })
    }
    window.addEventListener("pointerdown", onGesture, { once: true })
    window.addEventListener("keydown", onGesture, { once: true })
    cleanup = detach
  })
  return () => {
    cancelled = true
    if (cleanup) {
      cleanup()
      cleanup = null
    }
  }
}

export function useSceneAmbient(src: string): void {
  const muted = useSoundStore((s) => s.muted)
  const gain = useSoundGain()
  const audible = gain > 0

  // Ref to the currently-mounted audio element. Both effects (mount and
  // mute-toggle) need to reach the same instance; the ref keeps them in
  // sync without re-creating the element when `muted` changes.
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const detachRef = useRef<(() => void) | null>(null)

  // Mount / unmount: create the element and tear it down. Playback is
  // driven entirely by the mute effect below — calling `attemptPlay` from
  // here too would double-fire on initial mount (both effects run on
  // mount). `src` is in the dep list so swapping ambient tracks tears the
  // old one down and starts the new one.
  useEffect(() => {
    if (!audible || typeof window === "undefined" || typeof Audio === "undefined") {
      return
    }

    const audio = new Audio(src)
    audio.loop = true
    setMediaVolume(audio, AMBIENT_VOLUME * soundGain())
    audio.preload = "auto"
    audioRef.current = audio

    return () => {
      if (detachRef.current) {
        detachRef.current()
        detachRef.current = null
      }
      audio.pause()
      releaseMediaAudio(audio)
      // Release src + load() so the browser drops the decoder and aborts
      // the pending network request instead of holding the Audio element
      // alive until GC.
      audio.src = ""
      audio.load()
      if (audioRef.current === audio) {
        audioRef.current = null
      }
    }
  }, [src, audible])

  // Mute toggle + initial play: runs on mount (handles unmuted-at-mount)
  // AND whenever `muted` flips. Pause when muted, attemptPlay when
  // unmuted (which handles both resume-after-pause and autoplay-blocked
  // recovery via its catch-arm).
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const sync = () => {
      detachRef.current?.()
      detachRef.current = null
      if (!gain || muted || document.visibilityState === "hidden") audio.pause()
      else {
        setMediaVolume(audio, AMBIENT_VOLUME * gain)
        detachRef.current = attemptPlay(audio)
      }
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => document.removeEventListener("visibilitychange", sync)
  }, [gain, muted, src])
}
