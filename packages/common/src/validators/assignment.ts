import { QUESTION_TYPES } from "../constants"
import { SLIDER_PRECISIONS } from "../utils/slider"
import { z } from "zod"

/** @deprecated Entfällt mit S3/W1. */
export const assignmentValidator = z.object({
  id: z.string(),
  quizzId: z.string(),
  createdAt: z.number(), // epoch ms
  deadline: z.number().nullable().optional(), // epoch ms, null = no deadline
  maxAttempts: z.number().int().min(1).nullable().optional(), // null = unlimited
  requireIdentifier: z.boolean().optional(), // default false; true → guest must provide pseudonym
  showCorrectAnswers: z.boolean().optional(), // default false; true → reveal answers after attempt
})

/** @deprecated Entfällt mit S3/W1. */
export type Assignment = z.infer<typeof assignmentValidator>

const assignmentId = z.string().regex(/^[a-f0-9]{32}$/i)
const quizId = z.string().min(1)
const positiveInt = z.int().positive()
const count = z.int().nonnegative()
const timestamp = z.int()
const deadline = timestamp.nullable()
const attemptLimit = z.int().min(1).max(20).nullable()
const assignmentState = z.enum(["open", "closed", "unavailable"])
const questionType = z.enum(QUESTION_TYPES)
const strings = z.array(z.string())
const integers = z.array(z.int32())
const student = z.strictObject({ studentId: positiveInt, displayName: z.string() })
const empty = z.strictObject({})

// Rust's read wire shape. Saved quizzes can predate current editor validation.
const questionFields = z.strictObject({
  question: z.string(),
  type: questionType.optional(),
  media: z.strictObject({ type: z.string().optional(), url: z.string() }).optional(),
  answers: strings.optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  unit: z.string().optional(),
  decimals: z.int32().optional(),
  sentence: z.string().optional(),
  tokens: strings.optional(),
  posSet: strings.optional(),
  disabledTokens: integers.optional(),
  segments: strings.optional(),
  hotspotSpace: z.string().optional(),
  time: z.int32(),
  cooldown: z.int32(),
})
const sequenceItem = z.strictObject({ id: z.string(), label: z.string() })
const coordinates = z.strictObject({ x: z.number(), y: z.number() })
const hotspot = coordinates.extend({ w: z.number(), h: z.number() })
const slot = z.strictObject({ options: strings, correctIndex: z.int32() })
const playSlot = slot.extend({ correctIndex: z.literal(0) })

export const assignmentSoloQuestionValidator = questionFields.extend({
  media: z.strictObject({ type: z.string().nullish(), url: z.string() }).optional(),
  shuffledChunks: strings.optional(),
  shuffledItems: z.array(sequenceItem).optional(),
  slots: z.array(playSlot).optional(),
  leftItems: z.array(playSlot.extend({ label: z.string() })).optional(),
})

export const assignmentReviewQuestionValidator = questionFields.extend({
  solutions: integers.optional(),
  correct: z.number().optional(),
  chunks: strings.optional(),
  practice: z.boolean().optional(),
  bonus: z.boolean().optional(),
  acceptedAnswers: strings.optional(),
  matchMode: z.string().optional(),
  tolerance: z.number().optional(),
  precision: z.enum(SLIDER_PRECISIONS).optional(),
  items: z.array(sequenceItem).optional(),
  correctOrder: strings.optional(),
  slots: z.array(slot).optional(),
  leftItems: z.array(slot.extend({ label: z.string() })).optional(),
  hotspots: z.array(hotspot).optional(),
})

export const assignmentPublicValidator = z.strictObject({
  version: z.literal(2),
  id: assignmentId,
  quizzId: quizId,
  quizSubject: z.string(),
  className: z.string(),
  state: assignmentState,
  deadline,
  maxAttempts: attemptLimit,
  questionCount: count,
  roster: z.array(student),
})

export const assignmentVerdictValidator = z.strictObject({
  questionIndex: count,
  correct: z.boolean().nullable(),
  points: count.nullable(),
})

