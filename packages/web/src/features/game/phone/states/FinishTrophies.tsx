import type { MergedAchievement } from "@razzoozle/common/achievements"
import { RichText } from "@razzoozle/web/components/RichText"
import AchievementBadge from "../../achievements/AchievementBadge"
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
      {ids.map(id => {
        const merged = meta.find(item => item.id === id)
        return (
          <li className="phone-row flex flex-auto flex-wrap content-center items-center gap-x-3 px-5 py-3 phone-sideways:py-1" key={id}>
            <span className="max-w-full flex-none wrap-anywhere">
              <RichText text={trophyName(id, merged, t, i18n.language)} />
            </span>
            {/* Where the tile does not fit beside the name it wraps into a line without height: there it
                is gone, and the row stays as high as its name. Held sideways the rows are too low. */}
            <span aria-hidden data-testid="row-tile" className="relative ml-auto w-11 self-stretch phone-sideways:hidden">
              <span className="absolute inset-y-0 my-auto flex h-11 max-h-[10000%] overflow-hidden">
                <AchievementBadge id={id} size="md" threshold={merged?.threshold} />
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
