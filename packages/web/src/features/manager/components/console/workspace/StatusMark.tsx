import type { ReactNode } from "react"

/** A neutral label. The text carries the status even without colour. */
export function StatusMark({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex min-h-6 max-w-full items-center rounded-sm bg-surface-3 px-2 text-xs font-semibold wrap-anywhere text-ink">
      {children}
    </span>
  )
}
