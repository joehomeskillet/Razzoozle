import clsx from "clsx"
import { motion, useReducedMotion } from "motion/react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import AnimatedPoints from "@razzoozle/web/features/game/components/AnimatedPoints"
import SoloLeaderboard from "@razzoozle/web/features/game/components/SoloLeaderboard"
import type { SoloQuestionResult } from "@razzoozle/web/features/game/stores/solo"

// ---------------------------------------------------------------------------
// Finished / result screen after all questions
// ---------------------------------------------------------------------------

interface FinishedScreenProps {
  subject: string
  totalPoints: number
  leaderboard: import("@razzoozle/common/types/game").SoloScoreEntry[]
  playerName: string
  // Without a handler (e.g. closed assignment) there is no replay button.
  onReplay?: () => void
  studyAction?: React.ReactNode
  // True while the score of this run is unsent: it has to be settled first.
  replayDisabled?: boolean
  // State of the score POST that brings the leaderboard. Absent once it landed.
  leaderboardStatus?: "loading" | "failed"
  // Optional answer trail from the solo store — powers the personal recap
  // card below. Undefined/empty just skips the card (no data, no crash).
  answers?: SoloQuestionResult[]
}

// ---------------------------------------------------------------------------
// Recap statistics calculation: excludes unscored (poll) answers from counts.
// Exported for testing and reuse.
// ---------------------------------------------------------------------------

export interface RecapStats {
  correct: number
  partial: number
  wrong: number
  missed: number
  accuracyPct: number
  peakStreak: number
}

export function calculateSoloRecapStats(
  answers: SoloQuestionResult[]
): RecapStats {
  // Filter out unscored (poll) answers from scoring base
  const scoredAnswers = answers.filter((a) => !a.poll)

  const correct = scoredAnswers.filter((a) => a.correct).length
  // Counted apart, as in the live game.
  const missed = scoredAnswers.filter((a) => a.missed).length
  const partial = scoredAnswers.filter((a) => !a.correct && !a.missed && a.points > 0).length
  const wrong = scoredAnswers.length - correct - partial - missed
  const accuracyPct =
    scoredAnswers.length > 0
      ? Math.round((correct / scoredAnswers.length) * 100)
      : 0

  // Calculate peak streak without breaking on unscored answers
  let peakStreak = 0
  let streak = 0
  for (const a of answers) {
    if (a.poll) continue
    streak = a.correct ? streak + 1 : 0
    peakStreak = Math.max(peakStreak, streak)
  }

  return { correct, partial, wrong, missed, accuracyPct, peakStreak }
}

