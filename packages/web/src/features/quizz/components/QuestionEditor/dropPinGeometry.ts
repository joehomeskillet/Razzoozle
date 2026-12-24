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
  if (handle.includes("e")) w = Math.max(MIN_ZONE, w + dx)
  if (handle.includes("s")) h = Math.max(MIN_ZONE, h + dy)
  if (handle.includes("w")) {
    w = Math.max(MIN_ZONE, zone.w - dx)
    x = east - w
  }
  if (handle.includes("n")) {
    h = Math.max(MIN_ZONE, zone.h - dy)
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

export function isDefaultZone(zone: Hotspot): boolean {
  return (
    zone.x === DISPLAY_ZONE.x &&
    zone.y === DISPLAY_ZONE.y &&
    zone.w === DISPLAY_ZONE.w &&
    zone.h === DISPLAY_ZONE.h
  )
}

/** Visible resize grip. Never larger than a third of the zone, so the centre stays a move target. */
export function resizeHandlePx(zoneWidthPx: number, zoneHeightPx: number): number {
  if (!(zoneWidthPx > 0 && zoneHeightPx > 0)) return 0
  return Math.min(24, zoneWidthPx / 3, zoneHeightPx / 3)
}

const HANDLE_CENTER: Record<
  ResizeHandle,
  (width: number, height: number) => { x: number; y: number }
> = {
  nw: () => ({ x: 0, y: 0 }),
  ne: (width) => ({ x: width, y: 0 }),
  sw: (_width, height) => ({ x: 0, y: height }),
  se: (width, height) => ({ x: width, y: height }),
  n: (width) => ({ x: width / 2, y: 0 }),
  s: (width, height) => ({ x: width / 2, y: height }),
  e: (width, height) => ({ x: width, y: height / 2 }),
  w: (_width, height) => ({ x: 0, y: height / 2 }),
}

/**
 * Which visible grip contains a point in zone pixels.
 * Handles are centred on the corners and edges and use resizeHandlePx.
 */
export function handleAtPoint(
  zoneWidthPx: number,
  zoneHeightPx: number,
  x: number,
  y: number,
): ResizeHandle | "move" | null {
  if (!(zoneWidthPx > 0 && zoneHeightPx > 0)) return null
  const half = resizeHandlePx(zoneWidthPx, zoneHeightPx) / 2
  const handles: ResizeHandle[] = ["nw", "ne", "sw", "se", "n", "s", "e", "w"]
  for (const handle of handles) {
    const center = HANDLE_CENTER[handle](zoneWidthPx, zoneHeightPx)
    if (Math.abs(x - center.x) <= half && Math.abs(y - center.y) <= half) {
      return handle
    }
  }
  if (x >= 0 && y >= 0 && x <= zoneWidthPx && y <= zoneHeightPx) return "move"
  return null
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

/** Empty stays empty. A finite number can be stored; anything else stays uncommitted. */
export function nextCoordinateText(raw: string): { text: string; value: number | null } {
  if (raw.trim() === "") return { text: "", value: null }
  const value = Number(raw)
  if (!Number.isFinite(value)) return { text: raw, value: null }
  return { text: raw, value }
}

export function hitTestZone(
  zones: Hotspot[],
  point: { x: number; y: number },
  imageWidthPx: number,
  imageHeightPx: number,
  coarse: boolean,
): { index: number; handle: ResizeHandle | "move" } | null {
  if (imageWidthPx <= 0 || imageHeightPx <= 0) return null

  for (let index = zones.length - 1; index >= 0; index -= 1) {
    const zone = zones[index]
    if (!zone) continue
    const { x, y, w, h } = zone
    // Cap the touch slop so a zone narrower than the handle still has a centre to drag.
    const edgeX = Math.min((coarse ? 24 : 8) / imageWidthPx, w / 3)
    const edgeY = Math.min((coarse ? 24 : 8) / imageHeightPx, h / 3)
    const cornerX = Math.min((coarse ? 24 : 12) / imageWidthPx, w / 3)
    const cornerY = Math.min((coarse ? 24 : 12) / imageHeightPx, h / 3)
    if (
      point.x < x - cornerX ||
      point.y < y - cornerY ||
      point.x > x + w + cornerX ||
      point.y > y + h + cornerY
    ) {
      continue
    }

    const nearL = Math.abs(point.x - x) <= cornerX
    const nearR = Math.abs(point.x - (x + w)) <= cornerX
    const nearT = Math.abs(point.y - y) <= cornerY
    const nearB = Math.abs(point.y - (y + h)) <= cornerY
    if (nearT && nearL) return { index, handle: "nw" }
    if (nearT && nearR) return { index, handle: "ne" }
    if (nearB && nearL) return { index, handle: "sw" }
    if (nearB && nearR) return { index, handle: "se" }
    if (Math.abs(point.y - y) <= edgeY && point.x >= x && point.x <= x + w) {
      return { index, handle: "n" }
    }
    if (
      Math.abs(point.y - (y + h)) <= edgeY &&
      point.x >= x &&
      point.x <= x + w
    ) {
      return { index, handle: "s" }
    }
    if (Math.abs(point.x - x) <= edgeX && point.y >= y && point.y <= y + h) {
      return { index, handle: "w" }
    }
    if (
      Math.abs(point.x - (x + w)) <= edgeX &&
      point.y >= y &&
      point.y <= y + h
    ) {
      return { index, handle: "e" }
    }
    if (point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + h) {
      return { index, handle: "move" }
    }
  }

  return null
}
