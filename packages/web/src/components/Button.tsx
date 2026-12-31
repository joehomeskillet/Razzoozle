import type { ButtonHTMLAttributes, PropsWithChildren } from "react"
import { Children, forwardRef, isValidElement } from "react"
import { twMerge } from "@razzoozle/web/utils/twMerge"

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "stage"
export type ButtonSize = "sm" | "md" | "lg" | "icon"

type Props = ButtonHTMLAttributes<HTMLButtonElement> &
  PropsWithChildren & {
    variant?: ButtonVariant
    size?: ButtonSize
    classNameContent?: string
  }

const baseClasses =
  "inline-flex items-center justify-center rounded-lg font-semibold transition-colors " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed"

const variantClasses: Record<ButtonVariant, string> = {
  // Use the game primary directly so scoped console overrides also apply.
  // In the console a disabled primary is quiet grey, like the footer actions.
  primary:
    "button-primary bg-brand-primary text-primary-contrast-text " +
    "in-[.console-shell]:disabled:bg-surface-3 in-[.console-shell]:disabled:text-ink-medium " +
    "in-[.console-shell]:disabled:opacity-100",
  secondary:
    "button-secondary border-2 border-hairline bg-surface text-ink-muted active:bg-surface-3",
  // Neutral action on the player stage. secondary's console ink and surface
  // washes stay off the field (design.md 8.D).
  stage:
    "button-stage border-2 border-hairline bg-surface text-field-ink active:brightness-95",
  // The console uses its pinned status pair for destructive actions (D6).
  danger:
    "button-danger bg-button-danger text-surface in-[.console-shell]:text-status-offline-text active:bg-danger-pressed",
  ghost:
    "button-ghost bg-transparent text-ink-medium active:bg-surface-4",
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-11 px-3 py-2 text-sm",
  // Default — 44px min touch target.
  md: "min-h-11 px-4 py-2 text-base",
  // Prominent — 48px min touch target.
  lg: "min-h-12 px-6 py-2 text-lg",
  // Icon-only — 44px square. Pair with an aria-label on the call site.
  icon: "size-11 p-0",
}

// Keep the same text box when the border grows from 1 to 2 px.
const borderedPadding = { sm: "px-2.75 py-1.75", md: "px-3.75 py-1.75", lg: "px-5.75 py-1.75", icon: "" }

/** The look of a Button for a link, which stays a link. */
export const buttonClass = (variant: ButtonVariant, size: ButtonSize, className?: string) =>
  twMerge(
    baseClasses, "text-center", variantClasses[variant], sizeClasses[size],
    variant === "ghost" && size !== "icon" && "underline decoration-2 underline-offset-4",
    (variant === "secondary" || variant === "stage") && !className?.split(/\s+/).includes("border-0") && borderedPadding[size],
    className,
  )

const Button = forwardRef<HTMLButtonElement, Props>(
  (
    {
      children,
      className,
      classNameContent,
      variant = "primary",
      size = "md",
      ...otherProps
    },
    ref,
  ) => {
    const hasElement = Array.isArray(children) ? children.some(isValidElement) : isValidElement(children)
    return (
      <button
        ref={ref}
        className={buttonClass(
          variant,
          size,
          otherProps.disabled || String(otherProps["aria-disabled"]) === "true"
            ? className?.split(/\s+/).filter((name) => !name.includes("hover:")).join(" ")
            : className,
        )}
        {...otherProps}
      >
        <div
          className={twMerge(
            "min-w-0 wrap-break-word",
            hasElement ? "flex items-center justify-center [&>svg]:size-5 [&>svg]:shrink-0" : "text-center",
            classNameContent,
            "gap-2",
          )}
        >
          {/* Beside an icon, anonymous text cannot shrink below its longest word. */}
          {hasElement && Array.isArray(children)
            ? Children.map(children, child => typeof child === "string" ? <span className="min-w-0">{child}</span> : child)
            : children}
        </div>
      </button>
    )
  },
)

Button.displayName = "Button"

export default Button
