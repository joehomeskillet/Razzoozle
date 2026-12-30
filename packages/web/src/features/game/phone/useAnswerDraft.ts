import { useState } from "react"
import { buildWortartenAnswer } from "../components/answers/buildWortartenAnswer"
import type { AnswerSubmitPayload } from "../components/answers/types"
import type { DraftValue, PhoneQuestion } from "./answers/types"

export function emptyDraft(q: PhoneQuestion): DraftValue {
  switch (q.type) {
    case "type-answer":
    case "word-cloud":
    case "brainstorm":
    case "mathematik":
      return ""
    case "multiple-select":
    case "sequencing":
    case "sentence-builder":
      return []
    case "fill-blank":
    case "matching":
    case "wortarten":
      return Array<null>(q.slotOptions?.length ?? q.matchItems?.length ?? q.tokens?.length ?? 0).fill(null)
    default:
      return null
  }
}

export function useAnswerDraft(q: PhoneQuestion, questionKey: string) {
  const [draft, setDraft] = useState(() => ({ questionKey, value: emptyDraft(q) }))
  // A replay can replace every array and time anchor without opening a new question.
  if (draft.questionKey !== questionKey) setDraft({ questionKey, value: emptyDraft(q) })
  return {
    value: draft.value,
    setValue: (value: DraftValue) => setDraft({ questionKey, value }),
  }
}

function hasIndices(v: DraftValue): v is number[] {
  return Array.isArray(v) && v.length > 0 && v.every((i) => i !== null && Number.isInteger(i) && i >= 0)
}

export function toPayload(q: PhoneQuestion, v: DraftValue): AnswerSubmitPayload | null {
  if (v === null) return null
  switch (q.type) {
    case "type-answer":
    case "word-cloud":
    case "brainstorm":
    case "mathematik": {
      if (typeof v !== "string" || !v.trim()) return null
      const text = q.type === "mathematik" ? v.trim().replace(",", ".") : v.trim()
      if (q.type === "mathematik" && !Number.isFinite(Number(text))) return null
      return { answerKey: -1, answerText: text }
    }
    case "drop-pin":
      return typeof v === "object" && !Array.isArray(v)
        ? { answerKey: -1, answerText: JSON.stringify(v) }
        : null
    case "wortarten": {
      if (!Array.isArray(v) || !v.length || v.length !== q.tokens?.length) return null
      const labels = v.map((index) => index === null ? null : q.posSet?.[index] ?? null)
      if (labels.some((label, i) => label === null && !q.disabledTokens?.includes(i))) return null
      return { answerKey: -1, answerText: JSON.stringify(buildWortartenAnswer(labels, q.disabledTokens)) }
    }
    case "multiple-select":
    case "fill-blank":
    case "matching":
    case "sentence-builder":
    case "sequencing": {
      if (!hasIndices(v)) return null
      if (q.type === "multiple-select") return { answerKey: -1, answerKeys: v }
      if (q.type === "fill-blank" || q.type === "matching") {
        const slots = q.type === "fill-blank" ? q.slotOptions : q.matchItems
        if (slots?.length !== v.length) return null
        return { answerKey: -1, answerText: JSON.stringify(v) }
      }
      const items = q.type === "sequencing" ? q.shuffledItems?.map((item) => item.id) : q.shuffledChunks
      if (items?.length !== v.length || new Set(v).size !== v.length || v.some((i) => i >= v.length)) return null
      const ordered = v.map((i) => items[i])
      return { answerKey: -1, answerText: q.type === "sequencing" ? JSON.stringify(ordered) : ordered.join(" ") }
    }
    default:
      return typeof v === "number" && Number.isFinite(v) ? { answerKey: v } : null
  }
}
