import { useEffect, useRef, useState } from "react"

/** Wire kinds of persistent power-up effects. */
export type FlowerBattleActiveEffect =
  "umbrella_shield" | "acid_rain" | "sunbeam" | "locust_swarm"

const AFTERGLOW_MS = 4000

/**
 * Pure function to detect which effects disappeared from the previous list.
 * Returns a set of effect kinds that were in prevKinds but are not in currentKinds.
 */
export const detectDisappearedEffects = (
  prevKinds: ReadonlyArray<FlowerBattleActiveEffect>,
  currentKinds: ReadonlyArray<FlowerBattleActiveEffect>,
): Set<FlowerBattleActiveEffect> => {
  const currentSet = new Set(currentKinds)
  const disappeared = new Set<FlowerBattleActiveEffect>()

  for (const kind of prevKinds) {
    if (!currentSet.has(kind)) {
      disappeared.add(kind)
    }
  }

  return disappeared
}

/**
 * Hook to manage effect afterglow: when an active effect disappears from the
 * payload, it stays visible for AFTERGLOW_MS with reduced opacity and pulse
 * animation (no pulse if prefers-reduced-motion is set).
 *
 * Returns the combined list: current active effects + disappearing effects
 * still in afterglow.
 */
export const useEffectAfterglow = (
  currentEffectKinds: ReadonlyArray<FlowerBattleActiveEffect>,
): {
  displayedEffects: FlowerBattleActiveEffect[]
  isAfterglowing: (kind: FlowerBattleActiveEffect) => boolean
} => {
  const [afterglowKinds, setAfterglowKinds] = useState<
    FlowerBattleActiveEffect[]
  >([])
  const prevKindsRef = useRef(currentEffectKinds)
  const timersRef = useRef(
    new Map<FlowerBattleActiveEffect, ReturnType<typeof setTimeout>>(),
  )

  // Callers pass a fresh array on every render, so only the content may
  // trigger the effect.
  const kindsKey = currentEffectKinds.join(",")

  useEffect(() => {
    const timers = timersRef.current
    const disappeared = detectDisappearedEffects(
      prevKindsRef.current,
      currentEffectKinds,
    )
    prevKindsRef.current = currentEffectKinds

    const removeAfterglow = (kind: FlowerBattleActiveEffect) => {
      clearTimeout(timers.get(kind))
      timers.delete(kind)
      setAfterglowKinds((prev) => prev.filter((other) => other !== kind))
    }

    // Active again: the regular pill takes over from the afterglow.
    for (const kind of currentEffectKinds) {
      if (timers.has(kind)) removeAfterglow(kind)
    }

    for (const kind of disappeared) {
      timers.set(
        kind,
        setTimeout(() => removeAfterglow(kind), AFTERGLOW_MS),
      )
      setAfterglowKinds((prev) => [...prev, kind])
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- kindsKey is the stable form of currentEffectKinds.
  }, [kindsKey])

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [])

  // A returning effect is active from its first render on, before the effect
  // above has dropped it from the afterglow list.
  const visibleAfterglow = afterglowKinds.filter(
    (kind) => !currentEffectKinds.includes(kind),
  )

  return {
    displayedEffects: [...currentEffectKinds, ...visibleAfterglow],
    isAfterglowing: (kind) => visibleAfterglow.includes(kind),
  }
}
