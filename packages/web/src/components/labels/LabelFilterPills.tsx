import clsx from "clsx"
import { useTranslation } from "react-i18next"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import type { Label } from "./LabelChip"
import { getLabelColor } from "./labelPalette"

interface LabelFilterPillsProps {
  labels: Label[]
  activeId: number | null
  onChange: (id: number | null) => void
}

// Farbpunkt: kräftigste Token-Variante je Label-Farbe (das `-bg`-Token der
// Palette ist ein 92%-Weiß-Tint → als Punkt kaum sichtbar). Statische
// Literale, damit Tailwind die Klassen sieht; Lookup über den von
// getLabelColor aufgelösten Slug (unbekannte Farben → gray-Fallback).
const DOT_BG: Record<string, string> = {
  red: "bg-[var(--label-red)]",
  blue: "bg-[var(--label-blue)]",
  green: "bg-[var(--label-green)]",
  yellow: "bg-[var(--label-yellow)]",
  purple: "bg-[var(--label-purple)]",
  pink: "bg-[var(--label-pink)]",
  indigo: "bg-[var(--label-indigo)]",
  gray: "bg-[var(--label-gray)]",
}

const dotBgClass = (slug: string): string =>
  DOT_BG[slug] ?? "bg-[var(--label-gray)]"

export default function LabelFilterPills({
  labels,
  activeId,
  onChange,
}: LabelFilterPillsProps) {
  const { t } = useTranslation()

  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterPill active={activeId === null} onClick={() => onChange(null)}>
        {t("manager:labels.filterAll")}
      </FilterPill>
      {labels.map((label) => (
        <FilterPill
          key={label.id}
          active={activeId === label.id}
          onClick={() => onChange(label.id)}
        >
          <span
            aria-hidden
            className={clsx(
              "size-3 shrink-0 rounded-full",
              dotBgClass(getLabelColor(label.color).slug),
            )}
          />
          {label.name}
        </FilterPill>
      ))}
    </div>
  )
}
