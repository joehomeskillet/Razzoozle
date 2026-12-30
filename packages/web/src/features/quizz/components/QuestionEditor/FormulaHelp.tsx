import { splitMath } from "@razzoozle/common/utils/mathText"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import { useEffect, useRef, useState, type JSX } from "react"
import { flushSync } from "react-dom"
import { useTranslation } from "react-i18next"
import { activeField, type FieldEdit } from "../../markedField"
import { QUESTION_TEXT_ID } from "./editorParts"
import { formulaTex, readFormula, type SimpleFormula } from "./formula"

const SYMBOLS = [
  ["times", "·"],
  ["dividedBy", "÷"],
  ["plusMinus", "±"],
  ["lessOrEqual", "≤"],
  ["greaterOrEqual", "≥"],
  ["notEqual", "≠"],
  ["pi", "π"],
  ["degrees", "°"],
  ["squared", "²"],
  ["cubed", "³"],
] as const
const KINDS = ["fraction", "root", "power"] as const
const PARTS = {
  fraction: [["a", "quizz:math.numerator"], ["b", "quizz:math.denominator"]],
  root: [["a", "quizz:math.radicand"]],
  power: [["a", "quizz:math.base"], ["b", "quizz:math.exponent"]],
} as const

interface Draft {
  kind: SimpleFormula["kind"]
  a: string
  b: string
}

const texOf = (edit: FieldEdit | null) => edit?.mark?.kind === "math" ? edit.mark.tex : null

const FIELD = "[data-marked-field]"
/** On a Mac, the Option key turns F into ƒ. */
const isShortcut = (event: KeyboardEvent) =>
  /^[fƒ]$/i.test(event.key) && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey

