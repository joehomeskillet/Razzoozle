export type Hotspot = { x: number; y: number; w: number; h: number }

export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"

export const MIN_ZONE = 0.01

/** Shown before the first explicit zone. Never written by a type change. */
export const DISPLAY_ZONE: Hotspot = { x: 0.25, y: 0.25, w: 0.25, h: 0.25 }

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

/** Keep the zone inside the image and at least MIN_ZONE on each side. */
export function clampZone(zone: Hotspot): Hotspot {
  const w = round4(Math.min(1, Math.max(MIN_ZONE, zone.w)))
  const h = round4(Math.min(1, Math.max(MIN_ZONE, zone.h)))
  const x = round4(Math.min(Math.max(0, zone.x), 1 - w))
  const y = round4(Math.min(Math.max(0, zone.y), 1 - h))
  return { x, y, w, h }
}

export function moveZone(zone: Hotspot, dx: number, dy: number): Hotspot {
  return clampZone({ ...zone, x: zone.x + dx, y: zone.y + dy })
}

export function resizeZone(
  zone: Hotspot,
  handle: ResizeHandle,
  dx: number,
  dy: number,
): Hotspot {
  const east = zone.x + zone.w
  const south = zone.y + zone.h
  let { x, y, w, h } = zone
  // Stop at the picture edge. Otherwise clampZone would push the opposite edge.
  if (handle.includes("e")) w = Math.max(MIN_ZONE, Math.min(1 - x, w + dx))
  if (handle.includes("s")) h = Math.max(MIN_ZONE, Math.min(1 - y, h + dy))
  if (handle.includes("w")) {
    w = Math.max(MIN_ZONE, Math.min(east, zone.w - dx))
    x = east - w
  }
  if (handle.includes("n")) {
    h = Math.max(MIN_ZONE, Math.min(south, zone.h - dy))
    y = south - h
  }
  return clampZone({ x, y, w, h })
}

function resizeFromCenter(zone: Hotspot, delta: number): Hotspot {
  return clampZone({
    x: zone.x - delta / 2,
    y: zone.y - delta / 2,
    w: zone.w + delta,
    h: zone.h + delta,
  })
}

/**
 * Arrow keys move the zone. Plus and minus resize it from the centre.
 * Arrow step: 0.01, Shift 0.001, Alt 0.05.
 * Resize step: 0.01, Shift 0.05, Alt 0.001.
 */
export function nudgeZone(
  zone: Hotspot,
  key: string,
  shift: boolean,
  alt: boolean,
): Hotspot | null {
  const moveStep = alt ? 0.05 : shift ? 0.001 : 0.01
  const resizeStep = shift ? 0.05 : alt ? 0.001 : 0.01
  if (key === "ArrowLeft") return moveZone(zone, -moveStep, 0)
  if (key === "ArrowRight") return moveZone(zone, moveStep, 0)
  if (key === "ArrowUp") return moveZone(zone, 0, -moveStep)
  if (key === "ArrowDown") return moveZone(zone, 0, moveStep)
  if (key === "+" || key === "=") return resizeFromCenter(zone, resizeStep)
  if (key === "-" || key === "_") return resizeFromCenter(zone, -resizeStep)
  return null
}

export function zoneFromPoints(
  anchor: { x: number; y: number },
  point: { x: number; y: number },
): Hotspot | null {
  const w = Math.abs(point.x - anchor.x)
  const h = Math.abs(point.y - anchor.y)
  if (w < MIN_ZONE || h < MIN_ZONE) return null
  return clampZone({
    x: Math.min(anchor.x, point.x),
    y: Math.min(anchor.y, point.y),
    w,
    h,
  })
}

/**
 * Append a drawn zone to the zones already saved.
 * An empty list means the square on screen is only a display placeholder.
 */
export function zonesAfterDraw(persisted: Hotspot[], drawn: Hotspot): Hotspot[] {
  if (persisted.length === 0) return [drawn]
  return [...persisted, drawn]
}

/** Add button writes one zone. An empty list is not the square shown on screen. */
export function zonesAfterAdd(persisted: Hotspot[]): Hotspot[] {
  const added: Hotspot = { ...DISPLAY_ZONE }
  if (persisted.length === 0) return [added]
  return [...persisted, added]
}

/** Change one zone. In an empty list, index 0 is the display placeholder. */
export function zonesAfterEdit(
  persisted: Hotspot[],
  index: number,
  edit: (zone: Hotspot) => Hotspot,
): Hotspot[] {
  const base = persisted.length > 0 ? persisted : [DISPLAY_ZONE]
  return base.map((zone, item) => (item === index ? edit(zone) : zone))
}

export function sameZone(a: Hotspot | undefined, b: Hotspot | undefined): boolean {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}

