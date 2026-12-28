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
  "rounded-theme border border-hairline bg-surface shadow-flat"

/** Tap feedback of tiles and chips. CSS only: ~200 phones share the hot path. */
export const PRESS_FEEDBACK =
  "transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"

/** Word and item chips of the sorting boards. */
export const ANSWER_CHIP =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-theme border border-hairline px-3 py-2 text-base font-medium sm:px-4 sm:py-3 md:text-lg lg:text-stage-label"

/** Title of a host or projector screen (design.md §4). */
export const STAGE_TITLE =
  "max-w-full text-center text-3xl font-bold wrap-anywhere hyphens-auto text-balance text-game-fg max-lg:leading-tight md:text-5xl lg:text-stage-title"

// About one line of a stage title.
const STAGE_LINE_CHARS = 50

/** A line that ends in a hard Markdown break takes its whole width. */
const stageQuestionLength = (question: string) =>
  question.split(/(?:\\| {2,})\r?\n/).reduce(
    (length, line) => Math.ceil(length / STAGE_LINE_CHARS) * STAGE_LINE_CHARS + Math.max(1, line.length), 0)

/**
 * Font size of the question for the parent of its `h2`. A long question, or one
 * beside a picture, gives way before an answer leaves the projector.
 */
export const stageQuestionSize = (question: string, hasMedia = false) => {
  const length = stageQuestionLength(question)
  if (length > 450) return "md:[&>h2]:text-stage-label"
  // Nine short lines need a little less on a low projector.
  if (length > 400) return "md:[&>h2]:text-[clamp(min(1.5rem,3.55vh),3.2vh,3.5rem)]"
  if (length > 300) return "md:[&>h2]:text-[clamp(1.5rem,3.2vh,3.5rem)]"
  if (length > 180) return "md:[&>h2]:text-[clamp(2rem,4.2vh,4.5rem)]"

  return hasMedia || length > 100 ? "md:[&>h2]:text-[clamp(2rem,4.8vh,5rem)]" : ""
}

/** Message under a field, with an AlertTriangle so that colour is not the only sign. */
export const FIELD_ERROR =
  "mt-2 flex items-center gap-2 rounded-lg bg-state-wrong-soft px-3 py-2 text-sm font-medium text-field-ink"
