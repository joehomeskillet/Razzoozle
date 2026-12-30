import { submissionFormValidator } from "@razzoozle/common/validators/submission"

export interface PrepareSubmissionInput {
  submittedBy: string
  question: unknown
  category?: string
}

export interface SubmitIssue {
  message: string
  path: PropertyKey[]
}

export type PreparedSubmission =
  | {
      ok: true
      body: PrepareSubmissionInput
    }
  | ({ ok: false; issues: SubmitIssue[] } & SubmitIssue)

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

export const SUBMISSION_ACK_MS = 10_000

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
      issues: parsed.error.issues,
      message: issue?.message ?? "errors:submission.invalid",
      path: issue?.path ?? [],
    }
  }

  return {
    ok: true,
    body: parsed.data,
  }
}
