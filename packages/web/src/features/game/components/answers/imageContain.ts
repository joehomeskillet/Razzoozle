import { useCallback, useEffect, useState, type RefObject } from "react"

export type ContentRect = { x: number; y: number; width: number; height: number }

export type FrameRect = {
  left: number
  top: number
  width: number
  height: number
}

const PIN_MARKER_ROTATION = {
  none: 0,
  top: 180,
  left: 90,
  right: -90,
  "top-left": 135,
  "top-right": -135,
  "bottom-left": 45,
  "bottom-right": -45,
} as const
const PIN_TOP_CLEARANCE = 34
const PIN_SIDE_CLEARANCE = 14

export function pinMarkerOrientation(pin: Pick<FrameRect, "left" | "top">, bounds: ContentRect) {
  let edge: keyof typeof PIN_MARKER_ROTATION = "none"
  if (bounds.width > 0 && bounds.height > 0) {
    const nearTop = pin.top - bounds.y < PIN_TOP_CLEARANCE
    const nearBottom = !nearTop && bounds.y + bounds.height - pin.top < PIN_SIDE_CLEARANCE
    const nearLeft = pin.left - bounds.x < PIN_SIDE_CLEARANCE
    const nearRight = !nearLeft && bounds.x + bounds.width - pin.left < PIN_SIDE_CLEARANCE

    if (nearLeft) edge = nearTop ? "top-left" : nearBottom ? "bottom-left" : "left"
    else if (nearRight) edge = nearTop ? "top-right" : nearBottom ? "bottom-right" : "right"
    else if (nearTop) edge = "top"
  }
  return { edge, rotation: PIN_MARKER_ROTATION[edge] }
}

/**
 * Rectangle of an image drawn with object-contain inside a frame, in frame pixels.
 * A portrait in a wide frame leaves empty bars on the left and right.
 */
export function objectContainRect(
  frameW: number,
  frameH: number,
  imageW: number,
  imageH: number,
): ContentRect {
  if (!(frameW > 0 && frameH > 0 && imageW > 0 && imageH > 0)) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  const scale = Math.min(frameW / imageW, frameH / imageH)
  const width = imageW * scale
  const height = imageH * scale
  return {
    x: (frameW - width) / 2,
    y: (frameH - height) / 2,
    width,
    height,
  }
}

/**
 * Map a pointer position to normalized image coordinates (0–1).
 * Returns null in the letterbox and before the image size is known.
 */
export function frameClientToImageNorm(
  clientX: number,
  clientY: number,
  frame: FrameRect,
  imageW: number,
  imageH: number,
): { x: number; y: number } | null {
  const content = objectContainRect(frame.width, frame.height, imageW, imageH)
  if (content.width <= 0 || content.height <= 0) return null
  const x = clientX - frame.left - content.x
  const y = clientY - frame.top - content.y
  if (x < 0 || y < 0 || x > content.width || y > content.height) return null
  return { x: x / content.width, y: y / content.height }
}

export type PinSpace = "image" | "frame"

/** Pointer position in frame space. Letterbox clicks count; they are outside the picture. */
export function frameClientToFrameNorm(
  clientX: number,
  clientY: number,
  frame: FrameRect,
): { x: number; y: number } | null {
  if (!(frame.width > 0 && frame.height > 0)) return null
  const x = (clientX - frame.left) / frame.width
  const y = (clientY - frame.top) / frame.height
  if (x < 0 || y < 0 || x > 1 || y > 1) return null
  return { x, y }
}

/**
 * Pointer position in the coordinate space the question was saved with.
 * "image" ignores the letterbox. "frame" is the legacy 16:9 box.
 */
export function pinPointFromClient(
  space: PinSpace,
  clientX: number,
  clientY: number,
  frame: FrameRect,
  imageW: number,
  imageH: number,
): { x: number; y: number } | null {
  if (space === "frame") return frameClientToFrameNorm(clientX, clientY, frame)
  return frameClientToImageNorm(clientX, clientY, frame, imageW, imageH)
}

/** Draw a saved zone in the same space it was authored. */
export function pinBoxToFrame(
  space: PinSpace,
  content: ContentRect,
  frame: { width: number; height: number },
  box: { x: number; y: number; w?: number; h?: number },
): { left: number; top: number; width: number; height: number } {
  if (space === "frame") {
    return {
      left: box.x * frame.width,
      top: box.y * frame.height,
      width: (box.w ?? 0) * frame.width,
      height: (box.h ?? 0) * frame.height,
    }
  }
  return imageNormBoxToFrame(content, box)
}

/**
 * Map a zone stored in frame space onto the picture.
 * A zone that only covers the letterbox does not become an image zone.
 */
export function frameZoneToImage(
  zone: { x: number; y: number; w: number; h: number },
  content: ContentRect,
  frame: { width: number; height: number },
): { x: number; y: number; w: number; h: number } | null {
  if (!(content.width > 0 && content.height > 0 && frame.width > 0 && frame.height > 0)) {
    return null
  }
  const left = (zone.x * frame.width - content.x) / content.width
  const top = (zone.y * frame.height - content.y) / content.height
  const right = ((zone.x + zone.w) * frame.width - content.x) / content.width
  const bottom = ((zone.y + zone.h) * frame.height - content.y) / content.height
  if (right <= 0 || bottom <= 0 || left >= 1 || top >= 1) return null
  const x = Math.min(1, Math.max(0, left))
  const y = Math.min(1, Math.max(0, top))
  const w = Math.min(1, right) - x
  const h = Math.min(1, bottom) - y
  if (w < 0.01 || h < 0.01) return null
  const round = (value: number) => Math.round(value * 10000) / 10000
  return { x: round(x), y: round(y), w: round(w), h: round(h) }
}

/** Place a normalized image rectangle back into frame pixels. */
export function imageNormBoxToFrame(
  content: ContentRect,
  box: { x: number; y: number; w?: number; h?: number },
): { left: number; top: number; width: number; height: number } {
  return {
    left: content.x + box.x * content.width,
    top: content.y + box.y * content.height,
    width: (box.w ?? 0) * content.width,
    height: (box.h ?? 0) * content.height,
  }
}

export function usePinImageFailure(imageUrl: string | undefined) {
  const [failedUrl, setFailedUrl] = useState<string>()
  if (failedUrl !== undefined && failedUrl !== imageUrl) setFailedUrl(undefined)

  return {
    imageFailed: imageUrl !== undefined && (imageUrl === "" || failedUrl === imageUrl),
    onImageError: () => setFailedUrl(imageUrl),
  }
}

export function useObjectContainBox(
  frameRef: RefObject<HTMLElement | null>,
  imageUrl: string,
) {
  const [box, setBox] = useState({ fw: 0, fh: 0, iw: 0, ih: 0 })

  const measure = useCallback(() => {
    const el = frameRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const img = el.querySelector("img")
    setBox({
      fw: rect.width,
      fh: rect.height,
      iw: img?.naturalWidth || 0,
      ih: img?.naturalHeight || 0,
    })
  }, [frameRef])

  useEffect(() => {
    measure()
    const el = frameRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => measure())
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure, imageUrl])

  const content = objectContainRect(box.fw, box.fh, box.iw, box.ih)

  return {
    content,
    frame: { width: box.fw, height: box.fh },
    ready: content.width > 0 && content.height > 0,
    measure,
  }
}
