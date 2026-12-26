import type { ReactNode } from "react"

/**
 * SubmitButton — Unified submit button for all answer types.
 *
 * Press feedback is CSS-only (no framer-motion) to keep the hot path cheap
 * in 200-player MP rooms. Motion-reduce aware: disables transform on
 * prefers-reduced-motion users.
 */
interface Props {
  onClick?: () => void
  disabled: boolean
  children: ReactNode
  testId?: string
  /** Id of the form to submit, for the boards that are one. */
  form?: string
}

export default function SubmitButton({
  onClick,
  disabled,
  children,
  testId,
  form,
}: Props) {
  return (
    <button
      type={form ? "submit" : "button"}
      form={form}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="button-primary w-full rounded-theme bg-brand-primary px-8 py-3 phone-sideways:py-2 text-xl font-bold text-primary-contrast-text transition duration-150 disabled:cursor-not-allowed disabled:opacity-50 motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none lg:px-12 lg:py-5 lg:text-stage-value"
    >
      {children}
    </button>
  )
}
