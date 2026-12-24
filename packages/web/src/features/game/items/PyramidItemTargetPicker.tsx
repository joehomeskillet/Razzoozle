/**
 * Pyramid item target picker — modal for selecting a target team for PushDown items.
 * Reuses TargetTeamChips from TargetTeamVote but without countdown (instant-apply).
 *
 * WP pyr-b-items-1 (B3): Slim component that shows a dialog with team options.
 * Candidates = all teams except the player's own team. No complex state or timing logic.
 * B4 (minimax) handles wiring: opens when requiresTarget is set, calls onSelect with
 * chosen team, then emits player:item:apply with targetTeamId.
 */

import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import Button from "@razzoozle/web/components/Button"
import { TargetTeamChips } from "@razzoozle/web/features/game/components/player/TargetTeamVote"
import { useTranslation } from "react-i18next"
import { useState } from "react"
import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"

const TITLE_ID = "pyramid-item-target-title"
const DESCRIPTION_ID = "pyramid-item-target-description"

export interface PyramidItemTargetPickerProps {
  /** Whether the picker modal is open. */
  isOpen: boolean
  /** Team options (all teams except player's own). */
  candidates: FlowerTeamView[]
  /** Player's own team name (used to filter candidates if needed). */
  ownTeamName?: string
  /** Callback when a team is selected (instant-apply, no submit). */
  onSelect: (_teamName: string) => void
  /** Callback to close the picker (e.g., on escape or outside click). */
  onClose: () => void
}

/**
 * PyramidItemTargetPicker — modal dialog for selecting a target team.
 *
 * Reuses TargetTeamChips presentational component but with simplified state:
 * - No countdown timer (instant-apply mode)
 * - No submit button; selection triggers onSelect immediately
 * - Locked state not used (no async submission)
 * - Anti-repeat and shield logic can be extended per B4 requirements
 *
 * Contract: B4 (minimax worker) will handle mounting logic and wire onSelect
 * to consume inventory + emit player:item:apply.
 */
export function PyramidItemTargetPicker({
  isOpen,
  candidates,
  ownTeamName = "",
  onSelect,
  onClose,
}: PyramidItemTargetPickerProps) {
  const { t } = useTranslation()
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null)

  const handleSelect = (teamName: string) => {
    setSelectedTeam(teamName)
    // Instant-apply: call onSelect immediately without submit button
    onSelect(teamName)
    onClose()
  }

  const handleSubmit = () => {
    if (selectedTeam) {
      onSelect(selectedTeam)
      onClose()
    }
  }

  if (!isOpen) {
    return null
  }

  return (
    <RadixAlertDialog.Root open={isOpen} onOpenChange={onClose}>
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-fade-in fixed inset-0 z-50 bg-black/40" />

        <RadixAlertDialog.Content
          data-testid="pyramid-item-target-picker"
          aria-labelledby={TITLE_ID}
          aria-describedby={DESCRIPTION_ID}
          className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-[var(--shadow-flat)]"
        >
          <TargetTeamChips
            candidates={candidates}
            selectedTeam={selectedTeam}
            locked={false}
            description={t("game:pyramid.targetPicker.description")}
            statusMessage={t("game:pyramid.targetPicker.selectingTarget")}
            cooldownSec={0}
            totalSec={0}
            isTeamShielded={() => false}
            isTeamAntiRepeat={() => false}
            isTeamDisabled={(team) => team.name === ownTeamName}
            onSelect={handleSelect}
            onSubmit={handleSubmit}
          />
          {/* A phone has no Escape key: without this the picker would cover the
              answers until an item is spent. */}
          <RadixAlertDialog.Cancel asChild>
            <Button variant="secondary" className="mt-2 w-full">
              {t("common:cancel")}
            </Button>
          </RadixAlertDialog.Cancel>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

export default PyramidItemTargetPicker
