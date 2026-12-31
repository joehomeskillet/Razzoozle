import type { SoloScoreEntry } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import { useEffect, useRef, useState, type JSX } from "react"
import { useTranslation } from "react-i18next"
import { useSoloStore, type SoloQuestionResult } from "../../stores/solo"
import { competitionRanks } from "../../utils/rank"
import { gameNumberFormat } from "../../utils/score"
import { Board } from "../Board"
import { finishKind } from "../finishModel"
import { FitText } from "../FitText"
import { PhoneFigure } from "../PhoneFigure"
import { FinishRanking } from "../states/FinishRanking"
import { useKeyboard } from "../useKeyboard"
import { PhoneSoloFrame } from "./PhoneSoloFrame"

interface PhoneSoloFinishProps {
  playerName: string
  points: number
  answers: SoloQuestionResult[]
  leaderboard: SoloScoreEntry[]
  /** The score is on its way: nothing else can start before that is settled. */
  sending?: boolean
  /** Why the server does not have the score. */
  problem?: string
  onRetry?: () => void
  onReplay?: () => void
  /** Only where the solutions are open to this player. */
  onStudy?: () => void
}

const link = "inline-flex min-h-11 min-w-11 items-center px-0 font-semibold text-primary-contrast-text underline decoration-2 underline-offset-4 hover:bg-transparent active:bg-transparent"

/** The end of a round that was played alone. */
export function PhoneSoloFinish({
  playerName: name, points, answers, leaderboard, sending, problem, onRetry, onReplay, onStudy,
}: PhoneSoloFinishProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const { height } = useKeyboard()
  const submissionId = useSoloStore(s => s.submissionId)
  const lang = i18n.resolvedLanguage ?? i18n.language
  const format = gameNumberFormat(lang)

  const scored = answers.filter(({ poll, practice }) => !poll && !practice)
  const correct = scored.filter(answer => answer.correct).length
  const few = finishKind({ points, correct, total: scored.length }) === "few"

  const sorted = [...leaderboard].sort((a, b) => b.score - a.score)
  const ranks = competitionRanks(sorted.map(({ score }) => ({ points: score })))
  const rows = sorted.map(({ playerName: username, score }, index) => ({ username, points: score, rank: ranks[index] }))
  // An older server or a saved result has only the name and the score.
  const marked = sorted.some(({ isOwnResult }) => isOwnResult !== undefined)
  const own = rows.find((row, index) => marked ? sorted[index].isOwnResult : row.username === name && row.points === points)

  // The history entry tells what is open, also after a reload or a way back from another page.
  // It names the run, because the way forward can still lead to the leaderboard of an earlier one.
  const entryOfRun = submissionId ?? true
  const [entry, setEntry] = useState<unknown>(() =>
    typeof window === "undefined" ? undefined : window.history.state?.soloRanking)
  const ranking = rows.length > 0 && entry === entryOfRun
  useEffect(() => {
    const onPopState = ({ state }: PopStateEvent) => setEntry(state?.soloRanking)
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  const back = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const wasRanking = useRef(false)
  useEffect(() => {
    if (ranking) back.current?.focus({ preventScroll: true })
    else if (wasRanking.current) opener.current?.focus({ preventScroll: true })
    wasRanking.current = ranking
  }, [ranking])

  if (ranking) {
    return (
      <PhoneSoloFrame className="mx-auto w-full max-w-3xl">
        <Board
          tone="empty"
          edge={33}
          testId="solo-finished-leaderboard"
          above={<h1 className="phone-word mb-auto">{t("game:solo.soloLeaderboard")}</h1>}
          below={<FinishRanking rows={rows} own={own} format={format} />}
          bar={<Button ref={back} variant="ghost" className="min-w-11 px-0 text-ink" onClick={() => window.history.back()}>{t("common:back")}</Button>}
        />
      </PhoneSoloFrame>
    )
  }

  const primary = "phone-button w-full border-0 text-ink phone-sideways:w-auto"
  const lead = few
    ? t(name ? "game:phone.finish.thanks" : "game:phone.solo.thanks", { name })
    : t(name ? "game:phone.finish.youGot" : "game:phone.solo.youGot", { name })
  const counts = { correct: format(correct), total: format(scored.length) }
  return (
    <PhoneSoloFrame className="bg-brand-primary *:mx-auto *:w-full *:max-w-3xl">
      <Board
        tone="main"
        // The message and the second button need the room. The score keeps what it takes.
        edge={problem ? 33 : 56}
        testId="solo-finished"
        figure={<PhoneFigure name="finish" end={submissionId} />}
        above={
          <h1 className="flex flex-auto flex-col justify-end gap-4">
            <span className="phone-word wrap-anywhere">{lead} </span>
            <span data-testid="solo-finished-score">
              <FitText
                text={few ? t("game:phone.finish.joined") : format(points)}
                max={height < 480 ? 64 : 120} min={32}
                className="font-extrabold leading-none tracking-tight"
              />
            </span>
          </h1>
        }
        below={
          <>
            {!few && <p className="phone-word">{t("game:phone.finish.points")}</p>}
            {/* The place comes later, with the leaderboard. */}
            {!few && (
              <p role="status" className="phone-text mt-2">
                {own ? t("game:phone.solo.rightRank", { ...counts, rank: format(own.rank) }) : t("game:phone.solo.right", counts)}
              </p>
            )}
            {problem && (
              <p role="alert" data-testid="solo-score-submit-error" className="phone-text mt-3 font-bold">{t(problem)}</p>
            )}
            <div className="mt-auto pt-4 phone-sideways:flex phone-sideways:items-center phone-sideways:gap-6">
              {onRetry && (
                <Button type="button" variant="stage" className={primary} data-testid="solo-score-submit-retry" disabled={sending} onClick={onRetry}>
                  {t("game:phone.solo.sendAgain")}
                </Button>
              )}
              {onReplay && !onRetry && (
                <Button type="button" variant="stage" className={primary} data-testid="solo-finished-restart" disabled={sending} onClick={onReplay}>
                  {t("game:phone.solo.replay")}
                </Button>
              )}
              <div className="flex flex-wrap items-center gap-x-4 text-base">
                {onReplay && onRetry && (
                  <Button variant="ghost" className={link} data-testid="solo-finished-restart" disabled={sending} onClick={onReplay}>
                    {t("game:phone.solo.replay")}
                  </Button>
                )}
                <a href="/trophies" className={link}>{t("game:phone.finish.trophies")}</a>
                {rows.length > 0 && (
                  <Button
                    variant="ghost"
                    ref={opener}
                    type="button"
                    className={link}
                    onClick={() => {
                      window.history.pushState({ ...window.history.state, soloRanking: entryOfRun }, "")
                      setEntry(entryOfRun)
                    }}
                  >
                    {t("game:solo.soloLeaderboard")}
                  </Button>
                )}
                {onStudy && <Button variant="ghost" className={link} disabled={sending} onClick={onStudy}>{t("game:study.badge")}</Button>}
                <a href="/" className={link}>{t("common:home")}</a>
              </div>
            </div>
          </>
        }
      />
    </PhoneSoloFrame>
  )
}
