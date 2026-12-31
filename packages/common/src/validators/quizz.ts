import { MEDIA_TYPES, QUESTION_TYPES, SUBJECT_MAX_CHARS, TYPE_ANSWER_MAX_CHARS } from "@razzoozle/common/constants"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { SLIDER_PRECISIONS } from "@razzoozle/common/utils/slider"
import { z } from "zod"

const I32_MIN = -2147483648
const I32_MAX = 2147483647

// Keep the write rule in sync with the editor's wortartenTokens.ts.
const withoutLinkDestinations = (text: string) =>
  text.replace(/\[([^\]\n]+)\]\([^()\n]*\)/g, "$1")

const wortartenWordKey = (token: string) =>
  withoutLinkDestinations(token)
    .replace(/(\*{1,3}|~{2}|`+)(\S+?)\1/g, "$2")
    .replace(/^[\p{P}`~]+|[\p{P}`~]+$/gu, "")

const wortartenTokensMatch = (sentence: string, tokens: string[]): boolean => {
  const words = (withoutLinkDestinations(sentence).match(/\S+/g) ?? []).map(wortartenWordKey).filter(Boolean)
  const savedWords = tokens.map(wortartenWordKey).filter(Boolean)
  return words.length === savedWords.length && words.every((word, i) => word === savedWords[i])
}

/** Wrong type or fraction → `message`; the i32 range only binds writes. */
const i32Int = (message: string, strict: boolean) =>
  z
    .number({ error: message })
    .refine(Number.isInteger, message)
    .refine(
      (value) => !strict || (value >= I32_MIN && value <= I32_MAX),
      "errors:quizz.integerOutOfRange",
    )

const nonNegI32 = (message: string, strict: boolean) =>
  i32Int(message, strict).min(0, message)

const nonEmptyTrimmed = (message: string) =>
  z
    .string({ error: message })
    .refine((value) => value.trim().length > 0, message)

const scalarLength = (value: string): number => {
  let count = 0
  for (const _ of value) {
    count++
  }
  return count
}

export const chunkFits = (value: string) => scalarLength(mathToPlain(value)) <= 40

export const questionMediaValidator = z.object(
  {
    type: z
      .enum([MEDIA_TYPES.IMAGE, MEDIA_TYPES.VIDEO, MEDIA_TYPES.AUDIO], {
        error: "errors:quizz.invalidMediaType",
      })
      .optional(),
    // Accept an absolute external URL OR a site-relative app asset path
    // (/media, /theme). AI-generated and uploaded media are stored relative
    // (e.g. "/media/gen-<id>.webp"), which z.url() wrongly rejected.
    url: z
      .string({ error: "errors:quizz.invalidMediaUrl" })
      .min(1, "errors:quizz.invalidMediaUrl")
      .refine(
        (value) =>
          /^https?:\/\/\S+$/.test(value) ||
          (/^\/(media|theme)\/[^\s]+$/.test(value) && !value.includes("..")),
        "errors:quizz.invalidMediaUrl",
      ),
  },
  { error: "errors:quizz.invalidPayload" },
)

const buildSequencingItemValidator = (strict: boolean) => {
  const text = strict
    ? nonEmptyTrimmed
    : (message: string) => z.string({ error: message }).min(1, message)
  return z.object(
    {
      id: text("errors:quizz.sequencingItemIdEmpty"),
      label: text("errors:quizz.sequencingItemLabelEmpty"),
    },
    { error: "errors:quizz.invalidPayload" },
  )
}

export const sequencingItemValidator = buildSequencingItemValidator(true)
const sequencingReadItemValidator = buildSequencingItemValidator(false)

// Answers are scored by index: of two equal options, one would count as wrong.
const rejectRepeatedOptions = (options: string[], ctx: z.RefinementCtx) => {
  const seen = new Set<string>()
  options.forEach((option, i) => {
    const normalized = option.trim()
    if (!normalized) return
    if (seen.has(normalized)) {
      ctx.addIssue({ code: "custom", message: "errors:quizz.duplicateAnswer", path: [i] })
    }
    seen.add(normalized)
  })
}

// Fill-blank / matching shared slot: option list + correct option index.
// Transport: answerText = JSON.stringify(selectedIndices: number[])
const buildSlotValidator = (strict: boolean) => {
  const optionSchema = strict
    ? nonEmptyTrimmed("errors:quizz.slotOptionEmpty")
    : z.string({ error: "errors:quizz.slotOptionEmpty" })
  return z.object(
    {
      options: z
        .array(optionSchema, { error: "errors:quizz.slotTooFewOptions" })
        .min(2, "errors:quizz.slotTooFewOptions")
        .max(12, "errors:quizz.slotTooManyOptions")
        .superRefine(strict ? rejectRepeatedOptions : () => {}),
      correctIndex: nonNegI32("errors:quizz.slotCorrectIndex", strict),
    },
    { error: "errors:quizz.invalidPayload" },
  )
}

export const slotValidator = buildSlotValidator(true)
const slotReadValidator = buildSlotValidator(false)

const buildMatchingItemValidator = (strict: boolean) => {
  const labelSchema = strict
    ? nonEmptyTrimmed("errors:quizz.matchingLabelEmpty")
    : z
        .string({ error: "errors:quizz.matchingLabelEmpty" })
        .min(1, "errors:quizz.matchingLabelEmpty")
  const optionSchema = strict
    ? nonEmptyTrimmed("errors:quizz.slotOptionEmpty")
    : z.string({ error: "errors:quizz.slotOptionEmpty" })
  return z.object(
    {
      label: labelSchema,
      options: z
        .array(optionSchema, { error: "errors:quizz.slotTooFewOptions" })
        .min(2, "errors:quizz.slotTooFewOptions")
        .max(12, "errors:quizz.slotTooManyOptions")
        .superRefine(strict ? rejectRepeatedOptions : () => {}),
      correctIndex: nonNegI32("errors:quizz.slotCorrectIndex", strict),
    },
    { error: "errors:quizz.invalidPayload" },
  )
}

export const matchingItemValidator = buildMatchingItemValidator(true)
const matchingReadItemValidator = buildMatchingItemValidator(false)

// Drop-pin: relative [0–1] rectangle zones on QuestionMedia.
export const hotspotValidator = z.object(
  {
    x: z
      .number({ error: "errors:quizz.dropPinHotspotBounds" })
      .min(0, "errors:quizz.dropPinHotspotBounds")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
    y: z
      .number({ error: "errors:quizz.dropPinHotspotBounds" })
      .min(0, "errors:quizz.dropPinHotspotBounds")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
    w: z
      .number({ error: "errors:quizz.dropPinHotspotSize" })
      .min(0.01, "errors:quizz.dropPinHotspotSize")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
    h: z
      .number({ error: "errors:quizz.dropPinHotspotSize" })
      .min(0.01, "errors:quizz.dropPinHotspotSize")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
  },
  { error: "errors:quizz.invalidPayload" },
)

const buildQuestionValidator = (strict: boolean) => {
  const text = strict
    ? nonEmptyTrimmed
    : (message: string) => z.string({ error: message }).min(1, message)
  const acceptedAnswerBase = z
    .string({ error: "errors:quizz.acceptedAnswerEmpty" })
    .refine(
      (value) => scalarLength(value) <= TYPE_ANSWER_MAX_CHARS,
      "errors:quizz.acceptedAnswerTooLong",
    )
  const acceptedAnswerSchema = strict
    ? acceptedAnswerBase.refine(
        (value) => value.trim().length > 0,
        "errors:quizz.acceptedAnswerEmpty",
      )
    : acceptedAnswerBase.min(1, "errors:quizz.acceptedAnswerEmpty")

  return z
    .object(
      {
        question: text("errors:quizz.questionEmpty"),
        type: z
          .enum(QUESTION_TYPES, { error: "errors:quizz.invalidQuestionType" })
          .optional(),
        media: questionMediaValidator.optional(),
        answers: z
          .array(
            text("errors:quizz.answerEmpty"),
            { error: "errors:quizz.tooFewAnswers" },
          )
          .max(4, "errors:quizz.tooManyAnswers")
          .optional(),
        // Lenient at the base (an empty array is allowed here) so the per-type
        // superRefine below owns the friendly, localized messages — e.g. a choice
        // question with no correct answer marked gets "noSolution", not Zod's raw
        // "Too small: expected array to have >=1 items".
        solutions: z
          .union(
            [
              z.number(),
              z.array(z.number()),
            ],
            { error: "errors:quizz.invalidSolutionIndex" },
          )
          .transform((v) => (Array.isArray(v) ? v : [v]))
          .pipe(
            z.array(i32Int("errors:quizz.invalidSolutionIndex", strict)),
          )
          .optional(),
        // Slider
        min: z.number({ error: "errors:quizz.sliderMissing" }).optional(),
        max: z.number({ error: "errors:quizz.sliderMissing" }).optional(),
        correct: z
          .number({ error: "errors:quizz.mathematikCorrectMissing" })
          .optional(),
        step: z
          .number({ error: "errors:quizz.sliderStepPositive" })
          .positive("errors:quizz.sliderStepPositive")
          .optional(),
        precision: z.enum(SLIDER_PRECISIONS, { error: "errors:quizz.invalidPayload" }).optional(),
        unit: z.string({ error: "errors:quizz.invalidPayload" }).optional(),
        // Sentence-builder: word chunks in correct order.
        chunks: z
          .array(
            text("errors:quizz.chunkEmpty").refine(
              (value) => (!strict && scalarLength(value) <= 40) || chunkFits(value),
              "errors:quizz.chunkTooLong",
            ),
            { error: "errors:quizz.tooFewChunks" },
          )
          .min(2, "errors:quizz.tooFewChunks")
          .max(16, "errors:quizz.tooManyChunks")
          .optional(),
        cooldown: i32Int("errors:quizz.cooldownRange", strict)
          .min(3, "errors:quizz.cooldownRange")
          .max(15, "errors:quizz.cooldownRange"),
        time: i32Int("errors:quizz.timeRange", strict)
          .min(5, "errors:quizz.timeRange")
          .max(120, "errors:quizz.timeRange"),
        practice: z.boolean({ error: "errors:quizz.invalidPayload" }).optional(),
        bonus: z.boolean({ error: "errors:quizz.invalidPayload" }).optional(),
        submittedBy: z
          .string({ error: "errors:quizz.invalidPayload" })
          .optional(),
        // Type-answer: free-text accepted answers + how they're compared.
        // Lenient at the base; the type-answer branch of the superRefine enforces
        // the >=1 requirement with the friendly "acceptedAnswersMin" message.
        acceptedAnswers: z
          .array(acceptedAnswerSchema, { error: "errors:quizz.acceptedAnswersMin" })
          .max(20, "errors:quizz.acceptedAnswersMax")
          .optional(),
        matchMode: z
          .enum(["exact", "normalized", "fuzzy"], {
            error: "errors:quizz.invalidMatchMode",
          })
          .optional(),
        // Mathematik: numeric answer with tolerance
        tolerance: z
          .number({ error: "errors:quizz.mathematikToleranceMissing" })
          .optional(),
        decimals: i32Int(
          "errors:quizz.mathematikDecimalsRange",
          strict,
        ).optional(),
        // Wortarten: parts of speech tagging
        sentence: z.string({ error: "errors:quizz.sentenceEmpty" }).optional(),
        tokens: z
          .array(z.string({ error: "errors:quizz.wortartenTokenEmpty" }), {
            error: "errors:quizz.wortartenTokensEmpty",
          })
          .optional(),
        posSet: z
          .array(z.string({ error: "errors:quizz.wortartenPosEmpty" }), {
            error: "errors:quizz.wortartenPosSetEmpty",
          })
          .optional(),
        disabledTokens: z
          .array(nonNegI32("errors:quizz.invalidDisabledToken", strict), {
            error: "errors:quizz.invalidDisabledToken",
          })
          .optional(),
        // Sequencing: items to reorder + correct order
        items: z
          .array(
            strict ? sequencingItemValidator : sequencingReadItemValidator,
            { error: "errors:quizz.sequencingMinItems" },
          )
          .optional(),
        correctOrder: z
          .array(z.string({ error: "errors:quizz.sequencingOrderInvalid" }), {
            error: "errors:quizz.sequencingOrderInvalid",
          })
          .optional(),
        // Fill-blank: text segments around slots (length === slots.length + 1).
        // segments[i] is text before slot i; segments[slots.length] is trailing text.
        segments: z
          .array(z.string({ error: "errors:quizz.fillBlankSegmentCount" }), {
            error: "errors:quizz.fillBlankSegmentCount",
          })
          .optional(),
        slots: z
          .array(strict ? slotValidator : slotReadValidator, {
            error: "errors:quizz.fillBlankMinSlots",
          })
          .optional(),
        // Matching: left label + dropdown options (one slot per left item).
        leftItems: z
          .array(strict ? matchingItemValidator : matchingReadItemValidator, {
            error: "errors:quizz.matchingMinItems",
          })
          .optional(),
        // Drop-pin: click zones on media (relative 0–1 rects)
        hotspots: z
          .array(hotspotValidator, { error: "errors:quizz.dropPinMinHotspots" })
          .optional(),
        // "image" is the picture. Absent or "frame" is a legacy zone on the letterbox.
        hotspotSpace: z
          .enum(["image", "frame"], { error: "errors:quizz.invalidPayload" })
          .optional(),
      },
      { error: "errors:quizz.invalidPayload" },
    )
    .superRefine((q, ctx) => {
      if (
        q.answers &&
        q.type !== "word-cloud" &&
        q.type !== "brainstorm" &&
        q.answers.length < (q.type === "micro-lesson" ? 1 : 2)
      ) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.tooFewAnswers",
          path: ["answers"],
        })
      }

      if (q.type !== "wortarten" && q.solutions) {
        q.solutions.forEach((sol, i) => {
          if (sol < 0) {
            ctx.addIssue({
              code: "custom",
              message: "errors:quizz.invalidSolutionIndex",
              path: ["solutions", i],
            })
          }
        })
      }

      if (
        strict &&
        q.answers &&
        (q.type === undefined ||
          q.type === "choice" ||
          q.type === "boolean" ||
          q.type === "multiple-select" ||
          q.type === "poll")
      ) {
        const seenAnswers = new Set<string>()
        q.answers.forEach((answer, i) => {
          // Case counts: "das Essen" and "das essen" are different answers in a spelling question.
          const normalized = answer.trim()
          if (!normalized) return
          if (seenAnswers.has(normalized)) {
            ctx.addIssue({
              code: "custom",
              message: "errors:quizz.duplicateAnswer",
              path: ["answers", i],
            })
            return
          }
          seenAnswers.add(normalized)
        })
      }

      // Every given solution must point at an existing answer (writes only).
      // Wortarten solutions point into posSet and are checked in that branch.
      const answerCount = q.answers?.length ?? 0
      const outOfBounds =
        strict && q.type !== "wortarten"
          ? (q.solutions ?? []).flatMap((sol, i) =>
              sol >= answerCount ? [i] : [],
            )
          : []

      const checkAnswerSolutions = (
        minSolutions: number,
        minKey: string,
        requireDistinct = false,
      ) => {
        if (!q.answers) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.tooFewAnswers",
            path: ["answers"],
          })
        }

        if (!q.solutions || q.solutions.length < minSolutions) {
          ctx.addIssue({
            code: "custom",
            message: minKey,
            path: ["solutions"],
          })
        } else if (
          outOfBounds.length === 0 &&
          requireDistinct &&
          new Set(q.solutions).size < minSolutions
        ) {
          ctx.addIssue({
            code: "custom",
            message: minKey,
            path: ["solutions"],
          })
        }
      }

      if (q.type === "slider") {
        if (q.min == null || q.max == null || q.correct == null) {
          const missingField =
            q.min == null ? "min" : q.max == null ? "max" : "correct"
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.sliderMissing",
            path: [missingField],
          })

          return
        }

        // The answer protocol carries the value as f64: whole numbers are only
        // exact up to 2^53 - 1. Mirrors validation.rs.
        for (const field of ["min", "max", "correct", "step"] as const) {
          if (strict && Math.abs(q[field] ?? 0) > Number.MAX_SAFE_INTEGER) {
            ctx.addIssue({
              code: "custom",
              message: "errors:quizz.sliderBounds",
              path: [field],
            })
          }
        }

        if (q.min >= q.max) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.sliderRange",
            path: ["min"],
          })
        }

        if (q.correct < q.min || q.correct > q.max) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.sliderCorrect",
            path: ["correct"],
          })
        } else if (strict && q.min < q.max && q.step != null) {
          // An answer beside the step grid stays playable: the editor only points it out.
          if (q.step - (q.max - q.min) > 4 * Number.EPSILON * q.step) {
            ctx.addIssue({ code: "custom", message: "errors:quizz.sliderStepRange", path: ["step"] })
          }
        }
      } else if (q.type === "multiple-select") {
        // Needs >=2 answers and >=2 distinct correct solutions on write.
        checkAnswerSolutions(2, "errors:quizz.solutionsMin2", strict)
      } else if (q.type === "type-answer") {
        // Free-text: needs >=1 accepted answer; answers/solutions not required.
        if (!q.acceptedAnswers || q.acceptedAnswers.length < 1) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.acceptedAnswersMin",
            path: ["acceptedAnswers"],
          })
        }
      } else if (q.type === "sentence-builder") {
        // Sentence-builder: needs chunks with length >= 2.
        if (!q.chunks || q.chunks.length < 2) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.tooFewChunks",
            path: ["chunks"],
          })
        }
      } else if (q.type === "mathematik") {
        if (!strict) {
          return
        }
        if (q.correct == null) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.mathematikCorrectMissing",
            path: ["correct"],
          })
        }
        if (q.tolerance == null) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.mathematikToleranceMissing",
            path: ["tolerance"],
          })
        } else if (q.tolerance < 0) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.mathematikToleranceNegative",
            path: ["tolerance"],
          })
        }
        if (q.decimals != null && (q.decimals < 0 || q.decimals > 6)) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.mathematikDecimalsRange",
            path: ["decimals"],
          })
        }
      } else if (q.type === "wortarten") {
        if (!strict) {
          return
        }
        if (!q.sentence || q.sentence.trim().length === 0) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.sentenceEmpty",
            path: ["sentence"],
          })
        }
        if (!q.tokens || q.tokens.length === 0) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.wortartenTokensEmpty",
            path: ["tokens"],
          })
        } else {
          if (q.tokens.length > 100) {
            ctx.addIssue({
              code: "custom",
              message: "errors:quizz.wortartenTooManyTokens",
              path: ["tokens"],
            })
          }
          q.tokens.forEach((token, i) => {
            if (token.trim().length === 0) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.wortartenTokenEmpty",
                path: ["tokens", i],
              })
            }
          })
          if (!q.solutions || q.solutions.length !== q.tokens.length) {
            ctx.addIssue({
              code: "custom",
              message: "errors:quizz.wortartenSolutionsLength",
              path: ["solutions"],
            })
          }
          if (q.disabledTokens) {
            const tokenCount = q.tokens.length
            q.disabledTokens.forEach((idx, i) => {
              if (idx < 0 || idx >= tokenCount) {
                ctx.addIssue({
                  code: "custom",
                  message: "errors:quizz.invalidDisabledToken",
                  path: ["disabledTokens", i],
                })
              }
            })
            // Without an active word nobody can answer the question.
            const disabled = new Set(q.disabledTokens)
            if (q.tokens.every((_, i) => disabled.has(i))) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.invalidDisabledToken",
                path: ["disabledTokens"],
              })
            }
          }
        }
        if (!q.posSet || q.posSet.length === 0) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.wortartenPosSetEmpty",
            path: ["posSet"],
          })
        } else {
          q.posSet.forEach((pos, i) => {
            if (pos.trim().length === 0) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.wortartenPosEmpty",
                path: ["posSet", i],
              })
            }
          })
          if (q.solutions) {
            const posCount = q.posSet.length
            q.solutions.forEach((sol, i) => {
              if (sol < 0) {
                ctx.addIssue({
                  code: "custom",
                  message: "errors:quizz.wortartenMissingPos",
                  path: ["solutions", i],
                })
              } else if (sol >= posCount) {
                ctx.addIssue({
                  code: "custom",
                  message: "errors:quizz.invalidSolutionIndex",
                  path: ["solutions", i],
                })
              }
            })
          }
        }
        if (q.sentence?.trim() && q.tokens?.length && !wortartenTokensMatch(q.sentence, q.tokens)) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.wortartenTokensMismatch",
            path: ["sentence"],
          })
        }
      } else if (q.type === "sequencing") {
        if (!q.items || q.items.length < 2) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.sequencingMinItems",
            path: ["items"],
          })
        } else if (strict) {
          const itemIds = new Set<string>()
          q.items.forEach((item, i) => {
            if (itemIds.has(item.id)) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.sequencingDuplicateItemId",
                path: ["items", i, "id"],
              })
            }
            itemIds.add(item.id)
          })
          const itemLabels = new Set<string>()
          q.items.forEach((item, i) => {
            const normalized = item.label.trim()
            if (!normalized) return
            if (itemLabels.has(normalized)) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.sequencingDuplicateLabel",
                path: ["items", i, "label"],
              })
              return
            }
            itemLabels.add(normalized)
          })
          if (!q.correctOrder || q.correctOrder.length !== q.items.length) {
            ctx.addIssue({
              code: "custom",
              message: "errors:quizz.sequencingOrderInvalid",
              path: ["correctOrder"],
            })
          } else {
            const seenOrder = new Set<string>()
            q.correctOrder.forEach((id, i) => {
              if (!itemIds.has(id) || seenOrder.has(id)) {
                ctx.addIssue({
                  code: "custom",
                  message: "errors:quizz.sequencingOrderInvalid",
                  path: ["correctOrder", i],
                })
              }
              seenOrder.add(id)
            })
          }
        } else if (
          !q.correctOrder ||
          q.correctOrder.length !== q.items.length
        ) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.sequencingOrderInvalid",
            path: ["correctOrder"],
          })
        }
      } else if (q.type === "fill-blank") {
        // Fill-blank: >=1 slot; segments length must be slots.length + 1 when both set.
        if (!q.slots || q.slots.length < 1) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.fillBlankMinSlots",
            path: ["slots"],
          })
        } else {
          if (q.segments && q.segments.length !== q.slots.length + 1) {
            ctx.addIssue({
              code: "custom",
              message: "errors:quizz.fillBlankSegmentCount",
              path: ["segments"],
            })
          }
          q.slots.forEach((slot, i) => {
            if (slot.correctIndex >= slot.options.length) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.slotCorrectIndex",
                path: ["slots", i, "correctIndex"],
              })
            }
          })
        }
      } else if (q.type === "drop-pin") {
        if (!q.media?.url) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.dropPinMediaRequired",
            path: ["media"],
          })
        } else if (strict && q.media.type !== MEDIA_TYPES.IMAGE) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.dropPinMediaRequired",
            path: ["media", "type"],
          })
        }
        if (!q.hotspots || q.hotspots.length < 1) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.dropPinMinHotspots",
            path: ["hotspots"],
          })
        } else {
          q.hotspots.forEach((hs, i) => {
            if (hs.x + hs.w > 1 + 1e-9 || hs.y + hs.h > 1 + 1e-9) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.dropPinHotspotBounds",
                path: ["hotspots", i],
              })
            }
          })
        }
      } else if (q.type === "matching") {
        // Matching: >=1 left item with valid correctIndex.
        if (!q.leftItems || q.leftItems.length < 1) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.matchingMinItems",
            path: ["leftItems"],
          })
        } else {
          q.leftItems.forEach((item, i) => {
            if (item.correctIndex >= item.options.length) {
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.slotCorrectIndex",
                path: ["leftItems", i, "correctIndex"],
              })
            }
          })
        }
      } else if (q.type === "poll") {
        // Polls need options even though they are unscored.
        if (!q.answers) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.tooFewAnswers",
            path: ["answers"],
          })
        }
      } else if (q.type === "micro-lesson") {
        // The lines are the slide content: a written lesson needs at least one.
        if (strict && !q.answers) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.answerEmpty",
            path: ["answers"],
          })
        }
      } else if (q.type !== "confidence" && q.type !== "word-cloud" && q.type !== "brainstorm") {
        // Choice / boolean / unspecified: allow >=1 solution (existing data compat).
        // Confidence, word cloud and brainstorm are unscored and need no extra fields.
        checkAnswerSolutions(1, "errors:quizz.noSolution", false)
      }

      for (const i of outOfBounds) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.invalidSolutionIndex",
          path: ["solutions", i],
        })
      }
    })
}

const typeSpecificFields = [
  [
    ["choice", "boolean", "multiple-select", "poll", "word-cloud", "brainstorm", "micro-lesson"],
    ["answers"],
  ],
  [["choice", "boolean", "multiple-select", "wortarten"], ["solutions"]],
  [["slider"], ["min", "max", "step", "precision"]],
  [["slider", "mathematik"], ["correct", "unit"]],
  [["mathematik"], ["tolerance", "decimals"]],
  [["type-answer"], ["acceptedAnswers", "matchMode"]],
  [["sentence-builder"], ["chunks"]],
  [["wortarten"], ["sentence", "tokens", "posSet", "disabledTokens"]],
  [["sequencing"], ["items", "correctOrder"]],
  [["fill-blank"], ["segments", "slots"]],
  [["matching"], ["leftItems"]],
  [["drop-pin"], ["hotspots", "hotspotSpace"]],
] satisfies [string[], string[]][]

/** Drops fields left by older editors after a question type change. Mirrors validation.rs. */
const dropUnusedFields = (value: unknown) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value

  const question: Record<string, unknown> = { ...value }
  const type = question.type ?? "choice"
  for (const [types, fields] of typeSpecificFields) {
    if (typeof type === "string" && types.includes(type)) continue
    for (const field of fields) delete question[field]
  }
  // The editor sends blank slots for optional examples.
  if (
    (type === "word-cloud" || type === "brainstorm") &&
    Array.isArray(question.answers) && question.answers.length <= 4
  ) {
    question.answers = question.answers.filter(
      (answer) => typeof answer !== "string" || answer.trim() !== "",
    )
  }
  return question
}

export const questionValidator = z.preprocess(
  dropUnusedFields,
  buildQuestionValidator(true),
)

/** Back-compatible read validator for already-saved quizzes on disk. */
export const questionReadValidator = z.preprocess(
  dropUnusedFields,
  buildQuestionValidator(false),
)

// Keep this order stable. It determines the automatic cover for each quiz ID.
export const QUIZ_MOTIFS = [
  "rz:animals", "rz:books", "rz:computer", "rz:geometry", "rz:history", "rz:lab", "rz:music", "rz:space",
] as const
export const QUIZ_COVERS = [
  ...QUIZ_MOTIFS,
  "rz:classic", "rz:deep_sea_escape", "rz:flower_battle", "rz:pyramid_climb",
] as const

const coverMotif = z.enum(QUIZ_COVERS)
const quizCover = z.string({ error: "errors:quizz.invalidPayload" }).refine(
  (value) => !value.includes("\0") && (coverMotif.safeParse(value).success || questionMediaValidator.shape.url.safeParse(value).success),
  "errors:quizz.invalidMediaUrl",
)
// A newer server or export may use a motif this client cannot display.
export const readQuizCover = z.preprocess(
  (value) => typeof value === "string" && value.startsWith("rz:") && !coverMotif.safeParse(value).success ? undefined : value,
  quizCover.optional(),
)

const buildQuizzValidator = (
  qSchema: typeof questionValidator  ,
  strict: boolean,
) =>
  z.object(
    {
      subject: z
        .string({ error: "errors:quizz.invalidPayload" })
        .refine(
          (value) => (strict ? value.trim() : value).length > 0,
          "errors:quizz.subjectEmpty",
        )
        .refine(
          (value) => !strict || scalarLength(value) <= SUBJECT_MAX_CHARS,
          "errors:quizz.subjectTooLong",
        ),
      questions: z
        .array(qSchema, { error: "errors:quizz.invalidPayload" })
        .min(1, "errors:quizz.noQuestions"),
      // Archived quizzes stay on disk + remain editable, but are hidden from the
      // "play" list. Optional so every pre-existing quizz.json validates unchanged.
      archived: z.boolean({ error: "errors:quizz.invalidPayload" }).optional(),
      cover: (strict ? quizCover : readQuizCover).optional(),
      // References a theme-template id; absent/"" = global theme. Optional so every
      // pre-existing quizz.json validates unchanged (back-compat).
      themeId: z
        .string({ error: "errors:quizz.invalidPayload" })
        .refine(
          (value) => scalarLength(value) <= 80,
          "errors:quizz.themeIdTooLong",
        )
        .optional(),
    },
    { error: "errors:quizz.invalidPayload" },
  )

export const quizzValidator = buildQuizzValidator(questionValidator, true)

/** Back-compatible read validator for already-saved quizzes on disk. */
export const quizzReadValidator = buildQuizzValidator(questionReadValidator, false)
