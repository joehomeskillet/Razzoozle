import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import Button from "@razzoozle/web/components/Button"
import { TimeBar } from "../display/TimeBar"
import { VoteBoard } from "@razzoozle/web/features/game/phone/states/VoteBoard"
import { teamDot, TeamHead } from "@razzoozle/web/features/game/utils/teams"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import clsx from "clsx"
import { Check, CircleAlert, LoaderCircle, Umbrella } from "lucide-react"
import type { CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import type { PowerupTargetCandidate } from "@razzoozle/common/types/game/socket"
import type { TargetTeamVoteProps } from "./flower-battle.types"
import { useTargetTeamVote } from "./hooks/useTargetTeamVote"
import { focusVoteDialog, returnFocusToGame } from "./voteDialog"

// Rendered by TargetTeamChips, referenced by the dialog around it.
export const TARGET_TEAM_TITLE_ID = "target-team-vote-title"
export const TARGET_TEAM_DESCRIPTION_ID = "target-team-vote-description"

export interface TargetTeamChipsProps {
  candidates: PowerupTargetCandidate[]
  selectedTeam?: string | null
  /** Vote sent, not answered yet — drives the submit button's spinner (matches FlowerPowerupVoteCards). */
  pending?: boolean
  /** Vote accepted by the server. */
  locked?: boolean
  /** Time ran out without a submitted vote. */
  expired?: boolean
  /** Time ran out while the server's answer to the vote is still missing. */
  awaiting?: boolean
  /** The server never answered the vote — it may or may not count. */
  unconfirmed?: boolean
  statusMessage: string
  /** Replaces the Flower Battle text below the title. */
  description?: string
  /** Visible error next to the submit button. */
  errorMessage?: string
  cooldownSec?: number
  totalSec?: number
  onSelect: (_teamId: string) => void
  /** Confirms the vote. Omit it if a tap already acts: no timer, no confirm button. */
  onSubmit?: () => void
}

/**
 * TargetTeamChips — the actual vote UI (title, countdown, aria-live status
 * region, the team-chip radiogroup, submit button).
 *
 * Split out from {@link TargetTeamVote} as a plain, Portal-free presentational
 * component so it can be exercised directly with `renderToStaticMarkup` — see
 * FlowerPowerupVoteCards (WP-941, FlowerPowerupVote.tsx) for the full
 * rationale: Radix's `Portal` only materialises its children once mounted
 * (`useLayoutEffect`, which never runs during a static server render), so
 * content living inside `RadixAlertDialog.Portal` is structurally
 * unreachable from a static-markup test regardless of vitest environment.
 *
 * Title/description are plain `<h2>`/`<p>` (not `RadixAlertDialog.Title` /
 * `.Description`) for the same reason as WP-941: those throw ("must be used
 * within Dialog") outside a mounted Root/Content tree. Wired to
 * `RadixAlertDialog.Content`'s `aria-labelledby`/`aria-describedby` in
 * {@link TargetTeamVote} — standard, valid ARIA labelling either way.
 *
 * The team is a small round colour chip next to
 * an ink label, never a full-colour card fill (design.md §2 guardrail #6 /
 * #5 — a team's raw base colour fails contrast for a label and must never be
 * the surface itself). Selection is a non-colour signal (amber ring + check
 * badge), not a colour swap.
 */
export function TargetTeamChips({
  candidates,
  selectedTeam = null,
  pending = false,
  locked = false,
  expired = false,
  awaiting = false,
  unconfirmed = false,
  statusMessage,
  description,
  errorMessage = "",
  cooldownSec = 0,
  totalSec = 0,
  onSelect,
  onSubmit,
}: TargetTeamChipsProps) {
  const { t } = useTranslation()
  const chipsDisabled = pending || locked || expired || unconfirmed
  const outcome = locked
    ? t("game:flowerBattle.targetVote.status.submitted")
    : unconfirmed
      ? t("game:flowerBattle.targetVote.status.unconfirmed")
      : expired
        ? t("game:flowerBattle.targetVote.status.expired")
        : awaiting
          ? t("game:flowerBattle.targetVote.status.awaiting")
          : pending
            ? t("game:flowerBattle.targetVote.status.sending")
            : null

  return (
    <>
      <TimeBar seconds={cooldownSec} total={onSubmit ? totalSec || 1 : 0} label={
        <h2 id={TARGET_TEAM_TITLE_ID} className="text-lg font-bold text-ink">
          {t("game:flowerBattle.targetVote.title")}
        </h2>
      } />

      <p id={TARGET_TEAM_DESCRIPTION_ID} className="mt-1 text-sm text-ink-subtle">
        {description ?? t("game:flowerBattle.targetVote.description")}
      </p>

      {/* A11y: announces selection/submit/lock transitions for screen readers. */}
      <div role="status" aria-live="polite" className="sr-only">
        {outcome ?? statusMessage}
      </div>

      <div
        role={onSubmit ? "radiogroup" : "group"}
        aria-label={t("game:flowerBattle.targetVote.title")}
        className="mt-4 grid grid-cols-1 gap-3"
      >
        {candidates.map((team) => {
          const isSelected = selectedTeam === team.teamId

          return (
            <div key={team.teamId} className="flex flex-col gap-1">
              <button
                type="button"
                role={onSubmit && "radio"}
                aria-checked={onSubmit && isSelected}
                disabled={chipsDisabled || !team.selectable}
                data-testid={`flb-target-option-${team.teamId}`}
                onClick={() => onSelect(team.teamId)}
                className={clsx(
                  "flex min-h-16 w-full items-center gap-3 rounded-theme border-2 border-hairline bg-surface p-2.75 text-left transition-colors",
                  "disabled:cursor-not-allowed disabled:opacity-60",
                  // Selection is never color-only: the accent ring plus the
                  // checkmark badge below are the non-color signals — same
                  // pattern as FlowerPowerupVoteCards.
                  isSelected ? "ring-2 ring-accent" : "hover:bg-surface-2",
                )}
              >
                <span
                  aria-hidden="true"
                  className={clsx("size-2.5 shrink-0", teamDot(team.teamId))}
                />
                <span className="min-w-0 flex-1 font-semibold text-ink">
                  {t(`game:teams.${team.teamId}`)}
                </span>
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center text-ink"
                  >
                    <Check className="size-3.5" />
                  </span>
                )}
                {team.shielded && (
                  <span
                    data-testid={`target-team-${team.teamId}-shield`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-accent-tint px-2 py-0.5 text-xs font-semibold text-accent-contrast"
                  >
                    <Umbrella aria-hidden="true" className="size-3.5" />
                    {t("game:flowerBattle.targetVote.shieldBadge")}
                  </span>
                )}
              </button>
              {!team.selectable && (
                <p
                  data-testid={`target-team-${team.teamId}-reason`}
                  className="px-1 text-xs text-ink-subtle"
                >
                  {t("game:flowerBattle.targetVote.disabledReason.recentlyAttacked")}
                </p>
              )}
            </div>
          )
        })}
      </div>

      {errorMessage && (
        <p
          role="alert"
          data-testid="flb-target-error"
          className="mt-4 flex items-center gap-2 text-sm font-semibold text-status-offline-text"
        >
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {errorMessage}
        </p>
      )}

      {onSubmit && (
        <Button
          variant="primary"
          className="mt-4 w-full"
          data-testid="flb-target-submit"
          disabled={!selectedTeam || chipsDisabled}
          onClick={onSubmit}
        >
          {pending && (
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          )}
          {outcome ?? t("game:flowerBattle.targetVote.submit")}
        </Button>
      )}
    </>
  )
}

