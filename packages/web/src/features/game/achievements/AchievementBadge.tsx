import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { trophyAssets } from "@razzoozle/web/features/characters/art/trophy"
import { resolveCharacterMode } from "@razzoozle/web/features/characters/useCharacters"
import { TIER_GRADIENT, type AchievementTier } from "@razzoozle/web/features/game/utils/achievements"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import clsx from "clsx"
import { getAchievementVisual } from "./achievementVisuals"

const SIZE_CLASS = {
  sm: "size-7",
  md: "size-11",
  row: "min-h-20 w-20 self-stretch",
  lg: "size-16",
  xl: "size-20",
}

export interface AchievementBadgeProps {
  id: string
  tier?: AchievementTier
  threshold?: number | null
  size?: keyof typeof SIZE_CLASS
  locked?: boolean
  label?: string
  accessibleName?: string
  className?: string
}

const AchievementBadge = ({
  id,
  tier: tierProp,
  threshold,
  size = "md",
  locked = false,
  label,
  accessibleName,
  className,
}: AchievementBadgeProps) => {
  const theme = useThemeStore(({ theme }) => theme)
  const visual = getAchievementVisual(id, threshold, locked, resolveCharacterMode(theme) !== "off")
  if (!visual) return null

  const tier = tierProp ?? visual.tier
  const customField = !locked && theme.tierColors[tier].toLowerCase() !== DEFAULT_THEME.tierColors[tier].toLowerCase()
  const field = customField ? undefined : trophyAssets[`field-${locked ? "locked" : tier}`]

  return (
    <>
      <span
        aria-hidden={accessibleName ? undefined : true}
        role={accessibleName ? "img" : undefined}
        aria-label={accessibleName}
        data-testid="achievement-tile"
        className={clsx("relative inline-block shrink-0 bg-cover", SIZE_CLASS[size], locked ? "bg-surface-3" : TIER_GRADIENT[tier], className)}
        style={field ? { backgroundImage: `url("${field}")` } : undefined}
      >
        <CharacterArt src={visual.src} className="absolute inset-0 size-full object-contain" />
      </span>
      {label !== undefined && (
        <span className="w-full text-center font-bold leading-tight text-field-ink tabular-nums wrap-anywhere">
          {label}
        </span>
      )}
    </>
  )
}

export default AchievementBadge
