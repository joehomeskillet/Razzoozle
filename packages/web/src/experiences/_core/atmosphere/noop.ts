/**
 * Strict no-op atmosphere — identical API to a real `ExperienceAtmosphere`,
 * so scene code stays branch-free (pattern `createNoopAtmosphere`,
 * `GardenAtmosphereController.ts:311`). Used whenever quality is
 * `"static"` or a caller needs an inert placeholder.
 */

import type { ExperienceAtmosphere } from "./types"

export function createNoopAtmosphere(): ExperienceAtmosphere {
  return {
    update: () => {},
    destroy: () => {},
    setNightMode: () => {},
  }
}
