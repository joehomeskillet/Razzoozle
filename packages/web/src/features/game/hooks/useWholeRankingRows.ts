import { useLayoutEffect, useRef, useState } from "react"

export function useWholeRankingRows(rows: readonly unknown[]) {
  const viewport = useRef<HTMLDivElement>(null)
  const [visibleRows, setVisibleRows] = useState(rows.length)

  useLayoutEffect(() => {
    const frame = viewport.current
    const content = frame?.firstElementChild
    if (!frame || !content || typeof ResizeObserver === "undefined") return

    const measure = () => {
      const available = frame.clientHeight
      // Layout offsets ignore the leaderboard's temporary animation transforms.
      // Leave one pixel for rounding in these integer DOM measurements.
      let count = 0
      for (const child of content.children) {
        if (!(child instanceof HTMLElement) || !child.hasAttribute("data-ranking-row")) continue
        if (child.offsetTop + child.offsetHeight > available - 1) break
        count += 1
      }
      setVisibleRows(count)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(content)
    return () => observer.disconnect()
  }, [rows])

  return { viewport, visibleRows, remaining: Math.max(0, rows.length - visibleRows) }
}
