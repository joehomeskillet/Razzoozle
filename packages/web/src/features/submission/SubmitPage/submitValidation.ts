import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { seededShuffle } from "@razzoozle/common/utils/seededShuffle"
import type { SubmitIssue } from "./submitAttempt"

export const NAME_INPUT_ID = "submit-submitted-by"

// Send only filled slots, even when there are too few. This lets Zod report
// missing answers and missing marks independently of the optional empty rows.
export function filledQuestion(q: Question): Question {
  if (q.type === "type-answer") return { ...q, acceptedAnswers: q.acceptedAnswers?.filter(a => a.trim()) }
  const result = dropEmptyAnswers(q)
  if (!result.answers?.some(a => !a.trim())) return result
  const answers = result.answers.filter(a => a.trim())
  const marked = result.solutions?.some(i => result.answers?.[i]?.trim())
  return { ...result, answers, solutions: marked ? [0] : [] }
}

export function mixAnswers(q: Question): Question {
  const { answers = [], solutions = [] } = filledQuestion(q)
  const order = seededShuffle(answers.map((_, i) => i), Math.random() * 2 ** 32)
  return { ...q, answers: order.map(i => answers[i]), solutions: solutions.map(i => order.indexOf(i)) }
}

export function resolveInvalidTarget(path: PropertyKey[], message: string) {
  if (path[0] === "submittedBy") return "name"
  if (path[1] === "question" || path[1] === "media" || message === "errors:quizz.questionEmpty") return "question"
  return "answers"
}

// Address the original editor row even after blank slots were dropped.
export function fieldIssues(issues: SubmitIssue[], q: Question, phone: boolean) {
  const fields = new Map<string, SubmitIssue>()
  for (const issue of issues) {
    const { message, path } = issue
    const [, field, index] = path
    const target = resolveInvalidTarget(path, message)
    let key = target === "name" ? "submittedBy" : String(field ?? "question")
    if (field === "chunks") key = "sentenceDraft"
    if (field === "step") key = "max"
    if (message === "errors:quizz.sliderCorrect" && q.min != null && q.max != null && q.correct != null) {
      if (q.min >= q.max) continue // Report the invalid range first.
      if (phone) key = q.correct < q.min ? "min" : "max"
    }
    if (field === "answers" || field === "acceptedAnswers") {
      const rows = q[field] ?? []
      const filled = rows.flatMap((text, i) => text.trim() ? [i] : [])
      const empty = rows.findIndex(text => !text.trim())
      const row = typeof index === "number" ? filled[index] : empty >= 0 ? empty : filled.length
      key += "." + (q.type === "micro-lesson" ? 0 : row)
    }
    if (!fields.has(key)) fields.set(key, { message, path: target === "name" ? ["submittedBy"] : ["question", ...key.split(".").map(p => /^\d+$/.test(p) ? Number(p) : p)] })
  }
  return fields
}
