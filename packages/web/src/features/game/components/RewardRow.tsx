/**
 * RewardRow — one presentational, dismissible reward row atom.
 *
 * Used by <RewardStack> to render achievements and round bonuses in a single,
 * consistent visual language. Each row is dismissible three ways: a visible
 * close button, a horizontal swipe (motion drag), and an auto-dismiss timer that
 * pauses while the row is hovered or focused (off when `durationMs` is 0).
 *
 * Titles are rendered in field ink. Bonuses use a left border and leading wash,
 * achievements use the same tier frame as the trophy gallery.
 *
 * All non-essential motion is gated on the `reduced` flag (drag disabled,
 * entry/exit collapsed to opacity-only). The entrance reveal mirrors the shared
 * `useReveal().item()` / `reveal.spring` contract from the animation presets: the
 * `reduced` flag AND the theme-tuned `spring` transition are passed down from the
 * parent <RewardStack> (which owns the single `useReveal()` call) instead of this
 * atom re-reading the hook.
 */

import { motion } from "motion/react"
import type { Transition } from "motion/react"
import { X } from "lucide-react"
import { cloneElement, isValidElement, useCallback, useEffect, useRef } from "react"
import type { CSSProperties, ReactNode } from "react"
import AchievementMedal, { type AchievementMedalProps } from "./AchievementMedal"
import { trophyCardClass } from "../utils/achievements"
import {
  DURATION,
  EASE,
  fadeUp,
  reducedVariants,
} from "@razzoozle/web/features/game/animation/presets"

/**
 * Shared reward-card shell classes (also consumed by ScoreToast). "toast" tone
 * matches ScoreToast's own sizing (px-5 py-3 shadow-xl); "compact" is the
 * RewardStack row default. Callers that need interactive affordances (hover
 * group, pointer-events) append those separately — this shell only covers the
 * visual surface both cards share.
 */
export const rewardCardClass = (tone: "compact" | "toast" = "compact") =>
  `relative flex items-center gap-3 overflow-hidden rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-white text-[color:var(--color-field-ink)] ${tone === "toast" ? "px-5 py-3 shadow-xl" : "py-2.5 pr-3 pl-2.5 shadow-md"}`

/**
 * Leading accent wash background without color-mix() (unsupported in Chrome <111
 * / Safari <16.2). Uses masked element opacity so CSS custom property accents
 * fade cleanly on Chrome 100 and Safari 16.0 as well as modern browsers.
 */
export const accentWashStyle = (accent: string): CSSProperties => ({
  backgroundColor: accent,
  opacity: 0.2,
  WebkitMaskImage: "linear-gradient(to right, black, transparent)",
  maskImage: "linear-gradient(to right, black, transparent)",
})

export interface RewardRowProps {
  id: string
  icon: ReactNode
  title: string
  value?: string
  badge?: string
  accent: string
  /** Card sizing tone. "toast" matches ScoreToast (px-5 py-3 shadow-xl); default "compact". */
  tone?: "compact" | "toast"
  reduced: boolean
  /** Theme-tuned lifecycle spring (already reduced-aware) from the parent's useReveal(). */
  spring: Transition
  durationMs: number
  /** Accessible label for the close button. */
  dismissLabel?: string
  onDismiss: (id: string) => void
}

