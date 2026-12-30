/**
 * presets.ts — shared in-game animation vocabulary (Wave 0 contract).
 *
 * Single source of truth so every in-game screen / sub-component animates with the
 * same spring feel, stagger rhythm, and reduced-motion behaviour. Every animated
 * file under `features/game` imports from here instead of hand-rolling spring
 * numbers, so a fleet of independently-edited components stays visually coherent.
 *
 * Rules of thumb:
 *   - Lifecycle moments (screen enter, podium rise, result pop) → spring / layout.
 *   - Hot-path per-question / per-answer effects (timer pulse, tile press) → keep
 *     CSS / opacity cheap; reach for DURATION / EASE tokens, NOT layout springs
 *     (rooms can hold ~200 players — the per-answer firehose must stay light).
 *   - Everything behind `useReveal()` / the `reduced` flag → no fabricated motion
 *     when the user prefers reduced motion (opacity-only fallback, stagger → 0).
 *
 * The spring stiffness/damping, duration scale, and stagger scale are read live
 * from the active theme's `animation` tokens (managers can tune the in-game feel),
 * with an optional override so the manager preview can drive DRAFT tokens.
 *
 * Canonical usage (copy this shape):
 *
 *   const reveal = useReveal()
 *   <motion.ul variants={reveal.container()} initial="hidden" animate="visible">
 *     {items.map((it) => (
 *       <motion.li key={it.id} variants={reveal.item()} transition={reveal.spring}>
 *         …
 *       </motion.li>
 *     ))}
 *   </motion.ul>
 */
import type { Transition, Variants } from "motion/react"
import { useMotionMode, useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import { useThemeStore } from "@razzoozle/web/features/theme/store"

type Bezier = [number, number, number, number]

/** Animation tokens that tune the theme-aware reveal (see Theme.animation). */
export type AnimationTokens = {
  springStiffness: number
  springDamping: number
  durationScale: number
  staggerScale: number
}

/** Snappy feedback for press / lock-in / pop (internal — exposed via useReveal.snap). */
const SPRING_SNAP: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 28,
}

/** Tween durations (seconds) for CSS-cheap / opacity effects. */
export const DURATION = {
  instant: 0.12,
  fast: 0.2,
  base: 0.32,
  slow: 0.5,
  sheen: 0.8,
} as const

/** Shared easing curves (cubic-bezier tuples). */
export const EASE = {
  /** expo-out — snappy, decelerating entrances. */
  out: [0.16, 1, 0.3, 1] as Bezier,
  inOut: [0.65, 0, 0.35, 1] as Bezier,
} as const

/** Stagger delays between children (seconds). */
const STAGGER = {
  fast: 0.04,
  base: 0.06,
  slow: 0.1,
} as const

/** A whole list is in after this many seconds, however long it is. */
const MAX_STAGGER_TOTAL = 0.4

/** Default rise distance (px) for fade-up reveals. */
const RISE = 16

// oxlint-disable-next-line @stylistic/multiline-comment-style -- SDD §26 requires a block policy table.
/*
 * Reduced-Motion-Policy (SDD §26):
 * ├─ Sprungpfad       → Überblendung (fade only)
 * ├─ Parallax-Layer   → statisch
 * ├─ viele Partikel   → reduziert (50% decay)
 * ├─ Kamera-Zoom      → einfacher Wechsel (kein spring)
 * ├─ Schweben         → statisch
 * ├─ Confetti         → deaktiviert/minimal
 * └─ Screen-Shake     → immer deaktiviert
 */

type VariantsFactory = (...args: never[]) => Variants

type PresetFactory<TFactory extends VariantsFactory> = TFactory & {
  reduced: (...args: Parameters<TFactory>) => Variants
}

const definePreset = <TFactory extends VariantsFactory>(
  variants: TFactory,
  reduced: (...args: Parameters<TFactory>) => Variants,
): PresetFactory<TFactory> => Object.assign(variants, { reduced })

/** Opacity-only variants — the universal reduced-motion substitute. */
export const reducedVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1 },
}

const staticVariants: Variants = {
  hidden: {},
  visible: {},
}

export const fadeUp = (distance: number = RISE) => ({
  hidden: { opacity: 0, y: distance },
  visible: { opacity: 1, y: 0 },
})

export const scaleIn = (from = 0.92) => ({
  hidden: { opacity: 0, scale: from },
  visible: { opacity: 1, scale: 1 },
})

export const fade = definePreset(
  () => ({
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
  }),
  () => ({
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
  }),
)

export const fadeSlideUp = definePreset(
  (distance = RISE) => ({
    hidden: { opacity: 0, y: distance },
    visible: { opacity: 1, y: 0 },
  }),
  () => reducedVariants,
)

/**
 * Overshoot as a tween: a spring only knows the first and last keyframe, so it
 * would drop the peak. A variant's own transition beats the component's, so a
 * delay has to come in here. Without one the key stays away — it would override
 * the stagger of a parent container.
 */
const overshoot = (delay?: number): Transition => {
  const wait = delay === undefined ? {} : { delay }

  return {
    opacity: { duration: DURATION.instant, ...wait },
    scale: { duration: 0.4, times: [0, 0.6, 1], ease: EASE.out, ...wait },
  }
}

export const popIn = definePreset(
  (from = 0.6, delay?: number) => ({
    hidden: { opacity: 0, scale: from },
    visible: {
      opacity: 1,
      scale: [from, 1.08, 1],
      transition: overshoot(delay),
    },
  }),
  () => reducedVariants,
)

/** The picked answer tile jumps once when the result is in. */
export const tilePopped = {
  opacity: 1,
  y: 0,
  scale: [1, 1.06, 1],
  transition: { duration: DURATION.base, ease: EASE.out },
}

