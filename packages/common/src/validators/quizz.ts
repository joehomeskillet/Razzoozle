import { MEDIA_TYPES, QUESTION_TYPES } from "@razzoozle/common/constants"
import { z } from "zod"

const I32_MIN = -2147483648
const I32_MAX = 2147483647

const i32Int = (rangeMessage = "errors:quizz.integerOutOfRange") =>
  z
    .number({ error: "errors:quizz.invalidPayload" })
    .int("errors:quizz.invalidPayload")
    .min(I32_MIN, rangeMessage)
    .max(I32_MAX, rangeMessage)

const nonNegI32 = (negMessage: string) => i32Int().min(0, negMessage)

const nonEmptyTrimmed = (message: string) =>
  z
    .string({ error: "errors:quizz.invalidPayload" })
    .refine((value) => value.trim().length > 0, message)

const scalarLength = (value: string): number => {
  let count = 0
  for (const _ of value) {
    count++
  }
  return count
}

const finiteNumber = z
  .number({ error: "errors:quizz.invalidPayload" })
  .refine((value) => Number.isFinite(value), "errors:quizz.invalidPayload")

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
    : (msg: string) =>
        z.string({ error: "errors:quizz.invalidPayload" }).min(1, msg)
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

// Fill-blank / matching shared slot: option list + correct option index.
// Transport: answerText = JSON.stringify(selectedIndices: number[])
const buildSlotValidator = (strict: boolean) => {
  const optionSchema = strict
    ? nonEmptyTrimmed("errors:quizz.slotOptionEmpty")
    : z.string({ error: "errors:quizz.invalidPayload" })
  return z.object(
    {
      options: z
        .array(optionSchema, { error: "errors:quizz.invalidPayload" })
        .min(2, "errors:quizz.slotTooFewOptions")
        .max(12, "errors:quizz.slotTooManyOptions"),
      correctIndex: nonNegI32("errors:quizz.slotCorrectIndex"),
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
        .string({ error: "errors:quizz.invalidPayload" })
        .min(1, "errors:quizz.matchingLabelEmpty")
  const optionSchema = strict
    ? nonEmptyTrimmed("errors:quizz.slotOptionEmpty")
    : z.string({ error: "errors:quizz.invalidPayload" })
  return z.object(
    {
      label: labelSchema,
      options: z
        .array(optionSchema, { error: "errors:quizz.invalidPayload" })
        .min(2, "errors:quizz.slotTooFewOptions")
        .max(12, "errors:quizz.slotTooManyOptions"),
      correctIndex: nonNegI32("errors:quizz.slotCorrectIndex"),
    },
    { error: "errors:quizz.invalidPayload" },
  )
}

export const matchingItemValidator = buildMatchingItemValidator(true)
const matchingReadItemValidator = buildMatchingItemValidator(false)

// Drop-pin: relative [0–1] rectangle zones on QuestionMedia.
export const hotspotValidator = z.object(
  {
    x: finiteNumber
      .min(0, "errors:quizz.dropPinHotspotBounds")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
    y: finiteNumber
      .min(0, "errors:quizz.dropPinHotspotBounds")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
    w: finiteNumber
      .min(0.01, "errors:quizz.dropPinHotspotSize")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
    h: finiteNumber
      .min(0.01, "errors:quizz.dropPinHotspotSize")
      .max(1, "errors:quizz.dropPinHotspotBounds"),
  },
  { error: "errors:quizz.invalidPayload" },
)

const buildQuestionValidator = (strict: boolean) => {
  const acceptedAnswerBase = z
    .string({ error: "errors:quizz.invalidPayload" })
    .refine(
      (value) => scalarLength(value) <= 200,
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
        question: z
          .string({ error: "errors:quizz.invalidPayload" })
          .min(1, "errors:quizz.questionEmpty"),
        type: z
          .enum(QUESTION_TYPES, { error: "errors:quizz.invalidPayload" })
          .optional(),
        media: questionMediaValidator.optional(),
        answers: z
          .array(
            z
              .string({ error: "errors:quizz.invalidPayload" })
              .min(1, "errors:quizz.answerEmpty"),
            { error: "errors:quizz.invalidPayload" },
          )
          .min(2, "errors:quizz.tooFewAnswers")
          .max(4, "errors:quizz.tooManyAnswers")
          .optional(),
        // Lenient at the base (an empty array is allowed here) so the per-type
        // superRefine below owns the friendly, localized messages — e.g. a choice
        // question with no correct answer marked gets "noSolution", not Zod's raw
        // "Too small: expected array to have >=1 items".
        solutions: z
          .union(
            [
              z.number({ error: "errors:quizz.invalidPayload" }),
              z.array(z.number({ error: "errors:quizz.invalidPayload" }), {
                error: "errors:quizz.invalidPayload",
              }),
            ],
            { error: "errors:quizz.invalidPayload" },
          )
          .transform((v) => (Array.isArray(v) ? v : [v]))
          .pipe(z.array(nonNegI32("errors:quizz.invalidSolutionIndex")))
          .optional(),
        // Slider
        min: finiteNumber.optional(),
        max: finiteNumber.optional(),
        correct: finiteNumber.optional(),
        step: finiteNumber.positive("errors:quizz.sliderStepPositive").optional(),
        unit: z.string({ error: "errors:quizz.invalidPayload" }).optional(),
        // Sentence-builder: word chunks in correct order.
        chunks: z
          .array(
            z
              .string({ error: "errors:quizz.invalidPayload" })
              .min(1, "errors:quizz.chunkEmpty")
              .refine(
                (value) => scalarLength(value) <= 40,
                "errors:quizz.chunkTooLong",
              ),
            { error: "errors:quizz.invalidPayload" },
          )
          .min(2, "errors:quizz.tooFewChunks")
          .max(16, "errors:quizz.tooManyChunks")
          .optional(),
        cooldown: i32Int()
          .min(3, "errors:quizz.cooldownRange")
          .max(15, "errors:quizz.cooldownRange"),
        time: i32Int()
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
          .array(acceptedAnswerSchema, { error: "errors:quizz.invalidPayload" })
          .max(20, "errors:quizz.acceptedAnswersMax")
          .optional(),
        matchMode: z
          .enum(["exact", "normalized", "fuzzy"], {
            error: "errors:quizz.invalidMatchMode",
          })
          .optional(),
        // Mathematik: numeric answer with tolerance
        tolerance: finiteNumber.optional(),
        decimals: i32Int().optional(),
        // Wortarten: parts of speech tagging
        sentence: z
          .string({ error: "errors:quizz.invalidPayload" })
          .optional(),
        tokens: z
          .array(z.string({ error: "errors:quizz.invalidPayload" }), {
            error: "errors:quizz.invalidPayload",
          })
          .optional(),
        posSet: z
          .array(z.string({ error: "errors:quizz.invalidPayload" }), {
            error: "errors:quizz.invalidPayload",
          })
          .optional(),
        disabledTokens: z
          .array(nonNegI32("errors:quizz.invalidDisabledToken"), {
            error: "errors:quizz.invalidPayload",
          })
          .optional(),
        // Sequencing: items to reorder + correct order
        items: z
          .array(
            strict ? sequencingItemValidator : sequencingReadItemValidator,
            { error: "errors:quizz.invalidPayload" },
          )
          .optional(),
        correctOrder: z
          .array(z.string({ error: "errors:quizz.invalidPayload" }), {
            error: "errors:quizz.invalidPayload",
          })
          .optional(),
        // Fill-blank: text segments around slots (length === slots.length + 1).
        // segments[i] is text before slot i; segments[slots.length] is trailing text.
        segments: z
          .array(z.string({ error: "errors:quizz.invalidPayload" }), {
            error: "errors:quizz.invalidPayload",
          })
          .optional(),
        slots: z
          .array(strict ? slotValidator : slotReadValidator, {
            error: "errors:quizz.invalidPayload",
          })
          .optional(),
        // Matching: left label + dropdown options (one slot per left item).
        leftItems: z
          .array(strict ? matchingItemValidator : matchingReadItemValidator, {
            error: "errors:quizz.invalidPayload",
          })
          .optional(),
        // Drop-pin: click zones on media (relative 0–1 rects)
        hotspots: z
          .array(hotspotValidator, { error: "errors:quizz.invalidPayload" })
          .optional(),
      },
      { error: "errors:quizz.invalidPayload" },
    )
    .superRefine((q, ctx) => {
      const checkAnswerSolutions = (
        minSolutions: number,
        minKey: string,
        requireDistinct = false,
      ) => {
        if (!q.answers || q.answers.length < 2) {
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
        } else if (strict && q.answers) {
          const answerCount = q.answers.length
          let hasInvalidIndex = false
          q.solutions.forEach((sol, i) => {
            if (sol < 0 || sol >= answerCount) {
              hasInvalidIndex = true
              ctx.addIssue({
                code: "custom",
                message: "errors:quizz.invalidSolutionIndex",
                path: ["solutions", i],
              })
            }
          })
          if (!hasInvalidIndex && requireDistinct) {
            if (new Set(q.solutions).size < minSolutions) {
              ctx.addIssue({
                code: "custom",
                message: minKey,
                path: ["solutions"],
              })
            }
          }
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
        }
      } else if (q.type === "poll") {
        // Opinion vote: needs answers, no correct solution.
        if (!q.answers || q.answers.length < 2) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.tooFewAnswers",
            path: ["answers"],
          })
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
              if (sol < 0 || sol >= posCount) {
                ctx.addIssue({
                  code: "custom",
                  message: "errors:quizz.invalidSolutionIndex",
                  path: ["solutions", i],
                })
              }
            })
          }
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
      } else if (q.type === "word-cloud" || q.type === "brainstorm") {
        // Word cloud / brainstorm: unscored collection formats, same shape as
        // poll — need seed answers, no correct solution required.
        if (!q.answers || q.answers.length < 2) {
          ctx.addIssue({
            code: "custom",
            message: "errors:quizz.tooFewAnswers",
            path: ["answers"],
          })
        }
      } else if (q.type === "confidence" || q.type === "micro-lesson") {
        // Confidence / micro-lesson: unscored, no extra fields required today.
      } else {
        // Choice / boolean / unspecified: allow >=1 solution (existing data compat).
        checkAnswerSolutions(1, "errors:quizz.noSolution", false)
      }
    })
}

export const questionValidator = buildQuestionValidator(true)

/** Back-compatible read validator for already-saved quizzes on disk. */
export const questionReadValidator = buildQuestionValidator(false)

const buildQuizzValidator = (qSchema: typeof questionValidator) =>
  z.object(
    {
      subject: z
        .string({ error: "errors:quizz.invalidPayload" })
        .min(1, "errors:quizz.subjectEmpty"),
      questions: z
        .array(qSchema, { error: "errors:quizz.invalidPayload" })
        .min(1, "errors:quizz.noQuestions"),
      // Archived quizzes stay on disk + remain editable, but are hidden from the
      // "play" list. Optional so every pre-existing quizz.json validates unchanged.
      archived: z.boolean({ error: "errors:quizz.invalidPayload" }).optional(),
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

export const quizzValidator = buildQuizzValidator(questionValidator)

/** Back-compatible read validator for already-saved quizzes on disk. */
export const quizzReadValidator = buildQuizzValidator(questionReadValidator)
