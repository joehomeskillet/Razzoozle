import type { ReactNode } from "react"

export interface FlowerBattleFinalResultsProps {
  title: string
  subtitle?: string
  children?: ReactNode
}

/**
 * FlowerBattleFinalResults — Kiosk Beamer/TV Display component (fullscreen 16:9 stage).
 * Scaffolded via `pnpm g:display FlowerBattleFinalResults`.
 */
export function FlowerBattleFinalResults({ title, subtitle, children }: FlowerBattleFinalResultsProps) {
  return (
    <div className="display-stage flex flex-col items-center justify-center p-8 text-center">
      <h1 className="text-[6vh] font-extrabold tracking-tight text-ink">{title}</h1>
      {subtitle && (
        <p className="mt-4 text-[3vh] font-medium text-ink-subtle">{subtitle}</p>
      )}
      <div className="mt-8 w-full max-w-4xl">{children}</div>
    </div>
  )
}

export default FlowerBattleFinalResults