export const assignmentOutcomeValidator = z.strictObject({
  attemptId: positiveInt,
  number: positiveInt,
  score: count,
  maxScore: count,
  correctCount: count,
  partialCount: count,
  scoredCount: count,
  answeredCount: count,
  questionCount: count,
  submittedAt: timestamp,
  endedByDeadline: z.boolean(),
})

export const assignmentAttemptStateValidator = z.strictObject({
  attemptId: positiveInt,
  number: positiveInt,
  questions: z.array(assignmentSoloQuestionValidator),
  answers: z.array(assignmentVerdictValidator),
})

const answerInput = z.strictObject({
  answerId: z.number().optional(),
  answerIds: integers.optional(),
  answerText: z.string().optional(),
})

export const assignmentReviewValidator = z.strictObject({
  questions: z.array(assignmentReviewQuestionValidator),
  answers: z.array(assignmentVerdictValidator.extend({ answer: answerInput })),
})

const attemptAvailability = z.strictObject({
  attempts: z.strictObject({ used: count, max: attemptLimit }),
  canStart: z.boolean(),
  blockedReason: z.enum(["closed", "attempt_limit"]).nullable(),
  review: assignmentReviewValidator.nullable(),
})

export const assignmentStudentSessionValidator = attemptAvailability.extend({
  token: z.string().min(1),
  expiresAt: timestamp,
  student,
  state: assignmentState,
  deadline,
  showSolutions: z.boolean(),
  outcomes: z.array(assignmentOutcomeValidator),
  open: assignmentAttemptStateValidator.nullable(),
})

/** The same state without a new sign-in. Reading it changes nothing. */
export const assignmentStudentStateValidator = assignmentStudentSessionValidator.omit({
  token: true,
  expiresAt: true,
})

export const assignmentAnswerRequestValidator = answerInput.extend({
  attemptId: positiveInt,
  questionIndex: count,
})

export const assignmentAnswerResponseValidator = assignmentVerdictValidator.extend({
  stored: z.boolean(),
})

export const assignmentSubmitResponseValidator = attemptAvailability.extend({
  outcome: assignmentOutcomeValidator,
})

export const assignmentCreateRequestValidator = z.strictObject({
  id: assignmentId,
  quizzId: quizId,
  classId: positiveInt,
  deadline,
  maxAttempts: attemptLimit,
  showSolutions: z.boolean(),
})

export const assignmentPatchRequestValidator = z.strictObject({
  deadline: deadline.optional(),
  closeNow: z.literal(true).optional(),
  maxAttempts: attemptLimit.optional(),
  showSolutions: z.boolean().optional(),
}).refine(({ deadline, closeNow }) => deadline === undefined || closeNow === undefined, {
  message: "deadline and closeNow are mutually exclusive",
  path: ["closeNow"],
})

export const assignmentSummaryValidator = assignmentPublicValidator
  .omit({ version: true, roster: true })
  .extend({
    classId: positiveInt.nullable(),
    createdAt: timestamp,
    showSolutions: z.boolean(),
    maxScore: count,
    rosterCount: count,
    submittedCount: count,
    attemptCount: count,
  })

export const assignmentReportValidator = z.strictObject({
  assignment: assignmentSummaryValidator,
  questions: z.array(z.strictObject({
    index: count,
    title: z.string(),
    type: questionType,
    scored: z.boolean(),
  })),
  students: z.array(student.extend({
    active: z.boolean(),
    inClass: z.boolean(),
    lockedUntil: timestamp.nullable(),
    state: z.enum(["not_started", "started", "submitted"]),
    attemptsUsed: count,
    attempts: z.array(assignmentOutcomeValidator.extend({
      answers: z.array(assignmentVerdictValidator),
    })),
  })),
})

