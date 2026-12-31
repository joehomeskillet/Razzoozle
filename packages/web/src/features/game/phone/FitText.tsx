import Markdown from "@razzoozle/web/components/Markdown"
import clsx from "clsx"
import { useLayoutEffect, useRef, useState, type JSX } from "react"

const REFERENCE_SIZE = 100
const ROOT_SIZE = 16
const BREAK_SIZE = 17

type FitInput = {
  oneLine: number
  longestWord: number
  available: number
  max: number
  min: number
}

type Fit = { size: number; wrap: boolean; breakWord: boolean }

export function fitSize({ oneLine, longestWord, available, max, min }: FitInput): Fit {
  const minimum = Math.min(min, max)
  if (available <= 0) return { size: minimum, wrap: true, breakWord: false }

  const lineSize = Math.min(max, Math.floor(available * REFERENCE_SIZE / oneLine))
  if (lineSize >= minimum) return { size: lineSize, wrap: false, breakWord: false }

  const wordSize = Math.min(minimum, Math.floor(available * REFERENCE_SIZE / longestWord))
  const breakSize = Math.min(minimum, BREAK_SIZE)
  return { size: Math.max(wordSize, breakSize), wrap: true, breakWord: wordSize < breakSize }
}

type FitTextProps = {
  text: string
  max: number
  min?: number
  as?: "h1" | "p" | "span"
  className?: string
  /** Keep the authored formatting and the inherited size of an answer where it fits. */
  markdown?: boolean
}

// Like the lobby names, keep at least three letters at each end. Never edit a link or formula.
function hyphenate(text: string) {
  if (/[\\`[\]<>/&@]|www\./iu.test(text)) return text
  return text.replace(/[\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}]{6,}/gu, word =>
    Array.from(word, (letter, i) => i > 2 && i < word.length - 2 ? `\u00ad${letter}` : letter).join(""))
}

export function FitText({ text, max, min = 40, as: Tag = "span", className, markdown }: FitTextProps): JSX.Element {
  const element = useRef<HTMLElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const words = useRef<HTMLSpanElement>(null)
  const [fit, setFit] = useState<Fit>({ size: Math.min(max, min), wrap: true, breakWord: !markdown })

  useLayoutEffect(() => {
    const box = element.current
    const lineProbe = line.current
    const wordProbe = words.current
    if (!box || !wordProbe) return

    let active = true
    const measure = () => {
      if (!active) return
      const clientWidth = box.clientWidth
      // Keep the last fit while a picker covers the question and removes it from layout.
      if (clientWidth === 0) return
      const css = getComputedStyle(box)
      const width = clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize)
      // Measure the rendered answer without counting markup or duplicating links and formulas.
      if (markdown) {
        wordProbe.className = "block w-min whitespace-normal wrap-normal hyphens-none"
        wordProbe.style.fontSize = `${REFERENCE_SIZE}px`
      }
      const longestWord = parseFloat(getComputedStyle(wordProbe).width)
      if (markdown) {
        wordProbe.className = ""
        wordProbe.style.fontSize = ""
      }
      // The probes stay at 100 CSS px. Limits and fitted sizes scale with rem.
      const next = fitSize({
        oneLine: lineProbe ? parseFloat(getComputedStyle(lineProbe).width) : Infinity,
        longestWord,
        available: width * ROOT_SIZE / root,
        max,
        min,
      })
      setFit(previous => previous.size === next.size && previous.wrap === next.wrap &&
        previous.breakWord === next.breakWord ? previous : next)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    if (lineProbe) observer.observe(lineProbe)
    observer.observe(wordProbe)
    void document.fonts.ready.then(measure)

    return () => {
      active = false
      observer.disconnect()
    }
  }, [text, max, min, Tag, markdown])

  const size = `${fit.size / ROOT_SIZE}rem`
  return (
    <Tag
      ref={node => { element.current = node }}
      className={clsx("relative block w-full min-w-0", className)}
      style={{
        fontSize: markdown ? `min(1em, ${size})` : size,
        whiteSpace: fit.wrap ? "normal" : "nowrap",
        overflowWrap: fit.breakWord ? "anywhere" : "normal",
      }}
    >
      {markdown ? (
        <span ref={words}><Markdown>{fit.breakWord ? hyphenate(text) : text}</Markdown></span>
      ) : <>
        {text}
        <span aria-hidden="true" className="pointer-events-none invisible absolute inset-0 overflow-hidden">
          <span ref={line} className="block w-max whitespace-nowrap" style={{ fontSize: REFERENCE_SIZE }}>{text}</span>
          <span ref={words} className="block w-max whitespace-pre" style={{ fontSize: REFERENCE_SIZE }}>
            {text.split(/[ \t\n\r\f]+/).join("\n")}
          </span>
        </span>
      </>}
    </Tag>
  )
}
