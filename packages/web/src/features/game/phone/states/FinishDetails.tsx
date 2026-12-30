import { useTranslation } from "react-i18next"

interface FinishDetailsProps {
  correct?: string
  points: string
  place?: string
  trophies: string
}

export function FinishDetails({ correct, points, place, trophies }: FinishDetailsProps) {
  const { t } = useTranslation()
  const rows = [
    [t("game:phone.finish.correct"), correct],
    [t("game:phone.finish.points"), points],
    [t("game:phone.finish.rank"), place],
    [t("game:phone.finish.trophies"), trophies],
  ]
  return (
    <dl className="phone-bleed flex flex-col divide-y-2 divide-ink border-t-2 border-ink">
      {rows.map(([label, value]) => value && (
        <div key={label} className="phone-row flex flex-auto flex-wrap items-center justify-between gap-x-3 px-5 py-3 phone-sideways:py-1">
          <dt className="font-medium">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
