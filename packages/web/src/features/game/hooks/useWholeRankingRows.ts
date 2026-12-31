import { useLayoutEffect, useRef, useState, type UIEvent } from "react"

/** A host can scroll the list. The first scroll shows the rows that did not fit. */
export function useWholeRankingRows(rows: readonly unknown[], enabled: boolean, teamCount = 0, fitText = false) {
  const viewport = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // The hint below the frame: over its end by a negative margin, or in a row that costs
  // the frame its height. One that keeps its row in any case takes no ref.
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

    const measure = () => {
      // As high as without the row of the hint. Otherwise the row count and the hint
      // would keep changing each other.
      const row = hint.current
      const height = frame.clientHeight +
        (row ? Math.max(0, row.offsetHeight + parseFloat(getComputedStyle(row).marginTop)) : 0)
      // Measure the stacked layout even when the teams are beside the rows.
      const stackedTop = teams instanceof HTMLElement
        ? teams.offsetHeight + (parseFloat(getComputedStyle(layout).rowGap) || 0)
        : 0
      // A grid stretches its rows into free room and may fill its columns top down.
      // What counts is the height they need, in the order of the places.
      const styles = content.getAttribute("style")
      content.style.gridAutoFlow = "row"
      content.style.gridTemplateRows = "none"
      content.style.gridAutoRows = "min-content"
      content.style.alignContent = "start"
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
        const beside = teamCount > 0 && frame.clientWidth >= 600 && stackedCount < rows.length
        return [beside ? count : stackedCount, beside]
      }
      // Measure the entire bank without the hint before giving up any words.
      if (fitText) {
        for (const size of ["hero", "question", "row", "value"]) {
          frame.style.fontSize = `var(--text-stage-${size})`
          if (fit(height)[0] === rows.length) break
        }
      }
      let [visible, beside] = fit(height)
      // Only missing names need the hint, and only the hint costs a name its place.
      if (visible < rows.length && row) [visible, beside] = fit(height - row.offsetHeight)
      if (styles === null) content.removeAttribute("style")
      else content.setAttribute("style", styles)
      setLayout(previous => previous.visibleRows === visible && previous.teamsBesideRows === beside
        ? previous
        : { visibleRows: visible, teamsBesideRows: beside })
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(content)
    if (teams) observer.observe(teams)
    if (fitText) document.fonts.addEventListener("loadingdone", measure)
    return () => {
      observer.disconnect()
      if (fitText) document.fonts.removeEventListener("loadingdone", measure)
    }
  }, [rows, enabled, teamCount, fitText])

  return {
    viewport,
    list,
    hint,
    onScroll,
    visibleRows: scrolled ? rows.length : visibleRows,
    teamsBesideRows,
    /** Not every row fits, scrolled or not. */
    overflows: visibleRows < rows.length,
    remaining: scrolled ? 0 : Math.max(0, rows.length - visibleRows),
  }
}
