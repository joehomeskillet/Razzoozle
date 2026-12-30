import type { Theme } from "@razzoozle/common/types/theme"
import { soundGains } from "@razzoozle/web/features/theme/preferences"

let playing: AudioContext | undefined

const stop = () => {
  void playing?.close()
  playing = undefined
}

/** A short tone as loud as the mode makes the sounds of a game. Nothing is loaded for it. */
export function playTestTone(mode: Theme["soundMode"]) {
  stop()
  const volume = 0.15 * soundGains[mode]
  if (!volume || typeof AudioContext === "undefined") return

  const context = new AudioContext()
  playing = context
  // iOS can start it asleep.
  void context.resume()
  const now = context.currentTime
  const tone = context.createOscillator()
  const level = context.createGain()
  tone.frequency.value = 660
  level.gain.setValueAtTime(volume, now)
  level.gain.exponentialRampToValueAtTime(0.001, now + 0.32)
  tone.connect(level).connect(context.destination)
  tone.onended = () => {
    if (playing === context) stop()
  }
  tone.start(now)
  tone.stop(now + 0.33)
}
