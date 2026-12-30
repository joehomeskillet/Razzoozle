import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import clsx from "clsx"

type Row = NonNullable<ExperienceTransition["resultsProjection"]>["displayResults"][number]

interface FinishRankingProps {
  rows: Row[]
  own?: Row
  format: (value: number) => string
}

export function FinishRanking({ rows, own, format }: FinishRankingProps) {
  const standings = own && !rows.includes(own) ? [...rows, own] : rows
  return (
    <ol className="phone-bleed flex flex-col divide-y-2 divide-ink border-t-2 border-ink">
      {standings.map((row, index) => (
        <li
          key={index}
          aria-current={row === own || undefined}
          className={clsx("phone-row flex flex-auto flex-wrap items-center gap-x-3 px-5 py-3 tabular-nums phone-sideways:py-1",
            row === own && "bg-brand-primary text-primary-contrast-text")}
        >
          <span>{format(row.rank)}</span>
          <span className="min-w-0 grow basis-16 wrap-anywhere font-medium">{row.username}</span>
          <span className="wrap-anywhere">{format(row.points)}</span>
        </li>
      ))}
    </ol>
  )
}
