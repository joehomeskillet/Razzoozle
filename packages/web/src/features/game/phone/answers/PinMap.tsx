import Button from "@razzoozle/web/components/Button"
import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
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
import {
  useCallback,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type JSX,
  type KeyboardEvent,
} from "react"
import { useTranslation } from "react-i18next"
import type { PinPoint } from "../../components/answers/HotspotImage"
import {
  objectContainRect,
  pinBoxToFrame,
  useObjectContainBox,
  type ContentRect,
  type FrameRect,
  type PinSpace,
} from "../../components/answers/imageContain"
import { ANSWER_CONTROL } from "../../utils/answers"
import { monoNow } from "../../utils/monoNow"
import { AnswerBoard, AnswerHint } from "../PhoneQuestionBoard"
import type { DraftValue, PhoneAnswerProps, PhoneQuestion } from "./types"

export const PIN_ZOOM = 2.5
const LEGACY_ASPECT = 16 / 9
const DOUBLE_TAP_MS = 300

export interface ZoomView {
  scale: number
  tx: number
  ty: number
}

export interface ZoomWindow {
  x: number
  y: number
  width: number
  height: number
}

export interface PinMapProps extends PhoneAnswerProps {
  /** Start zoomed 2.5x on the pre-set pin (used by layout fixtures). */
  initialZoom?: boolean
  /** Start with keyboard controls open (used by layout fixtures). */
  initialKeyboard?: boolean
}

const DIRECTIONS = [
  { key: "ArrowLeft", x: -1, y: 0, Icon: ArrowLeft, label: "moveLeft" },
  { key: "ArrowUp", x: 0, y: -1, Icon: ArrowUp, label: "moveUp" },
  { key: "ArrowDown", x: 0, y: 1, Icon: ArrowDown, label: "moveDown" },
  { key: "ArrowRight", x: 1, y: 0, Icon: ArrowRight, label: "moveRight" },
] as const

const STEP = 0.01
const LARGE_STEP = 0.05

const nudge = (from: number, by: number) =>
  Math.round(Math.min(1, Math.max(0, from + by)) * 10000) / 10000

function asPinPoint(value: DraftValue): PinPoint | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const { x, y } = value as Partial<PinPoint>
  return typeof x === "number" && typeof y === "number" ? { x, y } : null
}

function pinQuestionId(question: PhoneQuestion): string {
  return JSON.stringify([
    question.questionStartAtServerMs ?? null,
    question.slotSeed ?? null,
    question.type ?? null,
    question.question,
    question.media?.url ?? null,
    question.hotspotSpace ?? null,
  ])
}

/**
 * Legacy "frame" hotspots live in a 16:9 box around the object-contain image.
 * Derive that 16:9 box inside the current container so stored 16:9 zones hit
 * on any phone aspect ratio.
 */
export function legacyFrameRect(content: ContentRect): ContentRect {
  if (!(content.width > 0 && content.height > 0)) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  const width = Math.max(content.width, content.height * LEGACY_ASPECT)
  const height = width / LEGACY_ASPECT
  return {
    x: content.x + (content.width - width) / 2,
    y: content.y + (content.height - height) / 2,
    width,
    height,
  }
}

function pinSpaceAnchor(
  coordSpace: PinSpace,
  content: ContentRect,
  frame: { width: number; height: number },
  pin: PinPoint,
): { left: number; top: number } {
  if (coordSpace === "frame" && content.width > 0 && content.height > 0) {
    const legacy = legacyFrameRect(content)
    return {
      left: legacy.x + pin.x * legacy.width,
      top: legacy.y + pin.y * legacy.height,
    }
  }
  return pinBoxToFrame(coordSpace, content, frame, pin)
}

const EDGE_EPS = 1e-6

