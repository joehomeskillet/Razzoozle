import clsx from "clsx"
import { forwardRef, useId } from "react"
import { useTranslation } from "react-i18next"
import {
  SettingRowRestartBadge,
  SettingRowStatusMessage,
  SettingRowDescription,
  settingRowSideClass,
  type SettingRowLayout,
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
  /** Reason shown next to the switch, below the row on phones (and announced with it) when disabled. */
  disabledReason?: string
  /** Row container ID for aria-describedby chaining. */
  id?: string
  /** Additional className for responsive width/padding. */
  className?: string
  /** Place the label beside the switch (default) or above it at every width. */
  layout?: SettingRowLayout
}

/**
 * A label + toggle-switch row.
 *
 * `role="switch"`, `aria-checked`, `≥44px` hit area, `focus-visible` ring.
 * Label sits left, toggle right. Optional description, restartBadge, statusMessage below.
 * Below `sm` the toggle stays beside the label and the texts span the full row.
 *
 * ARIA chaining (aria-labelledby/aria-describedby) derives from `id`, or from a
 * generated id when the prop is omitted.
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
      layout = "side",
    },
    ref
  ) => {
    const { t } = useTranslation("common")
    const generatedId = useId()
    const baseId = id ?? generatedId
    const titleId = `${baseId}-title`
    const switchId = `${baseId}-switch`
    const descId = description ? `${baseId}-desc` : undefined
    const statusId = statusMessage ? `${baseId}-status` : undefined
    const activeReason = disabled ? disabledReason : undefined
    const reasonId = activeReason ? `${baseId}-reason` : undefined
    const describedBy = clsx(descId, statusId, reasonId)
    const side = layout === "side"

    const isInteractionDisabled = disabled || pending
    const cursorClass = pending ? "cursor-wait" : disabled ? "cursor-not-allowed" : "cursor-pointer"

    return (
      <div
        ref={ref}
        className={clsx(
          side
            ? clsx("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1", settingRowSideClass)
            : "flex flex-col gap-1",
          className
        )}
        id={id}
        title={activeReason || undefined}
      >
        <label
          id={titleId}
          htmlFor={switchId}
          className={clsx(
            "shrink-0 text-sm font-medium text-ink-muted",
            "flex flex-wrap items-start gap-2",
            cursorClass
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

        <div className={side ? "contents sm:flex sm:min-h-11 sm:items-center sm:gap-3" : "flex min-h-11 flex-wrap items-center gap-x-3"}>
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
              // Extends the 28px track to a 44px touch target (D8).
              "before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] max-sm:my-2",
              "transition-colors",
              cursorClass,
              isInteractionDisabled && "opacity-50",
              checked ? "bg-brand-primary" : "bg-surface-5"
            )}
          >
            <span
              className={clsx(
                "inline-block size-5 rounded-full bg-surface shadow transition-transform",
                checked ? "translate-x-6" : "translate-x-1"
              )}
            />
          </button>
          {reasonId && (
            <span id={reasonId} className="text-xs text-ink-medium max-sm:col-span-2">
              {activeReason}
            </span>
          )}
        </div>

        {description && (
          <>
            {side && <div aria-hidden className="hidden sm:block" />}
            <SettingRowDescription
              description={description}
              descId={descId}
            />
          </>
        )}

        {statusMessage && (
          <>
            {side && <div aria-hidden className="hidden sm:block" />}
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
