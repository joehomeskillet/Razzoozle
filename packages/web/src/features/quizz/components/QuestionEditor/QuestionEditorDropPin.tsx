import AlertDialog from "@razzoozle/web/components/AlertDialog"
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
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useTranslation } from "react-i18next"
import {
  MIN_ZONE,
  TOUCH_TARGET,
  clampZone,
  dragEndsInside,
  dragZone,
  nextCoordinateText,
  pinKeyAction,
  reducePinKey,
  sameZone,
  zoneFromPoints,
  zoneTargets,
  zonesAfterAdd,
  zonesAfterDraw,
  zonesAfterEdit,
  type Hotspot,
  type ResizeHandle,
} from "./dropPinGeometry"

const HANDLES: ResizeHandle[] = ["nw", "ne", "sw", "se", "n", "s", "e", "w"]

const handleCursor: Record<ResizeHandle, string> = {
  nw: "cursor-nwse-resize",
  se: "cursor-nwse-resize",
  ne: "cursor-nesw-resize",
  sw: "cursor-nesw-resize",
  n: "cursor-ns-resize",
  s: "cursor-ns-resize",
  e: "cursor-ew-resize",
  w: "cursor-ew-resize",
}

type Drag =
  | {
      mode: "move" | "resize"
      index: number
      handle: ResizeHandle | "move"
      clientX: number
      clientY: number
    }
  | { mode: "draw"; start: { x: number; y: number } }

/** What the pointer does right now: draw a new zone, or drag an existing one. */
type Live =
  | { drawn: Hotspot }
  | { index: number; handle: ResizeHandle | "move"; dx: number; dy: number }

const placeLive = (list: Hotspot[], live: Live) =>
  "drawn" in live
    ? zonesAfterDraw(list, live.drawn)
    : zonesAfterEdit(list, live.index, (zone) => dragZone(zone, live.handle, live.dx, live.dy))

const fmt = (value: number) => value.toFixed(2)

const FIELD_LABEL = {
  x: "left",
  y: "top",
  w: "width",
  h: "height",
} as const

/** Percent of a coordinate that is stored from 0 to 1. Two decimals match four stored decimals. */
const percentNumber = (fraction: number) => Math.round(fraction * 10000) / 100

const percentText = (fraction: number) => String(percentNumber(fraction))

/**
 * The field speaks percent. Divide by 100 before the geometry check, which still
 * speaks 0 to 1. Unfinished text stays unfinished so that check can ignore it.
 */
const fractionTextFromPercent = (raw: string): string => {
  const trimmed = raw.trim()
  if (trimmed === "" || !Number.isFinite(Number(trimmed))) return trimmed
  return String(Number(trimmed) / 100)
}

/**
 * Map stored frame zones onto the picture. Zones that only cover the
 * letterbox have no place there; `dropped` lists their indexes.
 */