function insideContent(content: ContentRect, point: { left: number; top: number }): boolean {
  return (
    content.width > 0 &&
    content.height > 0 &&
    point.left >= content.x - EDGE_EPS &&
    point.left <= content.x + content.width + EDGE_EPS &&
    point.top >= content.y - EDGE_EPS &&
    point.top <= content.y + content.height + EDGE_EPS
  )
}

function insideWindow(
  boxRect: FrameRect,
  windowBox: ZoomWindow,
  clientX: number,
  clientY: number,
): boolean {
  const x = clientX - boxRect.left
  const y = clientY - boxRect.top
  return (
    x >= windowBox.x - EDGE_EPS &&
    x <= windowBox.x + windowBox.width + EDGE_EPS &&
    y >= windowBox.y - EDGE_EPS &&
    y <= windowBox.y + windowBox.height + EDGE_EPS
  )
}

/**
 * Visible clip window inside `frame` when zoomed so narrow or wide maps never
 * leave empty letterbox strips around the enlarged picture.
 */
export function zoomWindow(
  coordSpace: PinSpace,
  content: ContentRect,
  frame: { width: number; height: number },
  center: PinPoint | null,
  scale = PIN_ZOOM,
): ZoomWindow {
  if (!center || !(frame.width > 0 && frame.height > 0) || scale <= 1 || !(content.width > 0 && content.height > 0)) {
    return { x: 0, y: 0, width: frame.width, height: frame.height }
  }
  const anchor = pinSpaceAnchor(coordSpace, content, frame, center)
  // Legacy "frame" taps inside the letterbox keep the full frame so the tapped spot stays visible.
  if (coordSpace === "frame" && !insideContent(content, anchor)) {
    return { x: 0, y: 0, width: frame.width, height: frame.height }
  }
  const width = Math.min(frame.width, content.width * scale)
  const height = Math.min(frame.height, content.height * scale)
  return {
    x: (frame.width - width) / 2,
    y: (frame.height - height) / 2,
    width,
    height,
  }
}

/**
 * Computes translation and scale for a 2.5x zoom around `center`, clamped to
 * `zoomWindow` so neither image nor window edges expose blank strips.
 */
export function zoomViewport(
  coordSpace: PinSpace,
  content: ContentRect,
  frame: { width: number; height: number },
  center: PinPoint | null,
  scale = PIN_ZOOM,
): ZoomView {
  if (!center || !(frame.width > 0 && frame.height > 0) || scale <= 1) {
    return { scale: 1, tx: 0, ty: 0 }
  }
  const anchor = pinSpaceAnchor(coordSpace, content, frame, center)
  // Off-image legacy "frame" taps keep 1x zoom so the full map never slides out of view.
  if (coordSpace === "frame" && content.width > 0 && content.height > 0 && !insideContent(content, anchor)) {
    return { scale: 1, tx: 0, ty: 0 }
  }
  const rawTx = frame.width / 2 - anchor.left * scale
  const rawTy = frame.height / 2 - anchor.top * scale

  const clampToImage = content.width > 0 && content.height > 0
  const win = zoomWindow(coordSpace, content, frame, center, scale)

  const [minTx, maxTx] = clampToImage
    ? [win.x + win.width - (content.x + content.width) * scale, win.x - content.x * scale]
    : [frame.width * (1 - scale), 0]
  const [minTy, maxTy] = clampToImage
    ? [win.y + win.height - (content.y + content.height) * scale, win.y - content.y * scale]
    : [frame.height * (1 - scale), 0]

  return {
    scale,
    tx: Math.min(maxTx, Math.max(minTx, rawTx)),
    ty: Math.min(maxTy, Math.max(minTy, rawTy)),
  }
}

export function zoomedClientFrame(rect: FrameRect, view: ZoomView): FrameRect {
  return {
    left: rect.left + view.tx,
    top: rect.top + view.ty,
    width: rect.width * view.scale,
    height: rect.height * view.scale,
  }
}

