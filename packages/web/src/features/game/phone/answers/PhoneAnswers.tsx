import { QUESTION_TYPES, type QuestionType } from "@razzoozle/common/constants"
import { lazy, Suspense, useMemo, type ComponentType, type JSX } from "react"
import { AnswerBoard } from "../PhoneQuestionBoard"
import type { PhoneAnswerProps } from "./types"

type Field = ComponentType<PhoneAnswerProps>

const choice = () => import("./ChoiceTiles").then(module => module.ChoiceTiles)
const text = () => import("./TextField").then(module => module.TextField)

const FIELDS: Record<QuestionType, () => Promise<Field>> = {
  choice,
  boolean: choice,
  poll: choice,
  "multiple-select": () => import("./MultiTiles").then(module => module.MultiTiles),
  slider: () => import("./SliderBoard").then(module => module.SliderBoard),
  "type-answer": text,
  "word-cloud": text,
  brainstorm: text,
  mathematik: () => import("./NumberField").then(module => module.NumberField),
  matching: () => import("./MatchSteps").then(module => module.MatchSteps),
  "fill-blank": () => import("./BlankSteps").then(module => module.BlankSteps),
  wortarten: () => import("./WordClassSteps").then(module => module.WordClassSteps),
  sequencing: () => import("./OrderTiles").then(module => module.OrderTiles),
  "sentence-builder": () => import("./SentenceTiles").then(module => module.SentenceTiles),
  "drop-pin": () => import("./PinMap").then(module => module.PinMap),
  confidence: () => import("./ConfidenceRows").then(module => module.ConfidenceRows),
  "micro-lesson": () => import("./MicroLesson").then(module => module.MicroLesson),
}

const loaded = new Map<QuestionType, Field>()

/** Loads a field ahead of its question, so that the answers are there when the clock starts. */
export async function loadAnswerField(type: QuestionType = "choice"): Promise<Field> {
  const field = await FIELDS[type]()
  loaded.set(type, field)
  return field
}

const waiting = new Map(QUESTION_TYPES.map(type =>
  [type, lazy(async () => ({ default: await loadAnswerField(type) }))]))

/** The answer field of a question. It is loaded when its type first comes up. */
export function PhoneAnswers(props: PhoneAnswerProps): JSX.Element {
  const { type = "choice" } = props.question
  // Chosen once per question type: another component in its place would lose what it holds.
  const Field = useMemo(() => loaded.get(type) ?? waiting.get(type)!, [type])
  return (
    <Suspense fallback={<AnswerBoard />}>
      <Field {...props} />
    </Suspense>
  )
}
