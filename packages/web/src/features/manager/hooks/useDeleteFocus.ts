import { useRef, type MutableRefObject } from "react"

export type FocusTriggerEvent = { currentTarget: EventTarget | null }

// Safari does not focus a button on click, so activeElement stays on the
// previous control. currentTarget is the trigger button either way.
// https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus
export const captureFocusTrigger = (
  ref: MutableRefObject<HTMLElement | null>,
  event?: FocusTriggerEvent,
) => {
  const trigger = event?.currentTarget
  ref.current =
    trigger && typeof (trigger as HTMLElement).focus === "function"
      ? (trigger as HTMLElement)
      : null
}

/**
 * Focus of a delete dialog above a list. Radix knows no opener for a dialog
 * without a trigger. Cancelled: the button that opened it takes the focus again.
 * Once the deletion runs, that button is locked or gone: then the tick box above
 * the list takes it, or the heading if the list is empty.
 */
export const useDeleteFocus = (selectAllId: string, emptyFocusId?: string) => {
  const trigger = useRef<HTMLElement | null>(null)
  const focusList = () => {
    const target = document.getElementById(selectAllId)
      ?? (emptyFocusId ? document.getElementById(emptyFocusId) : null)
    target?.focus()
  }

  return {
    capture: (event?: FocusTriggerEvent) => captureFocusTrigger(trigger, event),
    focusList,
    /** On confirmation, where the button stays usable until its row disappears. */
    release: () => {
      trigger.current = null
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault()
      const returnFocus = trigger.current
      returnFocus?.focus()
      if (!returnFocus || document.activeElement !== returnFocus) {
        focusList()
      }
    },
  }
}