/**
 * Maps a screen tap against the currently visible stage rectangle into the
 * question's stored coordinate space ("image" or legacy 16:9 "frame").
 */
export function pinFromStageClient(
  coordSpace: PinSpace,
  clientX: number,
  clientY: number,
  stageRect: FrameRect,
  imageW: number,
  imageH: number,
): PinPoint | null {
  const stageContent = objectContainRect(stageRect.width, stageRect.height, imageW, imageH)
  if (!(stageContent.width > 0 && stageContent.height > 0)) return null
  const target = coordSpace === "image" ? stageContent : legacyFrameRect(stageContent)
  if (!(target.width > 0 && target.height > 0)) return null
  const x = (clientX - stageRect.left - target.x) / target.width
  const y = (clientY - stageRect.top - target.y) / target.height
  if (x < 0 || x > 1 || y < 0 || y > 1) return null
  return { x, y }
}

export function pinScreenPosition(
  coordSpace: PinSpace,
  content: ContentRect,
  frame: { width: number; height: number },
  pin: PinPoint,
  view: ZoomView,
): { left: number; top: number } {
  const pos = pinSpaceAnchor(coordSpace, content, frame, pin)
  return {
    left: view.tx + pos.left * view.scale,
    top: view.ty + pos.top * view.scale,
  }
}

type PinEdge = "none" | "top" | "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right"

interface PinMarkerLayout {
  edge: PinEdge
  transform: string
  width: number
  height: number
  viewBox: string
  svgTransform?: string
}

const PIN_TOP_CLEARANCE = 34
const PIN_SIDE_CLEARANCE = 14

function pinMarkerLayout(
  pinPos: { left: number; top: number },
  bounds: { x: number; y: number; width: number; height: number },
): PinMarkerLayout {
  if (!(bounds.width > 0 && bounds.height > 0)) {
    return { edge: "none", transform: "translate(-50%,-100%)", width: 24, height: 32, viewBox: "0 0 26 36" }
  }
  const nearTop = pinPos.top - bounds.y < PIN_TOP_CLEARANCE
  const nearBottom = !nearTop && bounds.y + bounds.height - pinPos.top < PIN_SIDE_CLEARANCE
  const nearLeft = pinPos.left - bounds.x < PIN_SIDE_CLEARANCE
  const nearRight = !nearLeft && bounds.x + bounds.width - pinPos.left < PIN_SIDE_CLEARANCE

  if (nearTop && nearLeft) {
    return {
      edge: "top-left",
      transform: "translate(0,0)",
      width: 30,
      height: 30,
      viewBox: "0 0 33 33",
      svgTransform: "translate(1.5 1.5) rotate(135) translate(-13 -35)",
    }
  }
  if (nearTop && nearRight) {
    return {
      edge: "top-right",
      transform: "translate(-100%,0)",
      width: 30,
      height: 30,
      viewBox: "0 0 33 33",
      svgTransform: "translate(31.5 1.5) rotate(-135) translate(-13 -35)",
    }
  }
  if (nearBottom && nearLeft) {
    return {
      edge: "bottom-left",
      transform: "translate(0,-100%)",
      width: 30,
      height: 30,
      viewBox: "0 0 33 33",
      svgTransform: "translate(1.5 31.5) rotate(45) translate(-13 -35)",
    }
  }
  if (nearBottom && nearRight) {
    return {
      edge: "bottom-right",
      transform: "translate(-100%,-100%)",
      width: 30,
      height: 30,
      viewBox: "0 0 33 33",
      svgTransform: "translate(31.5 31.5) rotate(-45) translate(-13 -35)",
    }
  }
  if (nearTop) {
    return {
      edge: "top",
      transform: "translate(-50%,0)",
      width: 24,
      height: 32,
      viewBox: "0 0 26 36",
      svgTransform: "rotate(180 13 18)",
    }
  }
  if (nearLeft) {
    return {
      edge: "left",
      transform: "translate(0,-50%)",
      width: 32,
      height: 24,
      viewBox: "0 0 36 26",
      svgTransform: "translate(36 0) rotate(90)",
    }
  }
  if (nearRight) {
    return {
      edge: "right",
      transform: "translate(-100%,-50%)",
      width: 32,
      height: 24,
      viewBox: "0 0 36 26",
      svgTransform: "translate(0 26) rotate(-90)",
    }
  }
  return { edge: "none", transform: "translate(-50%,-100%)", width: 24, height: 32, viewBox: "0 0 26 36" }
}

