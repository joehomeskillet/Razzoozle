/**
 * AnimatedPoints — an animated integer counter that never passes its target.
 *
 * Lifted out of Leaderboard.tsx so both the host leaderboard and the solo
 * finished screen can reuse the same count-up. When the user prefers reduced
 * motion the count is skipped entirely and the final value renders instantly.
 *
 * The rounded value is rendered straight from a MotionValue child, so the tween
 * drives the text node directly — no per-frame React setState / re-render.
 */
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react"
import { useEffect } from "react"

import { EASE } from "@razzoozle/web/features/game/animation/presets"

interface Props {
  /** Final value to count up to. */
  to: number
  /** Starting value for the count-up. Defaults to 0. */
  from?: number
  format?: (value: number) => string
  className?: string
}

const AnimatedPoints = ({ to, from = 0, format = String, className }: Props) => {
  const reduced = useReducedMotion() ?? false
  const count = useMotionValue(from)
  const display = useTransform(count, (value) => format(Math.round(value)))

  useEffect(() => {
    // Reduced motion → jump straight to the final value.
    if (reduced) {
      count.jump(to)
      return
    }
    const controls = animate(count, to, { duration: 0.6, ease: EASE.out })
    return () => controls.stop()
  }, [to, reduced, count])

  return (
    <motion.span className={className ?? "tabular-nums"}>
      {display}
    </motion.span>
  )
}

export default AnimatedPoints
