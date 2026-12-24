import type { Question, QuestionType } from "@razzoozle/common/types/game"

export type QuestionTypeKey = QuestionType | "vokabelliste"

export type TypePatchOptions = {
  /** Labels for a true/false question in the active locale. */
  booleanAnswers?: [string, string]
}

/**
 * Fields a type transition may read. Keeps the pure function independent of
 * editor-only ids.
 */
interface CurrentQuestion {
  type?: QuestionTypeKey
  solutions?: number[]
  answers?: string[]
  min?: number
  max?: number
  correct?: number
  step?: number
  unit?: string
  bonus?: boolean
  acceptedAnswers?: string[]
  matchMode?: "exact" | "normalized" | "fuzzy"
  chunks?: string[]
  items?: Array<{ id?: string; label?: string }>
  correctOrder?: string[]
  segments?: string[]
  slots?: Array<{ options?: string[]; correctIndex?: number }>
  leftItems?: Array<{ label?: string; options?: string[]; correctIndex?: number }>
  hotspots?: Array<{ x: number; y: number; w: number; h: number }>
  sentence?: string
  tokens?: string[]
  posSet?: string[]
  disabledTokens?: number[]
  tolerance?: number
  decimals?: number
  question?: string
}

/**
 * Every type-specific payload field. A transition starts from this list set to
 * undefined and then writes only the fields the target type is allowed to keep.
 * Shared question text, media and timings are not in this list.
 */
const TYPE_FIELDS = [
  "answers",
  "solutions",
  "min",
  "max",
  "correct",
  "step",
  "unit",
  "acceptedAnswers",
  "matchMode",
  "chunks",
  "items",
  "correctOrder",
  "segments",
  "slots",
  "leftItems",
  "hotspots",
  "sentence",
  "tokens",
  "posSet",
  "disabledTokens",
  "tolerance",
  "decimals",
] as const

type TypeField = (typeof TYPE_FIELDS)[number]

const POS_SET = [
  "Nomen",
  "Verb",
  "Adjektiv",
  "Artikel",
  "Pronomen",
  "Adverb",
  "Präposition",
  "Konjunktion",
] as const

function clearedTypeFields(): Record<TypeField, undefined> {
  return {
    answers: undefined,
    solutions: undefined,
    min: undefined,
    max: undefined,
    correct: undefined,
    step: undefined,
    unit: undefined,
    acceptedAnswers: undefined,
    matchMode: undefined,
    chunks: undefined,
    items: undefined,
    correctOrder: undefined,
    segments: undefined,
    slots: undefined,
    leftItems: undefined,
    hotspots: undefined,
    sentence: undefined,
    tokens: undefined,
    posSet: undefined,
    disabledTokens: undefined,
    tolerance: undefined,
    decimals: undefined,
  }
}

function booleanSolutions(current: CurrentQuestion): number[] {
  const kept = current.solutions?.filter((solution) => solution < 2) ?? []
  return kept.length > 0 ? kept : [0]
}

