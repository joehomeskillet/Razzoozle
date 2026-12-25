import clsx from "clsx"
import { type ReactNode } from "react"
import Badge from "@razzoozle/web/components/manager/Badge"

/**
 * Maps tone to status message classname.
 * Centralizes tone → color mapping for consistency.
 */
export function toneToStatusClassName(
  tone: "success" | "error" | "pending"
): string {
  return clsx(
    "text-xs",
    tone === "error" && "text-[var(--state-wrong)]",
    tone === "success" && "text-[var(--state-correct)]",
    tone === "pending" && "text-[var(--ink-subtle)]"
  )
}

/**
 * SettingRowRestartBadge: Renders the restart-required badge.
 * Handles i18n fallback: restartBadgeLabel ?? t("restartRequired")
 */
export interface SettingRowRestartBadgeProps {
  /** Optional i18n-ized label text for restart badge. Falls back to i18n key if not provided. */
  restartBadgeLabel?: string
  /** i18n translation function (passed from parent's useTranslation hook). */
  t: (key: string) => string
}

export function SettingRowRestartBadge({
  restartBadgeLabel,
  t,
}: SettingRowRestartBadgeProps): ReactNode {
  const badgeLabel = restartBadgeLabel ?? t("restartRequired")
  return (
    <Badge className="shrink-0 whitespace-nowrap bg-status-pending-bg text-status-pending-text">
      {badgeLabel}
    </Badge>
  )
}

/**
 * SettingRowStatusMessage: Renders status message (error/success/pending).
 * Applies tone-based classname via centralized toneToStatusClassName.
 */
export interface SettingRowStatusMessageProps {
  statusMessage: {
    text: string
    tone: "success" | "error" | "pending"
  }
  statusId?: string
}

export function SettingRowStatusMessage({
  statusMessage,
  statusId,
}: SettingRowStatusMessageProps): ReactNode {
  return (
    <p
      id={statusId}
      className={clsx(toneToStatusClassName(statusMessage.tone), "max-sm:col-span-2")}
      role="status"
      aria-live="polite"
    >
      {statusMessage.text}
    </p>
  )
}

/**
 * SettingRowDescription: Renders optional description text below the control.
 * Centralized to enforce consistent styling across SettingRow variants.
 * Positioned in column 2 of the settings grid; no left padding applied (grid handles alignment).
 */
export interface SettingRowDescriptionProps {
  description: string
  descId?: string
}

export function SettingRowDescription({
  description,
  descId,
}: SettingRowDescriptionProps): ReactNode {
  return (
    <p
      id={descId}
      className="text-xs text-[var(--ink-subtle)] max-sm:col-span-2"
    >
      {description}
    </p>
  )
}