export const softBounce = definePreset(
  (distance = RISE) => ({
    hidden: { opacity: 0, y: distance },
    visible: {
      opacity: 1,
      y: 0,
      transition: { type: "spring", stiffness: 200, damping: 20 },
    },
  }),
  () => reducedVariants,
)

export const statusPulse = definePreset(
  () => ({
    hidden: { opacity: 0, scale: 1 },
    visible: {
      opacity: 1,
      scale: [1, 1.05, 1, 1.05, 1],
      transition: { staggerChildren: STAGGER.fast },
    },
  }),
  () => reducedVariants,
)

export const actorIdleFloat = definePreset(
  () => ({
    hidden: { y: 0 },
    visible: {
      y: [0, -8, 0, 8, 0],
      transition: {
        duration: DURATION.sheen * 4,
        ease: EASE.inOut,
        repeat: Infinity,
      },
    },
  }),
  () => staticVariants,
)

export const actorLand = definePreset(
  () => ({
    hidden: { opacity: 0, scale: 1 },
    visible: {
      opacity: 1,
      scale: [1, 1.1, 1],
      transition: overshoot(),
    },
  }),
  () => scaleIn(),
)

export const successReveal = definePreset(
  (distance = RISE, from = 0.94) => ({
    hidden: { opacity: 0, y: distance, scale: from },
    visible: { opacity: 1, y: 0, scale: 1 },
  }),
  () => reducedVariants,
)

export const failureReveal = definePreset(
  (distance = RISE) => ({
    hidden: { opacity: 0, y: -distance },
    visible: { opacity: 1, y: 0 },
  }),
  () => reducedVariants,
)

export const winnerReveal = definePreset(
  (from = 0.6) => ({
    hidden: { opacity: 0, scale: from },
    visible: {
      opacity: 1,
      scale: [from, 1.15, 1],
      transition: {
        staggerChildren: STAGGER.slow,
        when: "beforeChildren",
      },
    },
  }),
  () => reducedVariants,
)

const staggerContainer = (
  stagger: number = STAGGER.base,
  delayChildren = 0,
) => ({
  hidden: {},
  visible: { transition: { staggerChildren: stagger, delayChildren } },
})

/* ----- The hook every blind packet should reach for first ----- */

export interface Reveal {
  /** True when the user prefers reduced motion. */
  reduced: boolean
  /** Lifecycle spring, or an instant fade tween when reduced. */
  spring: Transition
  /** Snappy spring, or instant fade when reduced. */
  snap: Transition
  /**
   * Container variants with staggerChildren (stagger → 0 when reduced). Pass the
   * number of children for lists of any length: it caps the total stagger.
   */
  container: (
    stagger?: number,
    delayChildren?: number,
    count?: number,
  ) => Variants
  /** Item reveal variants (fade + rise; opacity-only when reduced). */
  item: (distance?: number) => Variants
  /** Scale / overshoot pop reveal (opacity-only when reduced). */
  pop: (from?: number, delay?: number) => Variants
  /** A tween transition honouring reduced motion. */
  tween: (duration?: number, ease?: Bezier) => Transition
}

/** Fallback tokens — keep in sync with the zod themeValidator (animation block). */
const FALLBACK_TOKENS: AnimationTokens = {
  springStiffness: 300,
  springDamping: 24,
  durationScale: 1,
  staggerScale: 1,
}

/**
 * Reduced-motion-aware bundle. Prefer this over the raw tokens in components:
 * it guarantees the opacity-only fallback and stagger collapse without each file
 * re-implementing the `useMotionReduced` guard.
 *
 * The lifecycle spring, tween duration, and stagger rhythm are tuned by the active
 * theme's `animation` tokens. Pass `override` (e.g. the manager preview's DRAFT
 * tokens) to tune the feel without committing the theme: `useReveal(draft.animation)`.
 */
export const useReveal = (override?: Partial<AnimationTokens>): Reveal => {
  const mode = useMotionMode()
  const reduced = useMotionReduced(!override)
  const off = !override && mode === "off"
  const themeAnimation = useThemeStore((s) => s.theme.animation)

  // Default every field so a partial / `undefined`-carrying override can never
  // produce a NaN spring stiffness/damping or zero-ed scale.
  const springStiffness =
    override?.springStiffness ??
    themeAnimation?.springStiffness ??
    FALLBACK_TOKENS.springStiffness
  const springDamping =
    override?.springDamping ??
    themeAnimation?.springDamping ??
    FALLBACK_TOKENS.springDamping
  const durationScale =
    override?.durationScale ??
    themeAnimation?.durationScale ??
    FALLBACK_TOKENS.durationScale
  const staggerScale =
    override?.staggerScale ??
    themeAnimation?.staggerScale ??
    FALLBACK_TOKENS.staggerScale

  const instant: Transition = { duration: off ? 0 : DURATION.instant }
  const spring: Transition = {
    type: "spring",
    stiffness: springStiffness,
    damping: springDamping,
  }

  return {
    reduced,
    spring: reduced ? instant : spring,
    snap: reduced ? instant : SPRING_SNAP,
    container: (stagger = STAGGER.base, delayChildren = 0, count = 0) =>
      staggerContainer(
        reduced
          ? 0
          : Math.min(stagger * staggerScale, MAX_STAGGER_TOTAL / count),
        reduced ? 0 : delayChildren,
      ),
    item: (distance = RISE) =>
      off ? staticVariants : reduced ? fadeSlideUp.reduced(distance) : fadeSlideUp(distance),
    pop: (from, delay) =>
      off ? staticVariants : reduced ? popIn.reduced(from, delay) : popIn(from, delay),
    tween: (duration = DURATION.base, ease = EASE.out) =>
      reduced ? instant : { duration: duration * durationScale, ease },
  }
}