function visibleStageRect(
  box: HTMLElement,
  stage: HTMLElement | null,
  activeView: ZoomView,
): FrameRect {
  // In a real browser, use the stage's live transformed rect so taps mid-transition match painted pixels.
  if (stage && typeof getComputedStyle === "function") {
    const transform = getComputedStyle(stage).transform
    if (transform && transform !== "none") {
      const rect = stage.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) return rect
    }
  }
  return zoomedClientFrame(box.getBoundingClientRect(), activeView)
}

/**
 * Phone drop-pin input: first tap places the pin and zooms 2.5x around it;
 * subsequent taps refine in the zoomed view; "Full map" zooms back out while
 * keeping the pin. Arrow buttons and fine-step toggle appear only on keyboard
 * focus on the map.
 */
export function PinMap(props: PinMapProps): JSX.Element {
  const {
    question,
    value,
    locked,
    verdict,
    prefix,
    initialZoom = false,
    initialKeyboard = false,
  } = props
  const { t } = useTranslation()
  const reduced = useMotionReduced()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const hintId = useId()

  const imageUrl = question.media?.url ?? ""
  const coordSpace: PinSpace = question.hotspotSpace === "image" ? "image" : "frame"
  const pin = asPinPoint(value)
  const questionId = pinQuestionId(question)

  const [prevQuestionId, setPrevQuestionId] = useState(questionId)
  const [zoomCenter, setZoomCenter] = useState<PinPoint | null>(() =>
    initialZoom && pin ? pin : null,
  )
  const [keyboardOpen, setKeyboardOpen] = useState(initialKeyboard)
  const [fineSteps, setFineSteps] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  // Track pointer gestures so pointer taps never open keyboard controls, and the
  // trailing `click` of a `pointerdown` tap doesn't re-map at the new zoom.
  const pointerDownRef = useRef(false)
  const suppressClickRef = useRef(false)
  const tapBlock = useRef<{ questionId: string; until: number } | null>(null)
  const gestureStageRef = useRef<{ rect: FrameRect; unzoomed: boolean } | null>(null)
  const tapBlocked = () => tapBlock.current?.questionId === questionId && monoNow() < tapBlock.current.until

  if (prevQuestionId !== questionId) {
    setPrevQuestionId(questionId)
    setZoomCenter(initialZoom && pin ? pin : null)
    setFineSteps(false)
  }

  const { content, frame, ready, measure } = useObjectContainBox(boxRef, imageUrl)
  const imageFailed = !imageUrl || failedUrl === imageUrl
  const view = zoomViewport(coordSpace, content, frame, zoomCenter)
  const win = zoomWindow(coordSpace, content, frame, zoomCenter)
  const zoomed = zoomCenter !== null && (!ready || view.scale > 1)

  const pointFromClient = useCallback(
    (clientX: number, clientY: number, stageRect: FrameRect): PinPoint | null => {
      const box = boxRef.current
      const img = box?.querySelector("img")
      if (locked || !box || !img || !ready || imageFailed) return null
      return pinFromStageClient(
        coordSpace,
        clientX,
        clientY,
        stageRect,
        img.naturalWidth,
        img.naturalHeight,
      )
    },
    [coordSpace, imageFailed, locked, ready],
  )

  const pointOnStageImage = useCallback(
    (clientX: number, clientY: number, stageRect: FrameRect): boolean => {
      const box = boxRef.current
      const img = box?.querySelector("img")
      if (!box || !img || !ready || imageFailed) return false
      return (
        pinFromStageClient("image", clientX, clientY, stageRect, img.naturalWidth, img.naturalHeight) !== null
      )
    },
    [imageFailed, ready],
  )

  const applyClientPoint = (
    clientX: number,
    clientY: number,
    stageRect: FrameRect,
    updateZoom: "start" | "track" | "keep",
  ) => {
    const point = pointFromClient(clientX, clientY, stageRect)
    if (!point) return
    props.onChange(point)
    if (updateZoom === "keep") return
    const onImage = pointOnStageImage(clientX, clientY, stageRect)
    if (updateZoom === "start") {
      tapBlock.current = { questionId, until: monoNow() + DOUBLE_TAP_MS }
      if (!zoomCenter && onImage) setZoomCenter(point)
    } else {
      setZoomCenter(onImage ? point : null)
    }
  }

  const move = (direction: PinPoint, step: number) => {
    if (locked || !ready || imageFailed) return
    const next = pin
      ? { x: nudge(pin.x, direction.x * step), y: nudge(pin.y, direction.y * step) }
      : { x: 0.5, y: 0.5 }
    props.onChange(next)
    if (zoomCenter) {
      const anchor = pinSpaceAnchor(coordSpace, content, frame, next)
      if (coordSpace === "frame" && content.width > 0 && content.height > 0 && !insideContent(content, anchor)) {
        setZoomCenter(null)
        return
      }
      const nextPos = pinScreenPosition(coordSpace, content, frame, next, view)
      if (
        nextPos.left < win.x + 16 ||
        nextPos.left > win.x + win.width - 16 ||
        nextPos.top < win.y + 16 ||
        nextPos.top > win.y + win.height - 16
      ) {
        setZoomCenter(next)
      }
    }
  }

  const reload = () => {
    setFailedUrl(null)
    setAttempt((count) => count + 1)
    boxRef.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const direction = DIRECTIONS.find((d) => d.key === e.key)
    if (!direction || locked || !ready || imageFailed || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    move(direction, e.shiftKey ? LARGE_STEP : STEP)
  }

  const handleScopeFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (locked || imageFailed) return
    const target = e.target as Element | null
    const visible = Boolean(target?.matches?.(":focus-visible"))
    if (!pointerDownRef.current || visible) {
      setKeyboardOpen(true)
    }
  }

  const handleScopeBlur = (e: FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null
    if (!next || !wrapperRef.current?.contains?.(next)) {
      setKeyboardOpen(false)
    }
  }

  const pinPos = pin && ready && !imageFailed
    ? pinScreenPosition(coordSpace, content, frame, pin, view)
    : null
  const markerBounds = zoomed && ready ? win : { x: 0, y: 0, width: frame.width, height: frame.height }
  const pinMarker = pinPos ? pinMarkerLayout(pinPos, markerBounds) : null
  const showKeyboardControls = keyboardOpen && !locked && !imageFailed
  const StepIcon = fineSteps ? SquareCheck : Square
  const clipStyle =
    zoomed && ready && frame.width > 0 && frame.height > 0 && (win.width < frame.width || win.height < frame.height)
      ? {
          clipPath: `inset(${win.y}px ${frame.width - win.x - win.width}px ${frame.height - win.y - win.height}px ${win.x}px)`,
        }
      : undefined

  return (
    <AnswerBoard
      edge={50}
      above={!verdict && <AnswerHint>{t(zoomed ? "game:phone.pin.move" : "game:phone.pin.hint")}</AnswerHint>}
      below={
        <div
          ref={wrapperRef}
          data-testid={`${prefix}hotspot-controls-scope`}
          onFocus={handleScopeFocus}
          onBlur={handleScopeBlur}
          className="phone-bleed flex min-h-0 flex-1 flex-col border-t-2 border-ink"
        >
          <div
            ref={boxRef}
            role="application"
            tabIndex={locked ? -1 : 0}
            aria-disabled={locked || undefined}
            aria-describedby={hintId}
            aria-label={t("game:dropPin.prompt")}
            data-testid={`${prefix}hotspot-image`}
            className={clsx(
              "relative min-h-[140px] w-full flex-1 touch-none select-none",
              imageFailed ? "flex flex-col" : "overflow-hidden",
              "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink",
              locked ? "cursor-not-allowed bg-surface text-ink-muted" : "cursor-crosshair bg-surface",
            )}
            onClick={(e) => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false
                return
              }
              if (tapBlocked()) return
              const box = boxRef.current
              if (!box) return
              if (zoomed && !insideWindow(box.getBoundingClientRect(), win, e.clientX, e.clientY)) return
              applyClientPoint(e.clientX, e.clientY, visibleStageRect(box, stageRef.current, view), "start")
            }}
            onFocus={handleScopeFocus}
            onPointerDown={(e) => {
              if (locked || tapBlocked()) return
              const box = boxRef.current
              if (!box) return
              if (zoomed && !insideWindow(box.getBoundingClientRect(), win, e.clientX, e.clientY)) return
              pointerDownRef.current = true
              suppressClickRef.current = false
              setKeyboardOpen(false)
              setDragging(true)
              const stageRect = visibleStageRect(box, stageRef.current, view)
              gestureStageRef.current = { rect: stageRect, unzoomed: !zoomed }
              ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
              applyClientPoint(e.clientX, e.clientY, stageRect, "start")
            }}
            onPointerMove={(e) => {
              if (!dragging || locked) return
              const box = boxRef.current
              if (!box) return
              const active = gestureStageRef.current
              if (active && !active.unzoomed && !insideWindow(box.getBoundingClientRect(), win, e.clientX, e.clientY)) {
                return
              }
              const stageRect = active?.unzoomed ? active.rect : visibleStageRect(box, stageRef.current, view)
              applyClientPoint(e.clientX, e.clientY, stageRect, active?.unzoomed ? "track" : "keep")
            }}
            onPointerUp={() => {
              setDragging(false)
              gestureStageRef.current = null
              suppressClickRef.current = true
              pointerDownRef.current = false
            }}
            onPointerCancel={() => {
              setDragging(false)
              gestureStageRef.current = null
              suppressClickRef.current = false
              pointerDownRef.current = false
            }}
            onKeyDown={onKeyDown}
          >
            <div
              data-testid={`${prefix}hotspot-window`}
              data-win-width={Math.round(win.width)}
              data-win-height={Math.round(win.height)}
              className={clsx(
                imageFailed ? "hidden" : "pointer-events-none absolute inset-0 overflow-hidden bg-surface-3",
              )}
              style={clipStyle}
            >
              <div
                ref={stageRef}
                data-testid={`${prefix}hotspot-stage`}
                className={clsx(
                  "absolute inset-0 origin-top-left",
                  !reduced && "transition-transform duration-200 ease-out",
                )}
                style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})` }}
              >
                <img
                  key={attempt}
                  src={imageUrl}
                  alt=""
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  draggable={false}
                  onLoad={measure}
                  onError={() => {
                    setFailedUrl(imageUrl)
                    measure()
                  }}
                />
              </div>
            </div>
            {pinPos && pinMarker && (
              <div
                className="pointer-events-none absolute"
                style={{ left: pinPos.left, top: pinPos.top, transform: pinMarker.transform }}
                data-pin-edge={pinMarker.edge}
                data-testid={`${prefix}hotspot-pin`}
              >
                <svg
                  className="block overflow-visible"
                  style={{ width: pinMarker.width, height: pinMarker.height }}
                  viewBox={pinMarker.viewBox}
                  aria-hidden="true"
                >
                  <g transform={pinMarker.svgTransform}>
                    <path
                      d="M13 35C7 25 0 19 0 13a13 13 0 1 1 26 0c0 6-7 12-13 22z"
                      className={clsx(
                        "stroke-2",
                        verdict?.correct === true && "fill-state-correct stroke-surface",
                        verdict?.correct === false && "fill-state-wrong stroke-surface",
                        verdict == null && "fill-ink stroke-surface",
                      )}
                    />
                    <circle cx="13" cy="13" r="4.5" className="fill-surface" />
                  </g>
                </svg>
              </div>
            )}
            {imageFailed && (
              <div
                role="alert"
                className="relative flex w-full flex-1 cursor-default flex-col items-center justify-center gap-3 bg-surface p-4 text-center text-base font-semibold text-field-ink"
              >
                <p>{t("game:dropPin.imageFailed")}</p>
                <Button
                  type="button"
                  variant="stage"
                  onClick={reload}
                  data-testid={`${prefix}hotspot-reload`}
                  className={clsx("phone-button max-w-full gap-2", ANSWER_CONTROL)}
                >
                  <RotateCcw className="size-5" aria-hidden />
                  {t("game:dropPin.reloadImage")}
                </Button>
              </div>
            )}
          </div>
          <p id={hintId} className={showKeyboardControls ? "bg-surface px-5 pt-2 text-center text-base text-ink-muted" : "sr-only"}>
            {t("game:dropPin.keyboardHint")}
          </p>
          {showKeyboardControls && (
            <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 bg-surface px-5 py-2 text-ink">
              {DIRECTIONS.map(({ Icon, label, ...direction }) => (
                <Button
                  key={direction.key}
                  type="button"
                  variant="stage"
                  size="icon"
                  className={ANSWER_CONTROL}
                  disabled={locked || !ready}
                  onClick={() => move(direction, fineSteps ? STEP : LARGE_STEP)}
                  aria-label={t(`game:dropPin.${label}`)}
                  data-testid={`${prefix}hotspot-${label}`}
                >
                  <Icon className="size-5" aria-hidden />
                </Button>
              ))}
              <Button
                type="button"
                variant="stage"
                disabled={locked || !ready}
                onClick={() => setFineSteps((fine) => !fine)}
                aria-pressed={fineSteps}
                data-testid={`${prefix}hotspot-fineSteps`}
                className={clsx("max-w-full gap-2", ANSWER_CONTROL, fineSteps && "inset-ring-3 inset-ring-ink")}
              >
                <StepIcon className="size-5" aria-hidden />
                {t("game:dropPin.fineSteps")}
              </Button>
            </div>
          )}
          <div className="sr-only" aria-live="polite">
            {pin &&
              t(coordSpace === "frame" ? "game:dropPin.pinPositionFrame" : "game:dropPin.pinPosition", {
                x: Math.round(pin.x * 100),
                y: Math.round(pin.y * 100),
              })}
          </div>
        </div>
      }
      bar={
        <>
          {zoomed ? (
            <Button
              type="button"
              variant="ghost"
              disabled={locked}
              onClick={() => {
                tapBlock.current = null
                setZoomCenter(null)
              }}
              data-testid={`${prefix}hotspot-wholeMap`}
              className="phone-button max-w-full px-2 text-ink"
            >
              {t("game:phone.pin.wholeMap")}
            </Button>
          ) : !pin ? (
            <span>{t("game:phone.pin.none")}</span>
          ) : (
            <span />
          )}
          <Button
            type="button"
            variant="primary"
            disabled={locked || !pin}
            onClick={() => pin && props.onSubmit(pin)}
            data-testid={`${prefix}hotspot-submit`}
            className="phone-button ml-auto max-w-full disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
          >
            {t("game:phone.pin.submit")}
          </Button>
        </>
      }
    />
  )
}

export default PinMap