/**
 * TargetTeamVote — player-facing target-team selection (WP-FLB-17).
 *
 * Opens only while the server holds a target vote for this selection (Props-
 * getrieben, same pattern as WP-941's FlowerPowerupVote). Shows the opposing
 * teams that vote lists; an umbrella-shielded team stays selectable (marked
 * only), while a team the anti-repeat rule or an active attack blocks is disabled
 * with a visible reason. Closes itself shortly after the server accepted the vote or the time
 * ran out, on Escape without a vote, and never opens without a selectable team.
 *
 * All state/timing/socket logic lives in {@link useTargetTeamVote} — this
 * component is purely the Radix AlertDialog shell + wiring.
 */
export function TargetTeamVote({ board = false, ...props }: TargetTeamVoteProps & { board?: boolean }) {
  const { t } = useTranslation()
  const {
    isOpen,
    candidates,
    selectedTeam,
    pending,
    locked,
    expired,
    awaiting,
    unconfirmed,
    chipsDisabled,
    statusMessage,
    errorMessage,
    cooldownSec,
    totalSec,
    endsAt,
    paused,
    selectTeam,
    submit,
    pickTeam,
    dismiss,
  } = useTargetTeamVote(props, board)
  const pictures = useCharactersOn("moment") !== "off"

  if (board) {
    if (!isOpen) return null
    const copy = "game:phone.worlds.target"
    const voteStatus = "game:flowerBattle.targetVote.status"
    const message = locked ? t(`${voteStatus}.submitted`)
      : unconfirmed ? t(`${voteStatus}.unconfirmed`)
        : expired ? t(`${voteStatus}.expired`)
          : awaiting ? t(`${voteStatus}.awaiting`) : pending ? t(`${voteStatus}.sending`) : undefined
    return (
      <VoteBoard
        title={t(`${copy}.title`)}
        note={t(`${copy}.${props.selection?.optionId === "locust_swarm" ? "locust" : "rain"}`)}
        clock={{ seconds: cooldownSec, total: totalSec, endsAt, paused }}
        testId="flb-target-vote"
        options={candidates.map(({ teamId, shielded, selectable }) => ({
          id: teamId,
          team: teamId,
          name: t(`game:teams.${teamId}`, { defaultValue: teamId }),
          note: shielded ? t(`${copy}.shielded`) : undefined,
          disabledReason: selectable ? undefined : t(`${copy}.recentlyAttacked`),
          testId: `flb-target-option-${teamId}`,
          art: pictures ? <TeamHead team={teamId} className="size-full" /> : undefined,
        }))}
        onPick={pickTeam}
        status={{ selected: selectedTeam, locked: chipsDisabled, message, error: errorMessage }}
      />
    )
  }

  // Without a vote there is nothing left to fade out.
  if (!isOpen && candidates.length === 0) {
    return null
  }

  return (
    <RadixAlertDialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) dismiss()
      }}
    >
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />

        <RadixAlertDialog.Content
          data-testid="flb-target-vote"
          aria-labelledby={TARGET_TEAM_TITLE_ID}
          aria-describedby={TARGET_TEAM_DESCRIPTION_ID}
          onOpenAutoFocus={focusVoteDialog}
          onCloseAutoFocus={returnFocusToGame}
          // The portal is outside the game shell, which sets the ink otherwise.
          style={{ "--game-fg": "var(--color-field-ink)" } as CSSProperties}
          className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 max-h-dvh w-[min(92vw,26rem)] overflow-y-auto rounded-theme border-2 border-hairline bg-surface p-4.75 outline-none"
        >
          <TargetTeamChips
            candidates={candidates}
            selectedTeam={selectedTeam}
            pending={pending}
            locked={locked}
            expired={expired}
            awaiting={awaiting}
            unconfirmed={unconfirmed}
            statusMessage={statusMessage}
            errorMessage={errorMessage}
            cooldownSec={cooldownSec}
            totalSec={totalSec}
            onSelect={selectTeam}
            onSubmit={submit}
          />
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

export default TargetTeamVote
