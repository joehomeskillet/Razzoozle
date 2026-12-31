import {
  answerColor,
  answerLabel,
} from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { Check, X } from "lucide-react"
import type { ButtonHTMLAttributes, PropsWithChildren } from "react"

/**
 * Kahoot-style filled shape, mapped by answer color index (modulo-safe):
 * 0 = triangle, 1 = diamond (square rotated 45deg), 2 = circle, 3 = square.
 * Rendered as an inline SVG filled with `currentColor`, so it inherits the
 * tile's foreground, including locked and revealed states.
 */
export const ShapeIcon = ({
  colorIndex,
  className = "size-4 sm:size-5 md:size-6 lg:size-9",
}: {
  colorIndex: number
  className?: string
}) => {
  const shape = colorIndex % 4
  // viewBox 0 0 24 24, filled, slight inset so the shape reads as a solid badge.
  const path = (() => {
    switch (shape) {
      case 0: // triangle (point up)
        return <polygon points="12,3 22,21 2,21" />
      case 1: // diamond (square rotated 45deg)
        return <polygon points="12,2 22,12 12,22 2,12" />
      case 2: // circle
        return <circle cx="12" cy="12" r="10" />
      default: // 3: square
        return <rect x="3" y="3" width="18" height="18" rx="1.5" />
    }
  })()

  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {path}
    </svg>
  )
}

type Props = PropsWithChildren &
  ButtonHTMLAttributes<HTMLButtonElement> & {
    /**
     * Answer index. When provided, the swatch label (A/B/C/D) and the answer
     * color class are derived from it via answerColor/answerLabel (modulo-safe),
     * keeping every answer surface consistent. `label`/`className` still take
     * precedence so existing call sites that pass them stay unchanged.
     */
    colorIndex?: number
    label?: string
    correct?: boolean
    muted?: boolean
    reserveFeedback?: boolean
    compact?: boolean
    stageTile?: boolean
    "data-testid"?: string
  }

const AnswerButton = ({
  className,
  label,
  colorIndex,
  children,
  correct,
  muted,
  reserveFeedback,
  compact,
  stageTile,
  ...otherProps
}: Props) => {
  const interactive = otherProps.onClick !== undefined
  // A stage solution keeps its answer colour. The compact layout adds a frame
  // and removes the fill from incorrect tiles. A player's tile changes fill.
  const right = !interactive && correct === true
  const crossedOut = !interactive && !correct && muted === true
  const open = right || (correct === undefined && !muted)
  const selected = reserveFeedback && otherProps["aria-pressed"] === true
  const FeedbackIcon = (correct ?? selected) ? Check : X
  const resolvedLabel =
    label ?? (colorIndex !== undefined ? answerLabel(colorIndex) : undefined)
  const tileClassName = clsx(
    "relative flex items-center text-left",
    !stageTile && (right ? "rounded-theme border-[0.36rem]" : "rounded-theme border-2"),
    // Tiles share the viewport with the picture or the reveal chart.
    stageTile ? "gap-4 py-2 pr-[6vw] pl-(--stage-pad) text-stage-answer" : compact
      ? "gap-1.5 px-2 py-1.5"
      : "gap-3 px-3 py-3 sm:py-5 [@media(height<40rem)]:sm:max-lg:py-3 lg:gap-[1vw] lg:px-[1.5vw] lg:py-[clamp(0.75rem,2vh,2.5rem)]",
    interactive && "enabled:hover:ring-2 enabled:hover:ring-ink",
    open
      ? ["border-ink", colorIndex !== undefined ? answerColor(colorIndex) : "text-answer-text"]
      : crossedOut
        ? stageTile ? "bg-surface text-ink-subtle" : "border-transparent text-ink-subtle"
        // These fills carry their own foreground for every theme.
        : ["border-hairline", correct === undefined
            ? "bg-surface-3 text-ink-muted"
            : correct
              ? "bg-state-correct text-state-correct-text"
              : "bg-state-wrong text-state-wrong-text"],
    className,
  )

  const content = (
    <>
      {resolvedLabel !== undefined && (
        <span
          role="img"
          aria-label={resolvedLabel}
          className={
            colorIndex === undefined
              ? "sr-only"
              : stageTile
                ? "size-[0.94em] shrink-0"
              : compact
                ? "size-3.5 shrink-0"
                : "flex size-5 shrink-0 items-center justify-center sm:size-7 md:size-8 lg:size-[2.85vw]"
          }
        >
          {colorIndex !== undefined && (
            <ShapeIcon colorIndex={colorIndex} className={stageTile || compact ? "size-full" : "size-4 sm:size-5 md:size-6 lg:size-full"} />
          )}
        </span>
      )}
      <p data-tile-text className={clsx(
        "min-w-0 wrap-anywhere",
        "flex-1",
        stageTile ? "hyphens-manual" : "hyphens-auto",
        compact
          ? "text-xs"
          // A small phone shares its height with the picture and keeps the smaller letters.
          // stageAnswerSize() takes the large ones back a step where the height is short.
          : stageTile ? "leading-[1.2]" : "text-base max-sm:[@media(height<42rem)]:text-sm md:text-lg md:leading-[1.2] lg:text-stage-answer",
      )}>
        {children}
      </p>
      {(correct !== undefined || crossedOut || reserveFeedback) && (
        <FeedbackIcon
          aria-hidden="true"
          strokeWidth={stageTile ? 4 : undefined}
          className={clsx(
            "shrink-0",
            stageTile ? clsx("absolute right-[2vw]", crossedOut ? "size-[0.9em]" : "size-[max(1.5rem,4vw)]") : right
              // Reaches into the padding, so the tile keeps the height of its text.
              ? "-my-4 size-[clamp(2rem,min(4.5vw,8vh),6rem)]"
              : crossedOut
                ? "size-4 md:size-5 lg:size-7"
                : [
                    "size-4 md:size-6 lg:size-10",
                    // On the narrowest phones a column of its own would split short words. Below the shape it is free.
                    !compact && "max-[22.5rem]:absolute max-[22.5rem]:bottom-1 max-[22.5rem]:left-3.5",
                    correct === undefined && !selected && "invisible",
                  ],
          )}
        />
      )}
    </>
  )

  return interactive ? (
    // No aria-label here: it would replace the rendered (Markdown) answer text.
    // The button is named by its content, "<letter> <answer text>".
    <button type="button" data-tile className={tileClassName} {...otherProps}>
      {content}
    </button>
  ) : (
    <div data-tile data-testid={otherProps["data-testid"]} className={tileClassName}>{content}</div>
  )
}

export default AnswerButton
