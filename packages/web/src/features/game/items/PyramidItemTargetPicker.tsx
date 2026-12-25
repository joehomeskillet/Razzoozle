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
import {
  TARGET_TEAM_DESCRIPTION_ID,
  TARGET_TEAM_TITLE_ID,
  TargetTeamChips,
} from "@razzoozle/web/features/game/components/player/TargetTeamVote"
import { useTranslation } from "react-i18next"
import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"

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
 * Reuses TargetTeamChips in its instant mode (no onSubmit):
 * - No countdown timer and no confirm button
 * - Each team is an action button; a tap triggers onSelect immediately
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

  const handleSelect = (teamName: string) => {
    // A closed picker keeps the focus while it fades out: Enter must not spend an item.
    if (!isOpen) return
    onSelect(teamName)
    onClose()
  }

  return (
    <RadixAlertDialog.Root open={isOpen} onOpenChange={onClose}>
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-black/40" />

        <RadixAlertDialog.Content
          data-testid="pyramid-item-target-picker"
          aria-labelledby={TARGET_TEAM_TITLE_ID}
          aria-describedby={TARGET_TEAM_DESCRIPTION_ID}
          className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! fixed top-1/2 left-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-[var(--shadow-flat)]"
        >
          <TargetTeamChips
            candidates={candidates
              .filter((team) => team.name !== ownTeamName)
              .map((team) => ({
                teamId: team.name,
                shielded: false,
                selectable: true,
              }))}
            description={t("game:pyramid.targetPicker.description")}
            statusMessage={t("game:pyramid.targetPicker.selectingTarget")}
            onSelect={handleSelect}
          />
          {/* A phone has no Escape key: without this the picker would cover the
              answers until an item is spent. Stage ghost recipe (design.md 3·B);
              outside the game shell --game-fg is white, so name the ink. */}
          <RadixAlertDialog.Cancel asChild>
            <button
              type="button"
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] px-5 py-3 font-semibold text-[color:var(--color-field-ink)] shadow-[var(--shadow-flat)] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              {t("common:cancel")}
            </button>
          </RadixAlertDialog.Cancel>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

export default PyramidItemTargetPicker
