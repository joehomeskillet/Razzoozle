export type Hotspot = { x: number; y: number; w: number; h: number }

export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"

export const MIN_ZONE = 0.01

const DEFAULT_ZONE: Hotspot = { x: 0.25, y: 0.25, w: 0.25, h: 0.25 }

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

/** Replace the unsaved placeholder only. A stored zone, even at 0.25, stays. */
export function zonesAfterDraw(persisted: Hotspot[], drawn: Hotspot): Hotspot[] {
  if (persisted.length === 0) return [drawn]
  return [...persisted, drawn]
}

export function isDefaultZone(zone: Hotspot): boolean {
  return (
    zone.x === DEFAULT_ZONE.x &&
    zone.y === DEFAULT_ZONE.y &&
    zone.w === DEFAULT_ZONE.w &&
    zone.h === DEFAULT_ZONE.h
  )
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
