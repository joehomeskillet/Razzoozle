import { MEDIA_TYPES, QUESTION_TYPES } from "@razzoozle/common/constants"
import { z } from "zod"

export const questionMediaValidator = z.object({
  type: z
    .enum([MEDIA_TYPES.IMAGE, MEDIA_TYPES.VIDEO, MEDIA_TYPES.AUDIO])
    .optional(),
  // Accept an absolute external URL OR a site-relative app asset path
  // (/media, /theme). AI-generated and uploaded media are stored relative
  // (e.g. "/media/gen-<id>.webp"), which z.url() wrongly rejected.
  url: z
    .string()
    .min(1, "errors:quizz.invalidMediaUrl")
    .refine(
      (value) =>
        /^https?:\/\/\S+$/.test(value) ||
        (/^\/(media|theme)\/[^\s]+$/.test(value) && !value.includes("..")),
      "errors:quizz.invalidMediaUrl",
    ),
})

export const sequencingItemValidator = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
})

// Fill-blank / matching shared slot: option list + correct option index.
// Transport: answerText = JSON.stringify(selectedIndices: number[])
export const slotValidator = z.object({
  options: z.array(z.string()).min(2).max(12),
  correctIndex: z.number().int().min(0),
})

export const matchingItemValidator = z.object({
  label: z.string().min(1),
  options: z.array(z.string()).min(2).max(12),
  correctIndex: z.number().int().min(0),
})

// Drop-pin: relative [0–1] rectangle zones on QuestionMedia.
export const hotspotValidator = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.01).max(1),
  h: z.number().min(0.01).max(1),
})

