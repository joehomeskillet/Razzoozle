import * as Dialog from "@radix-ui/react-dialog"
import { Portal, Overlay } from "@radix-ui/react-dialog"
import clsx from "clsx"
import { X, type LucideIcon } from "lucide-react"
import type { ReactNode, SyntheticEvent } from "react"
import { useTranslation } from "react-i18next"

export interface DialogPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  titleId: string
  title: ReactNode
  children: ReactNode
  contentId?: string
  contentTestId?: string
  maxWidth?: "md" | "lg"
  scrollable?: boolean
  /** Optional 20px context icon rendered before the title. */
  headerIcon?: LucideIcon
  /** Optional single-line subline rendered below the title. */
  subtitle?: ReactNode
  /**
   * Optional action row rendered below the body, wrapped in the
   * `mt-6 flex justify-end gap-2` shell (ConfigKlassen.tsx:340 precedent).
   * DialogPanel stays presentational — callers own draft/commit/rollback
   * logic for whatever the footer's actions do.
   */
  footer?: ReactNode
}

const FOCUSABLE_SELECTOR =
  'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * Finds the first focusable descendant of `container` that isn't
 * `closeButton`. The close button sits first in DOM order (header renders
 * before body), so Radix's default "focus the first tabbable element"
 * behavior would otherwise land on it instead of the first real form
 * control. Exported for direct unit testing without a real DOM.
 */
export const getInitialFocusTarget = (
  container: Element,
  closeButton: Element | null,
): HTMLElement | null => {
  const candidates = container.querySelectorAll<HTMLElement>(
    FOCUSABLE_SELECTOR,
  )
  for (const candidate of Array.from(candidates)) {
    if (candidate !== closeButton) {
      return candidate
    }
  }
  return null
}

// Shared Radix Dialog chrome (overlay + centered content surface + the
// title/close header) that was duplicated verbatim across ConfigKlassen,
// CreateStudentDialog, PinDialog and EditLabelDialog.
// Callers only supply the title and body; open/close wiring, aria-labelledby
// and the close button's focus ring live here once.
const DialogPanel = ({
  open,
  onOpenChange,
  titleId,
  title,
  contentId,
  contentTestId,
  children,
  maxWidth = "lg",
  scrollable = false,
  headerIcon: HeaderIcon,
  subtitle,
  footer,
}: DialogPanelProps) => {
  const { t } = useTranslation()
  // The focus stays inside during the fade-out: Enter must not run what Escape
  // has just cancelled.
  const swallowWhenClosed = open
    ? undefined
    : (event: SyntheticEvent) => {
        event.preventDefault()
        event.stopPropagation()
      }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Portal>
        <Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          aria-labelledby={titleId}
          onClickCapture={swallowWhenClosed}
          onKeyDownCapture={swallowWhenClosed}
          onOpenAutoFocus={
            contentId
              ? (event) => {
                  event.preventDefault()
                  if (typeof document === "undefined") return
                  const container = document.getElementById(contentId)
                  if (!container) return
                  const closeButton = container.querySelector<HTMLElement>(
                    "[data-dialog-close-button]",
                  )
                  getInitialFocusTarget(container, closeButton)?.focus()
                }
              : undefined
          }
          onCloseAutoFocus={
            contentId
              ? (event) => {
                  event.preventDefault()
                  if (typeof document === "undefined") return
                  document
                    .getElementById(`${contentId}-trigger`)
                    ?.focus()
                }
              : undefined
          }
          className={clsx(
            // Portaled out of .console-shell: re-pin the console tokens here.
            "console-shell fixed dialog-center data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out z-50 w-full rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-[var(--shadow-flat)]",
            scrollable && "max-h-dvh overflow-y-auto",
            maxWidth === "md" ? "max-w-md" : "max-w-lg",
          )}
          id={contentId}
          data-testid={contentTestId}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title
                id={titleId}
                className="flex items-center gap-2 text-lg font-semibold text-[var(--ink)]"
              >
                {HeaderIcon && (
                  <HeaderIcon
                    className="size-5 shrink-0 text-[var(--ink-muted)]"
                    aria-hidden
                  />
                )}
                {title}
              </Dialog.Title>
              {subtitle && (
                <p className="mt-1 text-sm leading-6 text-[var(--ink-subtle)]">
                  {subtitle}
                </p>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                data-dialog-close-button
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center text-[var(--ink-faint)] hover:text-[var(--ink-medium)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                aria-label={t("common:close")}
              >
                <X className="size-5" />
              </button>
            </Dialog.Close>
          </div>

          {children}

          {footer && (
            <div className="mt-6 flex justify-end gap-2">{footer}</div>
          )}
        </Dialog.Content>
      </Portal>
    </Dialog.Root>
  )
}

export default DialogPanel
