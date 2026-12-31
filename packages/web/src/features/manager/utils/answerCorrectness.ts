import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { PlayerAnswerRecord, QuestionResult } from "@razzoozle/common/types/game"
import { fillBlankSpace } from "@razzoozle/web/features/game/utils/fill-blank-spacing"
import { formatGameSolution } from "@razzoozle/web/features/game/utils/score"
import { matchAnswer, normalizeText } from "@razzoozle/web/features/game/utils/text-match"
import type { TFunction } from "i18next"

const parseAnswer = (text?: string | null): unknown => {
  if (!text) return undefined

  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export const parseDropPin = (text: PlayerAnswerRecord["answerText"]) => {
  const point = parseAnswer(text)
  if (typeof point !== "object" || !point || !("x" in point) || !("y" in point)) return undefined

  const { x, y } = point
  if (typeof x === "number" && typeof y === "number" && x >= 0 && x <= 1 && y >= 0 && y <= 1) {
    return { x, y }
  }
}

export const formatDropPinCoordinates = (text: PlayerAnswerRecord["answerText"]): string => {
  const point = parseDropPin(text)
  return point ? `${Math.round(point.x * 100)} % / ${Math.round(point.y * 100)} %` : ""
}

const matchesOrder = (submitted: unknown, expected: unknown[]): boolean =>
  Array.isArray(submitted) && submitted.length === expected.length &&
  expected.every((value, i) => submitted[i] === value)

const wordClasses = (question: QuestionResult) =>
  (question.solutions ?? []).map((id) => question.posSet?.[id])

// Use the saved verdict when present. Older results contain only the submission.
export const isAnswerCorrect = (
  question: QuestionResult,
  pa: PlayerAnswerRecord,
): boolean => {
  if (isUnscoredQuestionType(question.type)) {
    return false
  }

  if (typeof pa.correct === "boolean") return pa.correct

  const { answerText } = pa
  switch (question.type) {
    case "mathematik": {
      if (!answerText || question.correct == null || question.tolerance == null) return false

      const decimal = answerText.replaceAll(",", ".")
      // Rust accepts decimal/exponent notation without whitespace, not JS radix prefixes.
      if (decimal !== decimal.trim() || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(decimal)) return false

      const number = Number(decimal)
      if (!Number.isFinite(number) || !Number.isFinite(question.correct)) return false

      const { correct, tolerance } = question
      const diff = Math.abs(number - correct)
      // Match the Rust rounding allowance for a positive tolerance.
      const margin = Math.min(
        2 * Number.EPSILON * Math.max(Math.abs(number), Math.abs(correct)),
        tolerance * 1e-6,
      )
      return diff <= tolerance || (tolerance > 0 && diff - tolerance <= margin)
    }
    case "sentence-builder":
      return answerText != null && !!question.chunks?.length &&
        normalizeText(answerText) === normalizeText(question.chunks.join(" "))
    case "fill-blank":
    case "matching": {
      const slots = question.type === "fill-blank" ? question.slots : question.leftItems
      return !!slots?.length && matchesOrder(parseAnswer(answerText), slots.map((slot) => slot.correctIndex))
    }
    case "sequencing":
      return question.correctOrder != null &&
        matchesOrder(answerText == null ? pa.answerOrder : parseAnswer(answerText), question.correctOrder)
    case "wortarten": {
      const submitted = parseAnswer(answerText)
      const expected = wordClasses(question)
      if (!Array.isArray(submitted) || submitted.length !== expected.length ||
          !submitted.every((wordClass) => typeof wordClass === "string") ||
          expected.some((wordClass) => wordClass == null)) return false

      const active = expected.flatMap((_, i) => question.disabledTokens?.includes(i) ? [] : [i])
      return active.length > 0 && active.every((i) => submitted[i] === expected[i])
    }
    case "drop-pin": {
      const point = parseDropPin(answerText)
      if (!point) return false

      const { x, y } = point
      return (question.hotspots ?? []).some((zone) =>
        x >= zone.x && x <= zone.x + zone.w && y >= zone.y && y <= zone.y + zone.h,
      )
    }
  }

  if (question.type === "type-answer") {
    if (!pa.answerText) {
      return false
    }

    return matchAnswer(
      pa.answerText,
      question.acceptedAnswers ?? [],
      question.matchMode ?? "normalized",
    )
  }

  if (question.type === "multiple-select") {
    if (!pa.answerIds || pa.answerIds.length === 0) {
      return false
    }

    // Older questions can list a solution twice. Rust compares sets as well.
    const solutions = new Set(question.solutions)
    const selected = new Set(pa.answerIds)

    return selected.size === solutions.size && [...solutions].every((s) => selected.has(s))
  }

  if (pa.answerId === null) {
    return false
  }

  // Slider threshold computed inline from question min/max/step
  if (question.type === "slider" && question.min != null && question.max != null) {
    const threshold = Math.max(
      question.step ?? 0,
      (question.max - question.min) * 0.05,
    )
    if (question.correct != null) {
      // Same f64 margin as eval.rs: 0.4 - 0.3 is slightly larger than 0.1, and
      // the error grows with the operands. Capped below half a step so that it
      // never reaches the next value on the grid.
      const margin = Math.min(
        2 *
          Number.EPSILON *
          (Math.abs(pa.answerId) + Math.abs(question.correct) + threshold),
        question.step ? question.step * 0.45 : Infinity,
      )

      return Math.abs(pa.answerId - question.correct) <= threshold + margin
    }
  }

  return (question.solutions ?? []).includes(pa.answerId)
}

export const resultAnswerOptions = (question: QuestionResult, t: TFunction) =>
  question.type === "confidence"
    ? [t("game:confidence.high"), t("game:confidence.medium"), t("game:confidence.low")]
    : question.answers

// Screens pass their number format. The CSV export passes none: its cells stay machine readable.
type NumberFormat = (value: number) => string

const withUnit = (value: string | number, unit?: string, format?: NumberFormat) => {
  const text = format ? formatGameSolution(value, format) : String(value)
  return unit ? `${text} ${unit}` : text
}

const slotOption = (options: string[], selected: unknown) =>
  (typeof selected === "number" && Number.isInteger(selected) ? options[selected] : undefined) ?? "—"

const formatSlots = (question: QuestionResult, selected: unknown[]): string => {
  if (question.type === "matching") {
    return question.leftItems?.map(({ label, options }, i) =>
      `${label} → ${slotOption(options, selected[i])}`,
    ).join("; ") ?? ""
  }

  const answers = question.slots?.map(({ options }, i) =>
    slotOption(options, selected[i]),
  ) ?? []
  const { segments } = question
  if (segments?.length === answers.length + 1) {
    return segments.map((text, i) => {
      if (i === answers.length) return text

      return text + fillBlankSpace(text, "before") + answers[i] + fillBlankSpace(segments[i + 1], "after")
    }).join("").replace(/\s+/g, " ").trim()
  }

  return answers.join("; ")
}

const formatWordClasses = (question: QuestionResult, classes: unknown[]) =>
  classes.flatMap((wordClass, i) => {
    if (question.disabledTokens?.includes(i) || typeof wordClass !== "string" || !wordClass) return []

    const token = question.tokens?.[i]
    return [token ? `${token} – ${wordClass}` : wordClass]
  }).join("; ")

const formatSequence = (question: QuestionResult, order: unknown[]) => {
  const labels = new Map(question.items?.map(({ id, label }) => [id, label]))
  return order.map((id) => typeof id === "string" ? labels.get(id) ?? "—" : "—").join(" → ")
}

export const formatResultAnswer = (question: QuestionResult, pa: PlayerAnswerRecord, t: TFunction, correct: boolean, format?: NumberFormat): string => {
  if (question.type === "micro-lesson") return pa.answerId != null ? t("game:microLesson.done") : ""

  if (pa.answerText != null || (question.type === "sequencing" && pa.answerOrder?.length)) {
    switch (question.type) {
      case "mathematik":
        return withUnit(pa.answerText ?? "", question.unit, format)
      case "fill-blank":
      case "matching":
      case "wortarten":
      case "sequencing": {
        const selected = pa.answerText == null ? pa.answerOrder : parseAnswer(pa.answerText)
        if (!Array.isArray(selected)) return ""

        if (question.type === "sequencing") return formatSequence(question, selected)
        if (question.type === "wortarten") return formatWordClasses(question, selected)
        return formatSlots(question, selected)
      }
      case "drop-pin":
        return t(correct ? "game:dropPin.correct" : "game:dropPin.incorrect")
      default:
        return pa.answerText ?? ""
    }
  }

  const options = resultAnswerOptions(question, t)
  if (pa.answerIds?.length) return pa.answerIds.map((id) => options?.[id] ?? id).join("; ")
  if (pa.answerId === null || (pa.answerId === -1 && question.type !== "slider")) return ""
  if (question.type === "slider") return withUnit(pa.answerId, question.unit, format)

  return String(options?.[pa.answerId] ?? pa.answerId)
}

export const formatResultSolution = (question: QuestionResult, format?: NumberFormat): string => {
  switch (question.type) {
    case "mathematik":
      return question.correct == null ? "" : withUnit(question.correct, question.unit, format)
    case "sentence-builder":
      return question.chunks?.join(" ") ?? ""
    case "fill-blank":
      return formatSlots(question, question.slots?.map((slot) => slot.correctIndex) ?? [])
    case "matching":
      return formatSlots(question, question.leftItems?.map((item) => item.correctIndex) ?? [])
    case "wortarten":
      return formatWordClasses(question, wordClasses(question))
    case "sequencing":
      return formatSequence(question, question.correctOrder ?? [])
    default:
      return ""
  }
}
