// Short sound effects for the live screens. Each clip is fetched and decoded once
// per session and shared by every screen; use-sound builds a new Howl on every
// mount, and Howler never releases them.
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { soundGain, useSoundGain } from "@razzoozle/web/features/theme/preferences"
import { useCallback, useEffect, useRef } from "react"

/** A phone's audio hardware may sleep again once nothing has played this long. */
const IDLE_MS = 30_000
/** A sound that had to wait longer for the browser's permission is dropped. */
const MAX_DELAY_MS = 1000

const clips = new Map<string, Promise<AudioBuffer>>()
let context: AudioContext | undefined
let idleTimer: ReturnType<typeof setTimeout> | undefined

const wake = (ctx: AudioContext): Promise<void> => {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => void ctx.suspend(), IDLE_MS)
  return ctx.state === "running" ? Promise.resolve() : ctx.resume()
}

const getContext = (): AudioContext => (context ??= new AudioContext())

// Browsers start a context suspended until a tap; iOS also stops it for calls.
export async function unlockSfx() {
  if (!useSoundStore.getState().muted && soundGain() && typeof AudioContext !== "undefined") {
    await wake(getContext())
  }
}

const fetchClip = async (url: string): Promise<AudioBuffer> => {
  const ctx = getContext()
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return ctx.decodeAudioData(await response.arrayBuffer())
}

export const loadClip = (url: string): Promise<AudioBuffer> => {
  let clip = clips.get(url)
  if (!clip) {
    clip = fetchClip(url)
    clips.set(url, clip)
    // The next screen tries again.
    clip.catch(() => clips.delete(url))
  }
  return clip
}

const start = (ctx: AudioContext, clip: AudioBuffer, volume: number, signal: AbortSignal) => {
  const scaledVolume = volume * soundGain()
  if (!scaledVolume || signal.aborted || document.visibilityState === "hidden" || useSoundStore.getState().muted) return
  const source = ctx.createBufferSource()
  const gain = ctx.createGain()
  source.buffer = clip
  gain.gain.value = scaledVolume
  source.connect(gain).connect(ctx.destination)
  const stop = () => source.stop()
  signal.addEventListener("abort", stop, { once: true })
  source.onended = () => signal.removeEventListener("abort", stop)
  source.start()
}

const playClip = (clip: AudioBuffer, volume: number, signal: AbortSignal) => {
  const ctx = getContext()
  const awake = wake(ctx)
  if (ctx.state === "running") {
    start(ctx, clip, volume, signal)
    return
  }
  const requestedAt = performance.now()
  awake.then(
    () => {
      if (performance.now() - requestedAt < MAX_DELAY_MS) start(ctx, clip, volume, signal)
    },
    () => {},
  )
}

/**
 * Returns a stable function that plays the clip at `url`. Called before the clip
 * has loaded, it plays once as soon as it has, unless the screen is gone by then.
 * The returned cleanup cancels queued and playing sounds for this hook.
 */
export function useSfx(url: string | undefined, volume: number) {
  const muted = useSoundStore((s) => s.muted)
  const gain = useSoundGain()
  const clipRef = useRef<AudioBuffer | null>(null)
  const playback = useRef<AbortController | null>(null)
  const stop = useCallback(() => {
    playback.current?.abort()
    playback.current = null
  }, [])

  useEffect(() => {
    if (!gain || muted || !url) return
    let active = true
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop()
    }
    document.addEventListener("visibilitychange", onVisibility)
    loadClip(url).then(
      (clip) => {
        if (!active) return
        clipRef.current = clip
        if (playback.current) playClip(clip, volume, playback.current.signal)
      },
      () => {},
    )

    return () => {
      active = false
      clipRef.current = null
      document.removeEventListener("visibilitychange", onVisibility)
      stop()
    }
  }, [url, volume, gain, muted, stop])

  return useCallback(() => {
    if (!url || !soundGain() || document.visibilityState === "hidden" || useSoundStore.getState().muted) return
    playback.current ??= new AbortController()
    if (clipRef.current) playClip(clipRef.current, volume, playback.current.signal)
    return stop
  }, [url, volume, stop])
}
