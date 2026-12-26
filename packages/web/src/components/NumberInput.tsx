import type { InputHTMLAttributes } from "react"
import { forwardRef } from "react"
import Input from "./Input"

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  className?: string
}

/**
 * NumberInput — a native `<input type="number">` wrapper styled to the D7 spec.
 * Extends InputHTMLAttributes to pass through min, max, step, value, onChange,
 * disabled, etc. All colors and spacing bound to design.md tokens (no raw hex).
 *
 * Focus-visible ring (outline-2, offset-2) uses --color-primary for contrast.
 * Disabled state reduces opacity to 60% and sets cursor-not-allowed.
 */
const NumberInput = forwardRef<HTMLInputElement, Props>(
  ({ className, ...otherProps }, ref) => (
    <Input
      ref={ref}
      type="number"
      className={`w-full ${className ?? ""}`}
      {...otherProps}
    />
  ),
)

NumberInput.displayName = "NumberInput"

export default NumberInput
