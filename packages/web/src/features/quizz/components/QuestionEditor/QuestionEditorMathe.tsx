import Input from "@razzoozle/web/components/Input"
import NumberInput from "@razzoozle/web/components/NumberInput"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { EditorCard } from "./editorParts"

/** Stored when the draft is not a number. -1 is outside 0–6, so Zod and Rust reject it. */
const REJECT_DECIMALS = -1

export type MatheFieldError = "required" | "negative" | "range" | null

/** Number() alone would also take 0x10 or 1e3, which nobody types as a solution. */
const parseDecimal = (text: string) =>
  /^[+-]?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : Number.NaN

/** Empty stays empty. A decimal number is stored; anything else is rejected. */
export function parseMatheCorrect(raw: string): {
  value: number | undefined
  error: MatheFieldError
} {
  const trimmed = raw.trim()
  const value = parseDecimal(trimmed)
  if (!Number.isFinite(value)) return { value: undefined, error: "required" }
  return { value, error: null }
}

/** Tolerance is required and must be >= 0. A negative draft is stored so save cannot drop it. */
export function parseMatheTolerance(raw: string): {
  value: number | undefined
  error: MatheFieldError
} {
  const trimmed = raw.trim()
  const value = parseDecimal(trimmed)
  if (!Number.isFinite(value)) return { value: undefined, error: "required" }
  if (value < 0) return { value, error: "negative" }
  return { value, error: null }
}

/** Decimal places are an integer from 0 through 6. Empty is allowed. */
export function parseMatheDecimals(raw: string): {
  value: number | undefined
  error: MatheFieldError
} {
  const trimmed = raw.trim()
  if (trimmed === "") return { value: undefined, error: null }
  if (!/^\d+$/.test(trimmed)) return { value: REJECT_DECIMALS, error: "range" }
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < 0 || value > 6) {
    return { value, error: "range" }
  }
  return { value, error: null }
}

/** String() writes very small and very large numbers with an exponent. */
const fieldText = (value: number | undefined) =>
  value == null ? "" : value.toLocaleString("en", { useGrouping: false, maximumFractionDigits: 20 })

const QuestionEditorMathe = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const [correctText, setCorrectText] = useState(fieldText(currentQuestion.correct))
  const [toleranceText, setToleranceText] = useState(
    fieldText(currentQuestion.tolerance),
  )
  const [decimalsText, setDecimalsText] = useState(
    fieldText(currentQuestion.decimals),
  )
  const echoed = useRef({
    correct: currentQuestion.correct,
    tolerance: currentQuestion.tolerance,
    decimals: currentQuestion.decimals,
  })

  useEffect(() => {
    if (!Object.is(currentQuestion.correct, echoed.current.correct)) {
      echoed.current.correct = currentQuestion.correct
      setCorrectText(fieldText(currentQuestion.correct))
    }
    if (!Object.is(currentQuestion.tolerance, echoed.current.tolerance)) {
      echoed.current.tolerance = currentQuestion.tolerance
      setToleranceText(fieldText(currentQuestion.tolerance))
    }
    if (!Object.is(currentQuestion.decimals, echoed.current.decimals)) {
      echoed.current.decimals = currentQuestion.decimals
      setDecimalsText(fieldText(currentQuestion.decimals))
    }
  }, [currentQuestion.correct, currentQuestion.tolerance, currentQuestion.decimals])

  const correct = parseMatheCorrect(correctText)
  const tolerance = parseMatheTolerance(toleranceText)
  const decimals = parseMatheDecimals(decimalsText)

  const write = (field: "correct" | "tolerance" | "decimals", value: number | undefined) => {
    echoed.current[field] = value
    updateQuestion(currentIndex, { [field]: value })
  }

  const errorText = (error: MatheFieldError, field: "correct" | "tolerance" | "decimals") => {
    if (error === "required" && field !== "decimals") {
      return t(
        field === "correct" ? "mathematik.correctRequired" : "mathematik.toleranceRequired",
        { defaultValue: "Required." },
      )
    }
    if (error === "negative") {
      return t("mathematik.toleranceNonNegative", {
        defaultValue: "Tolerance must be 0 or greater.",
      })
    }
    if (error === "range") {
      return t("mathematik.decimalsRange", {
        defaultValue: "Decimal places must be from 0 to 6.",
      })
    }
    return null
  }

  return (
    <EditorCard title={t("type.mathematik")} hint={t("noAnswers.mathematik")}>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-ink-muted">
          {t("mathematik.correct", { defaultValue: "Correct answer" })}
          {/* Text as in the game: number fields drop or refuse a comma, depending on the browser. */}
          <Input
            inputMode="decimal"
            className="w-full"
            data-testid="mathe-correct"
            data-issue-path="correct"
            value={correctText}
            aria-invalid={correct.error != null}
            aria-describedby="mathe-correct-hint"
            onChange={(event) => {
              const raw = event.target.value.replace(",", ".")
              setCorrectText(raw)
              write("correct", parseMatheCorrect(raw).value)
            }}
          />
          <span id="mathe-correct-hint" className="text-xs font-normal text-status-offline-text">
            {errorText(correct.error, "correct")}
          </span>
        </label>

        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-ink-muted">
          {t("mathematik.tolerance", { defaultValue: "Tolerance" })}
          <Input
            inputMode="decimal"
            className="w-full"
            data-testid="mathe-tolerance"
            data-issue-path="tolerance"
            value={toleranceText}
            aria-invalid={tolerance.error != null}
            aria-describedby="mathe-tolerance-hint"
            onChange={(event) => {
              const raw = event.target.value.replace(",", ".")
              setToleranceText(raw)
              write("tolerance", parseMatheTolerance(raw).value)
            }}
          />
          <span id="mathe-tolerance-hint" className="text-xs font-normal text-status-offline-text">
            {errorText(tolerance.error, "tolerance")}
          </span>
        </label>

        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-ink-muted">
          {t("mathematik.decimals", { defaultValue: "Decimal places" })}
          <NumberInput
            min={0}
            max={6}
            step={1}
            inputMode="numeric"
            data-testid="mathe-decimals"
            data-issue-path="decimals"
            value={decimalsText}
            aria-invalid={decimals.error != null}
            aria-describedby="mathe-decimals-hint"
            onChange={(event) => {
              const raw = event.target.value
              setDecimalsText(raw)
              write("decimals", parseMatheDecimals(raw).value)
            }}
          />
          <span id="mathe-decimals-hint" className="text-xs font-normal text-status-offline-text">
            {errorText(decimals.error, "decimals")}
          </span>
        </label>
      </div>
    </EditorCard>
  )
}

export default QuestionEditorMathe
