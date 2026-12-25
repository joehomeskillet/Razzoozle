import { CATALOG_SOURCES } from "@razzoozle/common/constants"
import {
  questionReadValidator,
  questionValidator,
} from "@razzoozle/common/validators/quizz"
import { z } from "zod"

// A stored catalog entry: a question with light metadata. Read-tolerant, so
// entries saved under older rules stay listed; the ADD and UPDATE payloads below
// go through the strict questionValidator like quizzes do.
export const catalogEntryValidator = z.object({
  // Server-generated (slug of question text); optional on the wire for ADD.
  id: z.string().optional(),
  question: questionReadValidator,
  tags: z.array(z.string().min(1).max(40)).max(20).optional(),
  source: z.enum(CATALOG_SOURCES).optional(),
  // ISO timestamp; server stamps it on save.
  addedAt: z.string().optional(),
  // List payload only. Absent on entries stored before the flag existed.
  canEdit: z.boolean().optional(),
})

// ADD payload (id/addedAt are server-assigned, ignored if sent).
export const catalogAddValidator = z.object({
  question: questionValidator,
  tags: z.array(z.string().min(1).max(40)).max(20).optional(),
  source: z.enum(CATALOG_SOURCES).optional(),
})

// UPDATE payload — full question (questionValidator is a ZodEffects, no .partial()).
export const catalogUpdateValidator = z.object({
  id: z.string(),
  question: questionValidator,
  tags: z.array(z.string().min(1).max(40)).max(20).optional(),
})
