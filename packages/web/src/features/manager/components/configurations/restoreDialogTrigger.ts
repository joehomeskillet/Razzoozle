// Radix modal dialogs call preventDefault() in onCloseAutoFocus and then focus
// only a registered Trigger. These resets open from controlled state, so the
// Trigger ref stays empty and Escape/Cancel drops focus. Restore it after that
// timeout (react-focus-scope schedules the same 0ms turn).

export function captureDialogTrigger(): HTMLElement | null {
  if (typeof document === "undefined" || typeof HTMLElement === "undefined") {
    return null
  }

  const active = document.activeElement
  return active instanceof HTMLElement ? active : null
}

export function restoreDialogTrigger(trigger: HTMLElement | null): void {
  if (!trigger?.isConnected) return

  setTimeout(() => {
    if (trigger.isConnected) trigger.focus()
  }, 0)
}
