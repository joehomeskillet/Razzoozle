import clsx from "clsx"
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RotateCcw,
  Square,
  SquareCheck,
} from "lucide-react"
import { useCallback, useId, useRef, useState, type KeyboardEvent } from "react"
import { useTranslation } from "react-i18next"
import {
  pinBoxToFrame,
  pinPointFromClient,
  useObjectContainBox,
  type PinSpace,
} from "./imageContain"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "./types"

export type PinPoint = { x: number; y: number }

export type HotspotImageProps = AnswerViewProps<PinPoint | null> & {
  imageUrl: string
  /** Reveal-only: correct zones */
  hotspots?: Array<{ x: number; y: number; w: number; h: number }>
  showZones?: boolean
  /** Saved coordinate space. Absent callers stay on the legacy frame. */
  coordSpace?: PinSpace
}

const DIRECTIONS = [
  { key: "ArrowLeft", x: -1, y: 0, Icon: ArrowLeft, label: "moveLeft", fallback: "Move pin left" },
  { key: "ArrowUp", x: 0, y: -1, Icon: ArrowUp, label: "moveUp", fallback: "Move pin up" },
  { key: "ArrowDown", x: 0, y: 1, Icon: ArrowDown, label: "moveDown", fallback: "Move pin down" },
  { key: "ArrowRight", x: 1, y: 0, Icon: ArrowRight, label: "moveRight", fallback: "Move pin right" },
]
// Zones can be as small as 0.01, so a wider step could jump over one.
const STEP = 0.01
const LARGE_STEP = 0.05

