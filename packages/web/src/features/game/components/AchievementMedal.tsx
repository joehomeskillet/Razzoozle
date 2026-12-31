/**
 * AchievementMedal — thin wrapper delegating to AchievementBadge for
 * existing game views.
 */

import AchievementBadge, { type AchievementBadgeProps } from "@razzoozle/web/features/game/achievements/AchievementBadge"
import { useTranslation } from "react-i18next"

const AchievementMedal = (props: AchievementBadgeProps) => {
  const { t } = useTranslation()
  const name = props.label ?? props.id.replace(/_/g, " ")
  const accessibleName = props.tier ? `${t(`game:tier.${props.tier}`)} — ${name}` : name
  return <AchievementBadge {...props} accessibleName={accessibleName} />
}

export default AchievementMedal
