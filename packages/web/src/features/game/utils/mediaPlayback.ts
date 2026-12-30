// iOS can ignore HTMLMediaElement.volume. Keep those tracks streaming and
// apply their gain through Web Audio when the element can't set its volume.
let context: AudioContext | undefined
const nodes = new WeakMap<HTMLAudioElement, { source: MediaElementAudioSourceNode; gain: GainNode }>()

export function setMediaVolume(audio: HTMLAudioElement, volume: number) {
  let route = nodes.get(audio)
  if (!route) {
    audio.volume = volume
    if (audio.volume === volume || typeof AudioContext === "undefined") return

    context ??= new AudioContext()
    const source = context.createMediaElementSource(audio)
    const gain = context.createGain()
    source.connect(gain).connect(context.destination)
    route = { source, gain }
    nodes.set(audio, route)
  }
  route.gain.gain.value = volume
}

export function resumeMediaAudio() {
  if (context && context.state !== "running") void context.resume().catch(() => {})
}

export function playMedia(audio: HTMLAudioElement) {
  if (nodes.has(audio)) resumeMediaAudio()
  return audio.play()
}

/** Release a discarded element. Cached elements retain their one media source. */
export function releaseMediaAudio(audio: HTMLAudioElement) {
  const route = nodes.get(audio)
  route?.source.disconnect()
  route?.gain.disconnect()
  nodes.delete(audio)
}
