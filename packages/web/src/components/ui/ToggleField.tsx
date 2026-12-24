import clsx from "clsx"
import { forwardRef, useId } from "react"
import { useTranslation } from "react-i18next"
import {
  SettingRowRestartBadge,
  SettingRowStatusMessage,
  SettingRowDescription,
} from "./SettingRowMeta"

export interface ToggleFieldProps {
  /** Visible label text. */
  label: string
  /** Optional muted help text shown below the row. */
  description?: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  /** Whether the control is in a pending/loading state. Disables interaction independently of `disabled`. */
  pending?: boolean
  /** Optional badge signal that the setting requires restart. */
  restartBadge?: boolean
  /** Optional i18n-ized label text for restart badge. If not provided, uses default i18n key. */
  restartBadgeLabel?: string
  /** Optional status message (validation error, success, pending save). */
  statusMessage?: {
    text: string
    tone: "success" | "error" | "pending"
  }
  /** Reason shown below the row (and as tooltip) while disabled. */
  disabledReason?: string
  /** Row container ID for aria-describedby chaining. */
  id?: string
  /** Additional className for responsive width/padding. */
  className?: string
}

/**
 * A label + toggle-switch row.
 *
 * `role="switch"`, `aria-checked`, `≥44px` hit area, `focus-visible` ring.
 * Label sits left, toggle right. Optional description, restartBadge, statusMessage below.
 * Stacks below `sm`.
 *
 * Supports ARIA chaining via `id` prop for aria-labelledby/aria-describedby.
 * Supports forwardRef for focus restoration and scroll coordination.
 */
const ToggleField = forwardRef<HTMLDivElement, ToggleFieldProps>(
  (
    {
      label,
      description,
      checked,
      onChange,
      disabled,
      pending,
      restartBadge,
      restartBadgeLabel,
      statusMessage,
      disabledReason,
      id,
      className,
    },
    ref
  ) => {
    const { t } = useTranslation("common")
    const fallbackId = useId()
    const baseId = id ?? fallbackId
    const switchId = `${baseId}-switch`
    const titleId = `${baseId}-title`
    const descId = description ? `${baseId}-desc` : undefined
    const statusId = statusMessage ? `${baseId}-status` : undefined
    const activeReason = disabled ? disabledReason : undefined
    const reasonId = activeReason ? `${baseId}-reason` : undefined
    const describedBy = clsx(descId, reasonId, statusId)

    const isInteractionDisabled = disabled || pending
    const cursorClass = pending ? "cursor-wait" : disabled ? "cursor-not-allowed" : "cursor-pointer"

    return (
      <div
        ref={ref}
        className={clsx(
          "flex flex-col gap-2 sm:grid sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-center sm:gap-x-4 sm:gap-y-1",
          className
        )}
        id={id}
        title={activeReason || undefined}
      >
        {/* Row 1: Label (col 1) + Toggle Control (col 2) */}
        <label
          id={titleId}
          htmlFor={switchId}
          className={clsx(
            "shrink-0 text-sm font-medium text-[var(--ink-muted)]",
            "flex flex-wrap items-start gap-2",
            cursorClass,
            isInteractionDisabled && "opacity-50"
          )}
        >
          {label}
          {restartBadge && (
            <SettingRowRestartBadge
              restartBadgeLabel={restartBadgeLabel}
              t={t}
            />
          )}
        </label>

        <div className={clsx("flex min-h-11 flex-1 items-center", isInteractionDisabled && "opacity-50")}>
          <button
            id={switchId}
            type="button"
            role="switch"
            aria-checked={checked}
            aria-labelledby={titleId}
            aria-describedby={describedBy || undefined}
            aria-invalid={statusMessage?.tone === "error"}
            disabled={isInteractionDisabled}
            onClick={() => onChange(!checked)}
            className={clsx(
              "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full",
              // 28px track, 44px touch target (design.md D8).
              "before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']",
              "transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
              cursorClass,
              checked ? "bg-[var(--color-primary)]" : "bg-[var(--surface-5)]"
            )}
          >
            <span
              className={clsx(
                "inline-block size-5 rounded-full bg-[var(--surface)] shadow transition-transform",
                checked ? "translate-x-6" : "translate-x-1"
              )}
            />
          </button>
        </div>

        {/* Row 2: Description with hidden spacer in col 1 + description in col 2 */}
        {description && (
          <>
            <div aria-hidden className="hidden sm:block" />
            <SettingRowDescription
              description={description}
              descId={descId}
            />
          </>
        )}

        {/* Row 3: Disabled reason, visible because touch devices have no tooltip */}
        {activeReason && (
          <>
            <div aria-hidden className="hidden sm:block" />
            <SettingRowDescription
              description={activeReason}
              descId={reasonId}
            />
          </>
        )}

        {/* Row 4: Status with hidden spacer in col 1 + status in col 2 */}
        {statusMessage && (
          <>
            <div aria-hidden className="hidden sm:block" />
            <SettingRowStatusMessage
              statusMessage={statusMessage}
              statusId={statusId}
            />
          </>
        )}
      </div>
    )
  }
)

ToggleField.displayName = "ToggleField"
export default ToggleField