export type AssignmentPublic = z.output<typeof assignmentPublicValidator>
export type AssignmentStudentSession = z.output<typeof assignmentStudentSessionValidator>
export type AssignmentStudentState = z.output<typeof assignmentStudentStateValidator>
export type AssignmentOutcome = z.output<typeof assignmentOutcomeValidator>
export type AssignmentAttemptState = z.output<typeof assignmentAttemptStateValidator>
export type AssignmentVerdict = z.output<typeof assignmentVerdictValidator>
export type AssignmentAnswerRequest = z.input<typeof assignmentAnswerRequestValidator>
export type AssignmentAnswerResponse = z.output<typeof assignmentAnswerResponseValidator>
export type AssignmentSubmitResponse = z.output<typeof assignmentSubmitResponseValidator>
export type AssignmentReview = z.output<typeof assignmentReviewValidator>
export type AssignmentCreateRequest = z.input<typeof assignmentCreateRequestValidator>
export type AssignmentPatchRequest = z.input<typeof assignmentPatchRequestValidator>
export type AssignmentSummary = z.output<typeof assignmentSummaryValidator>
export type AssignmentReport = z.output<typeof assignmentReportValidator>

const jsonError = <const Code extends string>(status: number, code: Code) => ({
  status,
  code,
  body: z.strictObject({ error: z.literal(code) }),
})
const internal = jsonError(500, "internal")
const notFound = jsonError(404, "not_found")
const invalidRequest = jsonError(400, "invalid_request")
const loginRequired = jsonError(401, "login_required")
const unauthorized = jsonError(401, "unauthorized")
const closed = jsonError(409, "assignment_closed")
const limit = jsonError(409, "attempt_limit")
const dateAndLimitErrors = [jsonError(400, "deadline_in_past"), jsonError(400, "attempts_out_of_range")]
const managerErrors = [unauthorized, internal]
const noStore = { "cache-control": z.literal("no-store") }
const noBody = z.undefined()
const pathId = z.strictObject({ id: assignmentId })
const assignmentPath = "/api/assignment"
const childPath = `${assignmentPath}/:id`

