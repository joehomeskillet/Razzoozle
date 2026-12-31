import React from "react"
import { twMerge } from "@razzoozle/web/utils/twMerge"

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  /** Legacy sizes use the same 16px baseline. Use text-lg for large game fields. */
  variant?: "sm" | "md"
  ref?: React.Ref<HTMLInputElement>
}

export const fieldClasses =
  "min-h-11 max-w-full rounded-theme border-2 border-hairline bg-surface py-1.75 text-base font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60"

const Input = ({
  className,
  type = "text",
  variant: _variant,
  ref,
  ...otherProps
}: Props) => (
  <input
    ref={ref}
    type={type}
    className={twMerge(fieldClasses, "px-2.75 placeholder:font-normal", className)}
    // Chrome counts a focused number field up and down with the wheel, but not a
    // read-only one: there the page scrolls. React could not cancel the wheel here.
    onWheel={type === "number" ? ({ currentTarget: field }) => {
      const unlock = () => {
        field.readOnly = !!otherProps.readOnly
        field.removeEventListener("keydown", unlock)
      }
      field.readOnly = true
      setTimeout(unlock)
      // A key can come before the timer and must not get lost.
      field.addEventListener("keydown", unlock)
    } : undefined}
    {...otherProps}
  />
)

export default Input