function specificFields(
  current: CurrentQuestion,
  next: QuestionTypeKey,
  options?: TypePatchOptions,
): Partial<Question> {
  const labels = options?.booleanAnswers ?? ["Wahr", "Falsch"]

  switch (next) {
    case "boolean":
      return {
        type: "boolean",
        answers: [...labels],
        solutions: booleanSolutions(current),
      }
    case "slider":
      return {
        type: "slider",
        min: current.min ?? 0,
        max: current.max ?? 100,
        correct: current.correct ?? 50,
        step: current.step ?? 1,
        unit: current.unit ?? "",
      }
    case "poll":
    case "word-cloud":
    case "brainstorm":
    case "micro-lesson":
      return {
        type: next,
        answers: current.answers?.length ? current.answers : ["", ""],
        solutions: [],
        bonus: undefined,
      }
    case "multiple-select":
      return {
        type: "multiple-select",
        answers:
          current.answers && current.answers.length >= 2
            ? current.answers
            : ["", ""],
        solutions:
          current.solutions && current.solutions.length >= 2
            ? current.solutions
            : [0, 1],
      }
    case "type-answer":
      return {
        type: "type-answer",
        acceptedAnswers: current.acceptedAnswers ?? [],
        matchMode: current.matchMode ?? "normalized",
      }
    case "sentence-builder":
      return { type: "sentence-builder", chunks: ["", ""] }
    case "sequencing":
      return { type: "sequencing", items: [], correctOrder: [] }
    case "mathematik":
      return { type: "mathematik", correct: 0, tolerance: 0.1, decimals: 2 }
    case "wortarten":
      return {
        type: "wortarten",
        sentence: "",
        tokens: [],
        posSet: [...POS_SET],
      }
    case "fill-blank":
      return {
        type: "fill-blank",
        segments: ["", ""],
        slots: [{ options: ["", ""], correctIndex: 0 }],
      }
    case "matching":
      return {
        type: "matching",
        leftItems: [{ label: "", options: ["", ""], correctIndex: 0 }],
      }
    case "drop-pin":
      return {
        type: "drop-pin",
        hotspots: [{ x: 0.25, y: 0.25, w: 0.25, h: 0.25 }],
      }
    case "confidence":
      return { type: "confidence", bonus: undefined }
    case "vokabelliste":
      return {
        type: "vokabelliste" as QuestionType,
        question: "",
      }
    default:
      return {
        type: "choice",
        answers: current.answers?.length ? current.answers : ["", ""],
        solutions: current.solutions?.length ? current.solutions : [0],
      }
  }
}

/** Full target projection, including fields the target type must drop. */
function projectType(
  current: CurrentQuestion,
  next: QuestionTypeKey,
  options?: TypePatchOptions,
): Partial<Question> {
  return {
    ...clearedTypeFields(),
    ...specificFields(current, next, options),
  }
}

/**
 * Patch applied when the teacher picks a question type.
 * The same type is a no-op so re-selecting it cannot reset drafts.
 * Any other type keeps only that type's fields; everything else is cleared.
 */
export function buildTypePatch(
  current: CurrentQuestion,
  next: QuestionTypeKey,
  options?: TypePatchOptions,
): Partial<Question> {
  if (current.type === next) return {}
  return projectType(current, next, options)
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a == null || b == null) return false
  if (typeof a !== "object" || typeof b !== "object") return false
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Empty means the teacher has not entered content.
 * Blank strings, empty arrays and blank slot templates (a correctIndex alone)
 * do not count. The number 0 does: a slider minimum of 0 is real input.
 * `false` is the unchecked default of the bonus/practice flags.
 */
function isValueEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === "string") return value.trim() === ""
  if (typeof value === "boolean") return value === false
  if (typeof value === "number") return false
  if (Array.isArray(value)) {
    return value.length === 0 || value.every((entry) => isValueEmpty(entry))
  }
  if (typeof value === "object") {
    return Object.entries(value).every(([key, entry]) => {
      if (key === "correctIndex" || key === "id") return true
      return isValueEmpty(entry)
    })
  }
  return false
}

/**
 * Fields whose teacher-entered content the patch would discard.
 * A value counts when it is non-empty and it is not the untouched default of
 * the current type. Replacing it with a different default is still a loss.
 */
export function getClearedNonEmptyFields(
  current: CurrentQuestion,
  patch: Partial<Question>,
  options?: TypePatchOptions,
): string[] {
  const seed = current.type ? projectType({}, current.type, options) : null
  const cleared: string[] = []

  for (const key of Object.keys(patch)) {
    if (key === "type") continue
    const prev = current[key as keyof CurrentQuestion]
    const next = patch[key as keyof Question]
    if (sameValue(prev, next)) continue
    if (isValueEmpty(prev)) continue
    if (seed && sameValue(prev, seed[key as keyof Question])) continue
    cleared.push(key)
  }

  return cleared
}