// Personal recap for a solo round, parity with PlayerFinished's MyRecapCard
// minus the `fastest` stat — solo tracks no per-answer timing, so there is
// nothing to report there (not a gap, just no such measurement in solo).
const SoloRecapCard = ({ answers }: { answers: SoloQuestionResult[] }) => {
  const { t } = useTranslation()
  const { correct, partial, wrong, missed, accuracyPct, peakStreak } =
    calculateSoloRecapStats(answers)

  const stats: { label: string; value: string }[] = [
    { label: t("game:recap.myCard.accuracy"), value: `${accuracyPct}%` },
    { label: t("game:recap.myCard.correct"), value: `${correct}` },
    ...(partial > 0 ? [{ label: t("game:partlyCorrect"), value: `${partial}` }] : []),
    { label: t("game:recap.myCard.wrong"), value: `${wrong}` },
    ...(missed > 0 ? [{ label: t("game:recap.myCard.missed"), value: `${missed}` }] : []),
    {
      label: t("game:recap.myCard.peakStreak"),
      value: t("game:recap.myCard.streakValue", { count: peakStreak }),
    },
  ]

  return (
    <div data-testid="solo-finished-recap" className="w-full max-w-md">
      <h2 className="mb-3 text-center text-xl font-extrabold text-[color:var(--game-fg)] drop-shadow">
        {t("game:recap.title")}
      </h2>
      <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((s, i) => (
          <div
            key={s.label}
            className={clsx(
              "flex flex-col items-center gap-0.5 rounded-2xl border border-[var(--border-hairline)] bg-white px-2 py-3 text-center shadow-sm",
              // With five tiles the rate leads, so no tile stands alone in the last row.
              i === 0 && stats.length % 2 === 1 && "col-span-full",
            )}
          >
            <span className="text-2xl font-extrabold text-[color:var(--color-field-ink)] tabular-nums">
              {s.value}
            </span>
            <span className="text-xs font-semibold tracking-wide text-[color:var(--color-field-ink)]/60 uppercase">
              {s.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

const FinishedScreen = ({
  subject,
  totalPoints,
  leaderboard,
  playerName,
  onReplay,
  studyAction,
  replayDisabled = false,
  leaderboardStatus,
  answers,
}: FinishedScreenProps) => {
  const { t } = useTranslation()
  const reduced = useReducedMotion() ?? false

  return (
    <section className="relative flex h-dvh min-h-0 flex-col" style={{ "--game-fg": "var(--color-field-ink)" } as React.CSSProperties}>
      <div className="relative z-10 flex flex-1 touch-pan-y touch-pinch-zoom flex-col items-center gap-4 overflow-y-auto px-4 py-5 *:shrink-0 sm:gap-6 sm:py-10">
        <motion.div
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
          transition={
            reduced
              ? { duration: 0.3 }
              : { type: "spring", stiffness: 300, damping: 25 }
          }
          className="max-w-full text-center"
        >
          <h1 className="max-w-full text-xl leading-7 font-bold wrap-anywhere hyphens-auto text-field-ink sm:text-4xl sm:leading-10">
            {subject}
          </h1>
          <p className="mt-2 text-2xl font-bold text-[color:var(--color-field-ink)]/80">
            {t("game:solo.yourScore")}
          </p>
          <div data-testid="solo-finished-score" className="mt-3 inline-block rounded-2xl border border-[var(--border-hairline)] bg-white px-8 py-3 shadow-sm">
            <AnimatedPoints
              to={totalPoints}
              className="text-6xl font-black tabular-nums slashed-zero text-[var(--game-fg)]"
            />
            <span className="ml-2 text-lg text-[color:var(--color-field-ink)]/60">
              {t("game:recap.sticker.points")}
            </span>
          </div>
        </motion.div>

        {(leaderboard.length > 0 || leaderboardStatus !== "failed") && (
          <div data-testid="solo-finished-leaderboard" className="w-full max-w-xl">
            <SoloLeaderboard
              leaderboard={leaderboard}
              playerName={playerName}
              totalPoints={totalPoints}
              loading={leaderboardStatus === "loading"}
            />
          </div>
        )}

        {answers && answers.length > 0 && <SoloRecapCard answers={answers} />}

        <div className="flex max-w-full flex-col justify-center gap-3 pb-10 sm:flex-row sm:flex-wrap">
          {onReplay && (
            <Button
              data-testid="solo-finished-restart"
              className="rounded-[var(--radius-theme)]"
              type="button"
              onClick={onReplay}
              disabled={replayDisabled}
              variant="primary"
              size="lg"
            >
              {t("game:solo.replay")}
            </Button>
          )}
          {studyAction}
          <a
            href="/trophies"
            className="flex items-center justify-center rounded-[var(--radius-theme)] border border-hairline bg-surface px-10 py-3 text-xl font-bold text-field-ink transition-colors duration-150 hover:bg-field-cream"
          >
            {t("game:solo.trophies")}
          </a>
          <a
            href="/"
            className="flex items-center justify-center rounded-[var(--radius-theme)] border border-hairline bg-surface px-10 py-3 text-xl font-bold text-field-ink transition-colors duration-150 hover:bg-field-cream"
          >
            {t("common:home")}
          </a>
        </div>
      </div>
    </section>
  )
}

export default FinishedScreen
