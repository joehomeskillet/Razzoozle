import { useCallback, useEffect, useState, type RefObject } from "react"

export type ContentRect = { x: number; y: number; width: number; height: number }

export type FrameRect = {
  left: number
  top: number
  width: number
  height: number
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
    ready: content.width > 0 && content.height > 0,
    measure,
  }
}
