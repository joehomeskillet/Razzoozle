import React from "react"
import { twMerge } from "@razzoozle/web/utils/twMerge"

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  /** Legacy sizes use the same 16px baseline. Use text-lg for large game fields. */
  variant?: "sm" | "md"
  ref?: React.Ref<HTMLInputElement>
}

export const fieldClasses =
  "min-h-11 max-w-full rounded-theme border border-hairline bg-surface py-2 text-base font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60"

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
    className={twMerge(fieldClasses, "px-3 placeholder:font-normal", className)}
    // The wheel changes a focused number field. Left first, it scrolls the page.
    onWheel={type === "number" ? (event) => event.currentTarget.blur() : undefined}
    {...otherProps}
  />
)

export default Input
