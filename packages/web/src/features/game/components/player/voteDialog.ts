import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"

// Shared by the two vote dialogs (FlowerPowerupVote, TargetTeamVote).

// Reconstructs the remaining seconds to `deadlineMs` on the server clock, using
// the same monoNow() + clockOffsetMs anchor as Answers.tsx's low-latency
// countdown (packages/web/.../states/Answers.tsx).
export const remainingSecondsUntil = (
  deadlineMs: number,
  offsetMs: number,
): number => {
  const serverNowEstimate = monoNow() + (offsetMs || 0)
  const remainingMs = deadlineMs - serverNowEstimate
  return Number.isFinite(remainingMs)
    ? Math.max(0, Math.ceil(remainingMs / 1000))
    : 0
}

/**
 * Radix AlertDialog moves the focus to its Cancel button. The vote dialogs have
 * none, so the panel takes it — otherwise the focus trap never engages.
 */
export const focusVoteDialog = (event: Event) => {
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
}

/**
 * The vote dialogs open by themselves: there is no trigger Radix could return
 * the focus to, so it goes to the player's game view (GameWrapper).
 */
export const returnFocusToGame = (event: Event) => {
  event.preventDefault()
  document
    .querySelector<HTMLElement>('[data-audience="player"]')
    ?.focus({ preventScroll: true })
}
