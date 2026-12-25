import { submissionFormValidator } from "@razzoozle/common/validators/submission"

export interface SubmissionAttempt {
  key: string
  id: string
}

export interface PrepareSubmissionInput {
  submittedBy: string
  question: unknown
  category?: string
  previous: SubmissionAttempt | null
}

export type PreparedSubmission =
  | {
      ok: true
      attempt: SubmissionAttempt
      body: {
        id: string
        submittedBy: string
        question: unknown
        category?: string
      }
    }
  | { ok: false; message: string; path: PropertyKey[] }

const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/

// Chrome 100 and iOS 16 have randomUUID. The fallback stays inside safe_id
// (the submissions primary key) when an older engine does not.
export const newSubmissionId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    const id = crypto.randomUUID()
    if (SAFE_ID.test(id)) return id
  }

  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
  let suffix = ""
  for (let i = 0; i < 16; i += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return `sub-${Date.now().toString(36)}-${suffix}`
}

export const submissionAttemptKey = (data: {
  submittedBy: string
  question: unknown
  category?: string
}): string =>
  JSON.stringify({
    submittedBy: data.submittedBy,
    question: data.question,
    category: data.category ?? null,
  })

export const SUBMISSION_ACK_MS = 8_000

// The send button stays disabled only while an acknowledgement can still arrive.
export const submitStillAwaiting = (elapsedMs: number): boolean =>
  elapsedMs < SUBMISSION_ACK_MS

export const nextSubmissionAttempt = (
  previous: SubmissionAttempt | null,
  key: string,
): SubmissionAttempt => {
  if (previous !== null && previous.key === key) return previous
  return { key, id: newSubmissionId() }
}

// One id per form submission. A retry of the same fields repeats it. A real
// second submission, including a corrected category, gets a new id.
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

  const attempt = nextSubmissionAttempt(
    input.previous,
    submissionAttemptKey(parsed.data),
  )
  return {
    ok: true,
    attempt,
    body: { ...parsed.data, id: attempt.id },
  }
}
