import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  pinBoxToFrame,
  pinPointFromClient,
  useObjectContainBox,
  type PinSpace,
} from "@razzoozle/web/features/game/components/answers/imageContain"
import { Minus, Plus } from "lucide-react"
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useTranslation } from "react-i18next"
import {
  clampZone,
  hitTestZone,
  moveZone,
  nudgeZone,
  resizeZone,
  zoneFromPoints,
  zonesAfterDraw,
  type Hotspot,
  type ResizeHandle,
} from "./dropPinGeometry"

const defaultZone = (): Hotspot => ({ x: 0.25, y: 0.25, w: 0.25, h: 0.25 })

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
  const stored: Hotspot[] = persisted.length ? persisted : [defaultZone()]
  const [live, setLive] = useState<Hotspot[] | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [selected, setSelected] = useState(0)
  const [announce, setAnnounce] = useState("")
  const zones = live ?? stored

  const persist = (next: Hotspot[]) => {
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

  const placeDrawn = (drawn: Hotspot): Hotspot[] => zonesAfterDraw(persisted, drawn)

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
    const copy = stored.slice()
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

  const onKeyDown = (index: number, zone: Hotspot) => (event: KeyboardEvent) => {
    const next = nudgeZone(zone, event.key, event.shiftKey, event.altKey)
    if (!next) return
    event.preventDefault()
    const copy = stored.slice()
    copy[index] = next
    persist(copy)
    setAnnounce(
      t("dropPin.moved", {
        index: index + 1,
        x: fmt(next.x),
        y: fmt(next.y),
        defaultValue: "x {{x}} y {{y}}",
      }),
    )
  }

  return (
    <div className="z-10 flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm">
      <p className="text-sm text-ink-medium">
        {t("dropPin.editorHint", {
          defaultValue:
            "Draw a zone on the image. Move and resize it with the pointer, touch, or arrow keys.",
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
                  className={
                    active
                      ? "absolute z-10 cursor-move border-2 border-primary bg-primary/30 ring-2 ring-primary ring-offset-2"
                      : "absolute cursor-move border-2 border-primary bg-primary/15"
                  }
                  style={{
                    left: box.left,
                    top: box.top,
                    width: box.width,
                    height: box.height,
                  }}
                  onFocus={() => setSelected(index)}
                  onKeyDown={onKeyDown(index, zone)}
                >
                  <div
                    data-testid={`drop-pin-zone-${index}-move`}
                    className="absolute inset-0"
                    onPointerDown={(event) => startDrag(event, index, "move")}
                  />
                  {HANDLES.map((handle) => (
                    <div
                      key={handle}
                      data-testid={`drop-pin-zone-${index}-resize-${handle}`}
                      className={`absolute z-10 size-6 rounded-full border-2 border-primary bg-surface-2 ${handleClass[handle]}`}
                      onPointerDown={(event) => startDrag(event, index, handle)}
                    />
                  ))}
                </div>
              )
            })}
          {drag && (
            <LiveReadout drag={drag} zones={zones} />
          )}
        </div>
      ) : (
        <p className="text-sm text-state-wrong">
          {t("errors:quizz.dropPinMediaRequired", { defaultValue: "Image required" })}
        </p>
      )}
      {zones.map((zone, index) => (
        <div key={index} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-3 sm:grid-cols-5">
          {(["x", "y", "w", "h"] as const).map((key) => (
            <label key={key} className="flex flex-col gap-1 text-xs font-medium text-ink-medium">
              {key}
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={zone[key]}
                onChange={(event) => {
                  if (event.target.value === "") return
                  const value = Number(event.target.value)
                  if (!Number.isFinite(value)) return
                  const copy = zones.slice()
                  const current = copy[index]
                  if (!current) return
                  copy[index] = clampZone({ ...current, [key]: value })
                  persist(copy)
                }}
                className="min-h-11 rounded border border-line px-2 text-sm text-ink"
                data-testid={`drop-pin-input-${key}-${index}`}
              />
            </label>
          ))}
          <button
            type="button"
            onClick={() => persist(zones.filter((_, item) => item !== index))}
            disabled={zones.length <= 1}
            className="inline-flex min-h-11 items-center justify-center rounded border border-line disabled:opacity-40"
            aria-label={t("dropPin.removeZone", { defaultValue: "Remove zone" })}
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => persist([...zones, defaultZone()])}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-dashed border-line text-sm font-medium text-ink"
        data-testid="droppin-add-zone"
      >
        <Plus className="h-4 w-4" />
        {t("dropPin.addZone", { defaultValue: "Add zone" })}
      </button>
    </div>
  )
}

export default QuestionEditorDropPin
