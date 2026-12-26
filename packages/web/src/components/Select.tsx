import { fieldClasses } from "./Input"
import type { PropsWithChildren, SelectHTMLAttributes } from "react"
import { forwardRef } from "react"
import { twMerge } from "@razzoozle/web/utils/twMerge"

type Props = SelectHTMLAttributes<HTMLSelectElement> &
  PropsWithChildren & {
    className?: string
  }

/**
 * Native `<select>` wrapper primitive. Extends native select attributes,
 * forwards ref for direct DOM access, and applies token-bound styling.
 *
 * Base classes: consistent min-height touch target (44px), token-bound
 * colors, rounded radius (theme var), border, and D7 focus-visible ring
 * (2px, offset-2, --color-primary). Disabled state: cursor + opacity.
 * `pr-9` keeps the text clear of the arrow that @tailwindcss/forms paints on the right.
 *
 * Children are `<option>` elements passed by the caller.
 *
 * @example
 * <Select value={selected} onChange={(e) => setSelected(e.target.value)}>
 *   <option value="a">Option A</option>
 *   <option value="b">Option B</option>
 * </Select>
 */
const Select = forwardRef<HTMLSelectElement, Props>(
  ({ children, className, ...otherProps }, ref) => (
    <select
      ref={ref}
      className={twMerge(
        fieldClasses,
        "w-full pl-3 pr-9 enabled:cursor-pointer sm:w-auto",
        className,
      )}
      {...otherProps}
    >
      {children}
    </select>
  ),
)

Select.displayName = "Select"

export default Select
