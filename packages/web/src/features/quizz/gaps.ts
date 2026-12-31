import type { Slot } from "@razzoozle/common/types/game"
import { fromField, toField, type FieldMark, type FieldState } from "./markedField"
import { MAX_OPTIONS, withoutOption } from "./pairs"

const solution = (slot?: Slot) => slot?.options[slot.correctIndex]?.trim() ?? ""

export function toGaps(segments: readonly string[], ids: readonly string[], slots: readonly Slot[]): FieldState {
  let value = ""
  const marks: FieldMark[] = []
  function append(text: string) {
    const part = toField(text)
    for (const mark of part.marks) {
      marks.push({ ...mark, start: value.length + mark.start, end: value.length + mark.end })
    }
    value += part.value
  }

  slots.forEach((slot, i) => {
    append(segments[i] ?? "")
    const gap = { kind: "gap" as const, id: ids[i], start: value.length, end: 0 }
    marks.push(gap)
    value += "["
    append(slot.options[slot.correctIndex] ?? "")
    value += "]"
    gap.end = value.length
  })
  append(segments[slots.length] ?? "")
  return { value, marks }
}

export function readGaps(state: FieldState, slots: ReadonlyMap<string, Slot>) {
  const text = (start: number, end: number) => fromField({
    value: state.value.slice(start, end),
    marks: state.marks.filter(m => m.kind === "math" && start <= m.start && m.end <= end)
      .map(m => ({ ...m, start: m.start - start, end: m.end - start })),
  })

  const segments: string[] = []
  const choices = new Map<string, Slot>()
  let offset = 0
  for (const gap of state.marks) {
    if (gap.kind !== "gap") continue
    segments.push(text(offset, gap.start))
    const old = slots.get(gap.id)
    const options = old?.options.slice() ?? []
    const correctIndex = old?.correctIndex ?? 0
    options[correctIndex] = text(gap.start + 1, gap.end - 1)
    choices.set(gap.id, { options, correctIndex })
    offset = gap.end
  }
  segments.push(text(offset, state.value.length))

  const solutions = new Set([...choices.values()].map(solution).filter(Boolean))
  // A renamed solution keeps its new wording where it is a wrong choice of another gap.
  const renamed = new Map<string, string[]>()
  for (const [id, slot] of choices) {
    const previous = solution(slots.get(id))
    const current = solution(slot)
    if (previous && current && !solutions.has(previous)) {
      renamed.set(previous, [current, ...(renamed.get(previous) ?? [])])
    }
  }

  for (const [id, slot] of choices) {
    const correct = solution(slot)
    const previous = solution(slots.get(id))
    let next = slot
    for (let index = slot.options.length - 1; index >= 0; index--) {
      const value = slot.options[index].trim()
      if (index === slot.correctIndex) continue
      const options = next.options
      const successors = renamed.get(value)
      const wording = successors?.find(word => !options.some(text => text.trim() === word))
      const becameCorrect = value !== "" && value === correct && correct !== previous
      if (wording) {
        next = { ...next, options: options.map((text, i) => i === index ? wording : text) }
      } else if (successors || becameCorrect) {
        next = withoutOption(next, index)
      }
    }
    if (next === slot) continue
    if (next.options.length === 1) {
      // With one shared solution, keep an existing distinct choice so the question still saves.
      const alternatives = [...solutions, previous, ...slot.options]
      const fallback = alternatives.find(value => value.trim() && value.trim() !== correct)
      if (fallback) next.options.push(fallback)
    }
    choices.set(id, next)
  }
  return { segments, choices, solutions }
}

export function fromGaps(state: FieldState, slots: ReadonlyMap<string, Slot>): { segments: string[]; slots: Slot[] } {
  const { segments, choices, solutions } = readGaps(state, slots)
  const result = [...choices.values()]
  // Only build fallback choices for gaps that have no distractors of their own.
  for (const slot of result) {
    if (slot.options.length > 1) continue
    for (const solution of solutions) {
      if (slot.options.length >= MAX_OPTIONS) break
      if (!slot.options.some(text => text.trim() === solution)) slot.options.push(solution)
    }
  }
  return { segments, slots: result }
}
