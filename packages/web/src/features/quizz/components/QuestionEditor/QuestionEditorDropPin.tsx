import NumberInput from "@razzoozle/web/components/NumberInput"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  frameZoneToImage,
  pinBoxToFrame,
  pinPointFromClient,
  useObjectContainBox,
  type ContentRect,
  type PinSpace,
} from "@razzoozle/web/features/game/components/answers/imageContain"
import clsx from "clsx"
import { Minus, Plus } from "lucide-react"
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useTranslation } from "react-i18next"
import {
  DISPLAY_ZONE,
  clampZone,
  hitTestZone,
  moveZone,
  nextCoordinateText,
  pinKeyAction,
  reducePinKey,
  resizeHandlePx,
  resizeZone,
  zoneFromPoints,
  zonesAfterAdd,
  zonesAfterDraw,
  type Hotspot,
  type ResizeHandle,
} from "./dropPinGeometry"

const HANDLES: ResizeHandle[] = ["nw", "ne", "sw", "se", "n", "s", "e", "w"]

const handleClass: Record<ResizeHandle, string> = {
  nw: "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
  se: "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize",
  ne: "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
  sw: "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize",
  n: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize",
  s: "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize",
  e: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
  w: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
}

type Drag =
  | {
      mode: "move" | "resize"
      index: number
      handle: ResizeHandle | "move"
      origin: Hotspot
      start: { x: number; y: number }
    }
  | { mode: "draw"; start: { x: number; y: number } }

const fmt = (value: number) => value.toFixed(2)

/**
 * Map stored frame zones onto the picture. Zones that only cover the
 * letterbox are dropped. The caller sets hotspotSpace to "image".
 */
export function imageSpacePatch(
  zones: Hotspot[],
  content: ContentRect,
  frame: { width: number; height: number },
): { hotspotSpace: "image"; hotspots: Hotspot[] } {
  const hotspots: Hotspot[] = []
  for (const zone of zones) {
    const next = frameZoneToImage(zone, content, frame)
    if (next) hotspots.push(next)
  }
  return { hotspotSpace: "image", hotspots }
}

export function DropPinHandleMarkers({
  index,
  width,
  height,
  onHandlePointerDown,
}: {
  index: number
  width: number
  height: number
  onHandlePointerDown: (event: PointerEvent<HTMLDivElement>, handle: ResizeHandle) => void
}) {
  const size = resizeHandlePx(width, height)
  return (
    <>
      {HANDLES.map((handle) => (
        <div
          key={handle}
          data-testid={`drop-pin-zone-${index}-resize-${handle}`}
          data-hit-size={size}
          className={`absolute z-10 rounded-full border-2 border-primary bg-surface-2 ${handleClass[handle]}`}
          style={{ width: size, height: size }}
          onPointerDown={(event) => onHandlePointerDown(event, handle)}
        />
      ))}
    </>
  )
}

function LiveReadout({ drag, zones }: { drag: Drag; zones: Hotspot[] }) {
  const zone = drag.mode === "draw" ? zones.at(-1) : zones[drag.index]
  if (!zone) return null
  const label =
    drag.mode === "move"
      ? `x ${fmt(zone.x)}  y ${fmt(zone.y)}`
      : `w ${fmt(zone.w)}  h ${fmt(zone.h)}`
  return (
    <div className="pointer-events-none absolute top-2 right-2 rounded bg-surface-2 px-2 py-1 text-xs text-ink">
      {label}
    </div>
  )
}