const CONTROL =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-surface text-[color:var(--game-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"

const nudge = (from: number, by: number) =>
  Math.round(Math.min(1, Math.max(0, from + by)) * 10000) / 10000

/**
 * Drop-pin answer UI: image with one relative pin (0–1). Click/touch places the
 * pin; arrow keys and the arrow buttons (for switch access, which only has
 * Enter or Space) place it in the centre first, then move it.
 */
export function HotspotImage({
  value,
  onChange,
  onSubmit,
  disabled,
  feedback,
  testIdPrefix = "",
  imageUrl,
  hotspots,
  showZones = false,
  coordSpace = "frame",
}: HotspotImageProps) {
  const { t } = useTranslation()
  const isSolo = testIdPrefix === "solo-"
  const boxRef = useRef<HTMLDivElement>(null)
  const hintId = useId()
  const [dragging, setDragging] = useState(false)
  const [fineSteps, setFineSteps] = useState(false)
  const StepIcon = fineSteps ? SquareCheck : Square
  const { content, frame, ready, measure } = useObjectContainBox(boxRef, imageUrl)
  // Keyed by address, so the next question's picture starts without an error.
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const place = useCallback(
    (clientX: number, clientY: number) => {
      const box = boxRef.current
      const img = box?.querySelector("img")
      if (disabled || !box || !img || !ready) return
      const point = pinPointFromClient(
        coordSpace,
        clientX,
        clientY,
        box.getBoundingClientRect(),
        img.naturalWidth,
        img.naturalHeight,
      )
      if (!point) return
      onChange(point)
    },
    [coordSpace, disabled, onChange, ready],
  )

  const move = (direction: PinPoint, step: number) => {
    if (disabled || !ready) return
    onChange(
      value
        ? {
            x: nudge(value.x, direction.x * step),
            y: nudge(value.y, direction.y * step),
          }
        : { x: 0.5, y: 0.5 },
    )
  }

  const reload = () => {
    setFailedUrl(null)
    setAttempt((count) => count + 1)
    // The button goes away with the error, so keep the keyboard user here.
    boxRef.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const direction = DIRECTIONS.find((d) => d.key === e.key)
    if (!direction || disabled || !ready || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    move(direction, e.shiftKey ? LARGE_STEP : STEP)
  }

  return (
    // The 16:9 frame shrinks first, so frame and submit stay in view together.
    <div className="@container mx-auto flex h-full w-full max-w-4xl flex-col gap-2 px-2 pb-0 sm:gap-3 sm:px-4 sm:pb-2">
      <p className="shrink-0 text-center text-sm text-[color:var(--game-fg)]/70">
        {t("game:dropPin.clickImage", { defaultValue: "Place the pin" })}
      </p>
      <div
        ref={boxRef}
        // Not "img": screen readers only pass arrow keys on to a widget.
        role="application"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-describedby={hintId}
        aria-label={t("game:dropPin.prompt", {
          defaultValue: "Click the correct spot on the image",
        })}
        data-testid={isSolo ? "solo-hotspot-image" : "hotspot-image"}
        className={clsx(
          `min-h-[min(56.25vw,9rem,45vh)] basis-[min(56.25vw,45vh,max(9rem,100vh-31rem))]
           sm:min-h-[min(56.25vw,12rem,45vh)] sm:basis-[min(56.25vw,45vh,max(12rem,100vh-35rem))]
           supports-[width:1cqw]:supports-[height:1dvh]:min-h-[min(56.25cqw,9rem,45dvh)]
           supports-[width:1cqw]:supports-[height:1dvh]:basis-[min(56.25cqw,45dvh,max(9rem,100dvh-31rem))]
           supports-[width:1cqw]:supports-[height:1dvh]:sm:min-h-[min(56.25cqw,12rem,45dvh)]
           supports-[width:1cqw]:supports-[height:1dvh]:sm:basis-[min(56.25cqw,45dvh,max(12rem,100dvh-35rem))]
           shrink self-center supports-[height:1dvh]:w-auto`,
          "peer relative aspect-video w-full overflow-hidden rounded-[var(--radius-theme)] border border-[var(--border-hairline)] shadow-[var(--shadow-flat)]",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
          disabled ? "cursor-not-allowed bg-surface-3 text-ink-muted" : "cursor-crosshair bg-surface",
        )}
        onClick={(e) => {
          if (disabled) return
          place(e.clientX, e.clientY)
        }}
        onPointerDown={(e) => {
          if (disabled) return
          setDragging(true)
          ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
          place(e.clientX, e.clientY)
        }}
        onPointerMove={(e) => {
          if (!dragging || disabled) return
          place(e.clientX, e.clientY)
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={onKeyDown}
      >
        <img
          // A new element makes the browser ask for the same address again.
          key={attempt}
          src={imageUrl}
          alt=""
          className="pointer-events-none h-full w-full object-contain"
          draggable={false}
          onLoad={measure}
          onError={() => {
            setFailedUrl(imageUrl)
            measure()
          }}
        />
        {showZones &&
          ready &&
          hotspots?.map((h, i) => {
            const box = pinBoxToFrame(coordSpace, content, frame, h)
            return (
              <div
                key={i}
                className="pointer-events-none absolute border-2 border-[var(--state-correct)] bg-state-correct-soft"
                style={{
                  left: box.left,
                  top: box.top,
                  width: box.width,
                  height: box.height,
                }}
                data-testid={`hotspot-zone-${i}`}
              />
            )
          })}
        {value && ready && (
          <div
            className={clsx(
              "pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--answer-text)] shadow",
              feedback?.correct === true && "bg-[var(--state-correct)]",
              feedback?.correct === false && "bg-[var(--state-wrong)]",
              feedback == null && "bg-[var(--color-primary)]",
            )}
            style={{
              left: pinBoxToFrame(coordSpace, content, frame, value).left,
              top: pinBoxToFrame(coordSpace, content, frame, value).top,
            }}
            data-testid={isSolo ? "solo-hotspot-pin" : "hotspot-pin"}
          />
        )}
        {/* Inside the empty frame: below it, the sticky submit row covers the button. */}
        {failedUrl === imageUrl && (
          <div
            role="alert"
            className="absolute inset-0 flex cursor-default flex-col items-center justify-center gap-3 bg-surface p-2 text-center text-base font-semibold text-field-ink"
          >
            {t("game:dropPin.imageFailed", {
              defaultValue: "The image could not be loaded.",
            })}
            <button
              type="button"
              onClick={reload}
              data-testid={`${testIdPrefix}hotspot-reload`}
              className={clsx(
                CONTROL,
                "gap-2 px-4 text-sm font-semibold",
              )}
            >
              <RotateCcw className="size-5" aria-hidden />
              {t("game:dropPin.reloadImage", { defaultValue: "Reload image" })}
            </button>
          </div>
        )}
      </div>
      {/* Hidden from visual flow until keyboard-focused so touch screens keep room for controls. */}
      <p
        id={hintId}
        className="sr-only shrink-0 text-center text-sm text-[color:var(--game-fg)]/70 peer-focus-visible:not-sr-only"
      >
        {t("game:dropPin.keyboardHint", {
          defaultValue: "Arrow keys move the pin, with Shift in larger steps.",
        })}
      </p>
      <div className="flex shrink-0 flex-wrap justify-center gap-1.5 sm:gap-2">
        {DIRECTIONS.map(({ Icon, label, fallback, ...direction }) => (
          <button
            key={direction.key}
            type="button"
            disabled={disabled || !ready}
            onClick={() => move(direction, fineSteps ? STEP : LARGE_STEP)}
            aria-label={t(`game:dropPin.${label}`, { defaultValue: fallback })}
            data-testid={`${testIdPrefix}hotspot-${label}`}
            className={CONTROL}
          >
            <Icon className="size-5" aria-hidden />
          </button>
        ))}
        <button
          type="button"
          disabled={disabled || !ready}
          onClick={() => setFineSteps((fine) => !fine)}
          aria-pressed={fineSteps}
          data-testid={`${testIdPrefix}hotspot-fineSteps`}
          className={clsx(
            CONTROL,
            "gap-1.5 px-2.5 text-xs font-semibold sm:gap-2 sm:px-4 sm:text-sm",
          )}
        >
          <StepIcon className="size-5" aria-hidden />
          {t("game:dropPin.fineSteps", { defaultValue: "Small steps" })}
        </button>
      </div>
      <div className="sr-only" aria-live="polite">
        {value &&
          // The legacy frame is wider than a portrait picture, so name it.
          t(
            coordSpace === "frame"
              ? "game:dropPin.pinPositionFrame"
              : "game:dropPin.pinPosition",
            {
              x: Math.round(value.x * 100),
              y: Math.round(value.y * 100),
              defaultValue:
                coordSpace === "frame"
                  ? "Pin in the frame around the image: {{x}}% from the left, {{y}}% from the top"
                  : "Pin in the image: {{x}}% from the left, {{y}}% from the top",
            },
          )}
      </div>
      <StageAction className="max-w-4xl px-4">
        <button
          type="button"
          disabled={disabled || !value}
          onClick={onSubmit}
          data-testid={isSolo ? "solo-hotspot-submit" : "hotspot-submit"}
          className={clsx(
            "mx-auto min-h-12 w-full max-w-sm rounded-[var(--radius-theme)] px-6 py-3 text-base font-semibold transition-colors duration-150",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
            value && !disabled
              ? "button-primary bg-brand-primary text-primary-contrast-text"
              : "cursor-not-allowed bg-surface-3 text-field-ink",
          )}
        >
          {t("game:submitAnswer", { defaultValue: "Submit" })}
        </button>
      </StageAction>
    </div>
  )
}

export default HotspotImage