export const questionValidator = z
  .object({
    question: z.string().min(1, "errors:quizz.questionEmpty"),
    type: z.enum(QUESTION_TYPES).optional(),
    media: questionMediaValidator.optional(),
    answers: z
      .array(z.string().min(1, "errors:quizz.answerEmpty"))
      .max(4, "errors:quizz.tooManyAnswers")
      .optional(),
    // Lenient at the base (an empty array is allowed here) so the per-type
    // superRefine below owns the friendly, localized messages — e.g. a choice
    // question with no correct answer marked gets "noSolution", not Zod's raw
    // "Too small: expected array to have >=1 items".
    solutions: z
      .union([z.number().int().min(0), z.array(z.number().int().min(0))])
      .transform((v) => (Array.isArray(v) ? v : [v]))
      .optional(),
    // Slider
    min: z.number().optional(),
    max: z.number().optional(),
    correct: z.number().optional(),
    step: z.number().optional(),
    unit: z.string().optional(),
    // Sentence-builder: word chunks in correct order.
    chunks: z
      .array(z.string().min(1, "errors:quizz.chunkEmpty").max(40, "errors:quizz.chunkTooLong"))
      .min(2)
      .max(16)
      .optional(),
    cooldown: z.number().int().min(3).max(15),
    time: z.number().int().min(5).max(120),
    practice: z.boolean().optional(),
    bonus: z.boolean().optional(),
    submittedBy: z.string().optional(),
    // Type-answer: free-text accepted answers + how they're compared.
    // Lenient at the base; the type-answer branch of the superRefine enforces
    // the >=1 requirement with the friendly "acceptedAnswersMin" message.
    acceptedAnswers: z
      .array(z.string().min(1).max(200))
      .max(20)
      .optional(),
    matchMode: z.enum(["exact", "normalized", "fuzzy"]).optional(),
    // Mathematik: numeric answer with tolerance
    tolerance: z.number().optional(),
    decimals: z.number().int().optional(),
    // Wortarten: parts of speech tagging
    sentence: z.string().optional(),
    tokens: z.array(z.string()).optional(),
    posSet: z.array(z.string()).optional(),
    disabledTokens: z.array(z.number().int().nonnegative()).optional(),
    // Sequencing: items to reorder + correct order
    items: z.array(sequencingItemValidator).optional(),
    correctOrder: z.array(z.string()).optional(),
    // Fill-blank: text segments around slots (length === slots.length + 1).
    // segments[i] is text before slot i; segments[slots.length] is trailing text.
    segments: z.array(z.string()).optional(),
    slots: z.array(slotValidator).optional(),
    // Matching: left label + dropdown options (one slot per left item).
    leftItems: z.array(matchingItemValidator).optional(),
    // Drop-pin: click zones on media (relative 0–1 rects)
    hotspots: z.array(hotspotValidator).optional(),
    // "image" is the picture. Absent or "frame" is a legacy zone on the letterbox.
    hotspotSpace: z.enum(["image", "frame"]).optional(),
  })
  .superRefine((q, ctx) => {
    const checksAnswerCount =
      q.type == null ||
      q.type === "choice" ||
      q.type === "boolean" ||
      q.type === "poll" ||
      q.type === "multiple-select" ||
      q.type === "word-cloud" ||
      q.type === "brainstorm"
    if (
      q.answers &&
      q.type !== "micro-lesson" &&
      q.answers.length < 2 &&
      !checksAnswerCount
    ) {
      ctx.addIssue({
        code: "custom",
        message: "errors:quizz.tooFewAnswers",
        path: ["answers"],
      })
    }

    if (q.type === "slider") {
      if (q.min == null || q.max == null || q.correct == null) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.sliderMissing" })

        return
      }

      const whole = (value: number) => Number.isFinite(value) && Number.isInteger(value)
      if (
        !whole(q.min) ||
        !whole(q.max) ||
        !whole(q.correct) ||
        (q.step != null && (!whole(q.step) || q.step <= 0))
      ) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.sliderInteger" })
      }

      // Solo deserialises the answer as i32. Live casts i64 to i32 and truncates.
      const protocol = (value: number) => value >= -2147483648 && value <= 2147483647
      if (
        !protocol(q.min) ||
        !protocol(q.max) ||
        !protocol(q.correct) ||
        (q.step != null && !protocol(q.step))
      ) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.sliderBounds" })
      }

      if (q.min >= q.max) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.sliderRange" })
      }

      if (q.correct < q.min || q.correct > q.max) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.sliderCorrect" })
      }
    } else if (q.type === "poll") {
      // Opinion vote: needs answers, no correct solution.
      if (!q.answers || q.answers.length < 2) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.tooFewAnswers" })
      }
    } else if (q.type === "multiple-select") {
      // Needs >=2 answers and >=2 correct solutions.
      if (!q.answers || q.answers.length < 2) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.tooFewAnswers" })
      }

      if (!q.solutions || q.solutions.length < 2) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.solutionsMin2",
          path: ["solutions"],
        })
      }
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
      if (q.correct == null || !Number.isFinite(q.correct)) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.matheCorrect",
          path: ["correct"],
        })
      }
      if (q.tolerance == null || !Number.isFinite(q.tolerance) || q.tolerance < 0) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.matheTolerance",
          path: ["tolerance"],
        })
      }
      if (
        q.decimals != null &&
        (!Number.isInteger(q.decimals) || q.decimals < 0 || q.decimals > 6)
      ) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.matheDecimals",
          path: ["decimals"],
        })
      }
    } else if (q.type === "wortarten") {
      // Wortarten: parts of speech tagging (permissive stub for now)
    } else if (q.type === "sequencing") {
      if (!q.items || q.items.length < 2) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.invalidPayload",
          path: ["items"],
        })
      } else if (!q.correctOrder || q.correctOrder.length !== q.items.length) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.invalidPayload",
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
        ctx.addIssue({ code: "custom", message: "errors:quizz.tooFewAnswers" })
      }
    } else if (q.type === "confidence") {
      // Confidence is unscored and may be saved without answer lines.
    } else if (q.type === "micro-lesson") {
      const lines = (q.answers ?? []).filter((line) => line.trim() !== "")
      if (lines.length < 1) {
        ctx.addIssue({
          code: "custom",
          message: "errors:quizz.microLessonEmpty",
          path: ["answers"],
        })
      }
    } else {
      if (!q.answers || q.answers.length < 2) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.tooFewAnswers" })
      }

      if (!q.solutions || q.solutions.length < 1) {
        ctx.addIssue({ code: "custom", message: "errors:quizz.noSolution" })
      }
    }
  })

export const quizzValidator = z.object({
  subject: z.string().min(1, "errors:quizz.subjectEmpty"),
  questions: z.array(questionValidator).min(1, "errors:quizz.noQuestions"),
  // Archived quizzes stay on disk + remain editable, but are hidden from the
  // "play" list. Optional so every pre-existing quizz.json validates unchanged.
  archived: z.boolean().optional(),
  // References a theme-template id; absent/"" = global theme. Optional so every
  // pre-existing quizz.json validates unchanged (back-compat).
  themeId: z.string().max(80).optional(),
})
