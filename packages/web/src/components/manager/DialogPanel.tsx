import * as Dialog from "@radix-ui/react-dialog"
import { Portal, Overlay } from "@radix-ui/react-dialog"
import clsx from "clsx"
import { X, type LucideIcon } from "lucide-react"
import { type ComponentProps, type ReactNode, type SyntheticEvent, useState } from "react"
import { useTranslation } from "react-i18next"

/** 512, 672, 896 and 1152 px wide. From `m` on the dialog fills a phone. */
export type DialogSize = "s" | "m" | "l" | "xl"

export interface DialogPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  titleId: string
  title: ReactNode
  children: ReactNode
  contentId?: string
  contentTestId?: string
  onOpenAutoFocus?: (event: Event) => void
  onInteractOutside?: ComponentProps<typeof Dialog.Content>["onInteractOutside"]
  /** Keeps title and footer in place while the body scrolls. Wins over `maxWidth`. */
  size?: DialogSize | "sheet"
  maxWidth?: "md" | "lg"
  /** @deprecated All panels scroll when their content exceeds the viewport. */
  scrollable?: boolean
  /** Optional 20px context icon rendered before the title. */
  headerIcon?: LucideIcon
  /** Optional single-line subline rendered below the title. */
  subtitle?: ReactNode
  /**
   * Optional action row rendered below the body, the main action last.
   * DialogPanel stays presentational — callers own draft/commit/rollback
   * logic for whatever the footer's actions do.
   */
  footer?: ReactNode
  /**
   * Where focus goes on close, for a panel without a `${contentId}-trigger` element.
   * Without both it returns to where it was when the panel opened.
   */
  onCloseAutoFocus?: (event: Event) => void
}

const FOCUSABLE_SELECTOR =
  ':is(input, select, textarea, button, a[href], [tabindex]:not([tabindex="-1"], [data-dialog-body])):not(:disabled)'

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
  onOpenAutoFocus,
  onInteractOutside,
  children,
  size,
  maxWidth = "lg",
  headerIcon: HeaderIcon,
  subtitle,
  footer,
  onCloseAutoFocus,
}: DialogPanelProps) => {
  const { t } = useTranslation()
  // Radix knows no opener without a trigger. Read while rendering: an autoFocus
  // field takes the focus before any effect runs.
  const focused = () => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null))
  const [wasOpen, setWasOpen] = useState(open)
  const [opener, setOpener] = useState(() => (open ? focused() : null))
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setOpener(focused())
  }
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
        <Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out fixed inset-0 z-50 bg-overlay" />
        <Dialog.Content
          aria-describedby={undefined}
          aria-labelledby={titleId}
          onClickCapture={swallowWhenClosed}
          onKeyDownCapture={swallowWhenClosed}
          onInteractOutside={onInteractOutside}
          onOpenAutoFocus={
            onOpenAutoFocus ?? (contentId
              ? (event) => {
                  if (typeof document === "undefined") return
                  const container = document.getElementById(contentId)
                  if (!container) return
                  const closeButton = container.querySelector<HTMLElement>(
                    "[data-dialog-close-button]",
                  )
                  const target = getInitialFocusTarget(container, closeButton) ?? closeButton
                  if (!target) return
                  event.preventDefault()
                  target.focus()
                }
              : undefined)
          }
          onCloseAutoFocus={
            onCloseAutoFocus ?? (contentId
              ? (event) => {
                  event.preventDefault()
                  if (typeof document === "undefined") return
                  document
                    .getElementById(`${contentId}-trigger`)
                    ?.focus()
                }
              : (event) => {
                  // Gone or never focused (Safari, mouse): leave it to Radix.
                  if (!opener?.isConnected || opener === document.body) return
                  event.preventDefault()
                  opener.focus()
                })
          }
          className={clsx(
            // Portaled out of .console-shell: re-pin the console tokens here.
            "console-shell fixed z-50 overflow-y-auto wrap-anywhere bg-surface",
            size === "sheet"
              ? "workspace animate-sheet-in inset-x-0 bottom-0 rounded-t-sm border-2 border-b-0 border-ink"
              : "dialog-center data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out w-dialog rounded-theme border-2 border-hairline",
            size
              ? `dialog-sized dialog-${size}`
              : ["console-scroll max-h-dvh p-6", maxWidth === "md" ? "max-w-md" : "max-w-lg"],
          )}
          id={contentId}
          data-testid={contentTestId}
        >
          <div className={clsx("flex items-start justify-between gap-3", size && "shrink-0 px-6 pt-6")}>
            <div className="min-w-0">
              <Dialog.Title
                id={titleId}
                className="flex items-start gap-2 text-lg font-semibold text-balance hyphens-auto text-ink"
              >
                {HeaderIcon && (
                  <HeaderIcon
                    className="mt-1 size-5 shrink-0 text-ink-muted"
                    aria-hidden
                  />
                )}
                {title}
              </Dialog.Title>
              {subtitle && (
                <p className="mt-1 text-sm leading-6 text-ink-subtle">
                  {subtitle}
                </p>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                data-dialog-close-button
                className="-my-2 -mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center text-ink-muted hover:text-ink"
                aria-label={t("common:close")}
              >
                <X className="size-5" />
              </button>
            </Dialog.Close>
          </div>

          {size ? (
            <div
              data-dialog-body
              tabIndex={0}
              className={clsx("console-scroll min-h-0 flex-auto overflow-y-auto overscroll-contain pt-2 focus-visible:-outline-offset-2",
                size !== "sheet" && "px-6 pb-6")}
            >
              {children}
            </div>
          ) : children}

          {footer && (
            <div
              className={clsx(
                size
                  ? "shrink-0 border-t-2 border-hairline px-6 pt-3.75 pb-[max(1rem,env(safe-area-inset-bottom))]"
                  : "mt-6",
                "flex flex-wrap items-center justify-end gap-2",
                // On a phone no label breaks: without room for all of them the
                // last one, the main action, moves above the others.
                "max-sm:flex-wrap-reverse max-sm:items-stretch max-sm:*:grow max-sm:*:basis-32 max-sm:*:whitespace-nowrap",
              )}
            >
              {footer}
            </div>
          )}
        </Dialog.Content>
      </Portal>
    </Dialog.Root>
  )
}

export default DialogPanel
