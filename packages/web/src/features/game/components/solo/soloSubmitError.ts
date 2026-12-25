import type { SubmitError } from "@razzoozle/web/features/game/stores/solo"

export interface SoloSubmitErrorContent {
  titleKey: string
  messageKey: string
  canRetry: boolean
}

// Only retry HTTP rejections that are transient and unambiguously failed before
// handle_solo_score inserted a row (429 rate-limit, 503 unavailable). 500 can
// happen *after* INSERT (e.g. leaderboard SELECT failure), and 4xx are permanent.
const RETRYABLE_REJECTED_STATUSES = new Set([429, 503])

/**
 * Maps a score-POST failure to localized error copy and whether a manual
 * retry should be offered. Shared by free solo and assignment play.
 */
export function getSoloSubmitErrorContent(
  submitError: SubmitError,
): SoloSubmitErrorContent {
  if (submitError.kind === "network") {
    return {
      titleKey: "errors:game.submitNetworkTitle",
      messageKey: "errors:game.submitNetworkMessage",
      canRetry: true,
    }
  }

  if (submitError.reason === "deadline") {
    return {
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitDeadlinePassed",
      canRetry: false,
    }
  }

  if (submitError.reason === "attemptLimit") {
    return {
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitAttemptLimitReached",
      canRetry: false,
    }
  }

  return {
    titleKey: "errors:game.submitRejectedTitle",
    messageKey: "errors:game.submitRejectedOther",
    canRetry:
      typeof submitError.status === "number" &&
      RETRYABLE_REJECTED_STATUSES.has(submitError.status),
  }
}
