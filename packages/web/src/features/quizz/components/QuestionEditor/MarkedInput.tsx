import { fieldClasses } from "@razzoozle/web/components/Input"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import { twMerge } from "@razzoozle/web/utils/twMerge"
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react"
import { activeField, moveMarks, replaceRange, toField, type FieldEdit, type FieldMark, type FieldState } from "../../markedField"

type Field = HTMLInputElement | HTMLTextAreaElement
export interface FieldAttributes extends Omit<TextareaHTMLAttributes<Field>, "value" | "defaultValue" | "onChange" | "children"> {
  multiline?: boolean
  ref?: Ref<Field>
}
interface Props extends FieldAttributes {
  state: FieldState
  onState: (state: FieldState) => void
  preview: ReactNode
}

type Step = { state: FieldState; start: number; end: number }
const selection = (field: Field) => ({ start: field.selectionStart!, end: field.selectionEnd! })

function sameState(a: FieldState, b: FieldState) {
  return a === b || (a.value === b.value && a.marks.length === b.marks.length && a.marks.every((mark, i) => {
    const other = b.marks[i]!
    return mark.start === other.start && mark.end === other.end && (mark.kind === "math"
      ? other.kind === "math" && mark.tex === other.tex
      : other.kind === "gap" && mark.id === other.id)
  }))
}

// Normalize pasted markup and a closing delimiter typed one character at a time.
function readStep(before: FieldState, field: Field): Step {
  let { start, end } = selection(field)
  let state = moveMarks(before, field.value, start)
  if (state.value.length < field.value.length && state.value.slice(0, start) !== field.value.slice(0, start)) {
    start--
    end--
  }
  if (state.value.includes("\\(")) {
    const parsed = toField(state.value)
    for (const mark of parsed.marks) {
      if (mark.kind !== "math") continue
      const last = mark.start + mark.tex.length + 4
      const offset = (at: number) => at < mark.start ? at : mark.end + Math.max(0, at - last)
      state = replaceRange(state, mark.start, last, toField("\\(" + mark.tex + "\\)"))
      start = offset(start)
      end = offset(end)
    }
  }
  return { state, start, end }
}

function bindField(field: Field, initial: FieldState, publish: (state: FieldState) => void) {
  const history: Step[] = [{ state: initial, ...selection(field) }]
  let position = 0
  let pending: FieldState | undefined
  let composing = false
  let normalizing = false

  function remember() {
    if (!pending && !composing) Object.assign(history[position]!, selection(field))
  }

  function write(left: number, right: number, value: string) {
    field.setSelectionRange(left, right)
    const doc = field.ownerDocument
    if (doc.activeElement !== field || !doc.execCommand?.("insertText", false, value)) {
      field.setRangeText(value, left, right, "end")
    }
  }

  function input(event: Event) {
    const { inputType, isComposing } = event as InputEvent
    if (composing || isComposing || normalizing) return
    const direction = inputType === "historyUndo" ? -1 : inputType === "historyRedo" ? 1 : 0
    if (direction) {
      for (let i = position + direction; history[i]; i += direction) {
        const step = history[i]!
        if (step.state.value !== field.value) continue
        position = i
        field.setSelectionRange(step.start, step.end)
        publish(step.state)
        return
      }
      // The browser can still hold edits from a different question with the same label.
      const current = history[position]!
      field.value = current.state.value
      field.setSelectionRange(current.start, current.end)
      return
    }
    const before = history[position]!.state
    const step = pending ? { state: pending, ...selection(field) } : readStep(before, field)
    pending = undefined
    if (field.value !== step.state.value) {
      // IME commits cannot be cancelled. Keep the pre-edit text as the native undo target.
      normalizing = true
      try {
        field.setRangeText(before.value, 0, field.value.length)
        write(0, before.value.length, step.state.value)
      } finally {
        normalizing = false
      }
      field.setSelectionRange(step.start, step.end)
    }
    if (sameState(before, step.state)) return
    history.splice(++position, history.length, step)
    publish(step.state)
  }

  function begin(target?: FieldMark): FieldEdit {
    remember()
    const { state, start, end } = history[position]!
    const mark = target ?? state.marks.find(m => start === end
      ? m.start < start && start < m.end
      : m.start === start && m.end === end) ?? null

    function replace(left: number, right: number, insert: FieldState) {
      if (field.disabled || field.readOnly || composing || history[position]?.state !== state) return
      field.focus()
      // execCommand acts on the focused element, even if this field has since disappeared.
      const doc = field.ownerDocument
      if (doc.activeElement !== field) return
      pending = replaceRange(state, left, right, insert)
      write(left, right, insert.value)
      if (pending) field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }))
    }

    return {
      get valid() {
        return field.isConnected && history[position]?.state === state
      },
      mark,
      insertText: text => replace(start, end, toField(text)),
      insertFormula(tex) {
        const formula = mark?.kind === "math" ? mark : { start, end }
        replace(formula.start, formula.end, toField("\\(" + tex + "\\)"))
      },
      markGap(id) {
        if (start === end || state.marks.some(m => m.kind === "gap" && m.start < end && m.end > start)) return
        const value = "[" + state.value.slice(start, end) + "]"
        const inside = state.marks.filter(m => m.start >= start && m.end <= end)
          .map(m => ({ ...m, start: m.start - start + 1, end: m.end - start + 1 }))
        replace(start, end, { value, marks: [{ kind: "gap", id, start: 0, end: value.length }, ...inside] })
      },
      remove() {
        if (!mark) return
        if (mark.kind === "gap") {
          replace(mark.start, mark.end, {
            value: state.value.slice(mark.start + 1, mark.end - 1),
            marks: state.marks.filter(m => m.start > mark.start && m.end < mark.end)
              .map(m => ({ ...m, start: m.start - mark.start - 1, end: m.end - mark.start - 1 })),
          })
        } else replace(mark.start, mark.end, toField(""))
      },
    }
  }

  function insertMarkup(event: Event, data?: string | null) {
    // Assigning .value after a paste would clear the browser's undo stack.
    if (event.cancelable && data?.includes("\\(") && toField(data).marks.length) {
      event.preventDefault()
      begin().insertText(data)
    }
  }

  function paste(event: Event) {
    if (!composing) insertMarkup(event, (event as ClipboardEvent).clipboardData?.getData("text/plain"))
  }

  function beforeInput(event: Event) {
    const { data, dataTransfer, inputType, isComposing } = event as InputEvent
    if (composing || isComposing || pending || normalizing) return
    remember()
    if (event.cancelable && (inputType === "deleteContentBackward" || inputType === "deleteContentForward")) {
      const { state, start, end } = history[position]!
      const index = start === end && inputType === "deleteContentBackward" ? start - 1 : start
      const gap = state.marks.find(m => m.kind === "gap" && (m.start === index || m.end - 1 === index))
      if (gap && end - start <= 1) {
        event.preventDefault()
        begin(gap).remove()
        const caret = index === gap.start ? index : index - 1
        field.setSelectionRange(caret, caret)
        // The deletion is one step, so redo must land where it left the caret.
        remember()
      }
      return
    }
    insertMarkup(event, data ?? dataTransfer?.getData("text/plain"))
  }

  const startComposition = () => { composing = true }
  const endComposition = (event: Event) => {
    composing = false
    input(event)
  }
  field.addEventListener("paste", paste)
  field.addEventListener("beforeinput", beforeInput)
  field.addEventListener("input", input)
  field.addEventListener("compositionstart", startComposition)
  field.addEventListener("compositionend", endComposition)
  const binding = {
    begin,
    sync(state: FieldState) {
      if (sameState(history[position]!.state, state)) return
      field.value = state.value
      history.splice(0, history.length, { state, ...selection(field) })
      position = 0
    },
    dispose() {
      if (activeField.current === binding) activeField.current = null
      field.removeEventListener("paste", paste)
      field.removeEventListener("beforeinput", beforeInput)
      field.removeEventListener("input", input)
      field.removeEventListener("compositionstart", startComposition)
      field.removeEventListener("compositionend", endComposition)
    },
  }
  return binding
}

