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
 * The submissionId makes a retry safe even if a 5xx came after the server had
 * stored the result.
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

  // 408, 429 and every 5xx can be sent again, whatever the body says.
  // A 504 "upstream request deadline exceeded" is a proxy timeout, not a quiz deadline.
  if (
    typeof submitError.status === "number" &&
    !isFinalRejection(submitError.status)
  ) {
    return {
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitRejectedOther",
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
    canRetry: false,
  }
}
