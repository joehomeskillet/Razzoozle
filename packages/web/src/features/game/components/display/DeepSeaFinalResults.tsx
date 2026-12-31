import type { ReactNode } from "react"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

import { WorldStandings } from "./WorldStandings"

export interface DeepSeaFinalResultsProps {
  projection: FinalResultsProjection
  heading: ReactNode
  className?: string
}

const compareText = (left: string, right: string): number => {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/**
 * DeepSeaFinalResults — player finish order, first place at the top left.
 * Scaffolded via `pnpm g:display DeepSeaFinalResults`.
 */
export function DeepSeaFinalResults({
  projection,
  heading,
  className,
}: DeepSeaFinalResultsProps) {
  // The points decide in every world, so the last list shows them like the phones do.
  const rows = [...projection.displayResults]
    .sort((left, right) => left.rank - right.rank || compareText(left.username, right.username))
    .map(({ username, rank, points }) => ({ name: username, rank, points }))

  return <WorldStandings title={heading} className={className} rows={rows} />
}

export default DeepSeaFinalResults
