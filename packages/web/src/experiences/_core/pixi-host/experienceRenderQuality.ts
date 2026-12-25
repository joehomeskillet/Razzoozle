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
