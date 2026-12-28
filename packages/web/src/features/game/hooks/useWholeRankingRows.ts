import { useLayoutEffect, useRef, useState, type UIEvent } from "react"

/** A host can scroll the list. The first scroll shows the rows that did not fit. */
export function useWholeRankingRows(rows: readonly unknown[], enabled: boolean, teamCount = 0) {
  const viewport = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // A display lays its hint over the end of the frame. The host's floats and takes no room.
  const hint = useRef<HTMLParagraphElement>(null)
  const [{ visibleRows, teamsBesideRows }, setLayout] = useState({
    visibleRows: rows.length,
    teamsBesideRows: false,
  })

  const [scrolled, setScrolled] = useState(false)
  const onScroll = (event: UIEvent<HTMLElement>) => setScrolled(event.currentTarget.scrollTop > 0)

  useLayoutEffect(() => {
    const frame = viewport.current
    const content = list.current
    const layout = content?.parentElement
    if (!enabled || !frame || !content || !layout || typeof ResizeObserver === "undefined") return
    const teams = content.previousElementSibling

    // The hint never resizes this frame, with or without a text. Otherwise the row
    // count and the text would keep changing each other.
    const measure = () => {
      // Measure the stacked layout even when the teams are beside the rows.
      const stackedTop = teams instanceof HTMLElement
        ? teams.offsetHeight + (parseFloat(getComputedStyle(layout).rowGap) || 0)
        : 0
      const fit = (available: number): [visible: number, beside: boolean] => {
        // Layout offsets ignore the leaderboard's temporary animation transforms.
        // Leave one pixel for rounding in these integer DOM measurements.
        let count = 0
        let stackedCount = 0
        for (const child of content.children) {
          if (!(child instanceof HTMLElement) || !child.hasAttribute("data-ranking-row")) continue
          // AnimatePresence keeps departing rows in the DOM, outside the flow.
          if (getComputedStyle(child).position === "absolute") continue
          const bottom = child.offsetTop + child.offsetHeight
          if (bottom > available - 1) break
          count += 1
          if (bottom + stackedTop <= available - 1) stackedCount += 1
        }
        // A display held upright has no width for two columns.
        const beside = teamCount > 0 && frame.clientWidth >= 600 && stackedCount < Math.min(5, rows.length)
        return [beside ? count : stackedCount, beside]
      }
      let [visible, beside] = fit(frame.clientHeight)
      // Only missing names need the hint, and only the hint costs a name its place.
      if (visible < rows.length && hint.current) {
        [visible, beside] = fit(frame.clientHeight - hint.current.offsetHeight)
      }
      setLayout(previous => previous.visibleRows === visible && previous.teamsBesideRows === beside
        ? previous
        : { visibleRows: visible, teamsBesideRows: beside })
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(content)
    if (teams) observer.observe(teams)
    return () => observer.disconnect()
  }, [rows, enabled, teamCount])

  return {
    viewport,
    list,
    hint,
    onScroll,
    visibleRows: scrolled ? rows.length : visibleRows,
    teamsBesideRows,
    remaining: scrolled ? 0 : Math.max(0, rows.length - visibleRows),
  }
}
