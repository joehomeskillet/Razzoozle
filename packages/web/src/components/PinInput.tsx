import clsx from "clsx"
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react"
import { useTranslation } from "react-i18next"

interface Props {
  value: string
  onChange: (_value: string) => void
  length?: number
  selectAllSignal?: number
  className?: string
  placeholder?: string
  readOnly?: boolean
  errorId?: string
  invalid?: boolean
  "data-testid"?: string
}

const PinInput = ({
  value,
  onChange,
  length = 6,
  selectAllSignal = 0,
  className,
  placeholder,
  readOnly,
  errorId,
  invalid,
  "data-testid": dataTestId,
}: Props) => {
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const [allSelected, setAllSelected] = useState(false)
  const { t } = useTranslation()

  const padded = value.padEnd(length, " ").slice(0, length)
  const digits = Array.from({ length }, (_, i) => padded[i].trim())

  const focus = (index: number) => {
    const target = refs.current[Math.max(0, Math.min(length - 1, index))]
    target?.focus()
    target?.select?.()
  }

  useEffect(() => {
    if (selectAllSignal <= 0) {
      return
    }
    setAllSelected(true)
    const first = refs.current[0]
    first?.focus()
    first?.select?.()
  }, [selectAllSignal])

  const update = (index: number, char: string) => {
    const next = padded.split("")
    next[index] = char || " "
    onChange(next.join("").trimEnd())
  }

  const enterDigit = (index: number, digit: string) => {
    if (allSelected) {
      setAllSelected(false)
      onChange(digit)
      focus(1)
      return
    }

    update(index, digit)
    focus(index + 1)
  }

  const applyFrom = (startIndex: number, rawDigits: string) => {
    const next = padded.split("")
    let written = 0
    for (let i = startIndex; i < length && written < rawDigits.length; i++) {
      next[i] = rawDigits[written]
      written += 1
    }
    onChange(next.join("").trimEnd())
    focus(Math.min(length - 1, startIndex + written))
  }

  const handleKeyDown =
    (index: number) => (e: KeyboardEvent<HTMLInputElement>) => {
      if (readOnly) return
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault()

        if (allSelected) {
          setAllSelected(false)
          onChange("")
          focus(0)
          return
        }

        if (digits[index]) {
          update(index, "")
        } else if (e.key === "Backspace") {
          focus(index - 1)
        }

        return
      }

      if (e.key === "ArrowLeft") {
        setAllSelected(false)
        focus(index - 1)

        return
      }

      if (e.key === "ArrowRight") {
        setAllSelected(false)
        focus(index + 1)
      }
    }

  const handleChange =
    (index: number) => (e: ChangeEvent<HTMLInputElement>) => {
      if (readOnly) return
      const raw = e.target.value
      const rawDigits = raw.replace(/\D/gu, "")

      if (raw === "") {
        if (allSelected) {
          setAllSelected(false)
          onChange("")
          focus(0)
          return
        }
        if (digits[index]) {
          update(index, "")
        }
        return
      }

      if (!rawDigits) {
        return
      }

      const prev = digits[index]
      if (rawDigits.length >= length) {
        setAllSelected(false)
        const trimmed =
          rawDigits.length === length + 1 && prev
            ? rawDigits.startsWith(prev)
              ? rawDigits.slice(1, 1 + length)
              : rawDigits.endsWith(prev)
                ? rawDigits.slice(0, length)
                : rawDigits.slice(0, length)
            : rawDigits.slice(0, length)
        onChange(trimmed)
        focus(trimmed.length < length ? trimmed.length : length - 1)
        return
      }

      if (rawDigits.length > 2 || (rawDigits.length === 2 && !prev)) {
        setAllSelected(false)
        applyFrom(index, rawDigits)
        return
      }

      const char =
        rawDigits.length === 2 && prev.length === 1
          ? rawDigits[0] === prev
            ? rawDigits[1]
            : rawDigits[1] === prev
              ? rawDigits[0]
              : rawDigits.slice(-1)
          : rawDigits

      enterDigit(index, char)
    }

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    if (readOnly) return
    setAllSelected(false)
    const pasted = e.clipboardData
      .getData("text")
      .replace(/\D/gu, "")
      .slice(0, length)
    onChange(pasted)
    focus(pasted.length < length ? pasted.length : length - 1)
  }

  return (
    <div className={clsx("flex gap-1", className)} data-testid={dataTestId}>
      {digits.map((digit, i) => (
        <input
          data-testid={dataTestId ? `${dataTestId}-digit-${i}` : undefined}
          data-selected-all={allSelected && digit ? "true" : undefined}
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="text"
          inputMode="numeric"
          placeholder={placeholder}
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={t("common:pinDigit", { number: i + 1 })}
          aria-invalid={invalid || undefined}
          aria-describedby={errorId}
          readOnly={readOnly}
          data-pin-digit={i}
          value={digit}
          onFocus={(e) => e.currentTarget.select?.()}
          onClick={(e) => e.currentTarget.select?.()}
          onMouseDown={() => {
            if (allSelected) setAllSelected(false)
          }}
          onTouchStart={() => {
            if (allSelected) setAllSelected(false)
          }}
          onChange={handleChange(i)}
          onInput={(e) => {
            if (readOnly) return
            // React skips onChange when typing the selected digit leaves the value unchanged.
            const input = e.nativeEvent as InputEvent
            if (digit && input.data === digit && e.currentTarget.value === digit) {
              enterDigit(i, digit)
            }
          }}
          onKeyDown={handleKeyDown(i)}
          onPaste={handlePaste}
          className={clsx(
            "focus:border-primary focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/40 min-h-11 w-11 min-w-0 flex-1 rounded-lg border-2 p-2 text-center text-lg font-semibold tabular-nums slashed-zero outline-none focus-visible:outline-none",
            allSelected && digit
              ? "border-primary bg-accent-tint"
              : "border-hairline",
          )}
        />
      ))}
    </div>
  )
}

export default PinInput