export const assignmentRoutes = {
  get: {
    method: "GET", path: childPath, auth: "none", params: pathId, query: empty,
    request: noBody, status: 200, response: assignmentPublicValidator, headers: noStore,
    errors: [notFound, jsonError(429, "rate_limited"), internal],
  },
  login: {
    method: "POST", path: `${childPath}/login`, auth: "none", params: pathId, query: empty,
    request: student.pick({ studentId: true }).extend({ pin: z.string().min(1) }),
    status: 200, response: assignmentStudentSessionValidator, headers: noStore,
    errors: [
      invalidRequest, jsonError(403, "invalid"),
      {
        ...jsonError(429, "locked"),
        body: z.strictObject({ error: z.literal("locked"), retryAfterSeconds: positiveInt.max(300) }),
        headers: { "retry-after": z.string().regex(/^[1-9]\d*$/) },
      },
      notFound, internal,
    ],
  },
  session: {
    method: "GET", path: `${childPath}/session`, auth: "student-bearer", params: pathId, query: empty,
    request: noBody, status: 200, response: assignmentStudentStateValidator, headers: noStore,
    errors: [loginRequired, internal],
  },
  attempt: {
    method: "POST", path: `${childPath}/attempt`, auth: "student-bearer", params: pathId, query: empty,
    request: empty, status: 200, response: assignmentAttemptStateValidator,
    errors: [loginRequired, jsonError(409, "closed"), limit, internal],
  },
  answer: {
    method: "POST", path: `${childPath}/answer`, auth: "student-bearer", params: pathId, query: empty,
    request: assignmentAnswerRequestValidator, status: 200, response: assignmentAnswerResponseValidator,
    errors: [
      invalidRequest, loginRequired, jsonError(404, "attempt_not_found"),
      jsonError(409, "attempt_submitted"), closed, internal,
    ],
  },
  submit: {
    method: "POST", path: `${childPath}/submit`, auth: "student-bearer", params: pathId, query: empty,
    request: z.strictObject({ attemptId: positiveInt }), status: 200, response: assignmentSubmitResponseValidator,
    errors: [invalidRequest, loginRequired, notFound, closed, jsonError(409, "attempt_empty"), internal],
  },
  logout: {
    method: "POST", path: `${childPath}/logout`, auth: "optional-student-bearer", params: pathId, query: empty,
    request: empty, status: 204, response: noBody, errors: [],
  },
  create: {
    method: "POST", path: assignmentPath, auth: "manager", params: empty, query: empty,
    request: assignmentCreateRequestValidator, status: 200, response: assignmentSummaryValidator,
    errors: [
      invalidRequest, ...dateAndLimitErrors, notFound, jsonError(404, "quiz_not_found"),
      jsonError(404, "class_not_found"), jsonError(409, "class_inactive"),
      jsonError(409, "class_empty"), jsonError(409, "id_conflict"), ...managerErrors,
    ],
  },
  list: {
    method: "GET", path: assignmentPath, auth: "manager", params: empty,
    query: z.strictObject({ quizzId: quizId.optional() }),
    request: noBody, status: 200, response: z.strictObject({ assignments: z.array(assignmentSummaryValidator) }),
    errors: managerErrors,
  },
  results: {
    method: "GET", path: `${childPath}/results`, auth: "manager", params: pathId, query: empty,
    request: noBody, status: 200, response: assignmentReportValidator, errors: [notFound, ...managerErrors],
  },
  patch: {
    method: "PATCH", path: childPath, auth: "manager", params: pathId, query: empty,
    request: assignmentPatchRequestValidator, status: 200, response: assignmentSummaryValidator,
    errors: [invalidRequest, ...dateAndLimitErrors, notFound, ...managerErrors],
  },
  delete: {
    method: "DELETE", path: childPath, auth: "manager", params: pathId, query: empty,
    request: noBody, status: 204, response: noBody, errors: [notFound, ...managerErrors],
  },
  unlock: {
    method: "POST", path: `${childPath}/unlock`, auth: "manager", params: pathId, query: empty,
    request: student.pick({ studentId: true }), status: 204, response: noBody, errors: [notFound, ...managerErrors],
  },
} as const

export type AssignmentRoute = keyof typeof assignmentRoutes
export type AssignmentRequest<R extends AssignmentRoute> = z.input<(typeof assignmentRoutes)[R]["request"]>
export type AssignmentResponse<R extends AssignmentRoute> = z.output<(typeof assignmentRoutes)[R]["response"]>
export type AssignmentErrorBody = z.output<(typeof assignmentRoutes)[AssignmentRoute]["errors"][number]["body"]>

const textError = (status: number, code: string, message: string | RegExp = code) => ({
  status,
  code,
  body: typeof message === "string" ? z.literal(message) : z.string().regex(message),
})
const assetErrors = [
  textError(400, "invalid_asset_id", /^Invalid asset id: (contains forbidden characters|reserved keyword)$/),
  textError(429, "rate_limited", "Rate limit exceeded"),
]
const jsonExtractionErrors = [
  textError(400, "invalid_json", /^Failed to parse the request body as JSON:/),
  textError(413, "body_too_large", /length limit exceeded/i),
  textError(415, "unsupported_media_type", "Expected request with `Content-Type: application/json`"),
]
const invalidJsonFields = textError(422, "invalid_json_fields", /^Failed to deserialize the JSON body into the target type:/)
const quizMissing = textError(404, "quiz_not_found", "Quiz not found")
const assignmentOpen = textError(403, "assignment_open")
const quizPath = "/api/quizz/:id"
const soloDefaults = { auth: "optional-manager", params: z.strictObject({ id: quizId }), query: empty, status: 200 } as const
const soloAnswer = z.looseObject({
  questionIndex: count,
  answerId: answerInput.shape.answerId.nullable(),
  answerIds: answerInput.shape.answerIds.nullable(),
  answerText: answerInput.shape.answerText.nullable(),
})

