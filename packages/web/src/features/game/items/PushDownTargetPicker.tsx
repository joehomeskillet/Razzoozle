/**
 * PushDownTargetPicker — simplified target team selector for instant pyramid item pushdown.
 *
 * Unlike TargetTeamVote (which has a timer and submit button), this picker applies
 * the selection immediately on tap (instant-apply semantics). It reuses TargetTeamChips
 * for visual consistency but provides a minimal interface.
 *
 * Contract: Render conditionally when a pushdown item needs a target. Pass candidates
 * (teams other than the player's own) and onSelect callback. Selection auto-applies.
 */

import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"
import { TargetTeamChips } from "@razzoozle/web/features/game/components/player/TargetTeamVote"
import { useTranslation } from "react-i18next"

export interface PushDownTargetPickerProps {
  /** Team candidates (excluding player's own team). */
  candidates: FlowerTeamView[]
  /** Fires immediately on team selection (no submit button). */
  onSelect: (_teamName: string) => void
}

/**
 * Minimal pushdown target selector. Instant-apply (no countdown timer or submit button).
 * Reuses TargetTeamChips as the presentation layer, providing only the picker interface.
 */
export function PushDownTargetPicker({
  candidates,
  onSelect,
}: PushDownTargetPickerProps) {
  const { t } = useTranslation()

  // Instant-apply: selection state is managed by the parent (PyramidItemButtons).
  // We pass selectedTeam=null and let onSelect fire immediately — no callback to onSubmit.
  const handleSelect = (teamName: string) => {
    onSelect(teamName)
  }

  return (
    <TargetTeamChips
      candidates={candidates}
      selectedTeam={null}
      locked={false}
      statusMessage=""
      cooldownSec={0}
      totalSec={0}
      isTeamShielded={() => false}
      isTeamAntiRepeat={() => false}
      isTeamDisabled={() => false}
      onSelect={handleSelect}
      onSubmit={() => {}}
    />
  )
}

export default PushDownTargetPicker
