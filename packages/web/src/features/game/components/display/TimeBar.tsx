import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import { twMerge } from "@razzoozle/web/utils/twMerge"
import clsx from "clsx"
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

export interface TimeBarClock {
  seconds: number
  total: number
  /** Deadline on the device's Date.now() clock, when available. */
  endsAt?: number
  paused?: boolean
}

interface TimeBarProps extends TimeBarClock {
  label?: ReactNode
  status?: ReactNode
  placement?: "stage" | "stage-header" | "phone-head"
  className?: string
  testId?: string
  "aria-label"?: string
}

type Sweep = { id: number; total: number; end: number; elapsed: number; paused: boolean }

/** One linear, left-to-right sweep per time anchor. Rounded ticks update the text independently. */
export function TimeBar({ seconds, total, endsAt, paused = false, label, status, placement, className, testId, "aria-label": accessibleName }: TimeBarProps) {
  const { t } = useTranslation()
  const reduced = useMotionReduced()
  const left = Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0
  const duration = Number.isFinite(total) ? Math.max(0, total * 1000) : 0
  const deadline = endsAt !== undefined && Number.isFinite(endsAt) ? endsAt : undefined
  const [sweep, setSweep] = useState<Sweep>()

  useLayoutEffect(() => {
    if (reduced || duration === 0 || left === 0) {
      if (sweep) setSweep(undefined)
      return
    }
    const now = Date.now()
    const end = deadline ?? now + left * 1000
    // With only whole-second broadcasts, allow rounding and delivery jitter.
    const tolerance = deadline === undefined ? 1100 : 32
    if (sweep?.total === duration && Math.abs(sweep.end - end) <= tolerance) {
      if (sweep.paused === paused) return
      if (paused) {
        setSweep({ ...sweep, paused: true })
        return
      }
    }
    setSweep({
      id: (sweep?.id ?? 0) + 1,
      total: duration,
      end,
      elapsed: Math.max(0, Math.min(duration, duration - (end - now))),
      paused,
    })
    // The current sweep is the reference for new clock input, not a trigger.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [duration, deadline, left, paused, reduced])

  const header = placement === "stage-header"
  const stage = placement === "stage" || header
  if (duration === 0 && !header) return label ? <div className={clsx(stage && "text-stage-label font-semibold", className)}>{label}</div> : null

  const urgent = duration > 5000 && left > 0 && left <= 5
  const animated = !reduced && left > 0 ? sweep : undefined
  return (
    <div className={twMerge("min-w-0 text-game-fg", placement !== "phone-head" && "w-full", header && "h-[10.4vh] shrink-0", className)} data-testid={testId}
      role={accessibleName ? "group" : undefined} aria-label={accessibleName}>
      <div className={clsx("flex items-center justify-between gap-2", stage && "text-stage-label font-semibold",
        header && "h-[9vh] gap-4 px-(--stage-pad)")}>
        {header ? <div className="mr-auto">{label}</div> : label}
        {status}
        {duration > 0 && <span
          role="timer"
          aria-live="off"
          aria-label={t("game:timer.remaining", { count: left })}
          data-testid="time-bar-seconds"
          data-urgent={urgent || undefined}
          className={clsx("shrink-0 whitespace-nowrap leading-none tabular-nums", header ? "min-w-[4.5ch] text-end" : "ml-auto", stage ? "text-stage-time" : "text-lg", urgent ? "font-extrabold text-timer-urgent" : "font-semibold")}
        >
          {`${left} s`}
        </span>}
      </div>
      {duration > 0 && <div
        aria-hidden="true"
        data-testid="time-bar-track"
        className={clsx("w-full overflow-hidden", header ? "bg-surface" : "bg-timer-track", stage ? "h-stage-time-track" : "h-1.5", placement === "phone-head" && "absolute inset-x-0 bottom-0")}
      >
        <div
          key={animated?.id ?? 0}
          data-testid="time-bar-fill"
          className={clsx("h-full origin-left", urgent ? "bg-timer-urgent" : header ? "bg-primary-readable" : "bg-brand-primary", animated && "animate-countdown-bar motion-reduce:animate-none")}
          style={{
            transform: `scaleX(${Math.max(0, 1 - left * 1000 / duration)})`,
            animationDuration: animated === undefined ? undefined : `${animated.total}ms`,
            animationDelay: animated === undefined ? undefined : `${-animated.elapsed}ms`,
            animationPlayState: animated?.paused ? "paused" : undefined,
          }}
        />
      </div>}
    </div>
  )
}

/** Countdown for local read phases and previews that only have a duration. */
export function useTimeBarClock(total: number, deadline?: number): TimeBarClock {
  const [anchor, setAnchor] = useState(() => ({ total, endsAt: deadline ?? Date.now() + total * 1000 }))
  if (anchor.total !== total) {
    setAnchor({ total, endsAt: deadline ?? Date.now() + total * 1000 })
  }
  const endsAt = deadline ?? anchor.endsAt
  const [tick, setTick] = useState<{ endsAt: number; seconds: number }>()
  const seconds = tick?.endsAt === endsAt ? tick.seconds : Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))

  useEffect(() => {
    let id: ReturnType<typeof setTimeout>
    const tick = () => {
      const left = endsAt - Date.now()
      setTick({ endsAt, seconds: Math.max(0, Math.ceil(left / 1000)) })
      if (left > 0) id = setTimeout(tick, left % 1000 || 1000)
    }
    tick()
    return () => clearTimeout(id)
  }, [endsAt])

  return { seconds, total, endsAt }
}