// Section 4.4 keeps the existing Solo wire formats, including Klartext errors.
export const assignmentSoloRoutes = {
  solo: {
    ...soloDefaults, method: "GET", path: `${quizPath}/solo`, request: noBody,
    response: z.strictObject({
      subject: z.string(), questions: z.array(assignmentSoloQuestionValidator), studyAllowed: z.boolean(),
    }),
    errors: [...assetErrors, quizMissing, assignmentOpen],
  },
  checkAnswer: {
    ...soloDefaults, method: "POST", path: `${quizPath}/check-answer`, request: soloAnswer,
    response: z.strictObject({
      correct: z.boolean(), points: z.int32().optional(), accuracy: z.number().optional(),
      achievements: strings.optional(), poll: z.boolean().optional(), practice: z.boolean().optional(),
      partial: z.boolean().optional(), correctAnswer: z.string().optional(),
      dropPin: z.strictObject({
        imageUrl: z.string(), hotspots: z.array(hotspot), hotspotSpace: z.string().optional(),
        playerPin: coordinates.optional(),
      }).optional(),
    }),
    errors: [
      ...assetErrors, ...jsonExtractionErrors, invalidJsonFields, quizMissing, assignmentOpen,
      textError(400, "invalid_question_index"),
      textError(400, "invalid_answer_id", "Answer id must be an integer"),
    ],
  },
  soloScore: {
    ...soloDefaults, method: "POST", path: `${quizPath}/solo-score`,
    request: z.looseObject({
      playerName: z.string(), answers: z.array(soloAnswer.extend({ questionIndex: z.int32() })).nullish(),
      submissionId: z.uuid().nullish(), assignmentId: z.never().optional(), studentToken: z.never().optional(),
    }),
    response: z.strictObject({
      leaderboard: z.array(z.strictObject({
        playerName: z.string(), score: z.int32(), answeredAt: z.iso.datetime(),
      })),
      studyAllowed: z.boolean().optional(),
    }),
    errors: [
      ...assetErrors, ...jsonExtractionErrors, invalidJsonFields, assignmentOpen,
      textError(400, "assignment_not_supported"),
      textError(400, "player_name_required", "Player name is required"),
      textError(400, "player_name_too_short", "errors:auth.usernameTooShort"),
      textError(400, "player_name_too_long", /^Player name exceeds maximum length of \d+$/),
      textError(400, "invalid_player_name", "Player name contains an invalid character"),
      textError(400, "too_many_answers", /^Number of answers \(\d+\) exceeds number of questions \(\d+\)$/),
      textError(400, "invalid_answer_id", /^Answer id at index \d+ must be an integer$/),
      textError(400, "answer_text_too_long", /^Answer text at index \d+ exceeds maximum length of \d+$/),
      textError(404, "quiz_not_found", /^Quizz ".+" not found$/),
      textError(409, "submission_conflict", "Submission ID is already in use"),
      textError(500, "database_not_configured", "database not configured"),
      textError(500, "store_result_failed", "Failed to store result"),
      textError(500, "leaderboard_failed", "Failed to fetch leaderboard"),
    ],
  },
  practiceScore: {
    ...soloDefaults, method: "POST", path: `${quizPath}/practice-score`, request: z.json(),
    response: z.strictObject({
      leaderboard: z.tuple([]), message: z.literal("Practice score accepted (not ranked)"), mode: z.literal("practice"),
    }),
    errors: [...assetErrors, ...jsonExtractionErrors, assignmentOpen],
  },
  study: {
    ...soloDefaults, method: "GET", path: `${quizPath}/study`, request: noBody,
    response: z.strictObject({
      subject: z.string(), questions: z.array(assignmentReviewQuestionValidator), mode: z.literal("study"),
    }),
    errors: [
      ...assetErrors, quizMissing, assignmentOpen, textError(403, "study_denied"),
      textError(403, "game_live"), textError(500, "study_response_failed", "Failed to build study response"),
    ],
  },
} as const
