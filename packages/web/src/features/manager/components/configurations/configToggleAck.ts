export interface TogglePending<T> {
  next: T
  previous: T
}

export type ToggleAck =
  | { type: "config"; value: unknown }
  | { type: "error" }
  | { type: "timeout" }

export type ToggleSettlement = "wait" | "saved" | "revert"

/** Success only when the config echo carries the value we just sent. */
export function settleConfigToggle<T>(
  pending: TogglePending<T> | null,
  event: ToggleAck,
): ToggleSettlement {
  if (!pending) return "wait"
  if (event.type === "config") {
    return Object.is(event.value, pending.next) ? "saved" : "wait"
  }
  return "revert"
}
