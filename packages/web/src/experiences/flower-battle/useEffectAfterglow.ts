import { useEffect, useRef, useState } from "react"

import type { FlowerBattleActiveEffect } from "./FlowerBattlePlayerStatus"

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
 * Represents an effect in afterglow state with its expiry timer.
 */
interface AftergglowEffect {
  kind: FlowerBattleActiveEffect
  expiresAt: number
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
  const [afterglowEffects, setAftergglowEffects] = useState<AftergglowEffect[]>(
    [],
  )
  const prevKindsRef = useRef<Set<FlowerBattleActiveEffect>>(
    new Set(currentEffectKinds),
  )
  const afterglowTimersRef = useRef<Map<FlowerBattleActiveEffect, NodeJS.Timeout>>(new Map())

  useEffect(() => {
    const now = Date.now()
    const currentSet = new Set(currentEffectKinds)
    const prevKinds = Array.from(prevKindsRef.current)

    // Detect disappeared effects
    const disappeared = detectDisappearedEffects(prevKinds, currentEffectKinds)

    // Clear existing timers for effects that are active again
    for (const kind of disappeared) {
      if (currentSet.has(kind)) {
        const timer = afterglowTimersRef.current.get(kind)
        if (timer) {
          clearTimeout(timer)
          afterglowTimersRef.current.delete(kind)
        }
      }
    }

    // Add new disappearing effects to afterglow
    if (disappeared.size > 0) {
      setAftergglowEffects((prev) => {
        const updated = prev.filter((ag) => !disappeared.has(ag.kind))

        for (const kind of disappeared) {
          updated.push({
            kind,
            expiresAt: now + AFTERGLOW_MS,
          })

          // Set timer to remove this afterglow effect
          const existingTimer = afterglowTimersRef.current.get(kind)
          if (existingTimer) {
            clearTimeout(existingTimer)
          }

          const timer = setTimeout(() => {
            setAftergglowEffects((current) =>
              current.filter((ag) => ag.kind !== kind),
            )
            afterglowTimersRef.current.delete(kind)
          }, AFTERGLOW_MS)

          afterglowTimersRef.current.set(kind, timer)
        }

        return updated
      })
    }

    // Update the previous kinds for next comparison
    prevKindsRef.current = currentSet

    // Cleanup on unmount
    return () => {
      for (const timer of afterglowTimersRef.current.values()) {
        clearTimeout(timer)
      }
      afterglowTimersRef.current.clear()
    }
  }, [currentEffectKinds])

  const displayedEffects = [
    ...currentEffectKinds,
    ...afterglowEffects.map((ag) => ag.kind),
  ]

  const isAfterglowing = (kind: FlowerBattleActiveEffect): boolean => {
    return afterglowEffects.some((ag) => ag.kind === kind)
  }

  return {
    displayedEffects,
    isAfterglowing,
  }
}
