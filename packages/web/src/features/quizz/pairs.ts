import type { MatchingItem, Slot } from "@razzoozle/common/types/game"

type Items = readonly MatchingItem[]
export const MAX_OPTIONS = 12
export const MAX_PAIRS = 12

export function sharesOptions(items: Items): boolean {
  return items.every(({ options }) => options.length === items[0].options.length &&
    options.every((text, i) => text === items[0].options[i]))
}

// The type picker seeds a question with two empty radio options.
export function editablePairs(items: Items): Items {
  const first = items[0]
  if (items.length === 1 && first.correctIndex === 0 && first.options.length === 2 && first.options.every(text => !text)) {
    return [{ ...first, options: [], correctIndex: -1 }]
  }
  return items
}

export function addPair(input: Items): MatchingItem[] {
  const items = editablePairs(input)
  if (items.length >= MAX_PAIRS) return items.slice()
  return [...items, { label: "", options: items.at(-1)?.options ?? [], correctIndex: -1 }]
}

export function withoutOption<T extends Slot>(slot: T, index: number): T {
  return {
    ...slot,
    options: slot.options.filter((_, i) => i !== index),
    correctIndex: slot.correctIndex > index ? slot.correctIndex - 1 : slot.correctIndex,
  }
}

export function removePair(items: Items, pair: number): MatchingItem[] {
  const remaining = items.filter((_, i) => i !== pair)
  const index = items[pair].correctIndex
  if (index < 0 || !sharesOptions(items) || remaining.some(item => item.correctIndex === index)) return remaining
  return remaining.map(item => withoutOption(item, index))
}

export function setMatch(input: Items, pair: number, text: string, commit = false): MatchingItem[] {
  const items = editablePairs(input)
  const shared = sharesOptions(items)
  const { options, correctIndex } = items[pair]
  const used = shared && items.some((item, i) => i !== pair && item.correctIndex === correctIndex)
  const replace = correctIndex >= 0 && !used
  // A distractor can be the prefix of a new answer. Leave it available until blur.
  const existing = text.trim() ? options.findIndex((option, index) => index !== correctIndex && option === text &&
    (commit || shared && items.some((item, i) => i !== pair && item.correctIndex === index))) : -1
  if (options[correctIndex] === text && (!commit || !replace || existing < 0)) return items.slice()
  // A second term can point at the same answer. Drop only the answer it no longer uses.
  if (existing >= 0) {
    return items.map((item, i) => {
      if (!shared && i !== pair) return item
      const next = i === pair ? { ...item, correctIndex: existing } : item
      return replace ? withoutOption(next, correctIndex) : next
    })
  }
  const index = replace ? correctIndex : options.length
  if (index >= MAX_OPTIONS) return items.slice()
  const next = options.slice()
  next[index] = text
  return items.map((item, i) => {
    if (i === pair) return { ...item, options: next, correctIndex: index }
    return shared ? { ...item, options: next } : item
  })
}

export function setDistractor(input: Items, at: { pair: number | null; index: number }, text: string): MatchingItem[] {
  const items = editablePairs(input)
  const { pair, index } = at
  return items.map((item, i) => {
    if (pair !== null && i !== pair) return item
    if (index >= MAX_OPTIONS || index > item.options.length) return item
    const options = item.options.slice()
    options[index] = text
    return { ...item, options }
  })
}
