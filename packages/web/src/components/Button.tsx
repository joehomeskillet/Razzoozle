import clsx from "clsx"
import type { ButtonHTMLAttributes, PropsWithChildren } from "react"
import { forwardRef } from "react"
import { twMerge } from "tailwind-merge"

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "stage"
export type ButtonSize = "sm" | "md" | "lg" | "icon"

type Props = ButtonHTMLAttributes<HTMLButtonElement> &
  PropsWithChildren & {
    variant?: ButtonVariant
    size?: ButtonSize
    classNameContent?: string
  }

/**
 * Shared base applied to every variant: consistent radius/shadow surface,
 * a single transition channel (colors), disabled affordances and a
 * visible focus-visible ring (2px, offset-2). Ring colour is overridden
 * per-variant so it always meets contrast against the button surface.
 */
const baseClasses =
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold " +
  "transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed"

const variantClasses: Record<ButtonVariant, string> = {
  // Use the game primary directly so scoped console overrides also apply.
  // In the console a disabled primary is quiet grey, like the footer actions.
  primary:
    "button-primary bg-brand-primary text-primary-contrast-text shadow-[var(--shadow-flat)] focus-visible:outline-[var(--color-primary)] " +
    "in-[.console-shell]:disabled:bg-surface-3 in-[.console-shell]:disabled:text-ink-medium " +
    "in-[.console-shell]:disabled:shadow-none in-[.console-shell]:disabled:opacity-100",
  // Neutral actions — paper-white surface, gray border, gray-700 text (AA).
  // Ring uses the runtime accent so it reads against the light surface.
  secondary:
    "button-secondary bg-[var(--surface)] text-[var(--ink-muted)] border border-[var(--border-hairline)] shadow-sm " +
    "active:bg-[var(--surface-3)] " +
    "focus-visible:outline-[var(--color-primary)]",
  // Neutral action on the player stage. secondary's console ink and surface
  // washes stay off the field (design.md 8.D).
  stage:
    "button-stage border border-[var(--border-hairline)] bg-white text-field-ink shadow-sm " +
    "active:brightness-95 " +
    "focus-visible:outline-[var(--color-primary)]",
  // The console uses its pinned status pair for destructive actions (D6).
  danger:
    "button-danger bg-button-danger text-white shadow-sm " +
    "in-[.console-shell]:text-status-offline-text active:bg-danger-pressed " +
    "focus-visible:outline-[var(--color-primary)]",
  // Subtle / tertiary — transparent until interaction. gray-600 text (AA on
  // light backgrounds). Ring uses the runtime accent.
  ghost:
    "button-ghost bg-transparent text-[var(--ink-medium)] active:bg-[var(--surface-4)] " +
    "focus-visible:outline-[var(--color-primary)]",
}

const sizeClasses: Record<ButtonSize, string> = {
  // Compact rows (~36px) — below 44px on purpose, for dense toolbars only.
  sm: "h-9 px-3 text-sm",
  // Default — 44px min touch target.
  md: "min-h-11 px-4 py-2 text-base",
  // Prominent — 48px min touch target.
  lg: "min-h-12 px-6 py-2 text-lg",
  // Icon-only — 44px square. Pair with an aria-label on the call site.
  icon: "size-11 p-0",
}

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
  ) => (
    <button
      ref={ref}
      className={twMerge(
        clsx(
          baseClasses,
          variantClasses[variant],
          sizeClasses[size],
          otherProps.disabled || String(otherProps["aria-disabled"]) === "true"
            ? className?.split(/\s+/).filter((name) => !name.includes("hover:")).join(" ")
            : className,
        ),
      )}
      {...otherProps}
    >
      <div
        className={twMerge(
          clsx("flex items-center justify-center gap-2", classNameContent),
        )}
      >
        {children}
      </div>
    </button>
  ),
)

Button.displayName = "Button"

export default Button
