import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useRowsThatFit } from "@razzoozle/web/features/game/components/display/FinalStandings"
import { useStageBoard } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import { useMedia } from "@razzoozle/web/features/game/hooks/useMedia"
import { gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import { teamColor, TeamHead } from "@razzoozle/web/features/game/utils/teams"
import clsx from "clsx"
import { type ReactNode, useId } from "react"
import { useTranslation } from "react-i18next"

interface WorldStandingsProps {
  title: ReactNode
  subtitle?: string
  className?: string
  rows: {
    name: string
    teamId?: string
    rank: number
    points: number
    level?: string
  }[]
  steps?: readonly string[]
}

/**
 * WorldStandings — Kiosk Beamer/TV Display component (fullscreen 16:9 stage).
 * Scaffolded via `pnpm g:display WorldStandings`.
 */
export function WorldStandings({ title, subtitle, className, rows, steps }: WorldStandingsProps) {
  const headingId = useId()
  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  const pictures = useCharactersOn("moment", "stage") !== "off"
  const display = useGameAudience() === "display"
  // The same width from which «Alle Plätze» stands in columns.
  const wide = useStageBoard()
  const short = useMedia("(max-height: 36rem)")
  const teams = rows[0]?.teamId != null
  // As on FinalStandings, a wrapped toolbar leaves room for ten lines.
  const compact = short && !display && rows.length > 30 && rows.length <= 40
  const columns = !wide || teams ? 1 : compact ? 4 : rows.length > 24 ? 3 : rows.length > 10 ? 2 : 1
  // Up to eight places take the type and row height of the ranking between the questions.
  // A short window of the host has room for five such rows below its wrapped toolbar.
  const few = !teams && columns === 1 && rows.length <= (short && !display ? 5 : 8)
  const { list, hint, hintHeight, count } = useRowsThatFit(display && !teams, rows.length, rows[0] && `${rows[0].name}:${rows[0].points}`)
  const missing = rows.length - count
  const lines = Math.ceil(count / columns)

  return (
    <section
      data-testid="finale-container"
      aria-labelledby={headingId}
      className={clsx("display-stage relative flex h-full min-h-0 w-full flex-col bg-surface text-start text-field-ink", className)}
    >
      <header className="stage-ranking-head shrink-0 bg-stage-night text-surface">
        <h2 id={headingId} className={clsx("font-display text-3xl font-extrabold tracking-tight",
          teams ? "sm:text-stage-hero" : "sm:text-stage-title",
          short && columns >= 3 ? "leading-none" : "leading-tight")}>
          {title}
        </h2>
        {subtitle && <p className="font-medium leading-tight sm:text-stage-ranking">{subtitle}</p>}
      </header>
      <ol
        ref={list}
        aria-live="polite"
        className={clsx("grid min-h-0 flex-1 grid-flow-col",
          display && !teams ? "overflow-hidden" : "overflow-y-auto",
          teams ? "bg-stage-night text-lg sm:text-stage-row" : "text-xl font-semibold",
          !teams && columns < 3 && (few ? "sm:text-stage-row" : "sm:text-stage-standings"),
          columns === 1 && "grid-cols-1",
          columns === 2 && "grid-cols-2",
          columns === 3 && "grid-cols-3 sm:text-stage-ranking",
          columns === 4 && "grid-cols-4 sm:text-stage-ranking",
        )}
        // Few rows are at most as high as between the questions; the board below stays calm.
        style={{
          gridTemplateRows: lines ? `repeat(${lines}, minmax(auto, ${few ? "3em" : "1fr"}))` : undefined,
          paddingBottom: missing > 0 ? hintHeight : undefined,
        }}
      >
        {rows.slice(0, count).map(({ teamId, name, rank, points, level }, index) => {
          const colors = teamId && teamColor(teamId)
          return (
            <li
              key={teamId ?? `${rank}:${name}:${points}`}
              className={clsx("mx-auto flex min-w-0 items-center gap-2 px-3 leading-none", steps?.[index] ?? "w-full",
                colors ? clsx(
                  "stage-ranking-band font-bold sm:gap-4 sm:px-(--stage-pad)",
                  colors.bar, colors.badgeText,
                ) : clsx(
                  "border-b-hairline", short && columns >= 3 ? "border-b" : "border-b-2",
                  index >= lines && "stage-ranking-divider",
                  columns >= 3 ? "gap-1 px-1 xl:gap-2 xl:px-3" : "sm:gap-4 sm:px-6",
                  rank <= 3 && "bg-brand-accent text-accent-contrast-text",
                ),
              )}
            >
              <span className="min-w-7 shrink-0 font-extrabold tabular-nums">
                <span className="sr-only">{t("game:leaderboard.place", { rank })}</span>
                <span aria-hidden="true">{rank}</span>
              </span>
              {teamId && pictures && <TeamHead team={teamId} className="hidden size-12 shrink-0 sm:block lg:size-16 xl:size-20 2xl:size-24" />}
              <span title={name} className="min-w-0 flex-1 truncate leading-tight">{name}</span>
              {level && <span className="shrink-0 text-sm font-semibold tabular-nums sm:text-stage-rank-value">{level}</span>}
              <span className="shrink-0 font-extrabold tabular-nums">
                <span className="sr-only">{t("game:podium.points")}: {format(points)}</span>
                <span aria-hidden="true">{format(points)}</span>
              </span>
            </li>
          )
        })}
      </ol>
      {display && !teams && (
        <p ref={hint} className={clsx(
          "absolute inset-x-0 bottom-0 bg-surface px-3 pt-2 leading-none font-medium whitespace-nowrap text-field-ink sm:text-stage-ranking",
          missing === 0 && "invisible",
        )}>
          {missing > 0 ? t("game:leaderboard.andMore", { count: missing }) : "\u00a0"}
        </p>
      )}
    </section>
  )
}

export default WorldStandings
