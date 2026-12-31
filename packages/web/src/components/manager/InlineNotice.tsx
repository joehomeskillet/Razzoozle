import type { JSX, ReactNode } from "react"
import Button from "../Button"

export interface InlineNoticeProps {
  tone: "info" | "ok" | "error"
  children: ReactNode
  action?: { label: string; onClick(): void }
}

const TONE_CLASS = {
  info: "bg-accent-tint text-accent-contrast",
  ok: "bg-status-online-bg text-status-online-text",
  error: "bg-status-offline-bg text-status-offline-text",
} as const

/** A message where it happened, instead of a toast. */
export function InlineNotice({ tone, children, action }: InlineNoticeProps): JSX.Element {
  const alert = tone === "error"
  return (
    <div
      role={alert ? "alert" : "status"}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-hairline px-2.75 py-1.75 text-base ${TONE_CLASS[tone]}`}
    >
      <div className="min-w-0 flex-1 wrap-anywhere">{children}</div>
      {action && (
        <Button type="button" variant="secondary" onClick={() => action.onClick()}>
          {action.label}
        </Button>
      )}
    </div>
  )
}
