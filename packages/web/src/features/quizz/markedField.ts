import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { splitMarkdownMath } from "@razzoozle/web/components/Markdown"

export type FieldMark = { start: number; end: number } & (
  | { kind: "math"; tex: string }
  | { kind: "gap"; id: string }
)
export interface FieldState {
  value: string
  marks: readonly FieldMark[]
}
export interface FieldEdit {
  /** False once the field is gone or its text has changed: then this edit writes nothing. */
  readonly valid: boolean
  mark: FieldMark | null
  insertText(text: string): void
  insertFormula(tex: string): void
  markGap(id: string): void
  remove(): void
}
export const activeField: { current: { begin(): FieldEdit } | null } = { current: null }

// A literal opener without its closer would pair with a later formula. A word
// joiner between backslash and bracket parts them and shows nothing.
const openerWithoutCloser = /\\\((?![\s\S]*?\\\))/g
const parted = "\\\u2060("

export function toField(text: string): FieldState {
  let value = ""
  const marks: FieldMark[] = []
  for (const part of splitMarkdownMath(text)) {
    if (part.kind === "text") {
      value += part.text.replaceAll(parted, "\\(")
    } else if (part.kind === "literalMath") {
      value += part.raw
    } else {
      const start = value.length
      value += mathToPlain(part.raw)
      marks.push({ start, end: value.length, kind: "math", tex: part.tex })
    }
  }
  return { value, marks }
}

export function fromField({ value, marks }: FieldState, literal = (text: string) => text): string {
  let text = ""
  let offset = 0
  for (const mark of marks) {
    if (mark.kind !== "math") continue
    text += literal(value.slice(offset, mark.start)).replace(openerWithoutCloser, parted) + "\\(" + mark.tex + "\\)"
    offset = mark.end
  }
  return text + literal(value.slice(offset))
}

const shift = (mark: FieldMark, by: number): FieldMark =>
  ({ ...mark, start: mark.start + by, end: mark.end + by })

export function replaceRange(before: FieldState, start: number, end: number, insert: FieldState): FieldState {
  const delta = insert.value.length - (end - start)
  const marks = insert.marks.map(mark => shift(mark, start))
  const unpaired: number[] = []
  for (const mark of before.marks) {
    if (mark.end <= start) marks.push(mark)
    else if (mark.start >= end) marks.push(shift(mark, delta))
    else if (mark.kind === "gap") {
      if (mark.start < start && mark.end > end) marks.push({ ...mark, end: mark.end + delta })
      else if (mark.start < start) unpaired.push(mark.start)
      else if (mark.end > end) unpaired.push(mark.end + delta - 1)
    }
  }
  marks.sort((a, b) => a.start - b.start)
  let result: FieldState = { value: before.value.slice(0, start) + insert.value + before.value.slice(end), marks }
  // Removing either delimiter unwraps just that gap, even across a selection.
  for (const index of unpaired.reverse()) {
    result = replaceRange(result, index, index + 1, { value: "", marks: [] })
  }
  return result
}

export function moveMarks(before: FieldState, after: string, caret: number): FieldState {
  if (after === before.value) return before
  // Repeated characters on either side of the caret are not interchangeable.
  let end = before.value.length
  let last = after.length
  while (last > caret && end > 0 && before.value[end - 1] === after[last - 1]) {
    end--
    last--
  }
  let start = 0
  while (start < end && start < last && before.value[start] === after[start]) start++
  return replaceRange(before, start, end, { value: after.slice(start, last), marks: [] })
}
