import React from "react"
import { AnimatePresence, motion } from "motion/react"
import { useTranslation } from "react-i18next"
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
  playerName: string
  totalPoints: number
  /**
   * Key for the AnimatePresence transition around the content slot. Keyed on
   * the question index (NOT the phase) so SoloAnswers stays mounted across the
   * answering→result transition — remounting it would restart its countdown
   * and answer-music lifecycle.
   */
  phaseKey: number
  // Optional action rendered in the bottom bar next to the score — e.g. the
  // result-phase "next question" button, so it is always reachable without
  // scrolling and never crowds the answer content.
  footerAction?: React.ReactNode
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
  variant,
}: SoloShellProps) => {
  const { t } = useTranslation()

  return (
    <section
      className="relative flex h-dvh overflow-hidden"
      style={{ "--game-fg": "#0E1120" } as React.CSSProperties}
    >
      <div className="z-10 flex w-full flex-1 flex-col justify-between">
        {/* Top bar: question counter */}
        <div className="flex w-full items-center justify-between gap-2 p-4">
          <div className="flex shrink-0 justify-start">
            {questionCurrent != null && questionTotal != null && (
              <motion.div
                key={questionCurrent}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
                className="flex min-h-11 items-center rounded-lg border border-[var(--border-hairline)] bg-white px-4 text-lg font-bold text-[color:var(--color-field-ink)] shadow-sm"
              >
                {`${questionCurrent} / ${questionTotal}`}
              </motion.div>
            )}
          </div>
          <div className="shrink-0 rounded-lg bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[color:var(--color-field-ink)]/70">
            {variant === "solo"
              ? t("game:badge.solo")
              : t("game:badge.assignment")}
          </div>
        </div>

        {/* Content */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-2 pb-3">
          <AnimatePresence mode="wait">
            <motion.div
              key={phaseKey}
              className="flex min-h-0 flex-1 flex-col justify-center-safe overflow-y-auto scroll-pb-20"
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
        <div className="z-50 flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-white px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-lg font-bold text-[color:var(--color-field-ink)]">
          <p className="min-w-0 truncate text-[var(--game-fg)]">{playerName}</p>
          <div className="flex shrink-0 items-center gap-3">
            {footerAction}
            <div
              className={
                variant === "solo"
                  ? "rounded-lg bg-white border border-[var(--border-hairline)] px-3 py-1 text-lg tabular-nums text-[var(--game-fg)]"
                  : "rounded-lg bg-white border border-[var(--border-hairline)] px-3 py-1 text-lg tabular-nums text-[var(--game-fg)] shadow-[var(--shadow-flat)]"
              }
            >
              {totalPoints}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export default SoloShell
