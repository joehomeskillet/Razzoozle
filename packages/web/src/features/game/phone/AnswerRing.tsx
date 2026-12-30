import clsx from "clsx"
import type { CSSProperties, JSX } from "react"
import CircularTimer from "../components/CircularTimer"
import type { useAnswerClock } from "./useAnswerClock"

export type AnswerClock = NonNullable<ReturnType<typeof useAnswerClock>> & {
  /** The ring stands still, such as while an answer is on its way. */
  paused?: boolean
}

// On the light scene the accent of the stage would be too pale for a line.
const RING = { "--color-accent": "var(--color-secondary)" } as CSSProperties

/** The time left. The small ring stands beside the question where the board needs its room. */
export function AnswerRing({ clock, small, className }: {
  clock: AnswerClock
  small?: boolean
  className?: string
}): JSX.Element {
  return (
    <div
      className={clsx(
        "flex w-fit",
        small
          ? "[--ring:3rem] [@media(min-height:700px)]:[--ring:3.5rem]"
          : "[--ring:3.5rem] [@media(min-height:480px)]:[--ring:6.25rem] [@media(min-height:700px)]:[--ring:8.25rem]",
        className,
      )}
      style={RING}
    >
      <CircularTimer {...clock} size="var(--ring)" />
    </div>
  )
}
