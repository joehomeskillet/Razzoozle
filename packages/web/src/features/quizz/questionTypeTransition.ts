import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question, QuestionType } from "@razzoozle/common/types/game"

const normalizeBooleanLabel = (text: string) => text.trim().toLowerCase()

/**
 * `quizz:boolean` labels of every locale, kept here so the editor does not
 * load all six quizz bundles. A test checks them against the locale files.
 */
export const BOOLEAN_LOCALE_LABELS: Record<string, { true: string; false: string }> = {
  de: { true: "Wahr", false: "Falsch" },
  en: { true: "True", false: "False" },
  es: { true: "Verdadero", false: "Falso" },
  fr: { true: "Vrai", false: "Faux" },
  it: { true: "Vero", false: "Falso" },
  zh: { true: "正确", false: "错误" },
}

const BOOLEAN_TRUE_LABELS = new Set(
  Object.values(BOOLEAN_LOCALE_LABELS).map((entry) => normalizeBooleanLabel(entry.true)),
)

const BOOLEAN_FALSE_LABELS = new Set(
  Object.values(BOOLEAN_LOCALE_LABELS).map((entry) => normalizeBooleanLabel(entry.false)),
)

export type QuestionTypeKey = QuestionType | "vokabelliste"

/**
 * Word pairs typed into a vocabulary list. They live on the editor question
 * until they become questions, so slides, drafts and type changes keep them.
 */
export interface VokabelDraft {
  rows: Array<{ word: string; translation: string }>
  direction: "word-to-translation" | "translation-to-word"
}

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
  hotspotSpace?: "image" | "frame"
  vokabel?: VokabelDraft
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
  "hotspotSpace",
  "vokabel",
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
    hotspotSpace: undefined,
    vokabel: undefined,
  }
}

function numberOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

/**
 * Marked answers that still exist among `answerCount` answers.
 * The solutions of a word-class question index its posSet, not answers.
 */
function keptSolutions(current: CurrentQuestion, answerCount: number): number[] {
  if (current.type === "wortarten") return []
  return [...new Set(current.solutions)].filter((solution) => solution >= 0 && solution < answerCount)
}

function matchBooleanLabel(
  text: string | undefined,
  labels: readonly [string, string],
): 0 | 1 | undefined {
  const normalized = text ? normalizeBooleanLabel(text) : ""
  if (!normalized) return undefined
  if (normalized === normalizeBooleanLabel(labels[0]) || BOOLEAN_TRUE_LABELS.has(normalized)) {
    return 0
  }
  if (normalized === normalizeBooleanLabel(labels[1]) || BOOLEAN_FALSE_LABELS.has(normalized)) {
    return 1
  }
  return undefined
}

/**
 * Choice and true/false have exactly one correct answer. Saving drops blank
 * answers, so a marked answer with text goes before a marked blank one.
 * For true/false, match marked answer text against boolean labels first; fall
 * back to the previous index only if that answer had no text, else first.
 */
function singleSolution(
  current: CurrentQuestion,
  answers: string[],
  booleanLabels?: readonly [string, string],
): number[] {
  if (booleanLabels) {
    if (current.type === "wortarten") return [0]
    const currentAnswers = current.answers ?? []
    for (const index of keptSolutions(current, currentAnswers.length)) {
      const matched = matchBooleanLabel(currentAnswers[index], booleanLabels)
      if (matched !== undefined) return [matched]
    }
    const fallback = keptSolutions(current, booleanLabels.length)[0]
    return [fallback !== undefined && !currentAnswers[fallback]?.trim() ? fallback : 0]
  }
  const kept = keptSolutions(current, answers.length)
  return [kept.find((solution) => answers[solution].trim() !== "") ?? kept[0] ?? 0]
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
        solutions: singleSolution(current, labels, labels),
      }
    case "slider": {
      const min = numberOr(current.min, 0)
      let max = numberOr(current.max, 100)
      if (max <= min) max = min + 1
      let step = numberOr(current.step, 1)
      if (step <= 0) step = 1
      let correct = numberOr(current.correct, 50)
      if (correct < min || correct > max) correct = min
      return {
        type: "slider",
        min,
        max,
        correct,
        step,
        unit: current.unit ?? "",
      }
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
    case "multiple-select": {
      const answers =
        current.answers && current.answers.length >= 2
          ? current.answers
          : ["", ""]
      return {
        type: "multiple-select",
        answers,
        // Fewer than two cannot be saved: the teacher marks what is missing.
        solutions: keptSolutions(current, answers.length),
      }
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
        // The square the editor draws before the first gesture is display-only.
        // It is not a hit zone until the teacher draws, types, or adds one.
        hotspotSpace: "image",
      }
    case "confidence":
      return { type: "confidence", bonus: undefined }
    case "vokabelliste":
      return {
        type: "vokabelliste" as QuestionType,
        question: "",
      }
    default: {
      const answers = current.answers?.length ? current.answers : ["", ""]
      return {
        type: "choice",
        answers,
        solutions: singleSolution(current, answers),
      }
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
 * Blank strings, empty arrays, blank slot templates (a correctIndex alone) and
 * a word list without words (a direction alone) do not count.
 * The number 0 does: a slider minimum of 0 is real input.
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
      if (key === "correctIndex" || key === "id" || key === "direction") return true
      return isValueEmpty(entry)
    })
  }
  return false
}

