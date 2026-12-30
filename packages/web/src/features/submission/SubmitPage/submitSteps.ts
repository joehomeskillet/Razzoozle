import type { Question } from "@razzoozle/common/types/game"
import { decimalPlaces } from "@razzoozle/common/utils/slider"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import type { SubmitIssue } from "./submitAttempt"

export type SubmitStep = "type" | "question" | "right" | "wrong" | "content" | "scale" | "preview" | "name"

const fields = {
  choice: ["question", "right", "wrong"],
  "multiple-select": ["question", "right", "wrong"],
  boolean: ["question", "right"],
  "type-answer": ["question", "right"],
  slider: ["question", "right", "scale"],
  "sentence-builder": ["content"],
  poll: ["question", "content"],
  "micro-lesson": ["question", "content"],
  "word-cloud": ["question"],
  brainstorm: ["question"],
  confidence: ["question"],
} satisfies Partial<Record<QuestionTypeKey, SubmitStep[]>>

export type SubmitType = keyof typeof fields
export function isSubmitType(type: string): type is SubmitType {
  return Object.hasOwn(fields, type)
}

export function submitSteps(type: QuestionTypeKey): readonly SubmitStep[] {
  return ["type", ...fields[isSubmitType(type) ? type : "choice"], "preview", "name"]
}

export function stepOfIssue({ path, message }: SubmitIssue, question: Question): SubmitStep {
  const [root, field, index] = path
  if (root === "submittedBy" || root === "category") return "name"
  if (question.type === "sentence-builder") return "content"
  if (field === "min" || field === "max" || field === "step" || message === "errors:quizz.sliderCorrect") return "scale"
  if (field === "solutions" || field === "acceptedAnswers" || field === "correct" || field === "unit") return "right"
  if (field === "answers") {
    if (question.type === "poll" || question.type === "micro-lesson") return "content"
    return typeof index === "number" && question.solutions?.includes(index) ? "right" : "wrong"
  }
  return "question"
}

export function splitAnswers({ answers = [], solutions = [] }: Pick<Question, "answers" | "solutions">) {
  const right: string[] = []
  const wrong: string[] = []
  answers.forEach((value, index) => {
    if (value.trim()) (solutions.includes(index) ? right : wrong).push(value)
  })
  return { right, wrong }
}

export function suggestScale(correct: number) {
  const value = Math.abs(correct)
  const exponent = value ? Math.floor(Math.log10(value)) : 0
  const max = [1, 2, 5, 10].map(n => Number(`${n}e${exponent}`)).find(n => n > value)!
  return { min: correct < 0 ? -max : 0, max, step: Number(`1e-${decimalPlaces(correct)}`) }
}