export function MarkedInput({ state, onState, preview, multiline, className, ref, onFocus, onBlur, onKeyDown, ...attrs }: Props) {
  const [focused, setFocused] = useState(false)
  const field = useRef<Field>(null)
  const binding = useRef<ReturnType<typeof bindField>>(null)
  const publish = useRef(onState)
  useImperativeHandle(ref, () => field.current!, [multiline])
  useLayoutEffect(() => {
    publish.current = onState
    binding.current?.sync(state)
  })
  useLayoutEffect(() => {
    const current = bindField(field.current!, state, next => publish.current(next))
    binding.current = current
    if (field.current === field.current?.ownerDocument.activeElement) activeField.current = current
    return () => current.dispose()
  }, [multiline])

  const Element = multiline ? "textarea" : "input"
  const showPreview = !focused && state.value !== ""
  const classes = twMerge(fieldClasses, "col-span-full row-start-1 w-full min-w-0 px-3", className)
  return (
    <div className="grid min-w-0">
      <Element
        {...attrs}
        // The formula help offers its shortcut in these fields only.
        data-marked-field
        ref={(node: Field | null) => { field.current = node }}
        defaultValue={state.value}
        className={twMerge(classes, "peer aria-invalid:border-status-offline-text", showPreview && "opacity-0 disabled:opacity-0")}
        onFocus={event => {
          activeField.current = binding.current
          setFocused(true)
          onFocus?.(event)
        }}
        onBlur={event => {
          setFocused(false)
          onBlur?.(event)
        }}
        onKeyDown={event => {
          if (!isComposingKey(event)) onKeyDown?.(event)
        }}
      />
      <div
        aria-hidden="true"
        className={twMerge(classes,
          "pointer-events-none wrap-anywhere whitespace-pre-wrap peer-aria-invalid:border-status-offline-text",
          !multiline && "flex items-center py-0", attrs.disabled && "opacity-60", !showPreview && "invisible")}
        onClick={event => {
          const target = (event.target as Element).closest<HTMLElement>("[data-formula]")
          const mark = target && state.marks.filter(m => m.kind === "math")[Number(target.dataset.formula)]
          if (!mark || attrs.disabled) return
          event.preventDefault()
          const input = field.current!
          input.focus()
          const symbols = Array.from(state.value.slice(mark.start, mark.end))
          const caret = mark.start + symbols.slice(0, Math.floor(symbols.length / 2)).join("").length
          input.setSelectionRange(caret, symbols.length === 1 ? mark.end : caret)
        }}
      >
        {/* -my-px: the 2 px borders must not make a row with a fraction higher than its field. */}
        {multiline ? preview : <span className="-my-px min-w-0 flex-1">{preview}</span>}
      </div>
    </div>
  )
}
