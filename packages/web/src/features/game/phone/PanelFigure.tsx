import { useLandscapeHeight } from "@razzoozle/web/components/landscapeFit"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import clsx from "clsx"
import type { ReactNode } from "react"

/** Height of a figure that stands over or under the words of a board (6 rem, 9 rem from 700 px). */
export const PANEL_FIGURE = "h-24 [@media(max-height:479px)]:hidden [@media(min-height:700px)]:h-36"

/**
 * Takes the room a board has left and no more, so no text moves. A figure that does not fit
 * wraps behind the empty first item into a second column, outside the box: it is gone as a whole.
 */
export function PanelFigure({ children, className }: { children: ReactNode, className?: string }) {
  return (
    <div aria-hidden="true" className={clsx("flex min-h-0 flex-1 basis-0 flex-col flex-wrap content-start items-start overflow-hidden", className)}>
      <span className="w-full" />
      {children}
    </div>
  )
}

/** Height of the place of the landscape; 0 where none stands. */
export function useSceneSlot() {
  const height = useLandscapeHeight("phone")
  const pictured = useThemeStore(({ theme }) => theme.backgrounds?.animated?.playerGame?.type !== "none")
  return pictured ? height : 0
}

/** Covers the landscape with a drawing, as wide and as high, and leaves the board as it is. */
export function ScenePicture({ height, className, testId, children }: {
  height: number
  className?: string
  testId: string
  children: ReactNode
}) {
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      className={clsx("pointer-events-none fixed inset-x-0 bottom-[var(--landscape-bottom,0px)] bg-[var(--scene-bg)]", className)}
      style={{ height }}
    >
      {children}
    </div>
  )
}