/**
 * True when every type field is still the empty draft for this type.
 * The seed exception (for example solutions [0]) applies only then.
 * A written answer makes the draft filled, even if the solution index is still [0].
 */
function isUntouchedDraft(current: CurrentQuestion, seed: Partial<Question>): boolean {
  for (const key of TYPE_FIELDS) {
    const prev = current[key]
    if (prev === undefined || isValueEmpty(prev)) continue
    if (sameValue(prev, seed[key as keyof Question])) continue
    return false
  }
  return true
}

/**
 * Fields whose teacher-entered content the patch would discard.
 * A value counts when it is non-empty and, on an empty draft, it is not the
 * untouched default of the current type. On a filled question a solution that
 * still equals the default is still a loss when the patch changes it.
 */
export function getClearedNonEmptyFields(
  current: CurrentQuestion,
  patch: Partial<Question>,
  options?: TypePatchOptions,
): string[] {
  // A new question has no type yet. It is the choice default, including solutions [0].
  // Multiple-select takes that [0] over from it.
  const seed = projectType({ solutions: [0] }, current.type ?? "choice", options)
  const untouched = isUntouchedDraft(current, seed) &&
    (current.type !== "mathematik" || isValueEmpty(current.question))
  // The answers of a true/false statement are always the seed labels, so a
  // written statement is what makes its marked solution the teacher's own.
  const writtenStatement = current.type === "boolean" && !isValueEmpty(current.question)
  const cleared: string[] = []

  for (const key of Object.keys(patch)) {
    if (key === "type") continue
    const prev = current[key as keyof CurrentQuestion]
    const next = patch[key as keyof Question]
    if (sameValue(prev, next)) continue
    if (isValueEmpty(prev)) continue
    if (
      untouched &&
      !(writtenStatement && key === "solutions") &&
      sameValue(prev, seed[key as keyof Question])
    ) {
      continue
    }
    cleared.push(key)
  }

  return cleared
}

/** Fields that may remain on a saved question of this type. Missing type is choice. */
const ALLOWED_BY_TYPE: Record<string, readonly TypeField[]> = {
  choice: ["answers", "solutions"],
  boolean: ["answers", "solutions"],
  slider: ["min", "max", "correct", "step", "unit"],
  poll: ["answers"],
  "word-cloud": ["answers"],
  brainstorm: ["answers"],
  "micro-lesson": ["answers"],
  confidence: [],
  "multiple-select": ["answers", "solutions"],
  "type-answer": ["acceptedAnswers", "matchMode"],
  "sentence-builder": ["chunks"],
  sequencing: ["items", "correctOrder"],
  mathematik: ["correct", "tolerance", "decimals", "unit"],
  wortarten: ["sentence", "tokens", "posSet", "disabledTokens", "solutions"],
  "fill-blank": ["segments", "slots"],
  matching: ["leftItems"],
  "drop-pin": ["hotspots", "hotspotSpace"],
  vokabelliste: [],
}

/**
 * Copy of a question that keeps shared fields and only the target type's fields.
 * Catalog insert, AI apply and save all use this so hidden leftovers cannot block Zod.
 */
export function projectQuestionForSave<T extends object>(question: T): T {
  const record = question as Record<string, unknown>
  const type = typeof record.type === "string" ? record.type : "choice"
  const allowed = new Set<string>(ALLOWED_BY_TYPE[type] ?? ALLOWED_BY_TYPE.choice)
  const next: Record<string, unknown> = { ...record }
  for (const key of TYPE_FIELDS) {
    if (!allowed.has(key)) delete next[key]
  }
  if (isUnscoredQuestionType(type as QuestionType)) {
    delete next.bonus
    delete next.practice
  }
  return next as T
}

/**
 * Merge patch for an existing editor question. Disallowed type fields are
 * explicit undefined so a shallow merge drops them. The editor id is kept.
 */
export function projectQuestionForMerge(question: object): Partial<Question> {
  const projected = projectQuestionForSave(question) as Record<string, unknown>
  const patch: Record<string, unknown> = { ...projected }
  delete patch.id
  for (const key of TYPE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(projected, key)) patch[key] = undefined
  }
  return patch
}
