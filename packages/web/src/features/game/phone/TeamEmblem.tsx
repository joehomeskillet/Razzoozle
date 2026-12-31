import clsx from "clsx"
import { useLayoutEffect, useRef, type ReactNode } from "react"

/** The texts of a board that are read, without the probes of FitText. */
function wordsOf(board: Element) {
  const words: Text[] = []
  const texts = document.createTreeWalker(board, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const text = texts.currentNode as Text
    if (!text.parentElement!.closest("[aria-hidden]")) words.push(text)
  }
  return words
}

/** Where one animal would lie on a word, all animals of the board go. */
function clear(board: Element) {
  const emblems = [...board.querySelectorAll<HTMLElement>("[data-emblem]")]
  for (const emblem of emblems) emblem.hidden = false
  const range = document.createRange()
  const lines = wordsOf(board).flatMap((text) => {
    range.selectNodeContents(text)
    return [...range.getClientRects()]
  })
  const covering = emblems.some((emblem) => {
    const { left, right, top, bottom } = emblem.getBoundingClientRect()
    // A line leaves a clear edge above its capitals and below its letters.
    return lines.some((line) => line.right > left && line.left < right
      && line.top + line.height * 0.18 < bottom && line.bottom - line.height * 0.1 > top)
  })
  for (const emblem of emblems) emblem.hidden = covering
}

/**
 * The animal of a team in the free room of a board. The board stays as it is without one:
 * the picture lies on top, takes no place and gives way to every word.
 */
export function TeamEmblem({ kind = "head", grows, className, children }: {
  kind?: "head" | "crest"
  /** Once, when it appears. */
  grows?: boolean
  className: string
  children: ReactNode
}) {
  const element = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const board = element.current?.closest("[data-phone-board]")
    if (board) clear(board)
  })
  useLayoutEffect(() => {
    const board = element.current?.closest("[data-phone-board]")
    if (!board) return
    let active = true
    const measure = () => { if (active) clear(board) }
    const observer = new ResizeObserver(measure)
    for (const text of wordsOf(board)) observer.observe(text.parentElement!)
    void document.fonts.ready.then(measure)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [])
  return (
    <span ref={element} aria-hidden="true" data-emblem={kind} className={clsx("absolute", className, grows && "phone-emblem")}>
      {children}
    </span>
  )
}
