import clsx from "clsx"
import React from "react"
import { AnimatePresence, motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { gameNumberFormat } from "../../utils/score"
import {
  DURATION,
  EASE,
} from "@razzoozle/web/features/game/animation/presets"

// ---------------------------------------------------------------------------
// Minimal solo shell — replaces GameWrapper to avoid socket coupling
// ---------------------------------------------------------------------------

/**
 * Interface-Aenderung betrifft BEIDE Routen (solo + assignment); die
 * Divergenzen Badge (Solo/Aufgabe) + Score-Pill-Klasse sind absichtlich und
 * duerfen nicht normalisiert werden.
 */
interface SoloShellProps {
  children: React.ReactNode
  questionCurrent?: number
  questionTotal?: number
  playerName?: string
  totalPoints?: number
  /**
   * Key for the AnimatePresence transition around the content slot. Question
   * and answers are two screens; answering→result must keep its key, because
   * remounting SoloAnswers would restart its countdown and answer music.
   */
  phaseKey: React.Key
  // Keep the optional result-phase controls in the bottom bar, below the
  // player name and score on phones and alongside them on wider screens.
  footerAction?: React.ReactNode
  /** Takes the place of the mode badge, beside the question counter. */
  headerAction?: React.ReactNode
  /** Reserve the phone toast strip throughout the answer phase. */
  reserveToastSpace?: boolean
  variant: "solo" | "assignment"
}

const SoloShell = ({
  children,
  questionCurrent,
  questionTotal,
  playerName,
  totalPoints,
  phaseKey,
  footerAction,
  headerAction,
  reserveToastSpace = false,
  variant,
}: SoloShellProps) => {
  const { t, i18n } = useTranslation()

  return (
    <section
      className="relative flex h-dvh overflow-hidden"
      style={{ "--game-fg": "var(--scene-fg)" } as React.CSSProperties}
    >
      <div className="z-10 flex w-full flex-1 flex-col justify-between">
        {/* Top bar: question counter */}
        <div className="relative flex w-full items-center justify-between gap-2 p-4 phone-sideways:py-1">
          <div className="flex shrink-0 justify-start">
            {questionCurrent != null && questionTotal != null && (
              <motion.div
                key={questionCurrent}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
                className="flex min-h-11 items-center rounded-lg border border-hairline bg-surface px-4 text-lg font-bold text-field-ink tabular-nums shadow-flat"
              >
                {`${questionCurrent} / ${questionTotal}`}
              </motion.div>
            )}
          </div>
          {headerAction ?? (
            <div className="shrink-0 rounded-lg bg-surface px-4 py-2 text-sm font-semibold text-field-ink/70">
              {variant === "solo"
                ? t("game:badge.solo")
                : t("game:badge.assignment")}
            </div>
          )}
        </div>

        {/* Content */}
        <div className={clsx("mb-[var(--landscape-h,0px)] flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-2 pb-3 phone-sideways:pb-1", reserveToastSpace && "max-sm:pt-11 phone-sideways:pt-2")}>
          <AnimatePresence mode="wait">
            <motion.div
              key={phaseKey}
              className="flex min-h-0 flex-1 flex-col overflow-y-auto scroll-pb-20 [&>:first-child]:mt-auto [&>:last-child]:mb-auto"
              // Same screen change as GameWrapper.
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{
                opacity: 0,
                transition: { duration: DURATION.instant },
              }}
              transition={{ duration: DURATION.fast, ease: EASE.out }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Bottom bar: player name + (optional next action) + points */}
        <div className="z-50 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-hairline bg-surface px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-lg font-bold text-field-ink sm:flex-nowrap phone-sideways:flex-nowrap">
          {playerName !== undefined && <p className="min-w-0 flex-1 truncate text-field-ink">{playerName}</p>}
          {totalPoints !== undefined && <div
            className={
              variant === "solo"
                ? "shrink-0 rounded-lg bg-surface border border-hairline px-3 py-1 text-lg tabular-nums text-field-ink sm:order-last phone-sideways:order-last"
                : "shrink-0 rounded-lg bg-surface border border-hairline px-3 py-1 text-lg tabular-nums text-field-ink shadow-flat sm:order-last phone-sideways:order-last"
            }
          >
            {gameNumberFormat(i18n?.language)(totalPoints)}
          </div>}
          {footerAction && <div className={clsx("w-full min-w-0", playerName !== undefined && "sm:w-auto phone-sideways:w-auto")}>{footerAction}</div>}
        </div>
      </div>
    </section>
  )
}

export default SoloShell
