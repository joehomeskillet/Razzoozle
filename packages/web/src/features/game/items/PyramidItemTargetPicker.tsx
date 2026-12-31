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
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { TeamHead } from "@razzoozle/web/features/game/utils/teams"
import { VoteBoard } from "@razzoozle/web/features/game/phone/states/VoteBoard"
import { useRef, type RefObject } from "react"
import {
  TARGET_TEAM_DESCRIPTION_ID,
  TARGET_TEAM_TITLE_ID,
  TargetTeamChips,
} from "@razzoozle/web/features/game/components/player/TargetTeamVote"
import { useTranslation } from "react-i18next"
import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"

export interface PyramidItemTargetPickerProps {
  board?: boolean
  /** Whether the picker modal is open. */
  isOpen: boolean
  /** Team options (all teams except player's own). */
  candidates: FlowerTeamView[]
  /** Player's own team name (used to filter candidates if needed). */
  ownTeamName?: string
  /** Optional trigger element to restore focus to when closed. */
  returnFocusTo?: RefObject<HTMLElement | null>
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
  board = false,
  isOpen,
  candidates,
  ownTeamName = "",
  returnFocusTo,
  onSelect,
  onClose,
}: PyramidItemTargetPickerProps) {
  const { t } = useTranslation()
  const openerRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const pictures = useCharactersOn("moment") !== "off"

  if (!board && isOpen && !wasOpenRef.current && typeof document !== "undefined") {
    openerRef.current =
      document.activeElement &&
      typeof (document.activeElement as HTMLElement).focus === "function"
        ? (document.activeElement as HTMLElement)
        : null
  }
  wasOpenRef.current = isOpen

  const handleSelect = (teamName: string) => {
    // A closed picker keeps the focus while it fades out: Enter must not spend an item.
    if (!isOpen) return
    onSelect(teamName)
    onClose()
  }

  if (board) {
    if (!isOpen) return null
    return (
      <VoteBoard
        title={t("game:phone.worlds.target.title")}
        note={t("game:pyramid.targetPicker.description")}
        options={candidates.filter(team => team.name !== ownTeamName).map(({ name: id }) => ({
          id,
          team: id,
          name: t(`game:teams.${id}`, { defaultValue: id }),
          testId: `flb-target-option-${id}`,
          art: pictures ? <TeamHead team={id} className="size-full" /> : undefined,
        }))}
        onPick={handleSelect}
        onDismiss={onClose}
        returnFocusTo={returnFocusTo}
        testId="pyramid-item-target-picker"
        bar={
          <Button type="button" variant="stage" className="min-h-11 text-base" onClick={onClose}>
            {t("common:cancel")}
          </Button>
        }
      />
    )
  }

  return (
    <RadixAlertDialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />

        <RadixAlertDialog.Content
          data-testid="pyramid-item-target-picker"
          aria-labelledby={TARGET_TEAM_TITLE_ID}
          aria-describedby={TARGET_TEAM_DESCRIPTION_ID}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const target = returnFocusTo?.current ?? openerRef.current
            openerRef.current = null
            if (
              target &&
              target.isConnected &&
              !(target as HTMLButtonElement).disabled
            ) {
              target.focus({ preventScroll: true })
            } else if (typeof document !== "undefined") {
              document
                .querySelector?.<HTMLElement>('[data-audience="player"]')
                ?.focus({ preventScroll: true })
            }
          }}
          className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 w-[min(92vw,26rem)] rounded-theme border-2 border-hairline bg-surface p-4.75"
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
              answers until an item is spent. */}
          <RadixAlertDialog.Cancel asChild>
            <Button type="button" variant="stage" className="mt-4 w-full">
              {t("common:cancel")}
            </Button>
          </RadixAlertDialog.Cancel>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

export default PyramidItemTargetPicker
