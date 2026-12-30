export type SaveState =
  | "saved" | "draft" | "unsaved" | "saving" | "unconfirmed" | "reconciling" | "offline" | "conflict" | "draftFailed"

/** What the header says about the version on screen. `draft` is about that version too, never an older one. */
export function saveState({ dirty, connected, status, conflict, draft }: {
  dirty: boolean
  connected: boolean
  status: "idle" | "saving" | "unconfirmed" | "reconciling"
  conflict: boolean
  /** `pending` lasts until the browser writes, a moment after the last input. */
  draft: "stored" | "pending" | "failed"
}): SaveState {
  if (status !== "idle") return status
  if (conflict) return "conflict"
  if (!dirty) return "saved"
  if (draft === "failed") return "draftFailed"
  if (!connected) return "offline"
  return draft === "stored" ? "draft" : "unsaved"
}
