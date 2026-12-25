import clsx from "clsx"
import { useReducedMotion } from "motion/react"
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  /** Remaining whole seconds to display in the centre and drive the ring. */
  seconds: number
  /** The full duration in seconds, including any adjustments. */
  total: number
  /** The countdown stands still: hold the ring where it is. */
  paused?: boolean
  /**
   * End of the countdown (Date.now() clock), if the caller has a fixed one. The
   * ring then runs on the exact time left instead of the rounded `seconds`.
   */
  endsAt?: number
  /** Size of the SVG square in pixels or as a CSS length. Defaults to 88 px. */
  size?: number | string
  /** Extra classes for the wrapping element (e.g. responsive sizing). */
  className?: string
}

// Geometry is expressed in a fixed 100×100 viewBox so the ring scales purely via
// the SVG `width`/`height`; stroke width stays proportional at any rendered size.
const VIEWBOX = 100
const STROKE = 9
const RADIUS = (VIEWBOX - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

// Below this remaining fraction the timer enters its "urgent" state: the ring +
// number shift to a warning red and (motion permitting) the number ticks.
const URGENT_FRACTION = 0.25
// Theme-agnostic urgency colour. Reads on the flat cream theme; not tied to
// `--color-accent` so the shift is unmistakable.
const URGENT_STROKE = "var(--timer-urgent)"
// Ticks arrive once a second and never on the dot. Below this difference (s) the
// running sweep goes on; above it the host changed the time or the line stalled.
const RESYNC_SECONDS = 0.5

/**
 * Kahoot-style circular countdown ring.
 *
 * A subtle background track plus a foreground accent ring that depletes from
 * full to empty as `seconds` runs down toward 0. One Web Animation sweeps the
 * `stroke-dashoffset` over the whole remaining time, so the ring neither jerks
 * per tick nor stops short of empty (the server never sends 0). The remaining
 * seconds are shown centred (tabular, bold) so the timer never relies on shape or
 * colour alone (it always carries a readable number + aria-label).
 *
 * Urgency: in the final ~25% of the question's time the ring + number shift from
 * the accent colour to a warning red and the number lands with a small scale
 * tick each second (CSS, always at full opacity).
 *
 * Under `prefers-reduced-motion` there is no sweep (the ring snaps to each
 * second) and no tick — but the colour shift remains, so the warning is never
 * lost.
 *
 * Theme-agnostic: the foreground uses `var(--color-accent)` over a translucent
 * white track, so it reads correctly on the flat cream theme.
 */
const CircularTimer = ({ seconds, total, paused = false, endsAt, size = 88, className }: Props) => {
  const { t } = useTranslation()
  // Keep the countdown visible even if an updated tick arrives before the total.
  // Clamp the ring separately to keep its offset in range.
  const safeTotal = Number.isFinite(total) && total > 0 ? total : 0
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const fraction = safeTotal > 0 ? Math.min(1, safeSeconds / safeTotal) : 0
  // Full ring at fraction=1 (offset 0), empty at fraction=0 (offset = full ring).
  const dashOffset = CIRCUMFERENCE * (1 - fraction)

  const displaySeconds = Math.ceil(safeSeconds)

  // Urgent once we drop into the final quarter of the run, but only while time
  // actually remains (fraction === 0 is "done", not "urgent").
  const isUrgent = fraction > 0 && fraction <= URGENT_FRACTION
  const ringStroke = isUrgent ? URGENT_STROKE : "var(--color-accent)"

  const reduced = useReducedMotion() ?? false
  const ringRef = useRef<SVGCircleElement>(null)
  const sweepRef = useRef<{
    animation: Animation
    total: number
    endsAt: number
  } | null>(null)

  // Before the first paint: the markup below only knows the rounded seconds.
  useLayoutEffect(() => {
    const now = performance.now()
    const secondsLeft =
      endsAt === undefined
        ? safeSeconds
        : Math.max(0, (endsAt - Date.now()) / 1000)
    const sweep = sweepRef.current
    if (paused && fraction > 0) {
      sweep?.animation.pause()
      // Never matches the time left, so the next run starts afresh.
      if (sweep) sweep.endsAt = Infinity
      return
    }
    if (
      sweep &&
      !reduced &&
      sweep.total === safeTotal &&
      Math.abs((sweep.endsAt - now) / 1000 - secondsLeft) <= RESYNC_SECONDS
    ) {
      return
    }

    sweep?.animation.cancel()
    sweepRef.current = null
    const ring = ringRef.current
    if (reduced || fraction === 0 || typeof ring?.animate !== "function") return

    const duration = secondsLeft * 1000
    const from = CIRCUMFERENCE * (1 - Math.min(1, secondsLeft / safeTotal))
    sweepRef.current = {
      animation: ring.animate(
        [{ strokeDashoffset: from }, { strokeDashoffset: CIRCUMFERENCE }],
        { duration, fill: "forwards" },
      ),
      total: safeTotal,
      endsAt: now + duration,
    }
  }, [safeSeconds, safeTotal, fraction, reduced, paused, endsAt])

  useEffect(
    () => () => {
      sweepRef.current?.animation.cancel()
      sweepRef.current = null
    },
    [],
  )

  // In rem, so that it grows with the type on a 4K beamer.
  const timerSize = typeof size === "number" ? `${size / 16}rem` : size

  return (
    <div
      className={clsx(
        "relative inline-flex shrink-0 items-center justify-center",
        className,
      )}
      style={{ width: timerSize, height: timerSize, containerType: "inline-size", "--timer-size": timerSize } as CSSProperties}
      role="timer"
      aria-live="off"
      aria-label={t("game:timer.remaining", { count: displaySeconds })}
    >
      <svg
        className="h-full w-full -rotate-90"
        viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
        aria-hidden="true"
        focusable="false"
      >
        {/* Background track */}
        <circle
          cx={VIEWBOX / 2}
          cy={VIEWBOX / 2}
          r={RADIUS}
          fill="none"
          stroke="var(--timer-track)"
          strokeWidth={STROKE}
        />
        {/* Foreground depleting ring */}
        <circle
          ref={ringRef}
          cx={VIEWBOX / 2}
          cy={VIEWBOX / 2}
          r={RADIUS}
          fill="none"
          stroke={ringStroke}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          // Colour cross-fade into the urgent state, and the step per tick where
          // Web Animations are missing; both dropped under reduced motion.
          className="transition-[stroke-dashoffset,stroke] duration-300 ease-linear motion-reduce:transition-none"
        />
      </svg>
      <span
        className={clsx(
          "circular-timer-label absolute font-bold tabular-nums drop-shadow",
          // Number tracks the ring colour for a redundant (non-colour-only)
          // urgency cue; instant under reduced motion via the global rule.
          isUrgent ? "text-[var(--timer-urgent)]" : "text-[color:var(--game-fg)]",
          "transition-colors duration-300 motion-reduce:transition-none",
        )}
        aria-hidden="true"
      >
        {/* The key restarts the tick each second. */}
        <span
          key={displaySeconds}
          className={clsx(
            "inline-block",
            isUrgent && "animate-timer-tick motion-reduce:animate-none",
          )}
        >
          {displaySeconds}
        </span>
      </span>
    </div>
  )
}

export default CircularTimer
