/**
 * Answer fields shared by live, solo and editor preview submissions.
 */
export type AnswerSubmitPayload =
  | { answerKey: number }
  | { answerKey: -1; answerKeys: number[] }
  | { answerKey: -1; answerText: string }
