import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import { forwardRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  SettingRowRestartBadge,
  SettingRowStatusMessage,
  SettingRowDescription,
  settingRowSideClass,
  type SettingRowLayout,
} from "./SettingRowMeta"

export interface LabelRowProps {
  /** Visible label text. */
  label: string
  /** When provided, renders as `<label htmlFor>` for a11y. */
  htmlFor?: string
  /** Optional help text shown in a muted line below the row. */
  description?: string
  /** The form control (input, select, …). */
  children: ReactNode
  /** Optional badge signal that the setting requires restart. */
  restartBadge?: boolean
  /** Optional i18n-ized label text for restart badge. If not provided, uses default i18n key. */
  restartBadgeLabel?: string
  /** Optional status message (validation error, success, pending save). */
  statusMessage?: {
    text: string
    tone: "success" | "error" | "pending"
  }
  /** Reason shown in tooltip/aria when disabled. */
  disabledReason?: string
  /** Row container ID for aria-describedby chaining. */
  id?: string
  /** Additional className for responsive width/padding. */
  className?: string
  /** Disable the control row. */
  disabled?: boolean
  /** Optional 16px icon rendered before the label text (star-brand.md Dialog-Muster). */
  icon?: LucideIcon
  /** Place the label beside the field (default) or above it at every width. */
  layout?: SettingRowLayout
}

/**
 * A label + control row. The control keeps a `min-h-11` (44px) hit area.
 *
 * Layout: label text left, control (children) right, `gap-4` (16px).
 * Optional `description`, `restartBadge`, and `statusMessage` below the control.
 * Stacks (label above control) below `sm`.
 *
 * Supports ARIA chaining via `id` prop for aria-labelledby/aria-describedby.
 * Supports forwardRef for focus restoration and scroll coordination.
 */
const LabelRow = forwardRef<HTMLDivElement, LabelRowProps>(
  (
    {
      label,
      htmlFor,
      description,
      children,
      restartBadge,
      restartBadgeLabel,
      statusMessage,
      disabledReason,
      id,
      className,
      disabled,
      icon: Icon,
      layout = "side",
    },
    ref
  ) => {
    const { t } = useTranslation("common")
    const LabelTag = htmlFor ? "label" : "span"
    const titleId = id ? `${id}-title` : undefined
    const descId = id && description ? `${id}-desc` : undefined
    const statusId = id && statusMessage ? `${id}-status` : undefined
    const describedBy = clsx(descId, statusId)
    const side = layout === "side"

    return (
      <div
        ref={ref}
        className={clsx(
          "flex flex-col gap-1",
          side && clsx("sm:grid sm:items-start sm:gap-x-4", settingRowSideClass),
          className
        )}
        id={id}
        title={disabled && disabledReason ? disabledReason : undefined}
      >
        <LabelTag
          {...(htmlFor ? { htmlFor } : {})}
          id={titleId}
          className={clsx(
            "shrink-0 text-sm font-medium text-ink-muted",
            "flex flex-wrap items-start gap-2",
            side && "sm:min-h-11 sm:py-2.5",
            htmlFor && "cursor-pointer"
          )}
        >
          {Icon && (
            <Icon
              className="mt-0.5 size-4 shrink-0 text-ink-muted"
              aria-hidden
            />
          )}
          {label}
          {restartBadge && (
            <SettingRowRestartBadge
              restartBadgeLabel={restartBadgeLabel}
              t={t}
            />
          )}
        </LabelTag>

        <div
          className={clsx(
            "flex min-h-11 min-w-0 flex-1 items-center gap-2",
            disabled && "opacity-50"
          )}
          aria-describedby={describedBy || undefined}
        >
          <div className="min-w-0 flex-1">{children}</div>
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

LabelRow.displayName = "LabelRow"
export default LabelRow
