import { SUBMISSION_CATEGORIES } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { submissionFormValidator } from "@razzoozle/common/validators/submission"
import { z } from "zod"
import { isSubmitType } from "./submitSteps"

const key = "razzoozle.submit.draft"

// A draft may be incomplete. Allow only fields from this form, including on writes.
const schema = z.object({
  id: submissionFormValidator.shape.id,
  mixed: z.boolean().optional(),
  autoSentencePrompt: z.boolean().optional(),
  category: z.union([z.literal(""), z.enum(SUBMISSION_CATEGORIES)]),
  question: z.object({
    type: z.string().refine(isSubmitType).optional(),
    question: z.string(),
    answers: z.array(z.string()).optional(),
    solutions: z.array(z.number().int().min(0).max(3)).optional(),
    acceptedAnswers: z.array(z.string()).optional(),
    matchMode: z.literal("normalized").optional(),
    chunks: z.array(z.string()).optional(),
    sentenceDraft: z.string().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    correct: z.number().optional(),
    step: z.number().optional(),
    unit: z.string().optional(),
    media: z.object({ type: z.literal("image"), url: z.string().regex(/^\/media\/(?:questions\/)?[\w-]+\.[\w]+$/) }).optional(),
    cooldown: z.literal(5),
    time: z.literal(20),
  }),
})

type Draft = { question: Question; category: string; id?: string; mixed?: boolean; autoSentencePrompt?: boolean }

export function readSubmitDraft(): Draft | null {
  try {
    return schema.parse(JSON.parse(localStorage.getItem(key) ?? "null")) as Draft
  } catch {
    return null
  }
}

export function writeSubmitDraft(draft: Draft) {
  try {
    localStorage.setItem(key, JSON.stringify(schema.parse(draft)))
    return true
  } catch {
    return false
  }
}

export function clearSubmitDraft() {
  try {
    localStorage.removeItem(key)
  } catch {
    // Storage may be disabled for this site.
  }
}
