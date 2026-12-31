import { useLayoutEffect, useRef, useState } from "react"

/**
 * How many rows the projector shows whole: nobody scrolls it. The hint lies over the
 * end of the list and takes its room as padding, only when names are missing. The box
 * of the list stays the same, so the count cannot change the space it comes from.
 */
export const useRowsThatFit = (enabled: boolean, total: number, firstRow?: string) => {
  const list = useRef<HTMLOListElement>(null)
  const hint = useRef<HTMLParagraphElement>(null)
  const [{ fit, hintHeight }, setLayout] = useState({ fit: total, hintHeight: 0 })

  useLayoutEffect(() => {
    const el = list.current
    const row = el?.firstElementChild as HTMLElement | null | undefined
    if (!enabled || !el || !row || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const { rowGap, gridTemplateColumns } = getComputedStyle(el)
      const gap = parseFloat(rowGap) || 0
      // The tallest line of text and the border. The row itself may be stretched.
      const line = Math.max(...Array.from(row.children, (part) => part.getBoundingClientRect().height))
      const height = line + row.offsetHeight - row.clientHeight
      const fitInto = (available: number) =>
        Math.max(1, Math.floor((available + gap) / (height + gap))) * gridTemplateColumns.split(" ").length
      // Rounded up: a hint in the middle would touch the last row of the middle column.
      const hintHeight = Math.ceil(hint.current?.getBoundingClientRect().height ?? 0)
      const whole = fitInto(el.clientHeight)
      const fit = whole < total ? fitInto(el.clientHeight - hintHeight) : whole
      setLayout(previous => previous.fit === fit && previous.hintHeight === hintHeight ? previous : { fit, hintHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    observer.observe(row)
    return () => observer.disconnect()
    // A new leader brings a new first row. The old one is gone and measures nothing.
  }, [enabled, total, firstRow])

  return { list, hint, hintHeight, count: enabled ? Math.min(fit, total) : total }
}
