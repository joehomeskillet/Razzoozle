/**
 * ScoreToast — a Steam/Valve "achievement unlocked"-style result toast for solo
 * play. Reveals the points for the answer as a count-up. On phones it fades
 * and scales below the header row, in the strip SoloShell keeps free through
 * `resultToast`. On wider screens it slides in at the top.
 *
 * Flat-light card surface matching the cream field: white background, soft
 * shadow + hairline border, accent-driven left border + leading wash, ink text.
 * Reduced motion uses an opacity-only fade. The count-up reuses AnimatedPoints,
 * which already self-handles reduced motion.
 *
 * Rendered through a portal to document.body so the `position: fixed` toast
 * attaches to the viewport (not to SoloShell's transformed, overflow-hidden
 * animated content wrapper, which would otherwise become the containing block
 * and clip the slide-in / re-scope z-[60]).
 */
import AnimatedPoints from "@razzoozle/web/features/game/components/AnimatedPoints"
import {
  accentWashStyle,
  rewardCardClass,
} from "@razzoozle/web/features/game/components/RewardRow"
import { DURATION, useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { Check, Trophy, X } from "lucide-react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

interface Props {
  correct: boolean
  /** Server points for this answer. */
  points: number
  /** = resultReady (phase === "result" && lastResult !== null). */
  visible: boolean
}

const ScoreToast = ({ correct, points, visible }: Props) => {
  const { t } = useTranslation()
  const reduced = useReducedMotion() ?? false
  const reveal = useReveal()

  // Matching, blanks and word classes give points for each correct part.
  const partial = !correct && points > 0
  const accent = correct || partial ? "var(--color-accent)" : "var(--state-wrong)"
  const label = t(correct ? "game:correct" : partial ? "game:partlyCorrect" : "game:wrong")

  if (typeof document === "undefined") return null

  const wide = window.matchMedia("(min-width: 40rem)").matches

  return createPortal(
    <AnimatePresence>
      {/* Keep the live region mounted so each result updates its text once.
          The animated card is hidden from AT, including the point count-up. */}
      <span key="announcement" className="sr-only" role="status" aria-live="polite">
        {visible && (correct || partial ? `${label} +${points}` : label)}
      </span>
      {visible && (
        <motion.div
          key="card"
          aria-hidden="true"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: wide ? -64 : 0, scale: wide ? 0.9 : 0.96 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: wide ? -32 : 0 }}
          transition={reveal.spring}
          // On phones below the header row (4.75rem), so counter and mode badge stay readable.
          className="pointer-events-none fixed inset-x-4 top-19 z-[60] flex justify-center max-sm:origin-top sm:top-[max(0.5rem,env(safe-area-inset-top))]"
        >
          <div
            data-testid="solo-score-toast"
            className={`${rewardCardClass("toast")} max-sm:h-11`}
            style={{ borderLeft: `4px solid ${accent}` }}
          >
            {/* Leading accent wash */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 w-16"
              style={accentWashStyle(accent)}
            />

            {/* Icon circle */}
            <span
              className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full sm:size-11"
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 -z-10 rounded-full opacity-[0.13]"
                style={{ backgroundColor: accent }}
              />
              {correct ? (
                <motion.span
                  initial={reduced ? false : { scale: 0.6 }}
                  animate={reduced ? {} : { scale: [0.6, 1.15, 1] }}
                  transition={reduced ? undefined : { duration: DURATION.slow }}
                  className="flex items-center justify-center"
                  style={{ color: accent }}
                >
                  <Trophy className="size-6" aria-hidden="true" />
                </motion.span>
              ) : (
                <span
                  className="flex items-center justify-center"
                  style={{ color: accent }}
                >
                  {partial
                    ? <Check className="size-6" aria-hidden="true" />
                    : <X className="size-6" aria-hidden="true" />}
                </span>
              )}
            </span>

            {/* Text column */}
            <span className="relative z-10 flex min-w-0 items-baseline gap-2 sm:flex-col sm:items-stretch sm:gap-0">
              <span className="text-[10px] font-bold uppercase tracking-widest text-[color:var(--color-field-ink)]/60">
                {label}
              </span>
              {(correct || partial) && (
                <span
                  aria-hidden
                  className="text-xl font-black tabular-nums text-[var(--color-accent)] sm:text-3xl"
                >
                  +<AnimatedPoints to={points} className="tabular-nums" />
                </span>
              )}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export default ScoreToast
