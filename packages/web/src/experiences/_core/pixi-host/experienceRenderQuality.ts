import type { ExperienceRenderQuality } from "./experience-pixi.types"

/** Hardware capability hints sampled from `navigator` at startup. */
export interface ExperienceHardwareHints {
  hardwareConcurrency?: number
  deviceMemory?: number
  saveData?: boolean
}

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
  const { deviceMemory, hardwareConcurrency = Infinity, saveData } = hints
  if (saveData) return "low"
  // Browsers without `deviceMemory` may report fewer cores than there are, so
  // two cores alone do not mark a device as weak.
  if (deviceMemory !== undefined && (deviceMemory <= 2 || hardwareConcurrency <= 2)) {
    return "low"
  }
  // Four cores is a common classroom laptop or tablet: fine, but not lavish.
  if ((deviceMemory ?? Infinity) <= 4 || hardwareConcurrency <= 4) return "medium"
  return "high"
}
