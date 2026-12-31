import clsx from "clsx"
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"

import type { LandscapeFit } from "@razzoozle/web/components/landscapeFit"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useStageBoard } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import { useMedia } from "@razzoozle/web/features/game/hooks/useMedia"
import { STAGE_TITLE } from "@razzoozle/web/features/game/utils/answers"

export interface FinalStandingsRow {
  username: string
  points: number
  rank: number
}

export interface FinalStandingsProps {
  rows: FinalStandingsRow[]
}

const rowKey = ({ rank, username }: FinalStandingsRow) => `${rank}-${username}`

// Above so many rows one column, then two, no longer fit a 768px-high beamer.
const SINGLE_COLUMN_MAX_ROWS = 10
const TWO_COLUMNS_MAX_ROWS = 24

/** Three columns take the room of the landscape as well. */
export const standingsLandscape = (rows: number): LandscapeFit => rows > TWO_COLUMNS_MAX_ROWS ? "none" : "full"

/**
 * How many rows the projector shows whole: nobody scrolls it. The hint lies over the
 * end of the list and takes its room as padding, only when names are missing. The box
 * of the list stays the same, so the count cannot change the space it comes from.
 */
export const useRowsThatFit = (enabled: boolean, total: number, firstRow?: string) => {
  const list = useRef<HTMLOListElement>(null)
  const hint = useRef<HTMLParagraphElement>(null)
  const [{ fit, hintHeight }, setLayout] = useState({ fit: total, hintHeight: 0 })

  useLayoutEffect(() => {
    const el = list.current
    const row = el?.firstElementChild as HTMLElement | null | undefined
    if (!enabled || !el || !row || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const { rowGap, gridTemplateColumns } = getComputedStyle(el)
      const gap = parseFloat(rowGap) || 0
      // The tallest line of text and the border. The row itself may be stretched.
      const line = Math.max(...Array.from(row.children, (part) => part.getBoundingClientRect().height))
      const height = line + row.offsetHeight - row.clientHeight
      const fitInto = (available: number) =>
        Math.max(1, Math.floor((available + gap) / (height + gap))) * gridTemplateColumns.split(" ").length
      // Rounded up: a hint in the middle would touch the last row of the middle column.
      const hintHeight = Math.ceil(hint.current?.getBoundingClientRect().height ?? 0)
      const whole = fitInto(el.clientHeight)
      const fit = whole < total ? fitInto(el.clientHeight - hintHeight) : whole
      setLayout(previous => previous.fit === fit && previous.hintHeight === hintHeight ? previous : { fit, hintHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    observer.observe(row)
    return () => observer.disconnect()
    // A new leader brings a new first row. The old one is gone and measures nothing.
  }, [enabled, total, firstRow])

  return { list, hint, hintHeight, count: enabled ? Math.min(fit, total) : total }
}

/**
 * FinalStandings — the "Gesamtrangliste" on the presenter, shared by the classic
 * podium and the experience finales. Rows follow design.md §3·B (LeaderboardRow).
 * Scaffolded via `pnpm g:display FinalStandings`.
 */
export function FinalStandings({ rows }: FinalStandingsProps) {
  const headingId = useId()
  const { t } = useTranslation()
  // The rows of the projector give up height until the class fits.
  const audience = useGameAudience()
  const isDisplay = audience === "display"
  const stage = useStageBoard()
  const short = useMedia("(max-height: 36rem)")
  // The presenter's toolbar wraps here and leaves less height for rows.
  const compact = stage && short && !isDisplay && rows.length > 30 && rows.length <= 40
  const columns = compact ? 4 : rows.length > TWO_COLUMNS_MAX_ROWS ? 3 : rows.length > SINGLE_COLUMN_MAX_ROWS ? 2 : 1
  const { list, hint, hintHeight, count } = useRowsThatFit(isDisplay, rows.length, rows[0] && rowKey(rows[0]))
  const missing = rows.length - count

  return (
    <section
      data-testid="final-standings"
      aria-labelledby={headingId}
      className={clsx(
        "flex h-full min-h-0 flex-1 flex-col",
        stage ? "relative -mx-4 -mt-2 -mb-4 bg-surface" : clsx(
          "mx-auto w-full max-w-7xl items-center",
          isDisplay ? "relative gap-2" : "gap-6",
          columns === 1 ? "lg:gap-4" : "lg:gap-2",
          columns === 3 ? "lg:max-w-[97vw]" : "lg:max-w-[88vw]",
        ),
      )}
    >
      <h2
        id={headingId}
        className={clsx("shrink-0", stage ? "stage-ranking-head bg-stage-night text-stage-title leading-tight font-bold text-surface" : STAGE_TITLE)}
      >
        {t("game:finalResults.overall")}
      </h2>

      {/* Ranks run down the left column first. On the big screen the rows share the free
          height. A class that needs more scrolls down instead of spilling into columns
          off-screen. */}
      <ol
        ref={list}
        style={{
          "--two": Math.ceil(count / 2),
          "--three": Math.ceil(count / 3),
          "--four": compact ? Math.ceil(count / 4) : undefined,
          paddingBottom: missing > 0 ? hintHeight : undefined,
        } as CSSProperties}
        className={clsx(
          "grid min-h-0 w-full flex-1 auto-rows-(--row) grid-cols-1 content-start",
          stage ? clsx(
            "bg-surface leading-[1.2] [--row:minmax(auto,2em)]",
            isDisplay ? "overflow-hidden" : "nav-scroll overflow-y-auto pb-0.5 pe-0.5",
            columns >= 3 ? "grid-flow-col text-stage-ranking" : "text-stage-standings",
            columns === 4 && "grid-cols-4 grid-rows-[repeat(var(--four),var(--row))]",
            columns === 3 && "grid-cols-3 grid-rows-[repeat(var(--three),var(--row))]",
            columns === 2 && "grid-flow-col grid-cols-2 grid-rows-[repeat(var(--two),var(--row))]",
          ) : clsx(isDisplay
            ? "gap-1 overflow-hidden text-stage-label [--row:minmax(auto,2em)]"
            : "gap-2 overflow-y-auto text-base [--row:auto] sm:text-xl lg:gap-y-1 lg:[--row:minmax(auto,2em)]",
            columns === 1 ? "max-w-3xl lg:max-w-[56vw] lg:text-stage-value" : "md:grid-flow-col md:gap-x-6 lg:text-stage-label",
            (columns === 2 || (columns === 3 && !isDisplay)) && "md:grid-cols-2 md:grid-rows-[repeat(var(--two),var(--row))]",
            columns === 3 && (isDisplay
              ? "md:grid-cols-3 md:gap-x-4 md:grid-rows-[repeat(var(--three),var(--row))]"
              : "lg:grid-cols-3 lg:gap-x-4 lg:grid-rows-[repeat(var(--three),var(--row))]"),
          ),
        )}
      >
        {rows.slice(0, count).map((row, index) => (
          <li
            key={rowKey(row)}
            data-testid={`final-standings-row-${row.rank}`}
            className={clsx(
              "flex min-w-0 items-center font-semibold",
              stage && columns >= 3 ? "gap-stage-standing-gap px-1 xl:px-3" : "gap-2 px-2.75",
              stage ? clsx(
                "border-b-2 border-b-hairline",
                index >= Math.ceil(count / columns) && "stage-ranking-divider",
                row.rank <= 3 ? "bg-brand-accent text-accent-contrast-text" : "text-field-ink",
                columns < 3 && "gap-4 px-6",
              ) : clsx(
                "rounded-theme border-2 border-hairline bg-surface text-field-ink",
                isDisplay ? "leading-tight" : "min-h-11 py-1.75 lg:min-h-0 lg:py-0 lg:leading-tight",
                columns < 3 && "sm:gap-4 sm:px-3.75",
              ),
            )}
          >
            <span className={clsx("shrink-0 font-bold tabular-nums",
              stage && columns >= 3 ? "min-w-7 xl:min-w-[1.6em]" : "min-w-7 sm:min-w-10 lg:min-w-[1.6em]")}>
              <span className="sr-only">
                {t("game:leaderboard.place", { rank: row.rank })}
              </span>
              <span aria-hidden="true">{row.rank}{compact ? "" : "."}</span>
            </span>
            <span
              title={row.username}
              className={clsx("min-w-0 flex-1", compact && "tracking-tight",
                isDisplay ? "truncate" : "max-sm:line-clamp-2 max-sm:wrap-anywhere sm:truncate")}
            >
              {row.username}
            </span>
            <span className="shrink-0 font-bold tabular-nums">
              {/* Three columns only have room for the number. */}
              {columns >= 3 ? row.points : t("game:finalResults.points", { count: row.points })}
            </span>
          </li>
        ))}
      </ol>
      {isDisplay && (
        <p ref={hint} className={clsx(
          "absolute bottom-0 pt-2 leading-none font-medium whitespace-nowrap",
          stage ? "inset-x-0 bg-surface px-3 text-stage-ranking text-field-ink" : "text-stage-label text-game-fg",
          missing === 0 && "invisible",
        )}>
          {missing > 0 ? t("game:leaderboard.andMore", { count: missing }) : "\u00a0"}
        </p>
      )}
    </section>
  )
}

export default FinalStandings
