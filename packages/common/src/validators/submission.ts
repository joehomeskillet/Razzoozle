import { SUBMISSION_CATEGORIES } from "@razzoozle/common/constants"
import { z } from "zod"
import { storedNameValidator, trimWhiteSpace } from "./auth"
import { questionReadValidator, questionValidator } from "./quizz"

// VARCHAR(50) counts code points, not UTF-16 units.
const storedCategoryValidator = z
  .string()
  .refine((category) => Array.from(category).length <= 50, "errors:submission.invalid")

// Leave room for the REST prefix and the recipient's i64 in safe_id (VARCHAR(100)).
const clientSubmissionId = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/, "errors:submission.invalid")
  .refine((id) => id.length <= 74, "errors:submission.invalid")

// Matches POST /api/submit/:token (sender_is_valid in rust/server/src/http/submit.rs).
export const submissionValidator = z.object({
  // Omitted by old clients. A retry of one form submission repeats the same id.
  id: clientSubmissionId.optional(),
  submittedBy: storedNameValidator,
  question: questionValidator.superRefine(({ question }, ctx) => {
    const trimmed = trimWhiteSpace(question)
    if (!trimmed || Array.from(trimmed).length > 1000) {
      ctx.addIssue({
        code: "custom",
        message: trimmed ? "errors:submission.invalid" : "errors:quizz.questionEmpty",
        path: ["question"],
      })
    }
  }),
  // The endpoint takes free text and treats null like a missing category.
  category: storedCategoryValidator
    // PostgreSQL text cannot hold U+0000.
    .refine((category) => !category.includes("\0"), "errors:submission.invalid")
    .nullish()
    .transform((category) => category ?? undefined),
})

// WP-17 — the public form submits over the socket, which takes known categories only.
export const submissionFormValidator = submissionValidator.extend({
  category: z.enum(SUBMISSION_CATEGORIES).optional(),
})

// Server-side full-record validator (used when reading back from disk)
export const submissionRecordValidator = submissionValidator.extend({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  submittedAt: z.string().datetime(),
  status: z.enum(["pending", "approved", "rejected"]),
  version: z.number().int().nonnegative().nullish().transform((version) => version ?? 0),
  decidedAt: z.string().datetime().optional(),
  target: z.object({
    kind: z.enum(["quiz", "catalog"]),
    id: z.string().regex(/^[A-Za-z0-9_-]+$/),
    subject: z.string().optional(),
  }).optional(),
  targetDeleted: z.boolean().optional(),
  // Records stored under older, laxer rules must stay readable and unchanged.
  submittedBy: z.string(),
  question: questionReadValidator,
  // WP-17 — ON DISK: drop-safe. category is a free string here (NOT z.enum) so a
  // future enum rename never silently drops a persisted record on read.
  rejectionReason: z.string().max(500).optional(),
  category: storedCategoryValidator.optional(),
})

export type SubmissionRecord = z.infer<typeof submissionRecordValidator>
