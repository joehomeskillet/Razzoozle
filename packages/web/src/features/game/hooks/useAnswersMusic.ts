import { useEffect } from "react"

import { attemptPlay } from "@razzoozle/web/features/game/hooks/useSceneAmbient"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"

const MUSIC_VOLUME = 0.2

// One streaming element for all questions: decoding the whole track would hold
// it uncompressed in memory, and a fresh element needs a new tap to be allowed
// to play on iOS.
let music: { url: string; audio: HTMLAudioElement } | null = null

/** Loops the answer music while the caller is mounted. Muted players never load it. */
export function useAnswersMusic(enabled: boolean): void {
  const muted = useSoundStore((s) => s.muted)
  const url = useSoundUrl("answersMusic")

  useEffect(() => {
    if (!enabled || muted || typeof Audio === "undefined") return

    if (music?.url !== url) {
      const created = new Audio(url)
      created.loop = true
      created.volume = MUSIC_VOLUME
      music = { url, audio: created }
    }
    const { audio } = music
    const detach = attemptPlay(audio)

    return () => {
      detach()
      audio.pause()
      audio.currentTime = 0
    }
  }, [enabled, muted, url])
}
