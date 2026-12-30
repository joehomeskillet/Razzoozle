/**
 * useAudioUnlock — audio unlock on the first user gesture with sound on.
 *
 * Browsers block `HTMLAudioElement.play()` without a prior user interaction.
 * This hook arms `pointerdown` / `keydown` listeners that call
 * `unlockAudio()` to preload silently. They are removed once that has happened,
 * so a gesture while the design has sound off does not use up the unlock.
 * Web Audio uses touchend/click/keydown throughout the game, even after a muted start.
 *
 * Idempotent: the `unlockAudio()` function tracks its own state via an
 * internal `audioUnlocked` flag, so duplicate hook mounts or calls are
 * harmless.
 */
import { useEffect } from "react"
import { unlockAudio } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { resumeMediaAudio } from "../utils/mediaPlayback"
import { unlockSfx } from "../utils/useSfx"

export function useAudioUnlock(): void {
  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }

    const stopUnlocking = () => {
      window.removeEventListener("pointerdown", onGesture)
      window.removeEventListener("keydown", onGesture)
    }
    const onGesture = () => {
      if (unlockAudio()) stopUnlocking()
    }

    window.addEventListener("pointerdown", onGesture)
    window.addEventListener("keydown", onGesture)
    const gestures = ["touchend", "click", "keydown"]
    const resume = () => {
      resumeMediaAudio()
      void unlockSfx().catch(() => {})
    }
    for (const event of gestures) document.addEventListener(event, resume)

    return () => {
      stopUnlocking()
      for (const event of gestures) document.removeEventListener(event, resume)
    }
  }, [])
}
