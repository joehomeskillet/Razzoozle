import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import Button from "@razzoozle/web/components/Button"
import type { DialogSize } from "@razzoozle/web/components/manager/DialogPanel"
import clsx from "clsx"
import { useRef, useState, type KeyboardEventHandler, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  /** Element that opens the dialog. Omit for controlled use (`open`/`onOpenChange`). */
  trigger?: ReactNode
  title: string
  description: ReactNode
  confirmLabel?: string
  /** What stays as it is, where "Cancel" could be read both ways. */
  cancelLabel?: string
  confirmVariant?: "primary" | "danger"
  onConfirm: () => void
  /** A third way out, between Cancel and Confirm. */
  extraAction?: { label: string; onClick: () => void }
  /** Keeps title and actions in place while the description scrolls. */
  size?: DialogSize
  /** Controlled open state. When provided, the dialog is driven by the caller. */
  open?: boolean
  /** Controlled open-state change handler (paired with `open`). */
  onOpenChange?: (open: boolean) => void
  /** Optional disabled state for the confirm button (e.g., for form validation gates). */
  confirmDisabled?: boolean
  /** Follow the game theme instead of the pinned console tokens (player pages). */
  gameTheme?: boolean
  /**
   * Where focus goes when Cancel or Escape closes the dialog. Controlled use
   * has no trigger for Radix to restore.
   */
  onCloseAutoFocus?: (event: Event) => void
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
}

const AlertDialog = ({
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel,
  confirmVariant = "danger",
  onConfirm,
  extraAction,
  size,
  open: controlledOpen,
  onOpenChange,
  confirmDisabled,
  gameTheme = false,
  onCloseAutoFocus,
  onKeyDown,
}: Props) => {
  const { t } = useTranslation()
  const [ownOpen, setOwnOpen] = useState(false)
  const open = controlledOpen ?? ownOpen
  // Callers clear their target when they close the dialog: keep the last text
  // while it fades out.
  const shown = useRef({ title, description, confirmLabel })
  if (controlledOpen !== false) shown.current = { title, description, confirmLabel }

  return (
    <RadixAlertDialog.Root
      open={open}
      onOpenChange={(next) => {
        setOwnOpen(next)
        onOpenChange?.(next)
      }}
    >
      {trigger && (
        <RadixAlertDialog.Trigger asChild>{trigger}</RadixAlertDialog.Trigger>
      )}

      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />

        <RadixAlertDialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          onKeyDown={onKeyDown}
          className={clsx(
            // Portaled out of .console-shell: re-pin the console tokens here.
            !gameTheme && "console-shell",
            "fixed dialog-center data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! z-50 w-dialog overflow-y-auto wrap-anywhere rounded-theme border-2 border-hairline bg-surface",
            size ? `dialog-sized dialog-${size}` : "console-scroll max-h-dvh max-w-lg p-6",
          )}
        >
          <RadixAlertDialog.Title
            className={clsx(
              "text-lg font-semibold text-balance hyphens-auto",
              size && "shrink-0 px-6 pt-6",
              gameTheme ? "text-field-ink" : "text-ink",
            )}
          >
            {shown.current.title}
          </RadixAlertDialog.Title>

          <RadixAlertDialog.Description
            tabIndex={size && 0}
            className={clsx(
              "whitespace-pre-line",
              size
                ? "console-scroll min-h-0 flex-auto overflow-y-auto overscroll-contain px-6 pt-2 pb-6 focus-visible:-outline-offset-2"
                : "mt-2",
              gameTheme ? "text-field-ink/70" : "text-ink-subtle",
            )}
          >
            {shown.current.description}
          </RadixAlertDialog.Description>

          <div
            className={clsx(
              size
                ? "shrink-0 border-t-2 border-hairline px-6 pt-3.75 pb-[max(1rem,env(safe-area-inset-bottom))]"
                : "mt-6",
              "flex flex-wrap items-center justify-end gap-2",
              "max-sm:flex-wrap-reverse max-sm:items-stretch max-sm:*:grow max-sm:*:basis-32 max-sm:*:whitespace-nowrap",
            )}
          >
            <RadixAlertDialog.Cancel asChild>
              <Button variant={gameTheme ? "stage" : "secondary"}>{cancelLabel ?? t("common:cancel")}</Button>
            </RadixAlertDialog.Cancel>

            {extraAction && (
              <RadixAlertDialog.Action asChild>
                <Button variant="ghost" onClick={extraAction.onClick} disabled={!open}>
                  {extraAction.label}
                </Button>
              </RadixAlertDialog.Action>
            )}

            <RadixAlertDialog.Action asChild>
              {/* The button keeps the focus during the fade-out: Enter must not
                  confirm what Escape has just cancelled. */}
              <Button variant={confirmVariant} onClick={onConfirm} disabled={confirmDisabled || !open}>
                {shown.current.confirmLabel ?? t("common:confirm")}
              </Button>
            </RadixAlertDialog.Action>
          </div>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

export default AlertDialog