const RewardRow = ({
  id,
  icon,
  title,
  value,
  badge,
  accent,
  tone = "compact",
  reduced,
  spring,
  durationMs,
  dismissLabel,
  onDismiss,
}: RewardRowProps) => {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoveredRef = useRef(false)
  const focusedRef = useRef(false)

  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const startTimer = useCallback(() => {
    clearTimer()
    // Reduced-motion: never auto-dismiss (WCAG 2.2.1) — the row persists until
    // the user dismisses it via the close button.
    if (reduced || durationMs <= 0 || hoveredRef.current || focusedRef.current) return
    timerRef.current = setTimeout(() => onDismiss(id), durationMs)
    // onDismiss/id/durationMs are stable per row instance
    // oxlint-disable-next-line
  }, [reduced, durationMs, id, onDismiss])

  useEffect(() => {
    startTimer()
    return clearTimer
  }, [startTimer])

  const handleDragEnd = (
    _e: MouseEvent | TouchEvent | PointerEvent,
    info: { offset: { x: number; y: number } },
  ) => {
    if (info.offset.x > 80) onDismiss(id)
  }

  // Entrance reveal — mirrors reveal.item() (fade + rise, opacity-only when
  // reduced) and reveal.spring (theme-tuned lifecycle spring, or instant fade when
  // reduced), derived from the parent-supplied `reduced` flag + `spring` prop.
  const enterVariants = reduced ? reducedVariants : fadeUp(12)
  const medal = isValidElement<AchievementMedalProps>(icon) && icon.type === AchievementMedal
    ? icon
    : null

  return (
    <motion.li
      layout={!reduced}
      variants={enterVariants}
      initial="hidden"
      animate="visible"
      transition={spring}
      exit={
        reduced
          ? { opacity: 0 }
          : {
              opacity: 0,
              x: 60,
              transition: { duration: DURATION.fast, ease: EASE.out },
            }
      }
      drag={reduced ? false : "x"}
      dragSnapToOrigin
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.4}
      onDragEnd={reduced ? undefined : handleDragEnd}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch" || !window.matchMedia("(hover: hover)").matches) return
        hoveredRef.current = true
        clearTimer()
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "touch" || !hoveredRef.current) return
        hoveredRef.current = false
        startTimer()
      }}
      className={`pointer-events-auto ${medal
        ? `${trophyCardClass(medal.props.tier)} ${tone === "toast" ? "px-3 py-1 text-xs shadow-xl" : "p-3 text-sm [@media(max-height:42rem)]:py-1 [@media(max-height:42rem)]:text-xs"}`
        : rewardCardClass(tone)}`}
      style={medal ? undefined : { borderLeft: `4px solid ${accent}` }}
    >
      {medal ? (
        <>
          {cloneElement(medal, {
            size: "lg",
            label: title,
            // Keep three rewards above the footer alongside a two-line answer.
            // A toast floats over the question, so it always stays small.
            className: tone === "toast"
              ? "gap-1 *:first:size-10 [&_svg]:size-6"
              : "[@media(max-height:42rem)]:gap-1 [@media(max-height:42rem)]:*:first:size-10 [@media(max-height:42rem)]:[&_svg]:size-6",
          })}
          <span className="absolute top-3 left-3 text-xs font-bold uppercase tracking-wide">
            {badge}
          </span>
        </>
      ) : (
        <>
          {/* Leading accent wash */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 w-16"
            style={accentWashStyle(accent)}
          />
          {/* Icon slot */}
          <span className="relative z-10 flex size-11 shrink-0 items-center justify-center">
            {icon}
          </span>
          <span className="relative z-10 min-w-0 flex-1 text-sm font-extrabold leading-tight wrap-anywhere">
            {title}
          </span>
        </>
      )}

      {/* Optional value */}
      {value !== undefined && (
        <span className="relative z-10 shrink-0 text-base font-extrabold tabular-nums">
          {value}
        </span>
      )}

      {/* Dismiss button */}
      <button
        type="button"
        aria-label={dismissLabel ?? "Dismiss"}
        onClick={() => onDismiss(id)}
        onFocus={() => {
          focusedRef.current = true
          clearTimer()
        }}
        onBlur={() => {
          focusedRef.current = false
          startTimer()
        }}
        className={`${medal ? "absolute top-1 right-1" : "relative"} z-20 flex size-11 shrink-0 items-center justify-center rounded-full text-field-ink transition-colors duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary`}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </motion.li>
  )
}

export default RewardRow
