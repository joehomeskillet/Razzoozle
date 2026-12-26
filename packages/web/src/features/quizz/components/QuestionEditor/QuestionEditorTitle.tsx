import Markdown from "@razzoozle/web/components/Markdown"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { type ChangeEvent, type KeyboardEvent, useId, useLayoutEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { focusFirstField } from "./editorParts"

export function syncMarkdownPreview(preview: HTMLDivElement | null, source: string) {
  if (!preview) return
  const text = preview.textContent?.trim()
  // The Markdown renderer wraps its inline output in a single span.
  preview.hidden =
    !text || (text === source.trim() && !preview.firstElementChild?.childElementCount)
}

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

const QuestionEditorTitle = () => {
  const { updateQuestion, currentIndex, currentQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const inputId = useId()
  const inputLabel = t("quizz:question.inputLabel")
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
  }, [currentQuestion.question])

  const handleChangeQuestion = (e: ChangeEvent<HTMLTextAreaElement>) => {
    updateQuestion(currentIndex, {
      question: e.target.value.replace(/[\r\n]+/g, " "),
    })
  }

  const handleTitleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !isComposingKey(e)) {
      e.preventDefault()
      focusFirstField()
    }
  }

  return (
    <div className="z-10 min-w-0 max-w-full rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] shadow-[var(--shadow-flat)]">
      <label htmlFor={inputId} className="sr-only">
        {inputLabel}
      </label>
      <textarea
        ref={fieldRef}
        id={inputId}
        aria-label={inputLabel}
        rows={1}
        className="field-sizing-content min-h-12 w-full min-w-0 resize-none break-words rounded-[var(--radius-theme)] border-0 bg-transparent p-4 text-center text-xl font-semibold text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        placeholder={t("quizz:question.placeholder")}
        value={currentQuestion.question}
        onChange={handleChangeQuestion}
        onKeyDown={handleTitleKeyDown}
      />
      {currentQuestion.question.trim() !== "" && (
        <div
          hidden
          ref={(preview) => syncMarkdownPreview(preview, currentQuestion.question)}
          className="px-4 pb-3 text-center text-sm text-[var(--ink-subtle)]"
        >
          <Markdown>{currentQuestion.question}</Markdown>
        </div>
      )}
    </div>
  )
}

export default QuestionEditorTitle
