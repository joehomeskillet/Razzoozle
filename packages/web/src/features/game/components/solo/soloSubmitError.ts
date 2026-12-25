import {
  isFinalRejection,
  type SubmitError,
} from "@razzoozle/web/features/game/stores/solo"

export interface SoloSubmitErrorContent {
  titleKey: string
  messageKey: string
  canRetry: boolean
}

/**
 * Maps a score-POST failure to localized error copy and whether a manual
 * retry should be offered. Shared by free solo and assignment play.
 * canRetry matches the runs the store keeps as unsent: the submissionId makes a
 * retry safe even if a 5xx came after the server had stored the result.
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
      !isFinalRejection(submitError.status),
  }
}