const QuestionEditorDropPin = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const frameRef = useRef<HTMLDivElement>(null)
  const mediaUrl = currentQuestion.media?.url
  const { content, frame, ready, measure } = useObjectContainBox(frameRef, mediaUrl ?? "")
  const space: PinSpace = currentQuestion.hotspotSpace === "image" ? "image" : "frame"
  const persisted = currentQuestion.hotspots ?? []
  const [live, setLive] = useState<Hotspot[] | null>(null)
  const [keyDraft, setKeyDraft] = useState<Hotspot[] | null>(null)
  const keyDraftRef = useRef<Hotspot[] | null>(null)
  const [rawFields, setRawFields] = useState<Record<string, string>>({})
  const [drag, setDrag] = useState<Drag | null>(null)
  const [selected, setSelected] = useState(0)
  const [announce, setAnnounce] = useState("")
  const zones = live ?? keyDraft ?? (persisted.length > 0 ? persisted : [DISPLAY_ZONE])
  // Dashed: this zone is not stored (placeholder or keyboard draft).
  const unsaved = !live && (keyDraft !== null || persisted.length === 0)

  const setDraft = (draft: Hotspot[] | null) => {
    keyDraftRef.current = draft
    setKeyDraft(draft)
  }

  const persist = (next: Hotspot[], keepRaw = false) => {
    setDraft(null)
    if (!keepRaw) setRawFields({})
    updateQuestion(currentIndex, { hotspots: next })
  }

  const pointFromEvent = (event: { clientX: number; clientY: number }) => {
    const el = frameRef.current
    const img = el?.querySelector("img")
    if (!el || !img) return null
    return pinPointFromClient(
      space,
      event.clientX,
      event.clientY,
      el.getBoundingClientRect(),
      img.naturalWidth,
      img.naturalHeight,
    )
  }

  const placeDrawn = (drawn: Hotspot): Hotspot[] =>
    zonesAfterDraw(keyDraftRef.current ?? persisted, drawn)

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    const point = pointFromEvent(event)
    if (!point) return
    if (drag.mode === "draw") {
      const drawn = zoneFromPoints(drag.start, point)
      setLive(drawn ? placeDrawn(drawn) : null)
      if (drawn) {
        setAnnounce(
          t("dropPin.resized", {
            index: 1,
            w: fmt(drawn.w),
            h: fmt(drawn.h),
            defaultValue: "w {{w}} h {{h}}",
          }),
        )
      }
      return
    }
    const dx = point.x - drag.start.x
    const dy = point.y - drag.start.y
    const next =
      drag.mode === "move"
        ? moveZone(drag.origin, dx, dy)
        : resizeZone(drag.origin, drag.handle as ResizeHandle, dx, dy)
    const copy = zones.slice()
    copy[drag.index] = next
    setLive(copy)
    setAnnounce(
      drag.mode === "move"
        ? t("dropPin.moved", {
            index: drag.index + 1,
            x: fmt(next.x),
            y: fmt(next.y),
            defaultValue: "x {{x}} y {{y}}",
          })
        : t("dropPin.resized", {
            index: drag.index + 1,
            w: fmt(next.w),
            h: fmt(next.h),
            defaultValue: "w {{w}} h {{h}}",
          }),
    )
  }

  const onPointerUp = () => {
    if (live) persist(live)
    setLive(null)
    setDrag(null)
  }

  const startDrag = (
    event: PointerEvent,
    index: number,
    handle: ResizeHandle | "move",
  ) => {
    const point = pointFromEvent(event)
    const origin = zones[index]
    if (!point || !origin) return
    event.stopPropagation()
    event.preventDefault()
    frameRef.current?.setPointerCapture(event.pointerId)
    setSelected(index)
    setDrag({ mode: handle === "move" ? "move" : "resize", index, handle, origin, start: point })
  }

  const onKeyDown = (index: number) => (event: KeyboardEvent) => {
    const action = pinKeyAction(event.key)
    if (action === "ignore") return
    event.preventDefault()
    const next = reducePinKey(
      { saved: persisted, draft: keyDraftRef.current },
      index,
      event.key,
      event.shiftKey,
      event.altKey,
    )
    if (action === "commit") {
      if (next.saved !== persisted) persist(next.saved)
      else setDraft(null)
      return
    }
    setDraft(next.draft)
    const zone = next.draft?.[index]
    if (!zone) return
    setAnnounce(
      t("dropPin.moved", {
        index: index + 1,
        x: fmt(zone.x),
        y: fmt(zone.y),
        defaultValue: "x {{x}} y {{y}}",
      }),
    )
  }

  const switchToImageSpace = () => {
    const patch = imageSpacePatch(persisted, content, frame)
    setDraft(null)
    setRawFields({})
    updateQuestion(currentIndex, patch)
  }

  return (
    <div className="z-10 flex flex-col gap-4 rounded-xl bg-surface-3 p-4 shadow-sm">
      <p className="text-sm text-ink-medium">
        {t("dropPin.editorHint", {
          defaultValue:
            "Draw a zone on the image. Move and resize it with the pointer, touch, or arrow keys.",
        })}
      </p>
      <p className="text-xs text-ink-medium">
        {t("dropPin.keyboardHint", {
          defaultValue: "Arrow keys keep a draft. Enter applies it, Escape discards it.",
        })}
      </p>
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      {mediaUrl ? (
        <div
          ref={frameRef}
          data-testid="drop-pin-canvas"
          className="relative aspect-video w-full touch-none overflow-hidden rounded-lg border border-line bg-surface-2"
          onPointerDown={(event) => {
            const point = pointFromEvent(event)
            if (!point) return
            frameRef.current?.setPointerCapture(event.pointerId)
            const hitW = space === "image" ? content.width : frame.width
            const hitH = space === "image" ? content.height : frame.height
            const hit = ready
              ? hitTestZone(zones, point, hitW, hitH, event.pointerType === "touch")
              : null
            const origin = hit ? zones[hit.index] : undefined
            if (hit && origin) {
              setSelected(hit.index)
              setDrag({
                mode: hit.handle === "move" ? "move" : "resize",
                index: hit.index,
                handle: hit.handle,
                origin,
                start: point,
              })
              return
            }
            setDrag({ mode: "draw", start: point })
          }}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <img
            src={mediaUrl}
            alt=""
            className="pointer-events-none h-full w-full object-contain"
            draggable={false}
            onLoad={measure}
          />
          {ready &&
            zones.map((zone, index) => {
              const box = pinBoxToFrame(space, content, frame, zone)
              const active = selected === index
              return (
                <div
                  key={index}
                  data-testid={`drop-pin-zone-${index}`}
                  tabIndex={0}
                  role="group"
                  aria-label={t("dropPin.zoneLabel", {
                    index: index + 1,
                    x: fmt(zone.x),
                    y: fmt(zone.y),
                    w: fmt(zone.w),
                    h: fmt(zone.h),
                    defaultValue:
                      "Zone {{index}}, x {{x}}, y {{y}}, width {{w}}, height {{h}}",
                  })}
                  className={clsx(
                    "absolute cursor-move border-2 border-primary",
                    active
                      ? "z-10 bg-primary/30 ring-2 ring-primary ring-offset-2"
                      : "bg-primary/15",
                    unsaved && "border-dashed",
                  )}
                  style={{
                    left: box.left,
                    top: box.top,
                    width: box.width,
                    height: box.height,
                  }}
                  onFocus={() => setSelected(index)}
                  onKeyDown={onKeyDown(index)}
                >
                  <div
                    data-testid={`drop-pin-zone-${index}-move`}
                    className="absolute inset-0"
                    onPointerDown={(event) => startDrag(event, index, "move")}
                  />
                  <DropPinHandleMarkers
                    index={index}
                    width={box.width}
                    height={box.height}
                    onHandlePointerDown={(event, handle) => startDrag(event, index, handle)}
                  />
                </div>
              )
            })}
          {drag && <LiveReadout drag={drag} zones={zones} />}
        </div>
      ) : (
        <p className="text-sm text-state-wrong">
          {t("errors:quizz.dropPinMediaRequired", { defaultValue: "Image required" })}
        </p>
      )}
      {space !== "image" && ready && (
        <button
          type="button"
          data-testid="drop-pin-use-image-space"
          onClick={switchToImageSpace}
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-line px-3 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
          {t("dropPin.useImageSpace", { defaultValue: "Switch to image coordinates" })}
        </button>
      )}
      {zones.map((zone, index) => (
        <div key={index} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-3 sm:grid-cols-5">
          {(["x", "y", "w", "h"] as const).map((key) => {
            const fieldId = `${index}-${key}`
            const raw = rawFields[fieldId]
            return (
              <label key={key} className="flex flex-col gap-1 text-xs font-medium text-ink-medium">
                {key}
                <NumberInput
                  min={0}
                  max={1}
                  step={0.01}
                  value={raw ?? zone[key]}
                  onChange={(event) => {
                    const parsed = nextCoordinateText(event.target.value)
                    setRawFields((prev) => ({ ...prev, [fieldId]: parsed.text }))
                    if (parsed.value == null) return
                    const base = (keyDraftRef.current ?? persisted).slice()
                    const source = base.length > 0 ? base : [{ ...DISPLAY_ZONE }]
                    const current = source[index]
                    if (!current) return
                    const copy = source.slice()
                    copy[index] = clampZone({ ...current, [key]: parsed.value })
                    persist(copy, true)
                  }}
                  // Leaving the field shows the stored (clamped) value again.
                  onBlur={() =>
                    setRawFields(({ [fieldId]: _left, ...rest }) => rest)
                  }
                  data-testid={`droppin-${key}-${index}`}
                />
              </label>
            )
          })}
          <button
            type="button"
            onClick={() => {
              const base = keyDraftRef.current ?? (persisted.length > 0 ? persisted : zones)
              persist(base.filter((_, item) => item !== index))
            }}
            disabled={zones.length <= 1}
            className="inline-flex min-h-11 items-center justify-center rounded border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-40"
            aria-label={t("dropPin.removeZone", { defaultValue: "Remove zone" })}
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => persist(zonesAfterAdd(keyDraftRef.current ?? persisted))}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-dashed border-line text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        data-testid="droppin-add-zone"
      >
        <Plus className="h-4 w-4" />
        {t("dropPin.addZone", { defaultValue: "Add zone" })}
      </button>
    </div>
  )
}

export default QuestionEditorDropPin