/** Smallest side of a touch target, see docs/design/drop-pin-direct-manipulation.md C1. */
export const TOUCH_TARGET = 24

type Box = { left: number; top: number; width: number; height: number }

/** Offsets of the near, middle and far targets along one side of the zone. */
function targetOffsets(size: number) {
  const half = TOUCH_TARGET / 2
  const middle = size / 2 - half
  // Centred on the edge, or further out where a small zone has no room for the
  // middle target.
  const inside = Math.min(middle, half)
  return { near: inside - TOUCH_TARGET, middle, far: size - inside }
}

/**
 * Touch targets of a zone in pixels, relative to its top left corner.
 * The eight grips never overlap each other or the centre of the move target.
 * They reach up to 1.5 targets beyond the zone, so the canvas must not clip them.
 */
export function zoneTargets(box: {
  width: number
  height: number
}): Record<ResizeHandle | "move", Box> {
  const x = targetOffsets(box.width)
  const y = targetOffsets(box.height)
  const grip = (left: number, top: number): Box => ({
    left,
    top,
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
  })
  return {
    move: {
      left: Math.min(0, x.middle),
      top: Math.min(0, y.middle),
      width: Math.max(TOUCH_TARGET, box.width),
      height: Math.max(TOUCH_TARGET, box.height),
    },
    nw: grip(x.near, y.near),
    n: grip(x.middle, y.near),
    ne: grip(x.far, y.near),
    e: grip(x.far, y.middle),
    se: grip(x.far, y.far),
    s: grip(x.middle, y.far),
    sw: grip(x.near, y.far),
    w: grip(x.near, y.middle),
  }
}

/** A pointer drag of a grip, or of the zone itself. */
export function dragZone(
  zone: Hotspot,
  handle: ResizeHandle | "move",
  dx: number,
  dy: number,
): Hotspot {
  return handle === "move" ? moveZone(zone, dx, dy) : resizeZone(zone, handle, dx, dy)
}

/**
 * Whether a drag may be stored at this point. Beside the picture it is dropped,
 * see docs/design/drop-pin-direct-manipulation.md A5. A grip can itself lie
 * beside the picture; on that side the picture counts one target further out.
 */
export function dragEndsInside(
  point: { x: number; y: number },
  start: { x: number; y: number },
  picture: Box,
): boolean {
  const within = (value: number, from: number, low: number, high: number) =>
    value >= (from < low ? from - TOUCH_TARGET : low) &&
    value <= (from > high ? from + TOUCH_TARGET : high)
  return (
    within(point.x, start.x, picture.left, picture.left + picture.width) &&
    within(point.y, start.y, picture.top, picture.top + picture.height)
  )
}

export type PinEdit = { saved: Hotspot[]; draft: Hotspot[] | null }

export function pinKeyAction(key: string): "nudge" | "commit" | "discard" | "ignore" {
  if (key === "Enter") return "commit"
  if (key === "Escape") return "discard"
  if (
    key === "ArrowLeft" ||
    key === "ArrowRight" ||
    key === "ArrowUp" ||
    key === "ArrowDown" ||
    key === "+" ||
    key === "=" ||
    key === "-" ||
    key === "_"
  ) {
    return "nudge"
  }
  return "ignore"
}

/** Arrow keys change a draft. Enter stores it. Escape drops it. Saved zones stay until Enter. */
export function reducePinKey(
  state: PinEdit,
  index: number,
  key: string,
  shift: boolean,
  alt: boolean,
): PinEdit {
  const action = pinKeyAction(key)
  if (action === "discard") return { saved: state.saved, draft: null }
  if (action === "commit") {
    if (!state.draft) return state
    return { saved: state.draft, draft: null }
  }
  if (action !== "nudge") return state
  const base = state.draft ?? (state.saved.length > 0 ? state.saved : [DISPLAY_ZONE])
  const zone = base[index]
  if (!zone) return state
  const next = nudgeZone(zone, key, shift, alt)
  if (!next) return state
  const copy = base.slice()
  copy[index] = next
  return { saved: state.saved, draft: copy }
}

/**
 * Text of a coordinate field and the value it stores. Empty or unfinished text
 * and values outside min and max store nothing; "rejected" marks the latter.
 */
export function nextCoordinateText(
  raw: string,
  min: number,
  max: number,
): { text: string; value: number | null; rejected: boolean } {
  const value = Number(raw)
  if (raw.trim() === "" || !Number.isFinite(value)) {
    return { text: raw.trim(), value: null, rejected: false }
  }
  if (value < min || value > max) return { text: raw, value: null, rejected: true }
  // Zones keep four decimals; show exactly what is stored.
  const stored = round4(value)
  return { text: stored === value ? raw : String(stored), value: stored, rejected: false }
}
