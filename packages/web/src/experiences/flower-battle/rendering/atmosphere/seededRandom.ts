/**
 * FLB-specific randomness surface: default atmosphere seed plus a re-export
 * of the experience-neutral Mulberry32 core (CORE-2) so all atmosphere
 * controllers keep their `./seededRandom` import path.
 */

export {
  createSeededRandom,
  type SeededRandom,
} from "../../../_core/random/seededRandom"

/** Default seed used when the host does not pass one. */
export const DEFAULT_ATMOSPHERE_SEED = 0xc0ffee
