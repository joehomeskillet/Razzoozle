// Short sound effects for the live screens. Each clip is fetched and decoded once
// per session and shared by every screen; use-sound builds a new Howl on every
// mount, and Howler never releases them.
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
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

const getContext = (): AudioContext => {
  if (!context) {
    const ctx = new AudioContext()
    context = ctx
    // Browsers start a context suspended until a tap; iOS also stops it for calls.
    const onGesture = () => void wake(ctx).catch(() => {})
    for (const event of ["touchend", "click", "keydown"]) {
      document.addEventListener(event, onGesture, true)
    }
  }
  return context
}

const fetchClip = async (url: string): Promise<AudioBuffer> => {
  const ctx = getContext()
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return ctx.decodeAudioData(await response.arrayBuffer())
}

const loadClip = (url: string): Promise<AudioBuffer> => {
  let clip = clips.get(url)
  if (!clip) {
    clip = fetchClip(url)
    clips.set(url, clip)
    // The next screen tries again.
    clip.catch(() => clips.delete(url))
  }
  return clip
}

const start = (ctx: AudioContext, clip: AudioBuffer, volume: number) => {
  const source = ctx.createBufferSource()
  const gain = ctx.createGain()
  source.buffer = clip
  gain.gain.value = volume
  source.connect(gain).connect(ctx.destination)
  source.start()
}

const playClip = (clip: AudioBuffer, volume: number) => {
  const ctx = getContext()
  const awake = wake(ctx)
  if (ctx.state === "running") {
    start(ctx, clip, volume)
    return
  }
  const requestedAt = performance.now()
  awake.then(
    () => {
      if (performance.now() - requestedAt < MAX_DELAY_MS) start(ctx, clip, volume)
    },
    () => {},
  )
}

/**
 * Returns a stable function that plays the clip at `url`. Called before the clip
 * has loaded, it plays once as soon as it has, unless the screen is gone by then.
 */
export function useSfx(url: string, volume: number): () => void {
  const muted = useSoundStore((s) => s.muted)
  const clipRef = useRef<AudioBuffer | null>(null)
  const waitingRef = useRef(false)

  useEffect(() => {
    if (muted) return
    let active = true
    loadClip(url).then(
      (clip) => {
        if (!active) return
        clipRef.current = clip
        if (waitingRef.current) playClip(clip, volume)
        waitingRef.current = false
      },
      () => {},
    )

    return () => {
      active = false
      clipRef.current = null
      waitingRef.current = false
    }
  }, [url, volume, muted])

  return useCallback(() => {
    if (useSoundStore.getState().muted) return
    if (clipRef.current) playClip(clipRef.current, volume)
    else waitingRef.current = true
  }, [volume])
}
