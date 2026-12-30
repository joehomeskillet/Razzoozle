import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { type KeyboardEvent, useLayoutEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { focusFirstField, QUESTION_TEXT_ID } from "./editorParts"
import { FormulaHelp } from "./FormulaHelp"
import { MathInput } from "./MathInput"

const MIRROR_STYLE = [
  "boxSizing",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "fontStyle",
  "fontWeight",
  "fontSize",
  "fontFamily",
  "lineHeight",
  "letterSpacing",
  "overflowWrap",
  "wordBreak",
] as const

function supportsContentFieldSizing() {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content")
}

/** Border-box height of the wrapped title. Safari on iOS 18 ignores field-sizing. */
export function measureTitleBoxHeight(field: HTMLTextAreaElement): number {
  const width = field.getBoundingClientRect?.().width ?? 0
  if (!Number.isFinite(width) || width <= 0) return 0
  const doc = field.ownerDocument
  const view = doc?.defaultView
  const body = doc?.body
  if (!doc || !view?.getComputedStyle || !body) return 0

  const source = view.getComputedStyle(field)
  const mirror = doc.createElement("div")
  const mirrorStyle = mirror.style
  mirrorStyle.display = "block"
  mirrorStyle.position = "absolute"
  mirrorStyle.visibility = "hidden"
  mirrorStyle.pointerEvents = "none"
  mirrorStyle.left = "0"
  mirrorStyle.top = "0"
  mirrorStyle.minHeight = "0px"
  mirrorStyle.borderStyle = "solid"
  mirrorStyle.borderColor = "transparent"
  mirrorStyle.whiteSpace = "pre-wrap"
  mirrorStyle.width = `${width}px`
  for (const prop of MIRROR_STYLE) mirrorStyle[prop] = source[prop]
  mirror.textContent = field.value.length > 0 ? field.value : field.placeholder || " "
  body.appendChild(mirror)
  try {
    return mirror.offsetHeight
  } finally {
    mirror.remove()
  }
}

export function fitTitleField(field: HTMLTextAreaElement | null) {
  if (!field || supportsContentFieldSizing()) return
  const measured = measureTitleBoxHeight(field)
  if (!Number.isFinite(measured) || measured <= 0) return
  field.style.height = `${measured}px`
  field.style.overflowY = "hidden"
}

/** `label` stands above the field. On a phone, the step on /submit already says it. */
const QuestionEditorTitle = ({ label }: { label?: string }) => {
  const { updateQuestion, currentIndex, currentQuestion, suggestionCount } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const inputLabel = label ?? t("quizz:question.inputLabel")
  const fieldRef = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    const fit = () => fitTitleField(field)
    fit()
    const frame = window.requestAnimationFrame?.(fit)
    window.addEventListener("resize", fit)

    // A scrollbar can narrow the field without a window resize. Height writes
    // must not count: fit() would otherwise observe itself and loop.
    let lastWidth = field.getBoundingClientRect?.().width ?? 0
    const onWidth = () => {
      const width = field.getBoundingClientRect?.().width ?? 0
      if (!Number.isFinite(width) || width <= 0 || Math.abs(width - lastWidth) < 0.5) return
      lastWidth = width
      fit()
    }
    const observer =
      !supportsContentFieldSizing() && typeof window.ResizeObserver === "function"
        ? new window.ResizeObserver(onWidth)
        : undefined
    observer?.observe(field)

    return () => {
      if (frame !== undefined) window.cancelAnimationFrame?.(frame)
      window.removeEventListener("resize", fit)
      observer?.disconnect()
    }
  }, [currentQuestion.id, currentQuestion.question])

  const handleTitleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault()
      focusFirstField()
    }
  }

  return (
    <div className="min-w-0 max-w-full">
      <label htmlFor={QUESTION_TEXT_ID} className={label ? "mb-1 block text-sm font-medium text-ink-muted" : "sr-only"}>
        {inputLabel}
      </label>
      <MathInput
        // Undo must not reach into another question.
        key={currentQuestion.id}
        multiline
        ref={fieldRef}
        id={QUESTION_TEXT_ID}
        data-issue-path="question"
        aria-label={inputLabel}
        rows={1}
        className="field-sizing-content min-h-12 resize-none py-2 text-xl break-words placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        placeholder={t("quizz:question.placeholder")}
        text={currentQuestion.question}
        onText={(text) => updateQuestion(currentIndex, { question: text.replace(/[\r\n]+/g, " ") })}
        onKeyDown={handleTitleKeyDown}
      />
      {/* What was started for one question must not end up in the next one. */}
      <div className={label ? "pt-1 *:p-0" : "pt-2"}>
        <FormulaHelp key={`${currentQuestion.id}:${currentQuestion.type}:${suggestionCount}`} />
      </div>
    </div>
  )
}

export default QuestionEditorTitle
