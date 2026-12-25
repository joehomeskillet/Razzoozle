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
 * tile's `var(--answer-text)` and stays legible on every answer color in the
 * flat cream theme.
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
  ...otherProps
}: Props) => {
  const interactive = otherProps.onClick !== undefined
  const selected = reserveFeedback && otherProps["aria-pressed"] === true
  const FeedbackIcon = (correct ?? selected) ? Check : X
  const resolvedLabel =
    label ?? (colorIndex !== undefined ? answerLabel(colorIndex) : undefined)
  const tileClassName = clsx(
    "relative flex items-center rounded-theme border border-hairline text-left",
    // Tiles share the viewport with the picture or the reveal chart.
    compact
      ? "gap-1.5 px-2 py-1.5"
      : "gap-3 px-3 py-3 sm:py-5 lg:gap-6 lg:px-8 [@media(height<40rem)]:sm:max-lg:py-3 lg:py-[clamp(0.75rem,2vh,2.5rem)]",
    interactive && "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary",
    // Reveal (correct defined) overrides the answer-tile color with the
    // design state tokens: correct -> green, wrong -> red. Ink label
    // (--answer-text) per design.md guardrail #5 (white fails on green/red).
    correct === undefined
      ? muted
        ? "bg-surface-3 text-ink-muted"
        : colorIndex !== undefined && answerColor(colorIndex)
      : correct
        ? "bg-[var(--state-correct)] text-answer-text"
        : "bg-[var(--state-wrong)] text-answer-text",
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
              : compact
                ? "size-3.5 shrink-0"
                : "flex size-5 shrink-0 items-center justify-center sm:size-7 md:size-8 lg:size-14"
          }
        >
          {colorIndex !== undefined && (
            <ShapeIcon colorIndex={colorIndex} className={compact ? "size-full" : undefined} />
          )}
        </span>
      )}
      <p className={clsx(
        "min-w-0 flex-1 wrap-anywhere hyphens-auto",
        // The theme picks --answer-text for the tile colours, not for the grey one.
        muted && correct === undefined ? "text-ink-muted" : "text-answer-text",
        compact ? "text-xs" : "text-sm md:text-lg lg:text-[clamp(1.25rem,2.8vh,2.5rem)]",
      )}>
        {children}
      </p>
      {(correct !== undefined || reserveFeedback) && (
        <FeedbackIcon
          aria-hidden="true"
          className={clsx("size-4 shrink-0 stroke-6 md:size-6 lg:size-10", correct === undefined && !selected && "invisible")}
        />
      )}
    </>
  )

  return interactive ? (
    // No aria-label here: it would replace the rendered (Markdown) answer text.
    // The button is named by its content, "<letter> <answer text>".
    <button type="button" className={tileClassName} {...otherProps}>
      {content}
    </button>
  ) : (
    <div className={tileClassName}>{content}</div>
  )
}

export default AnswerButton
