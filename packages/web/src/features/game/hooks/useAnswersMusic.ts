import { useEffect } from "react"

import { attemptPlay } from "@razzoozle/web/features/game/hooks/useSceneAmbient"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { releaseMediaAudio, setMediaVolume } from "@razzoozle/web/features/game/utils/mediaPlayback"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { soundGain, useSoundGain } from "@razzoozle/web/features/theme/preferences"

const MUSIC_VOLUME = 0.2

// One streaming element for all questions: decoding the whole track would hold
// it uncompressed in memory, and a fresh element needs a new tap to be allowed
// to play on iOS.
let music: { url: string; audio: HTMLAudioElement } | null = null

/** Loops the answer music while the caller is mounted. Muted players never load it. */
export function useAnswersMusic(enabled: boolean): void {
  const muted = useSoundStore((s) => s.muted)
  const gain = useSoundGain()
  const audible = gain > 0
  const url = useSoundUrl("answersMusic")

  useEffect(() => {
    if (!enabled || !audible || muted || typeof Audio === "undefined") return

    if (music?.url !== url) {
      if (music) releaseMediaAudio(music.audio)
      const created = new Audio(url)
      created.loop = true
      music = { url, audio: created }
    }
    const { audio } = music
    setMediaVolume(audio, MUSIC_VOLUME * soundGain())
    const detach = attemptPlay(audio)

    return () => {
      detach()
      audio.pause()
      audio.currentTime = 0
    }
  }, [enabled, audible, muted, url])

  useEffect(() => {
    if (enabled && gain && !muted && music?.url === url) setMediaVolume(music.audio, MUSIC_VOLUME * gain)
  }, [enabled, gain, muted, url])
}
