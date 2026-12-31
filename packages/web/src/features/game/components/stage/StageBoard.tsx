import type { ReactNode } from "react"
import clsx from "clsx"

export interface StageBoardProps {
  above: ReactNode
  below: ReactNode
  tone?: keyof typeof surfaces
  edge?: "fixed" | "auto"
  orientation?: "horizontal" | "vertical"
  /** Set to false when the parent has no GameWrapper padding. */
  bleed?: boolean
}

const scene = "bg-scene-bg text-scene-fg"
const light = "bg-surface text-ink"
const surfaces = {
  scene: [scene, scene],
  light: [light, light],
  split: [scene, "bg-brand-primary text-primary-contrast-text"],
  solution: [scene, "bg-board-right text-board-right-fg"],
} as const

export function StageBoard({
  above,
  below,
  tone = "scene",
  edge = "fixed",
  orientation = "horizontal",
  bleed = true,
}: StageBoardProps) {
  return (
    <div
      className={clsx("stage-board", bleed && "-mx-4 -mt-2 -mb-4")}
      data-edge={edge}
      data-orientation={orientation}
    >
      <div className={clsx("stage-board-field", surfaces[tone][0])}>{above}</div>
      <div className={clsx("stage-board-field stage-board-below", surfaces[tone][1])}>{below}</div>
    </div>
  )
}

export default StageBoard
