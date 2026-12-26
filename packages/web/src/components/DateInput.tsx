import type { InputHTMLAttributes } from "react"
import { forwardRef } from "react"
import Input from "./Input"

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  className?: string
}

/**
 * Native date input wrapper with D7 focus styling and token-bound colors.
 * Renders <input type="date"> with browser's native date picker.
 * Extends all native HTMLInputElement props except type (fixed to "date").
 *
 * Focus state: 2px outline with offset, using --color-primary for visibility.
 * Disabled state: reduced opacity (60%) + not-allowed cursor.
 * All colors bound to design.md tokens (--surface, --ink, --border-hairline, --color-primary).
 */
const DateInput = forwardRef<HTMLInputElement, Props>(
  ({ className, ...otherProps }, ref) => (
    <Input
      ref={ref}
      type="date"
      className={`w-full ${className ?? ""}`}
      {...otherProps}
    />
  ),
)

DateInput.displayName = "DateInput"

export default DateInput
