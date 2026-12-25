import { submissionFormValidator } from "@razzoozle/common/validators/submission"

export interface PrepareSubmissionInput {
  submittedBy: string
  question: unknown
  category?: string
}

export interface SubmissionAttempt extends PrepareSubmissionInput {
  id: string
}

export type PreparedSubmission =
  | {
      ok: true
      body: PrepareSubmissionInput
    }
  | { ok: false; message: string; path: PropertyKey[] }

// Chrome 100 and iOS 16 have randomUUID. The fallback stays inside safe_id
// (the submissions primary key) when an older engine does not.
export const newSubmissionId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }

  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
  let suffix = ""
  for (let i = 0; i < 16; i += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return `sub-${Date.now().toString(36)}-${suffix}`
}

export const SUBMISSION_ACK_MS = 8_000

export const prepareSubmission = (
  input: PrepareSubmissionInput,
): PreparedSubmission => {
  const parsed = submissionFormValidator.safeParse({
    submittedBy: input.submittedBy,
    question: input.question,
    ...(input.category ? { category: input.category } : {}),
  })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      ok: false,
      message: issue?.message ?? "errors:submission.invalid",
      path: issue?.path ?? [],
    }
  }

  return {
    ok: true,
    body: parsed.data,
  }
}

export const sameSubmission = (
  sent: SubmissionAttempt,
  draft: PreparedSubmission,
): boolean =>
  draft.ok &&
  sent.submittedBy === draft.body.submittedBy &&
  sent.category === draft.body.category &&
  JSON.stringify(sent.question) === JSON.stringify(draft.body.question)
