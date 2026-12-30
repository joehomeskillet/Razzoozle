import clsx from "clsx"
import { useId, type JSX } from "react"

export interface SegmentedProps<T extends string | number> {
  label: string
  hideLabel?: boolean
  value: T
  options: readonly { value: T; label: string; disabled?: boolean }[]
  onChange: (value: T) => void
  disabled?: boolean
  testId?: string
  /** Id of a text that explains the choice. */
  describedBy?: string
}

export function Segmented<T extends string | number>({
  label,
  hideLabel,
  value,
  options,
  onChange,
  disabled,
  testId,
  describedBy,
}: SegmentedProps<T>): JSX.Element {
  const name = useId()

  return (
    <fieldset className="min-w-0" disabled={disabled} data-testid={testId} aria-describedby={describedBy}>
      <legend className={hideLabel ? "sr-only" : "mb-1 text-sm font-medium text-ink-muted"}>
        {label}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={`${typeof option.value}:${option.value}`} className="relative flex max-w-full">
            <input
              className="peer sr-only focus-visible:outline-none"
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
            />
            <span
              className={clsx(
                "grid min-h-11 min-w-11 place-items-center rounded-theme border-2 px-3 py-2 text-center text-sm font-medium text-ink wrap-anywhere",
                "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-primary",
                option.value === value ? "border-ink bg-accent-tint" : "border-ink-subtle",
                disabled || option.disabled
                  ? "cursor-not-allowed opacity-60"
                  : "cursor-pointer peer-not-checked:hover:bg-surface-2",
              )}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
