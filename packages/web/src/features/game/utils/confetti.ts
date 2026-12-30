/**
 * Shared confetti helpers.
 *
 * Lifted out of Result.tsx so both the host result screen (tier-based) and the
 * solo play mode (generic center salvo on a correct answer) can reuse them.
 * Both helpers early-return when the user prefers reduced motion, and on
 * handsets that report 2 GB of memory or less. Callers (Result / Podium) pass
 * their `useReducedMotion()` value (or `reveal.reduced`) straight through.
 */
import type { CssTokenName } from "@razzoozle/common/theme-tokens"
import { resolveThemeTokenColor } from "@razzoozle/web/experiences/_core/color"
import {
  ACHIEVEMENT_META,
  highestTier,
} from "@razzoozle/web/features/game/utils/achievements"
import { isMotionReduced } from "@razzoozle/web/features/theme/preferences"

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
const TIER_COLORS: Record<string, CssTokenName[]> = {
  bronze: ["--tier-bronze", "--team-yellow", "--tier-gold"],
  silver: ["--tier-silver", "--ink-muted", "--ink"],
  gold: ["--tier-gold", "--team-yellow", "--tier-bronze"],
  diamant: ["--tier-diamant", "--team-blue", "--color-primary", "--color-accent"],
}
let stopBurst: (() => void) | undefined

/**
 * Reduced-motion / low-memory guard. Returns `true` when no confetti should
 * fire so callers and helpers share one early-return path. `deviceMemory` is
 * absent on Safari and on desktops that do not expose the hint; only an
 * explicit value of 2 GB or less takes the reduced-motion path.
 */
function shouldSkipBurst(reduced: boolean): boolean {
  if (reduced || globalThis.document?.hidden || isMotionReduced()) {
    return true
  }
  const memory = (globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined)?.deviceMemory
  return typeof memory === "number" && memory <= 2
}

/**
 * Build a worker-backed confetti fire fn. Passing a falsy canvas lets the
 * library manage a full-window canvas (isLibCanvas); types require an element
 * so we cast null. zIndex is applied per call-site options.
 */
async function createWorkerConfetti(signal?: AbortSignal) {
  const confetti = await loadConfetti()
  if (signal?.aborted || shouldSkipBurst(false)) return
  stopBurst?.()
  const media = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")
  const doc = globalThis.document
  const low = (globalThis.navigator?.hardwareConcurrency ?? 8) <= 4 ||
    Boolean(globalThis.matchMedia?.("(pointer: coarse)").matches)
  // Library accepts null → auto-managed canvas; types only list HTMLCanvasElement.
  // Without `resize` that canvas stays at 300×150 in the top left corner.
  const fire = confetti.create(null as unknown as HTMLCanvasElement, {
    resize: true,
    useWorker: true,
  })
  const stop = () => {
    clearTimeout(timer)
    signal?.removeEventListener("abort", stop)
    doc?.removeEventListener("visibilitychange", stop)
    media?.removeEventListener?.("change", stop)
    stopBurst = undefined
    if ("reset" in fire && typeof fire.reset === "function") fire.reset()
  }
  stopBurst = stop
  const timer = setTimeout(stop, low ? 2000 : 4000)
  signal?.addEventListener("abort", stop)
  doc?.addEventListener("visibilitychange", stop)
  media?.addEventListener?.("change", stop)
  return (options: Parameters<typeof fire>[0], lowCount?: number) => {
    if (stopBurst !== stop || (low && lowCount === 0)) return
    return fire(low ? {
      ...options,
      particleCount: lowCount ?? Math.round((options?.particleCount ?? 50) * 0.4),
      ticks: 120,
    } : options)
  }
}

/**
 * Fire a confetti burst scaled to the highest unlocked achievement tier.
 * Two-sided stream for the diamant tier.
 */
export async function fireTierConfetti(
  achievementIds: string[],
  reduced: boolean,
  signal?: AbortSignal,
): Promise<void> {
  if (shouldSkipBurst(reduced) || achievementIds.length === 0) return

  const tiers = achievementIds
    .map((id) => ACHIEVEMENT_META[id]?.tier)
    .filter((t): t is NonNullable<typeof t> => t !== undefined)

  const top = highestTier(tiers)
  if (!top) return

  let colors: string[] | undefined
  try {
    colors = TIER_COLORS[top]?.map((token) => "#" + resolveThemeTokenColor(token).toString(16).padStart(6, "0"))
  } catch {
    // Use the library palette if the theme has not loaded yet.
  }
  const fire = await createWorkerConfetti(signal)
  if (!fire) return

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
  signal?: AbortSignal,
): Promise<void> {
  if (shouldSkipBurst(reduced)) return

  const fire = await createWorkerConfetti(signal)
  if (!fire) return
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
 * variance. Used for the "award-reveal" celebration kind (podium reveal,
 * shared-result page) and "game-win" celebrations (Podium).
 *
 * Two cannons at the sides shoot up and inwards, so the paper is on screen from
 * the first frame and is gone before the burst stops. Each cannon fires three
 * particle classes: heavy ones fly far and fall fast, light ones flutter.
 */
export async function fireFullScreenBurst(
  reduced: boolean,
  options?: { colors?: string[]; zIndex?: number; signal?: AbortSignal },
): Promise<void> {
  if (shouldSkipBurst(reduced)) return

  const fire = await createWorkerConfetti(options?.signal)
  if (!fire) return

  // The library measures speed in pixels, so wide screens need more of it.
  const reach = Math.min(2, Math.max(0.6, (globalThis.innerWidth || 1280) / 1280))
  const classes = [
    { particleCount: 30, lowCount: 16, startVelocity: 65, gravity: 1, decay: 0.92, scalar: 1.2 },
    { particleCount: 40, lowCount: 24, startVelocity: 55, gravity: 0.8, decay: 0.92, scalar: 1 },
    { particleCount: 30, lowCount: 0, startVelocity: 45, gravity: 0.5, decay: 0.91, scalar: 0.7 },
  ]
  for (const { lowCount, startVelocity, ...physics } of classes) {
    for (const [x, angle] of [[0, 60], [1, 120]] as const) {
      void fire({
        ...physics,
        startVelocity: startVelocity * reach,
        angle,
        spread: 60,
        ticks: 220,
        origin: { x, y: 0.75 },
        colors: options?.colors,
        zIndex: options?.zIndex ?? CONFETTI_Z_INDEX,
        disableForReducedMotion: true,
      }, lowCount)
    }
  }
}
