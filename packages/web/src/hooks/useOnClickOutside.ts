import { type RefObject, useEffect } from "react"

type EventType =
  | "mousedown"
  | "mouseup"
  | "touchstart"
  | "touchend"
  | "focusin"
  | "focusout"

interface Options {
  ref: RefObject<HTMLElement | null> | Array<RefObject<HTMLElement | null>>
  handler: (_event: MouseEvent | TouchEvent | FocusEvent) => void
  eventType?: EventType
  eventListenerOptions?: AddEventListenerOptions
}

export const useOnClickOutside = <T extends HTMLElement = HTMLElement>({
  ref,
  handler,
  eventType = "mousedown",
  eventListenerOptions = {},
}: Options & { ref: RefObject<T | null> | Array<RefObject<T | null>> }) => {
  useEffect(() => {
    const listener = (event: MouseEvent | TouchEvent | FocusEvent) => {
      const target = event.target as Node

      if (!target.isConnected) {
        return
      }

      const isOutside = Array.isArray(ref)
        ? ref
            .filter((r) => Boolean(r.current))
            .every((r) => r.current && !r.current.contains(target))
        : ref.current && !ref.current.contains(target)

      if (isOutside) {
        handler(event)
      }
    }

    document.addEventListener(
      eventType,
      listener as EventListener,
      eventListenerOptions,
    )

    // A focus change out of the document has no matching focusin event.
    const onFocusLoss = (event: FocusEvent) => {
      if (event.relatedTarget !== null) return
      const target = event.target as Node
      // A focused control can also blur while React removes it on explicit close.
      queueMicrotask(() => {
        if (target.isConnected && document.activeElement === document.body) handler(event)
      })
    }
    const view = document.defaultView
    if (eventType === "focusin") {
      document.addEventListener("focusout", onFocusLoss)
      view?.addEventListener("blur", handler)
    }

    return () => {
      document.removeEventListener(
        eventType,
        listener as EventListener,
        eventListenerOptions,
      )
      if (eventType === "focusin") {
        document.removeEventListener("focusout", onFocusLoss)
        view?.removeEventListener("blur", handler)
      }
    }
  }, [ref, handler, eventType, eventListenerOptions])
}
