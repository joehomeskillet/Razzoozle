// Leaf module: answer color/label data + helpers.
// No component imports here so importers don't form an ESM cycle with
// constants.ts (which maps STATUS -> state components).

// Colors come from runtime theme CSS vars (--answer-1..4); see features/theme.
export const ANSWERS_COLORS = [
  "bg-answer-1 text-answer-text",
  "bg-answer-2 text-answer-text",
  "bg-answer-3 text-answer-text",
  "bg-answer-4 text-answer-text",
]

export const ANSWERS_LABELS = ["A", "B", "C", "D"]

export function answerColor(i: number): string {
  return ANSWERS_COLORS[i % ANSWERS_COLORS.length]
}

export function answerLabel(i: number): string {
  return ANSWERS_LABELS[i % ANSWERS_LABELS.length]
}

/**
 * Answer indices in the order the tiles are shown. A `displayOrder` that is not
 * a permutation of the answers would render tiles without an answer, so the
 * authored order is used instead.
 */
export function answerOrder(count: number, displayOrder?: number[]): number[] {
  const authored = Array.from({ length: count }, (_, i) => i)

  return displayOrder?.length === count &&
    authored.every((i) => displayOrder.includes(i))
    ? displayOrder
    : authored
}

// Shared "tile surface" className for answer containers (input / chip-zone / etc.)
// so every answer surface matches AnswerButton's ring+radius+shadow (design.md §3).
export const ANSWER_TILE_SURFACE =
  "border border-[var(--border-hairline)] rounded-[var(--radius-theme)] bg-white shadow-[var(--shadow-flat)]"