export function imageSpacePatch(
  zones: Hotspot[],
  content: ContentRect,
  frame: { width: number; height: number },
): { patch: { hotspotSpace: "image"; hotspots: Hotspot[] }; dropped: number[] } {
  const hotspots: Hotspot[] = []
  const dropped: number[] = []
  zones.forEach((zone, index) => {
    const next = frameZoneToImage(zone, content, frame)
    if (next) hotspots.push(next)
    else dropped.push(index)
  })
  return { patch: { hotspotSpace: "image", hotspots }, dropped }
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
  const rangeErrorId = useId()
  const [live, setLive] = useState<Live | null>(null)
  const [keyDraft, setKeyDraft] = useState<Hotspot[] | null>(null)
  const keyDraftRef = useRef<Hotspot[] | null>(null)
  const [rawFields, setRawFields] = useState<Record<string, string>>({})
  const [rejected, setRejected] = useState<{ id: string; min: number; max: number } | null>(null)
  const [confirmSwitch, setConfirmSwitch] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [selected, setSelected] = useState(0)
  const [announce, setAnnounce] = useState("")
  const keptDraft = persisted.length > 0 ? keyDraft : null
  const zones = live
    ? placeLive(keptDraft ?? persisted, live)
    : (keptDraft ?? persisted)
  const boxes = ready ? zones.map((zone) => pinBoxToFrame(space, content, frame, zone)) : []
  const selectedBox = boxes[selected]
  const dropped =
    space === "frame" && ready ? imageSpacePatch(persisted, content, frame).dropped : []

  const setDraft = (draft: Hotspot[] | null) => {
    keyDraftRef.current = draft
    setKeyDraft(draft)
  }

  const persist = (next: Hotspot[], keepRaw = false) => {
    setDraft(null)
    setRejected(null)
    if (!keepRaw) setRawFields({})
    updateQuestion(currentIndex, { hotspots: next })
  }

  /** Store a change of the saved zones. A keyboard draft stays open until Enter or Escape. */
  const apply = (change: (list: Hotspot[]) => Hotspot[], keepRaw = false) => {
    const next = change(persisted)
    const draft = keptDraft && change(keptDraft)
    persist(next, keepRaw)
    if (draft?.some((zone, index) => !sameZone(zone, next[index]))) setDraft(draft)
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

  const endsInside = (event: { clientX: number; clientY: number }) => {
    if (drag?.mode === "draw") return pointFromEvent(event) !== null
    const rect = frameRef.current?.getBoundingClientRect()
    if (!drag || !rect) return false
    const area = space === "image" ? content : { x: 0, y: 0, ...frame }
    return dragEndsInside(
      { x: event.clientX, y: event.clientY },
      { x: drag.clientX, y: drag.clientY },
      { left: rect.left + area.x, top: rect.top + area.y, width: area.width, height: area.height },
    )
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    if (drag.mode === "draw") {
      const point = pointFromEvent(event)
      const drawn = point && zoneFromPoints(drag.start, point)
      setLive(drawn && { drawn })
      if (!drawn) setAnnounce("")
      if (drawn) {
        setAnnounce(
          t("dropPin.resized", {
            index: 1,
            w: fmt(drawn.w),
            h: fmt(drawn.h),
          }),
        )
      }
      return
    }
    if (!endsInside(event)) {
      // Show the stored place again: letting go here changes nothing.
      setLive(null)
      setAnnounce("")
      return
    }
    // A grip can lie beside the picture, so measure the way in pixels.
    const area = space === "image" ? content : frame
    // The way, not the zone: a keyboard draft must not reach the stored zone.
    const moved: Live = {
      index: drag.index,
      handle: drag.handle,
      dx: (event.clientX - drag.clientX) / area.width,
      dy: (event.clientY - drag.clientY) / area.height,
    }
    const next = placeLive(keptDraft ?? persisted, moved)[drag.index]
    setLive(moved)
    setAnnounce(
      drag.mode === "move"
        ? t("dropPin.moved", {
            index: drag.index + 1,
            x: fmt(next.x),
            y: fmt(next.y),
          })
        : t("dropPin.resized", {
            index: drag.index + 1,
            w: fmt(next.w),
            h: fmt(next.h),
          }),
    )
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (live && endsInside(event)) apply((list) => placeLive(list, live))
    setLive(null)
    setDrag(null)
  }

  const onPointerCancel = () => {
    setLive(null)
    setDrag(null)
    setAnnounce("")
  }

  const startDrag = (
    event: PointerEvent,
    index: number,
    handle: ResizeHandle | "move",
  ) => {
    event.stopPropagation()
    event.preventDefault()
    frameRef.current?.setPointerCapture(event.pointerId)
    setSelected(index)
    setDrag({
      mode: handle === "move" ? "move" : "resize",
      index,
      handle,
      clientX: event.clientX,
      clientY: event.clientY,
    })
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
      }),
    )
  }

  const switchToImageSpace = () => {
    setDraft(null)
    setRejected(null)
    setRawFields({})
    updateQuestion(currentIndex, imageSpacePatch(persisted, content, frame).patch)
  }

  const zoneLabel = (zone: Hotspot, index: number) =>
    t("dropPin.zoneLabel", {
      index: index + 1,
      x: fmt(zone.x),
      y: fmt(zone.y),
      w: fmt(zone.w),
      h: fmt(zone.h),
    })

  return (
    <div className="z-10 flex flex-col gap-4 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-surface-3 p-4 shadow-[var(--shadow-flat)]">
      <p className="text-sm text-ink-medium">
        {t("dropPin.editorHint")}
      </p>
      <p className="text-xs text-ink-medium">
        {t("dropPin.keyboardHint")}
      </p>
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      {mediaUrl ? (
        // Room for the grips of a zone at the picture edge.
        <div className="p-5">
          <div
            ref={frameRef}
            data-testid="drop-pin-canvas"
            className="relative isolate aspect-video w-full touch-none rounded-lg border border-line bg-surface-2"
            // Zones and grips handle their own targets; anywhere else draws.
            onPointerDown={(event) => {
              const point = pointFromEvent(event)
              if (!point) return
              frameRef.current?.setPointerCapture(event.pointerId)
              setDrag({ mode: "draw", start: point })
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          >
            <img
              src={mediaUrl}
              alt=""
              className="pointer-events-none h-full w-full rounded-lg object-contain"
              draggable={false}
              onLoad={measure}
            />
            {ready &&
              zones.map((zone, index) => {
                const box = boxes[index]
                const targets = zoneTargets(box)
                const active = selected === index
                const centreLeft = (box.width - TOUCH_TARGET) / 2
                const centreTop = (box.height - TOUCH_TARGET) / 2
                // Only the part outside the selected zone can cover its protruding grips.
                const centreClip = selectedBox && (
                  `path(evenodd, "M0 0h${TOUCH_TARGET}v${TOUCH_TARGET}H0Z ` +
                  `M${selectedBox.left - box.left - centreLeft} ${selectedBox.top - box.top - centreTop}` +
                  `h${selectedBox.width}v${selectedBox.height}h${-selectedBox.width}Z")`
                )
                return (
                  <div
                    key={index}
                    data-testid={`drop-pin-zone-${index}`}
                    tabIndex={0}
                    role="group"
                    aria-label={zoneLabel(zone, index)}
                    className={clsx(
                      "absolute cursor-move border-2 border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                      active ? "z-10 bg-primary/30" : "bg-primary/15",
                      // Dashed: keyboard draft.
                      !live && !sameZone(zone, persisted[index]) && "border-dashed",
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
                    {/* Covers the border, so the targets count from the outer corner. */}
                    <div className="absolute" style={{ inset: -2 }}>
                      <div
                        data-testid={`drop-pin-zone-${index}-move`}
                        className="absolute z-1"
                        style={targets.move}
                        onPointerDown={(event) => startDrag(event, index, "move")}
                      />
                      {!active && (
                        <div
                          className="absolute z-20"
                          style={{
                            left: centreLeft,
                            top: centreTop,
                            width: TOUCH_TARGET,
                            height: TOUCH_TARGET,
                            clipPath: centreClip,
                          }}
                          onPointerDown={(event) => startDrag(event, index, "move")}
                        />
                      )}
                      {HANDLES.map((handle) => (
                        <div
                          key={handle}
                          data-testid={`drop-pin-zone-${index}-resize-${handle}`}
                          className={clsx(
                            "absolute flex items-center justify-center",
                            active && "z-10",
                            handleCursor[handle],
                          )}
                          style={targets[handle]}
                          onPointerDown={(event) => startDrag(event, index, handle)}
                        >
                          <span className="size-3 rounded-full border-2 border-primary bg-surface-2" />
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            {drag && <LiveReadout drag={drag} zones={zones} />}
          </div>
        </div>
      ) : (
        <p className="text-sm text-state-wrong">
          {t("errors:quizz.dropPinMediaRequired")}
        </p>
      )}
      {space !== "image" && ready && (
        <button
          type="button"
          data-testid="drop-pin-use-image-space"
          onClick={() => (dropped.length > 0 ? setConfirmSwitch(true) : switchToImageSpace())}
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-line px-3 text-sm font-medium text-ink transition-colors enabled:hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
          {t("dropPin.useImageSpace")}
        </button>
      )}
      <AlertDialog
        open={confirmSwitch}
        onOpenChange={setConfirmSwitch}
        title={t("dropPin.dropZonesTitle")}
        description={[
          t("dropPin.dropZonesDescription"),
          ...dropped.map((index) => zoneLabel(persisted[index], index)),
        ].join("\n")}
        confirmLabel={t("dropPin.dropZonesConfirm")}
        onConfirm={switchToImageSpace}
      />
      {zones.map((zone, index) => (
        <div key={index} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-3 lg:grid-cols-5">
          {(["x", "y", "w", "h"] as const).map((key) => {
            const fieldId = `${index}-${key}`
            const raw = rawFields[fieldId]
            const side = key === "x" ? "w" : key === "y" ? "h" : null
            const min = side ? 0 : MIN_ZONE
            // A resized draft must keep room for the value as well.
            const max = side
              ? clampZone({ ...zone, [key]: 1, [side]: Math.max(zone[side], persisted[index]?.[side] ?? 0) })[key]
              : 1
            const invalid = rejected?.id === fieldId && raw !== undefined
            const shownMin = percentNumber(min)
            const shownMax = percentNumber(max)
            const coordinate =
              raw === undefined
                ? null
                : nextCoordinateText(fractionTextFromPercent(raw), min, max)
            // Rejected text is not stored. The percent stays on the zone that still applies.
            const percentSource =
              coordinate === null || coordinate.rejected ? zone[key] : coordinate.value
            const label = t(`dropPin.${FIELD_LABEL[key]}`)
            return (
              <div key={key} className="flex min-w-0 flex-col gap-1">
                <label className="flex flex-col gap-1 text-xs font-medium text-ink-medium">
                  <span className="flex items-baseline justify-between gap-2">
                    <span>{label}</span>
                    {percentSource !== null && (
                      <span
                        data-testid={`droppin-percent-${key}-${index}`}
                        className="whitespace-nowrap tabular-nums"
                      >
                        {t("dropPin.percent", { value: percentText(percentSource) })}
                      </span>
                    )}
                  </span>
                  <NumberInput
                    min={shownMin}
                    max={shownMax}
                    step={1}
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? rangeErrorId : undefined}
                    value={raw ?? percentText(zone[key])}
                    onChange={(event) => {
                      const typed = event.target.value
                      const fractionText = fractionTextFromPercent(typed)
                      const { text, value, rejected: outOfRange } = nextCoordinateText(
                        fractionText,
                        min,
                        max,
                      )
                      const display =
                        text === fractionText || value === null ? typed : percentText(value)
                      setRawFields((prev) => ({ ...prev, [fieldId]: display }))
                      if (value === null) {
                        setRejected(outOfRange ? { id: fieldId, min, max } : null)
                        return
                      }
                      apply(
                        (list) =>
                          zonesAfterEdit(list, index, (current) =>
                            clampZone({ ...current, [key]: value }),
                          ),
                        true,
                      )
                    }}
                    // Leaving the field shows the stored value again.
                    onBlur={() =>
                      setRawFields(({ [fieldId]: _left, ...rest }) => rest)
                    }
                    data-testid={`droppin-${key}-${index}`}
                  />
                </label>
                {rejected?.id === fieldId && (
                  <p
                    id={rangeErrorId}
                    role="alert"
                    data-testid={`droppin-range-error-${fieldId}`}
                    className="text-xs text-state-wrong"
                  >
                    {t("dropPin.outOfRange", {
                      field: label,
                      min: percentNumber(rejected.min),
                      max: percentNumber(rejected.max),
                    })}
                  </p>
                )}
              </div>
            )
          })}
          <button
            type="button"
            onClick={() => apply((list) => list.filter((_, item) => item !== index))}
            disabled={zones.length <= 1}
            className="inline-flex h-11 items-center justify-center self-end rounded-lg border border-line bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-danger-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={t("dropPin.removeZone")}
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => apply(zonesAfterAdd)}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-dashed border-line text-sm font-medium text-ink transition-colors enabled:hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        data-testid="droppin-add-zone"
      >
        <Plus className="h-4 w-4" />
        {t("dropPin.addZone")}
      </button>
    </div>
  )
}

export default QuestionEditorDropPin
