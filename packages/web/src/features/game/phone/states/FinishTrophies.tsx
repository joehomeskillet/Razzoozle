import type { MergedAchievement } from "@razzoozle/common/achievements"
import { RichText } from "@razzoozle/web/components/RichText"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { loadAchievementMeta } from "../../utils/achievements"
import { trophyName } from "../../utils/trophyName"

export function FinishTrophies({ ids }: { ids: string[] }) {
  const { t, i18n } = useTranslation()
  const [meta, setMeta] = useState<MergedAchievement[]>([])
  useEffect(() => { void loadAchievementMeta().then(setMeta) }, [])
  return (
    <ul className="phone-bleed flex flex-col divide-y-2 divide-ink border-t-2 border-ink">
      {ids.map(id => (
        <li className="phone-row flex flex-auto items-center px-5 py-3 phone-sideways:py-1" key={id}>
          <span className="min-w-0 wrap-anywhere">
            <RichText text={trophyName(id, meta.find(item => item.id === id), t, i18n.language)} />
          </span>
        </li>
      ))}
    </ul>
  )
}
