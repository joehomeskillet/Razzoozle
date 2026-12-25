/**
 * useAudioUnlock — one-shot audio unlock on first user gesture.
 *
 * Browsers block `HTMLAudioElement.play()` without a prior user interaction.
 * This hook arms a one-time `pointerdown` / `keydown` listener that calls
 * `unlockAudio()` to preload silently. After firing, the listener is removed.
 * Web Audio uses touchend/click/keydown throughout the game, even after a muted start.
 *
 * Idempotent: the `unlockAudio()` function tracks its own state via an
 * internal `audioUnlocked` flag, so duplicate hook mounts or calls are
 * harmless.
 */
import { useEffect } from "react"
import { unlockAudio } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { unlockSfx } from "../utils/useSfx"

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
    const gestures = ["touchend", "click", "keydown"]
    const resume = () => void unlockSfx().catch(() => {})
    for (const event of gestures) document.addEventListener(event, resume)

    return () => {
      // Cleanup if unmounted before gesture fires (e.g. early route change).
      // { once: true } listeners auto-remove, but be explicit for clarity.
      window.removeEventListener("pointerdown", onGesture)
      window.removeEventListener("keydown", onGesture)
      for (const event of gestures) document.removeEventListener(event, resume)
    }
  }, [])
}
