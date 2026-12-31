import { sliderGridValue } from "@razzoozle/common/utils/slider"
import { isIos } from "@razzoozle/web/utils/isIos"
import { type ChangeEvent, type KeyboardEvent, useState } from "react"
import { useTranslation } from "react-i18next"

/** Number() alone would also take 0x10 or 1e3, which nobody types as a solution. */
export function parseDecimal(raw: string) {
  const text = raw.trim().replace(",", ".")
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : Number.NaN
}

export function decimalArrowDirection(event: KeyboardEvent<HTMLInputElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return 0
  if (event.key === "ArrowUp") return 1
  return event.key === "ArrowDown" ? -1 : 0
}

interface Options {
  allowNegative?: boolean
  increment?: number
  invalidValue?: number
  scope?: string
}

/** The iOS decimal keyboard has no minus key. */
export function decimalInputMode(allowNegative: boolean): "text" | "decimal" {
  return allowNegative && isIos() ? "text" : "decimal"
}

/** Let the textbox keep what the user types while the question holds a number or fails validation. */
export function useDecimalInput(
  value: number | undefined,
  onValue: (value: number | undefined) => void,
  { allowNegative = false, increment = 1, invalidValue, scope }: Options = {},
) {
  const { i18n } = useTranslation()
  const language = i18n?.resolvedLanguage ?? i18n?.language
  const locale = language?.startsWith("de") ? "de" : language
  const format = (number: number | undefined) => number == null ? "" : number.toLocaleString(locale, {
    useGrouping: false, maximumSignificantDigits: 21,
  })
  const [draft, setDraft] = useState<{ text: string; value: number | undefined; invalid: boolean; scope?: string; locale?: string }>()
  const current = draft && draft.scope === scope && draft.locale === locale && Object.is(draft.value, value) ? draft : undefined
  if (draft && !current) setDraft(undefined)

  const write = (text: string) => {
    const trimmed = text.trim()
    const parsed = /[.,]$/.test(trimmed) ? Number.NaN : parseDecimal(trimmed)
    const invalid = trimmed !== "" && !Number.isFinite(parsed)
    const next = Number.isFinite(parsed) ? parsed : invalid ? invalidValue : undefined
    setDraft({ text, value: next, invalid, scope, locale })
    onValue(next)
  }

  const invalid = current?.invalid === true
  return {
    invalid,
    input: {
      inputMode: decimalInputMode(allowNegative),
      role: "spinbutton" as const,
      "aria-valuenow": invalid ? undefined : value,
      value: current?.text ?? format(value),
      onChange: (event: ChangeEvent<HTMLInputElement>) => write(event.target.value),
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        const direction = decimalArrowDirection(event)
        if (!direction || invalid || value == null) return
        event.preventDefault()
        write(format(sliderGridValue(value, increment, direction)))
      },
    },
  }
}
