/**
 * Shared confetti helpers.
 *
 * Lifted out of Result.tsx so both the host result screen (tier-based) and the
 * solo play mode (generic center salvo on a correct answer) can reuse them.
 * Both helpers early-return when the user prefers reduced motion, and on
 * handsets that report 2 GB of memory or less. Callers (Result / Podium) pass
 * their `useReducedMotion()` value (or `reveal.reduced`) straight through.
 */
import {
  ACHIEVEMENT_META,
  highestTier,
} from "@razzoozle/web/features/game/utils/achievements"

// canvas-confetti is dynamic-imported (instead of statically) so it lands in its
// own lazy chunk rather than the eager bundle — it is only needed during a
// celebration, never on first render. Callers fire-and-forget (`void`), so the
// async indirection is invisible to them.
const loadConfetti = () => import("canvas-confetti").then((m) => m.default)

/** Safe under Toolbar z-10 / Chrome z-50 so confetti never blocks chrome UI. */
const CONFETTI_Z_INDEX = 40

/**
 * Per-tier burst parameters. Centralised so every tier funnels through one
 * `confetti()` call path — diamant being the only tier that fires a two-sided
 * stream rather than a single center salvo.
 */
const TIER_COLORS: Record<string, string[]> = {
  bronze: ["#d97706", "#f59e0b", "#fcd34d"],
  silver: ["#94a3b8", "#cbd5e1", "#e2e8f0"],
  gold: ["#eab308", "#facc15", "#fef08a"],
  diamant: ["#22d3ee", "#a855f7", "#ec4899", "#f0f", "#0ff"],
}

/**
 * Reduced-motion / low-memory guard. Returns `true` when no confetti should
 * fire so callers and helpers share one early-return path. `deviceMemory` is
 * absent on Safari and on desktops that do not expose the hint; only an
 * explicit value of 2 GB or less takes the reduced-motion path.
 */
function shouldSkipBurst(reduced: boolean): boolean {
  if (reduced) return true
  if (typeof navigator === "undefined") return false
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return typeof memory === "number" && memory <= 2
}

/**
 * Build a worker-backed confetti fire fn. Passing a falsy canvas lets the
 * library manage a full-window canvas (isLibCanvas); types require an element
 * so we cast null. zIndex is applied per call-site options.
 */
async function createWorkerConfetti() {
  const confetti = await loadConfetti()
  // Library accepts null → auto-managed canvas; types only list HTMLCanvasElement.
  return confetti.create(null as unknown as HTMLCanvasElement, {
    useWorker: true,
  })
}

/**
 * Fire a confetti burst scaled to the highest unlocked achievement tier.
 * Two-sided stream for the diamant tier.
 */
export async function fireTierConfetti(
  achievementIds: string[],
  reduced: boolean,
): Promise<void> {
  if (shouldSkipBurst(reduced) || achievementIds.length === 0) return

  const tiers = achievementIds
    .map((id) => ACHIEVEMENT_META[id]?.tier)
    .filter((t): t is NonNullable<typeof t> => t !== undefined)

  const top = highestTier(tiers)
  if (!top) return

  const colors = TIER_COLORS[top] ?? []
  const fire = await createWorkerConfetti()

  if (top === "diamant") {
    // Two-sided stream
    const baseOpts = {
      particleCount: 80,
      spread: 70,
      startVelocity: 55,
      ticks: 200,
      colors,
      zIndex: CONFETTI_Z_INDEX,
      disableForReducedMotion: true,
    }
    void fire({ ...baseOpts, origin: { x: 0, y: 0.6 }, angle: 60 })
    void fire({ ...baseOpts, origin: { x: 1, y: 0.6 }, angle: 120 })
  } else {
    void fire({
      particleCount: 60,
      spread: 60,
      origin: { x: 0.5, y: 0.65 },
      colors,
      ticks: 160,
      zIndex: CONFETTI_Z_INDEX,
      disableForReducedMotion: true,
    })
  }
}

/**
 * Fire a generic center burst — used for a correct answer in solo mode where
 * there is no achievement tier to key off of.
 */
export async function fireCenterSalvo(
  reduced: boolean,
  colors?: string[],
): Promise<void> {
  if (shouldSkipBurst(reduced)) return

  const fire = await createWorkerConfetti()
  void fire({
    particleCount: 45,
    spread: 70,
    origin: { x: 0.5, y: 0.6 },
    colors,
    zIndex: CONFETTI_Z_INDEX,
    disableForReducedMotion: true,
  })
}

/**
 * Fire a full-window, non-recycling confetti pass with physics-based mass
 * variance. The canvas-confetti equivalent of a one-shot react-confetti mount.
 * Used for the "award-reveal" celebration kind (podium reveal, shared-result
 * page) and "game-win" celebrations (Podium): a top-down canon wide enough to
 * cover the whole viewport, tuned to read as multiple layers of falling
 * particles with varying masses, sizes, and physics properties.
 *
 * Physics polishing (mass variance):
 * - Emits 3 distinct particle "classes" via separate bursts (heavy, medium, light)
 * - Heavy particles: slower decay (linger longer), higher gravity (fall faster),
 *   larger size (scalar 1.0)
 * - Medium particles: balanced physics
 * - Light particles: faster decay, lower gravity (drift longer), smaller size (0.5x)
 * - Spread is staggered vertically to create depth perception
 */
export async function fireFullScreenBurst(
  reduced: boolean,
  options?: { colors?: string[]; zIndex?: number },
): Promise<void> {
  if (shouldSkipBurst(reduced)) return

  const fire = await createWorkerConfetti()
  const zIdx = options?.zIndex ?? CONFETTI_Z_INDEX

  // Heavy particles: large, fast-falling (high gravity), linger via slow decay
  void fire({
    particleCount: 60,
    spread: 160,
    startVelocity: 35,
    ticks: 300,
    gravity: 1.0,
    decay: 0.99,
    scalar: 1.0,
    origin: { x: 0.5, y: -0.05 },
    colors: options?.colors,
    zIndex: zIdx,
    disableForReducedMotion: true,
  })

  // Medium particles: balanced physics (reference baseline)
  void fire({
    particleCount: 80,
    spread: 160,
    startVelocity: 45,
    ticks: 300,
    gravity: 0.6,
    decay: 0.95,
    scalar: 0.8,
    origin: { x: 0.5, y: -0.1 },
    colors: options?.colors,
    zIndex: zIdx,
    disableForReducedMotion: true,
  })

  // Light particles: small, slow-falling (low gravity), fast decay (flutter effect)
  void fire({
    particleCount: 60,
    spread: 160,
    startVelocity: 25,
    ticks: 300,
    gravity: 0.3,
    decay: 0.92,
    drift: 1.5,
    scalar: 0.5,
    origin: { x: 0.5, y: -0.15 },
    colors: options?.colors,
    zIndex: zIdx,
    disableForReducedMotion: true,
  })
}
