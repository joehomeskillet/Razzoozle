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
  /** Label text, also announced when the label is visually hidden. */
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
  /** Short label beside the compact toolbar switch, shown from sm up. */
  compactLabel?: string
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
      compactLabel,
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
    const compact = compactLabel !== undefined

    const isInteractionDisabled = disabled || pending
    const cursorClass = pending ? "cursor-wait" : disabled ? "cursor-not-allowed" : "cursor-pointer"

    return (
      <div
        ref={ref}
        className={clsx(
          compact ? "inline-flex items-center" : side
            ? clsx("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1", settingRowSideClass)
            : "flex flex-col gap-1",
          className
        )}
        id={id}
        title={activeReason || (compact ? label : undefined)}
      >
        <label
          id={titleId}
          htmlFor={switchId}
          className={clsx(
            cursorClass,
            compact
              ? "sr-only order-last text-sm font-semibold text-ink sm:not-sr-only"
              : "flex shrink-0 flex-wrap items-start gap-2 text-sm font-medium text-ink-muted",
          )}
        >
          {compact ? (
            <>
              <span className="sm:hidden">{label}</span>
              <span className="hidden sm:inline">{compactLabel}</span>
            </>
          ) : label}
          {restartBadge && (
            <SettingRowRestartBadge
              restartBadgeLabel={restartBadgeLabel}
              t={t}
            />
          )}
        </label>

        <div className={compact ? "contents" : side ? "contents sm:flex sm:min-h-11 sm:items-center sm:gap-3" : "flex min-h-11 flex-wrap items-center gap-x-3"}>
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
              "relative inline-flex shrink-0 items-center rounded-sm transition-colors",
              compact
                ? "size-11 justify-center bg-surface hover:bg-surface-3 focus-visible:outline-ink"
                : [
                  "h-7 w-12 border-2 px-0.5",
                  // Extends the 28px track to a 44px touch target (D8).
                  "before:absolute before:-inset-x-0.5 before:-inset-y-2.5 before:content-[''] max-sm:my-2",
                  checked ? "border-ink bg-ink" : "border-hairline bg-surface",
                ],
              cursorClass,
              isInteractionDisabled && "opacity-50",
            )}
          >
            {/* The toolbar shows the same switch, a size smaller inside its touch target. */}
            <span
              aria-hidden
              className={compact ? clsx(
                "flex h-5 w-9 items-center rounded-sm border-2 px-0.5 transition-colors",
                checked ? "border-ink bg-ink" : "border-hairline bg-surface",
              ) : "contents"}
            >
              <span
                className={clsx(
                  "inline-block rounded-xs transition-transform",
                  compact ? "size-3" : "size-5",
                  checked ? (compact ? "translate-x-4" : "translate-x-5") : "translate-x-0",
                  checked ? "bg-surface" : "bg-ink-subtle",
                )}
              />
            </span>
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
