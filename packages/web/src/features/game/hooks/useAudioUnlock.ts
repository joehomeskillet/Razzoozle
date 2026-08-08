/**
 * useAudioUnlock — one-shot audio unlock on first user gesture.
 * 
 * Browsers block `HTMLAudioElement.play()` without a prior user interaction.
 * This hook arms a one-time `pointerdown` / `keydown` listener that calls
 * `unlockAudio()` to preload and play silence, warming the audio context.
 * After firing, the listener is removed.
 *
 * Idempotent: the `unlockAudio()` function tracks its own state via an
 * internal `audioUnlocked` flag, so duplicate hook mounts or calls are
 * harmless.
 */
import { useEffect } from "react"
import { unlockAudio } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"

export function useAudioUnlock(): void {
  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }

    const onGesture = () => {
      unlockAudio()
      // Listeners are auto-removed by { once: true }
    }

    window.addEventListener("pointerdown", onGesture, { once: true })
    window.addEventListener("keydown", onGesture, { once: true })

    return () => {
      // Cleanup if unmounted before gesture fires (e.g. early route change).
      // { once: true } listeners auto-remove, but be explicit for clarity.
      window.removeEventListener("pointerdown", onGesture)
      window.removeEventListener("keydown", onGesture)
    }
  }, [])
}