/** Signs, fractions, roots and powers for the text field used last, without any LaTeX. */
export function FormulaHelp(): JSX.Element {
  const { t } = useTranslation("quizz")
  const root = useRef<HTMLDivElement>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)
  // The field used last when a run of Shift+Tab began. Those passed on the way are not meant.
  const origin = useRef<{ field: typeof activeField.current } | null>(null)
  const target = useRef<FieldEdit | null>(null)
  const source = useRef(activeField.current)
  const drafting = useRef(false)
  const part = useRef<HTMLInputElement>(null)
  const preview = useRef<HTMLSpanElement>(null)
  const [atCursor, setAtCursor] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [typeset, setTypeset] = useState<{ raw: string; ok: boolean } | null>(null)

  const known = atCursor === null ? null : readFormula(atCursor)
  const complete = draft && PARTS[draft.kind].every(([name]) => draft[name].trim())
  const raw = complete ? `\\(${formulaTex(draft)}\\)` : null
  const result = typeset?.raw === raw ? typeset : null

  const close = () => {
    drafting.current = false
    setOpen(false)
    setDraft(null)
  }

  // Signs go to the cursor. A started formula keeps the field and the selection
  // it was started with, whatever is clicked in the meantime.
  const hold = () => {
    if (drafting.current && target.current?.valid) return
    const field = activeField.current
    const edit = field?.begin() ?? null
    // More text in the same field only moves the place. Otherwise it is gone.
    if (drafting.current && (field !== source.current || texOf(edit) !== texOf(target.current))) close()
    source.current = field
    target.current = edit
    setAtCursor(texOf(edit))
  }

  useEffect(() => {
    drafting.current = draft !== null
    hold()
  })
  useEffect(() => {
    const events = ["selectionchange", "focusin", "input"]
    for (const name of events) document.addEventListener(name, hold)
    return () => {
      for (const name of events) document.removeEventListener(name, hold)
    }
  }, [])

  useEffect(() => {
    if (!raw) return
    let current = true
    void import("@razzoozle/web/components/rich-text-katex")
      .then(({ renderFormula }) => {
        if (!current || !preview.current) return
        // Beyond its length limit, a formula would be shown as source text.
        if (splitMath(raw)[0]!.kind !== "math") throw new Error("Formula too long")
        renderFormula(raw, preview.current)
        setTypeset({ raw, ok: true })
      })
      .catch(() => {
        if (current) setTypeset({ raw, ok: false })
      })
    return () => {
      current = false
    }
  }, [raw])

  const place = () => {
    if (!target.current) {
      const question = document.getElementById(QUESTION_TEXT_ID) as HTMLTextAreaElement | null
      question?.focus()
      question?.setSelectionRange(question.value.length, question.value.length)
      hold()
    }
    return target.current
  }

  const toggle = () => {
    if (draft || (open && !known)) return close()
    place()
    setOpen(true)
    if (known) setDraft({ b: "", ...known })
  }

  /** A formula started for this field stays. One for another field gives way. */
  const openFromField = () => {
    if (!drafting.current || source.current !== activeField.current) {
      close()
      hold()
      const tex = texOf(target.current)
      const formula = tex === null ? null : readFormula(tex)
      flushSync(() => {
        // Somebody else's formula has no parts to show. The first button takes it out.
        setOpen(tex === null || formula !== null)
        setDraft(formula && { b: "", ...formula })
      })
    }
    const first = (selector: string) => root.current?.querySelector<HTMLElement>(selector)
    ;(first("input") ?? first("[aria-pressed]") ?? first("button"))?.focus()
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Holding Shift for the next Tab does not end the run.
      if (event.key === "Shift") return
      if (event.key === "Tab" && event.shiftKey) {
        origin.current ??= { field: activeField.current }
        return
      }
      origin.current = null
      if (event.isComposing || event.repeat || !(event.target instanceof Element)) return
      const inField = event.target.matches(FIELD)
      if (inField && isShortcut(event)) {
        event.preventDefault()
        openFromField()
      } else if (event.key === "Escape" && open) {
        // A dialog around the help ignores Escape as long as the help is open.
        const area = root.current?.closest('[role="dialog"]') ?? root.current
        if (!inField && !area?.contains(event.target)) return
        event.preventDefault()
        close()
        toggleButton.current?.focus()
      }
    }
    const onPointerDown = () => { origin.current = null }
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown, true)
    }
  })

  const insertSymbol = (symbol: string) => {
    const field = part.current
    if (!draft || !field) {
      place()?.insertText(symbol)
      return
    }
    field.focus()
    field.setRangeText(symbol, field.selectionStart!, field.selectionEnd!, "end")
    field.dispatchEvent(new InputEvent("input", { bubbles: true }))
  }

  const insert = () => {
    if (!draft || !result?.ok) return
    target.current?.insertFormula(formulaTex(draft))
    close()
  }

  return (
    <div
      ref={root}
      role={open ? "group" : undefined}
      aria-label={open ? t("quizz:math.open") : undefined}
      className="flex flex-col gap-2 px-2 pb-2"
      onFocus={() => {
        if (origin.current) activeField.current = origin.current.field
      }}
    >
      {/* The switch keeps its place at the right and comes first for the keyboard. */}
      <div className="flex flex-row-reverse flex-wrap gap-2">
        <div className="flex flex-wrap justify-end gap-2">
          {atCursor !== null && (
            <Button variant="ghost" size="sm" onClick={() => target.current?.remove()}>
              {t("quizz:math.remove")}
            </Button>
          )}
          {/* Always there: it holds the focus while the field in use changes, and
              its state tells a dialog around the help to leave Escape alone. */}
          <Button
            ref={toggleButton}
            variant="secondary"
            size="sm"
            aria-expanded={open}
            aria-keyshortcuts="Alt+F"
            title={t("quizz:math.shortcut")}
            onClick={toggle}
          >
            {t(known ? "quizz:math.edit" : "quizz:math.open")}
          </Button>
        </div>
        {open && (
          <div className="mr-auto flex flex-wrap gap-1">
            {KINDS.map((kind) => (
              <Button
                key={kind}
                variant="secondary"
                size="sm"
                aria-pressed={draft?.kind === kind}
                className="aria-pressed:border-ink aria-pressed:bg-surface-2 aria-pressed:text-ink"
                onClick={() => {
                  place()
                  setDraft({ a: "", b: "", ...draft, kind })
                }}
              >
                {t(`quizz:math.${kind}`)}
              </Button>
            ))}
          </div>
        )}
      </div>

      {open && (
        <div className="grid grid-cols-5 gap-1 xl:flex">
          {SYMBOLS.map(([name, symbol]) => (
            <Button
              key={name}
              variant="secondary"
              size="icon"
              className="w-full text-xl xl:w-11"
              aria-label={t(`quizz:formula.symbol.${name}`)}
              title={t(`quizz:formula.symbol.${name}`)}
              onClick={() => insertSymbol(symbol)}
            >
              {symbol}
            </Button>
          ))}
        </div>
      )}

      {draft && (
        <div
          className="flex flex-wrap items-end gap-2"
          onKeyDown={(event) => {
            if (event.key !== "Enter" || isComposingKey(event) || !(event.target instanceof HTMLInputElement)) return
            event.preventDefault()
            insert()
          }}
        >
          {PARTS[draft.kind].map(([name, label], index) => (
            <label key={label} className="flex min-w-0 flex-1 basis-28 flex-col gap-1 text-sm font-medium text-ink-muted">
              {t(label)}
              <Input
                autoFocus={index === 0}
                className="w-full"
                value={draft[name]}
                onFocus={(event) => { part.current = event.currentTarget }}
                onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
              />
            </label>
          ))}
          <div className="flex min-w-0 flex-1 basis-28 flex-col gap-1 text-sm font-medium text-ink-muted">
            {t("quizz:math.preview")}
            <div className="flex min-h-11 items-center">
              <span ref={preview} hidden={!result?.ok} className="min-w-0 overflow-x-auto text-xl text-ink" />
              {result && !result.ok && (
                <span role="status" className="text-status-offline-text">{t("quizz:math.invalid")}</span>
              )}
            </div>
          </div>
          <Button variant="secondary" size="sm" className="ml-auto" disabled={!result?.ok} onClick={insert}>
            {t("quizz:math.insert")}
          </Button>
        </div>
      )}

      {/* Phones too: a connected keyboard cannot be detected. */}
      {open && <p className="text-sm text-ink-subtle">{t("quizz:math.shortcut")}</p>}
    </div>
  )
}
