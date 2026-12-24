export const QUIZZ_ACK_TIMEOUT_MS = 8000

export interface DeleteLedger {
  pending: string[]
  ok: number
  failed: number
  lastError: string | null
}

export function beginDeletes(ids: string[]): DeleteLedger {
  return { pending: [...ids], ok: 0, failed: 0, lastError: null }
}

export function ackDeleteSuccess(
  ledger: DeleteLedger,
  id: string,
): { ledger: DeleteLedger; done: boolean } {
  if (!ledger.pending.includes(id)) {
    return { ledger, done: ledger.pending.length === 0 }
  }

  const next: DeleteLedger = {
    ...ledger,
    pending: ledger.pending.filter((item) => item !== id),
    ok: ledger.ok + 1,
  }

  return { ledger: next, done: next.pending.length === 0 }
}

export function ackDeleteError(
  ledger: DeleteLedger,
  message: string,
): { ledger: DeleteLedger; done: boolean } {
  if (ledger.pending.length === 0) {
    return { ledger, done: true }
  }

  const next: DeleteLedger = {
    ...ledger,
    pending: ledger.pending.slice(1),
    failed: ledger.failed + 1,
    lastError: message,
  }

  return { ledger: next, done: next.pending.length === 0 }
}

export function ackDeleteTimeout(ledger: DeleteLedger): DeleteLedger {
  return {
    ...ledger,
    failed: ledger.failed + ledger.pending.length,
    pending: [],
  }
}

export function ackDuplicate(
  pendingSourceId: string | null,
  event:
    | { type: "success"; sourceId: string }
    | { type: "error" }
    | { type: "timeout" },
): "ok" | "fail" | "ignore" {
  if (!pendingSourceId) return "ignore"
  if (event.type === "success") {
    return event.sourceId === pendingSourceId ? "ok" : "ignore"
  }
  return "fail"
}
