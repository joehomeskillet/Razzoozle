import type { ExperienceRenderQuality } from "./experience-pixi.types"

/** Hardware capability hints sampled from `navigator` at startup. */
export interface ExperienceHardwareHints {
  hardwareConcurrency?: number
  deviceMemory?: number
  saveData?: boolean
}

/** Minimal Pixi Ticker surface needed to observe frame intervals. */
export interface ExperienceTickerLike {
  elapsedMS?: number
  deltaMS?: number
  deltaTime?: number
  add?: (fn: (ticker: ExperienceTickerLike) => void) => void
  remove?: (fn: (ticker: ExperienceTickerLike) => void) => void
}

/** Average frame time (ms) clearly above 30 ms (~28.6 FPS) that triggers a one-time downgrade. */
export const SLOW_FRAME_THRESHOLD_MS = 35
/** Observation window (ms) required before a sustained slowdown triggers a downgrade. */
export const SLOW_FRAME_WINDOW_MS = 2000
/** Single-frame gaps above this threshold are treated as tab pauses and reset the window. */
export const MAX_TRACKED_FRAME_MS = 500
/** Minimum frame samples required inside a window so coarse spikes never false-trigger. */
export const MIN_SLOW_FRAME_SAMPLES = 4

// Carry slow-frame detection across stage remounts, including during a question.
export const experienceRenderQualitySession = { slowFramesDetected: false }

type NavigatorWithHardwareHints = Navigator & {
  deviceMemory?: unknown
  connection?: { saveData?: unknown }
}

/** Read startup hardware hints defensively; `deviceMemory` and `connection` are absent in Safari. */
export function readExperienceHardwareHints(): ExperienceHardwareHints {
  if (typeof globalThis === "undefined") return {}
  const nav = (globalThis as { navigator?: NavigatorWithHardwareHints }).navigator
  if (!nav) return {}

  const hardwareConcurrency =
    typeof nav.hardwareConcurrency === "number" &&
    Number.isFinite(nav.hardwareConcurrency) &&
    nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : undefined

  const deviceMemory =
    typeof nav.deviceMemory === "number" &&
    Number.isFinite(nav.deviceMemory) &&
    nav.deviceMemory > 0
      ? nav.deviceMemory
      : undefined

  const saveData = nav.connection?.saveData === true

  return { hardwareConcurrency, deviceMemory, saveData }
}

/**
 * Pick the initial render quality from startup hardware hints.
 * Missing `deviceMemory` (Safari) never counts as low memory on its own.
 */
export function detectInitialExperienceRenderQuality(
  hints: ExperienceHardwareHints = readExperienceHardwareHints(),
): ExperienceRenderQuality {
  if (hints.saveData) return "low"
  if (typeof hints.deviceMemory === "number" && hints.deviceMemory <= 2) {
    return "low"
  }
  if (
    typeof hints.hardwareConcurrency === "number" &&
    hints.hardwareConcurrency <= 4
  ) {
    return "low"
  }
  if (typeof hints.deviceMemory === "number" && hints.deviceMemory <= 4) {
    return "medium"
  }
  return "high"
}

/** Never visibly jump during an active question or over the terminal game-complete finale. */
export function canApplyExperienceQualityDowngrade(
  phase: string | undefined,
): boolean {
  return (
    phase !== "question" &&
    phase !== "game_complete" &&
    phase !== "game_failed"
  )
}

/** Extract a frame duration in milliseconds from a Pixi Ticker or test fake. */
export function readTickerFrameMs(ticker: ExperienceTickerLike): number | null {
  if (typeof ticker.elapsedMS === "number" && Number.isFinite(ticker.elapsedMS)) {
    return ticker.elapsedMS
  }
  if (typeof ticker.deltaMS === "number" && Number.isFinite(ticker.deltaMS)) {
    return ticker.deltaMS
  }
  if (typeof ticker.deltaTime === "number" && Number.isFinite(ticker.deltaTime)) {
    return ticker.deltaTime * (1000 / 60)
  }
  return null
}

/**
 * Sliding 2-second frame-time monitor. Returns `true` once the rolling window
 * spans at least `windowMs` with `minSamples` frames and mean frame time
 * exceeding `thresholdMs`.
 */
export function createSlowFrameMonitor(options?: {
  windowMs?: number
  thresholdMs?: number
  maxFrameMs?: number
  minSamples?: number
}) {
  const windowMs = options?.windowMs ?? SLOW_FRAME_WINDOW_MS
  const thresholdMs = options?.thresholdMs ?? SLOW_FRAME_THRESHOLD_MS
  const maxFrameMs = options?.maxFrameMs ?? MAX_TRACKED_FRAME_MS
  const minSamples = options?.minSamples ?? MIN_SLOW_FRAME_SAMPLES

  let samples: number[] = []
  let head = 0
  let totalMs = 0

  function reset(): void {
    samples = []
    head = 0
    totalMs = 0
  }

  function record(frameMs: number): boolean {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return false
    if (frameMs > maxFrameMs) {
      reset()
      return false
    }

    samples.push(frameMs)
    totalMs += frameMs

    while (
      samples.length - head > minSamples &&
      totalMs - samples[head]! >= windowMs
    ) {
      totalMs -= samples[head]!
      head += 1
    }

    if (head > 64) {
      samples = samples.slice(head)
      head = 0
    }

    const count = samples.length - head
    return (
      totalMs >= windowMs &&
      count >= minSamples &&
      totalMs / count > thresholdMs
    )
  }

  return { record, reset }
}
