import type { SoloScoreEntry } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import { useEffect, useRef, useState, type JSX } from "react"
import { useTranslation } from "react-i18next"
import type { SoloQuestionResult } from "../../stores/solo"
import { competitionRanks } from "../../utils/rank"
import { gameNumberFormat } from "../../utils/score"
import { Board } from "../Board"
import { finishKind } from "../finishModel"
import { FitText } from "../FitText"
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

const link = "inline-flex min-h-11 min-w-11 items-center font-semibold underline underline-offset-4 disabled:opacity-60"

/** The end of a round that was played alone. */
export function PhoneSoloFinish({
  playerName: name, points, answers, leaderboard, sending, problem, onRetry, onReplay, onStudy,
}: PhoneSoloFinishProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const { height } = useKeyboard()
  const lang = i18n.resolvedLanguage ?? i18n.language
  const format = gameNumberFormat(lang)

  const scored = answers.filter(({ poll }) => !poll)
  const correct = scored.filter(answer => answer.correct).length
  const few = finishKind({ points, correct, total: scored.length }) === "few"

  const sorted = [...leaderboard].sort((a, b) => b.score - a.score)
  const ranks = competitionRanks(sorted.map(({ score }) => ({ points: score })))
  const rows = sorted.map(({ playerName: username, score }, index) => ({ username, points: score, rank: ranks[index] }))
  // An older server or a saved result has only the name and the score.
  const marked = sorted.some(({ isOwnResult }) => isOwnResult !== undefined)
  const own = rows.find((row, index) => marked ? sorted[index].isOwnResult : row.username === name && row.points === points)

  const [ranking, setRanking] = useState(false)
  const back = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!ranking) return
    back.current?.focus({ preventScroll: true })
    const close = () => {
      setRanking(false)
      queueMicrotask(() => opener.current?.focus({ preventScroll: true }))
    }
    window.addEventListener("popstate", close)
    return () => window.removeEventListener("popstate", close)
  }, [ranking])

  if (ranking) {
    return (
      <PhoneSoloFrame>
        <Board
          tone="empty"
          edge={33}
          testId="solo-finished-leaderboard"
          above={<h1 className="phone-word mb-auto">{t("game:solo.soloLeaderboard")}</h1>}
          below={<FinishRanking rows={rows} own={own} format={format} />}
          bar={<button ref={back} type="button" className={link} onClick={() => window.history.back()}>{t("common:back")}</button>}
        />
      </PhoneSoloFrame>
    )
  }

  const primary = "phone-button w-full phone-sideways:w-auto"
  const lead = few
    ? t(name ? "game:phone.finish.thanks" : "game:phone.solo.thanks", { name })
    : t(name ? "game:phone.finish.youGot" : "game:phone.solo.youGot", { name })
  const counts = { correct: format(correct), total: format(scored.length) }
  return (
    <PhoneSoloFrame>
      <Board
        tone="main"
        // The message and the second button need the room. The score keeps what it takes.
        edge={problem ? 33 : 56}
        testId="solo-finished"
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
                  <button type="button" className={link} data-testid="solo-finished-restart" disabled={sending} onClick={onReplay}>
                    {t("game:phone.solo.replay")}
                  </button>
                )}
                <a href="/trophies" className={link}>{t("game:phone.finish.trophies")}</a>
                {rows.length > 0 && (
                  <button
                    ref={opener}
                    type="button"
                    className={link}
                    onClick={() => {
                      window.history.pushState({ ...window.history.state, soloRanking: true }, "")
                      setRanking(true)
                    }}
                  >
                    {t("game:solo.soloLeaderboard")}
                  </button>
                )}
                {onStudy && <button type="button" className={link} disabled={sending} onClick={onStudy}>{t("game:study.badge")}</button>}
                <a href="/" className={link}>{t("common:home")}</a>
              </div>
            </div>
          </>
        }
      />
    </PhoneSoloFrame>
  )
}
