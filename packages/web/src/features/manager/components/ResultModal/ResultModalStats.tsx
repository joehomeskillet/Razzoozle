import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { summarizeResponseTimes } from "@razzoozle/web/features/manager/utils/responseTimeStats"
import { Timer, Users } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

const statCell =
  "flex min-w-0 flex-1 flex-col justify-between gap-1 px-2 py-2 sm:flex-row sm:items-center sm:px-5 sm:py-3"

const ResultModalStats = () => {
  const { correctPct, answeredCount, totalPlayers, questionResult, playerAwards, result } =
    useResultModal()
  const { t } = useTranslation()
  const flowerBattleStandings = result.recap?.flowerBattleStandings
  const isUnscored = isUnscoredQuestionType(questionResult.type)

  const timeSummary = useMemo(
    () => summarizeResponseTimes(questionResult ? [questionResult] : []),
    [questionResult],
  )

  const formatMs = (ms: number | null) =>
    ms == null ? "—" : `${(ms / 1000).toFixed(1)} s`

  return <>
    {!!flowerBattleStandings?.length && (
      <section className="border-b border-line bg-surface px-5 py-3 text-sm text-ink">
        <h3 className="font-semibold">{t("game:teams.teamLeaderboard")}</h3>
        <ol className="mt-2 space-y-1">
          {flowerBattleStandings.map(({ teamId, rank, growthStage, points }) => (
            <li key={teamId} className="flex flex-wrap justify-between gap-x-3">
              <span>{rank}. {t(`game:flowerBattle.teams.${teamId}`, { defaultValue: teamId })}</span>
              <span>{t("game:flowerBattlePlayerStatus.growthLabel")} {growthStage} · {t("game:finalResults.points", { count: points })}</span>
            </li>
          ))}
        </ol>
      </section>
    )}
    <div className="flex shrink-0 divide-x divide-line border-b border-line bg-surface-2">
      {!isUnscored && (
        <div className={statCell}>
          <p className="text-xs text-ink-subtle">
            {t("manager:result.stats.correctAnswers")}
          </p>
          <div className="flex items-center gap-2">
            <div className="relative size-6">
              <svg className="size-6 -rotate-90" viewBox="0 0 36 36">
                <circle
                  cx="18"
                  cy="18"
                  r="15"
                  fill="none"
                  stroke="var(--line)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={`${94 - correctPct * 0.94 - 2} 94`}
                  strokeDashoffset={`${-(correctPct * 0.94 + 1)}`}
                />
                <circle
                  cx="18"
                  cy="18"
                  r="15"
                  fill="none"
                  stroke="var(--status-online-text)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={`${correctPct * 0.94} 94`}
                />
              </svg>
            </div>
            <span className="text-sm font-semibold tabular-nums">
              {correctPct}%
            </span>
          </div>
        </div>
      )}

      <div className={statCell}>
        <p className="text-xs text-ink-subtle">
          {t("manager:result.stats.playersAnswered")}
        </p>
        <div className="flex items-center gap-2">
          <Users className="size-4 text-ink-medium" />
          <span className="text-sm font-semibold tabular-nums">
            {answeredCount}/{totalPlayers}
          </span>
        </div>
      </div>

      <div
        className={statCell}
        data-testid="result-response-time-stats"
        title={
          timeSummary.count
            ? `min ${formatMs(timeSummary.minMs)} · max ${formatMs(timeSummary.maxMs)} · n=${timeSummary.count}`
            : undefined
        }
      >
        <p className="text-xs text-ink-subtle">
          {t("manager:result.stats.avgResponseTime", {
            defaultValue: "Avg. response",
          })}
        </p>
        <div className="flex items-center gap-2">
          <Timer className="size-4 shrink-0 text-ink-medium" />
          <span className="text-sm font-semibold tabular-nums">
            {formatMs(timeSummary.avgMs)}
            {timeSummary.medianMs != null && (
              <span className="block text-xs font-normal text-ink-subtle">
                {t("manager:result.stats.median", { value: formatMs(timeSummary.medianMs) })}
              </span>
            )}
          </span>
        </div>
      </div>
    </div>
    {playerAwards.length > 0 && (
      <details className="border-b border-line bg-surface px-5 text-sm text-ink">
        <summary className="min-h-11 cursor-pointer py-3">
          {t("game:recap.awardsTitle")}
        </summary>
        <dl className="space-y-2 pb-3">
          {playerAwards.map(({ key, label, winner }) => (
            <div key={key} className="flex flex-wrap justify-between gap-x-3">
              <dt>{label}</dt>
              <dd>{winner}</dd>
            </div>
          ))}
        </dl>
      </details>
    )}
  </>
}

export default ResultModalStats
