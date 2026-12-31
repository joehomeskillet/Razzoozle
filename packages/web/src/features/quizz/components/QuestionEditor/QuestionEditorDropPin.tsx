import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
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
import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react"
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
import { AddButton, Disclosure, EditorCard, insertAt, RemoveButton, UndoNotice, useRemoved } from "./editorParts"
import { decimalArrowDirection, parseDecimal } from "./useDecimalInput"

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
  const value = parseDecimal(trimmed)
  return /[.,]$/.test(trimmed) || !Number.isFinite(value) ? "" : String(value / 100)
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

interface QuestionEditorDropPinProps {
  /** The media line of the question. Here it chooses and changes the picture. */
  media?: ReactNode
}

const QuestionEditorDropPin = ({ media: mediaLine }: QuestionEditorDropPinProps = {}) => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const frameRef = useRef<HTMLDivElement>(null)
  const { issue } = useContext(EditorFeedbackContext)
  const { media } = currentQuestion
  // Older questions name no media type. Video and audio leave nothing to draw on.
  const mediaUrl = media && media.type !== "video" && media.type !== "audio" ? media.url : undefined
  const [failedUrl, setFailedUrl] = useState<string>()
  const { content, frame, ready, measure } = useObjectContainBox(frameRef, mediaUrl ?? "")
  const space: PinSpace = currentQuestion.hotspotSpace === "image" ? "image" : "frame"
  const persisted = currentQuestion.hotspots ?? []
  const [removed, setRemoved] = useRemoved<{ index: number; zone: Hotspot }>(persisted.length)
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
  const [firstByNumbers, setFirstByNumbers] = useState(false)
  // A picture that arrives takes the focus: drawing is the next step. Never out
  // of a field somewhere else.
  const shownUrl = useRef(mediaUrl)
  useEffect(() => {
    if (shownUrl.current === mediaUrl) return
    shownUrl.current = mediaUrl
    const canvas = frameRef.current
    const active = document.activeElement
    if (!canvas) return
    if (!active || active === document.body || canvas.closest("[data-editor-fields]")?.contains(active)) {
      canvas.focus()
    }
  }, [mediaUrl])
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
    setRemoved(null)
    setRawFields({})
    updateQuestion(currentIndex, imageSpacePatch(persisted, content, frame).patch)
  }

  const removeZone = (index: number) => {
    setRemoved({ index, zone: persisted[index] })
    apply((list) => list.filter((_, item) => item !== index))
  }

  const zoneLabel = (zone: Hotspot, index: number) =>
    t("dropPin.zoneLabel", {
      index: index + 1,
      x: fmt(zone.x),
      y: fmt(zone.y),
      w: fmt(zone.w),
      h: fmt(zone.h),
    })

  const loadFailed = failedUrl === mediaUrl

  const addByNumbers = () => {
    apply(zonesAfterAdd)
    setFirstByNumbers(true)
    // The button is gone with the first area; its first field takes over.
    window.requestAnimationFrame?.(() =>
      document.querySelector?.<HTMLElement>('[data-testid="droppin-x-0"]')?.focus(),
    )
  }

  return (
    <EditorCard title={t("type.dropPin")} hint={t(mediaUrl ? "dropPin.draw" : "dropPin.chooseFirst")}>
      {mediaLine}
      {mediaUrl && (<>
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      {loadFailed && (
        <p role="alert" className="text-sm font-medium text-status-offline-text">
          {t("question.media.loadError")}
        </p>
      )}
      {!loadFailed && (
        // Room for the grips of a zone at the picture edge.
        <div className="p-5">
          <div
            ref={frameRef}
            id="drop-pin-canvas"
            data-testid="drop-pin-canvas"
            tabIndex={-1}
            role="group"
            aria-label={t("dropPin.draw")}
            className="relative isolate aspect-video w-full touch-none rounded-lg border border-line bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            // Zones and grips handle their own targets; anywhere else draws.
            onPointerDown={(event) => {
              const point = pointFromEvent(event)
              if (!point) return
              event.preventDefault()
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
              onError={() => setFailedUrl(mediaUrl)}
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
                      "absolute cursor-move border-2 border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary",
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
      )}
      {/* Only a zone moved by keyboard waits for Enter or Escape. */}
      {keptDraft && <p className="text-sm text-ink-medium">{t("dropPin.keyboardHint")}</p>}
      {space !== "image" && ready && (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          data-testid="drop-pin-use-image-space"
          onClick={() => (dropped.length > 0 ? setConfirmSwitch(true) : switchToImageSpace())}
        >
          {t("dropPin.useImageSpace")}
        </Button>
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
      {zones.length > 0 && (
        <div className="flex flex-col gap-2">
          {zones.map((zone, index) => (
            <div
              key={index}
              role="group"
              aria-label={t("dropPin.area", { index: index + 1 })}
              className="flex items-start gap-2"
            >
              <div className="flex min-w-0 flex-1 flex-col">
              <p className="text-sm font-semibold text-ink">{t("dropPin.area", { index: index + 1 })}</p>
              <Disclosure
                label={t("dropPin.byNumbers")}
                open={(firstByNumbers && index === 0) || (issue?.path[0] === "hotspots" && issue.path[1] === index)}
              >
                <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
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
                    const changeCoordinate = (typed: string) => {
                      const fractionText = fractionTextFromPercent(typed)
                      const { text, value, rejected: outOfRange } = nextCoordinateText(fractionText, min, max)
                      const display = text === fractionText || value === null ? typed : percentText(value)
                      setRawFields((prev) => ({ ...prev, [fieldId]: display }))
                      if (value === null) {
                        setRejected(outOfRange ? { id: fieldId, min, max } : null)
                        return
                      }
                      apply((list) => zonesAfterEdit(list, index, (current) =>
                        clampZone({ ...current, [key]: value }),
                      ), true)
                    }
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
                          <Input
                            className="w-full"
                            inputMode="decimal"
                            role="spinbutton"
                            aria-valuemin={shownMin}
                            aria-valuemax={shownMax}
                            aria-valuenow={percentSource === null || invalid ? undefined : percentNumber(percentSource)}
                            aria-invalid={invalid || undefined}
                            aria-describedby={invalid ? rangeErrorId : undefined}
                            value={raw ?? percentText(zone[key])}
                            onChange={(event) => changeCoordinate(event.target.value)}
                            onKeyDown={(event) => {
                              const direction = decimalArrowDirection(event)
                              if (!direction || invalid || percentSource === null) return
                              event.preventDefault()
                              const next = Math.min(shownMax, Math.max(shownMin, percentNumber(percentSource) + direction))
                              changeCoordinate(String(next))
                            }}
                            // Leaving the field shows the stored value again.
                            onBlur={() =>
                              setRawFields(({ [fieldId]: _left, ...rest }) => rest)
                            }
                            data-testid={`droppin-${key}-${index}`}
                            data-issue-path={`hotspots.${index}.${key}`}
                          />
                        </label>
                        {rejected?.id === fieldId && (
                          <p
                            id={rangeErrorId}
                            role="alert"
                            data-testid={`droppin-range-error-${fieldId}`}
                            className="text-xs text-status-offline-text"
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
                </div>
              </Disclosure>
              </div>
              {zones.length > 1 && (
                <RemoveButton label={t("dropPin.removeZone")} onClick={() => removeZone(index)} />
              )}
            </div>
          ))}
        </div>
      )}
      {removed && (
        <UndoNotice
          onUndo={() => {
            apply((list) => insertAt(list, removed.index, removed.zone))
            setRemoved(null)
          }}
        />
      )}
      {zones.length > 0 ? (
        <AddButton label={t("dropPin.addZone")} onClick={() => apply(zonesAfterAdd)} data-testid="droppin-add-zone" data-issue-path="hotspots" />
      ) : (
        <Button variant="secondary" size="sm" className="self-start" onClick={addByNumbers} data-testid="droppin-add-zone" data-issue-path="hotspots">
          {t("dropPin.byNumbers")}
        </Button>
      )}
      </>)}
    </EditorCard>
  )
}

export default QuestionEditorDropPin
