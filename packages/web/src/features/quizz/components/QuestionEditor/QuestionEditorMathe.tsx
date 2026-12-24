import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

/** Stored when the draft is not a number. -1 is outside 0–6, so Zod and Rust reject it. */
const REJECT_DECIMALS = -1

export type MatheFieldError = "required" | "negative" | "range" | null

/** Empty stays empty. A finite number is stored; anything else is rejected. */
export function parseMatheCorrect(raw: string): {
  value: number | undefined
  error: MatheFieldError
} {
  const trimmed = raw.trim()
  if (trimmed === "") return { value: undefined, error: "required" }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { value: undefined, error: "required" }
  return { value, error: null }
}

/** Tolerance is required and must be >= 0. A negative draft is stored so save cannot drop it. */
export function parseMatheTolerance(raw: string): {
  value: number | undefined
  error: MatheFieldError
} {
  const trimmed = raw.trim()
  if (trimmed === "") return { value: undefined, error: "required" }
  const value = Number(trimmed)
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

const fieldText = (value: number | undefined) =>
  value == null ? "" : String(value)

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
    <div className="z-10 flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm">
      <label className="flex flex-col gap-2 text-sm font-semibold text-ink-muted">
        {t("mathematik.correct", { defaultValue: "Correct answer" })}
        <input
          type="number"
          step="any"
          inputMode="decimal"
          value={correctText}
          aria-invalid={correct.error != null}
          aria-describedby="mathe-correct-hint"
          onChange={(event) => {
            const raw = event.target.value
            setCorrectText(raw)
            write("correct", parseMatheCorrect(raw).value)
          }}
          className="rounded-lg border border-line bg-white px-3 py-2 font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <span id="mathe-correct-hint" className="text-xs font-normal text-state-wrong">
          {errorText(correct.error, "correct")}
        </span>
      </label>

      <label className="flex flex-col gap-2 text-sm font-semibold text-ink-muted">
        {t("mathematik.tolerance", { defaultValue: "Tolerance" })}
        <input
          type="number"
          step="any"
          min={0}
          inputMode="decimal"
          value={toleranceText}
          aria-invalid={tolerance.error != null}
          aria-describedby="mathe-tolerance-hint"
          onChange={(event) => {
            const raw = event.target.value
            setToleranceText(raw)
            write("tolerance", parseMatheTolerance(raw).value)
          }}
          className="rounded-lg border border-line bg-white px-3 py-2 font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <span id="mathe-tolerance-hint" className="text-xs font-normal text-state-wrong">
          {errorText(tolerance.error, "tolerance")}
        </span>
      </label>

      <label className="flex flex-col gap-2 text-sm font-semibold text-ink-muted">
        {t("mathematik.decimals", { defaultValue: "Decimal places" })}
        <input
          type="number"
          min={0}
          max={6}
          step={1}
          inputMode="numeric"
          value={decimalsText}
          aria-invalid={decimals.error != null}
          aria-describedby="mathe-decimals-hint"
          onChange={(event) => {
            const raw = event.target.value
            setDecimalsText(raw)
            write("decimals", parseMatheDecimals(raw).value)
          }}
          className="rounded-lg border border-line bg-white px-3 py-2 font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <span id="mathe-decimals-hint" className="text-xs font-normal text-state-wrong">
          {errorText(decimals.error, "decimals")}
        </span>
      </label>
    </div>
  )
}

export default QuestionEditorMathe
