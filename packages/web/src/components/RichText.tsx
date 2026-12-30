import { mathToPlain, splitMath } from "@razzoozle/common/utils/mathText"
import type { JSX } from "react"

function typeset(target: HTMLSpanElement | null, raw?: string, largeFractions?: boolean) {
  if (!target) return
  const literal = target.textContent
  let current = true
  void import("./rich-text-katex")
    .then(({ renderFormula }) => {
      if (current) renderFormula(raw ?? literal, target, largeFractions)
    })
    .catch(() => {
      // KaTeX clears its target before parsing, even when parsing fails.
      if (current) target.textContent = literal
    })
  return () => {
    current = false
  }
}

interface Props {
  text: string
  plainFallback?: boolean
  largeFractions?: boolean
}

export function RichText({ text, plainFallback, largeFractions }: Props): JSX.Element {
  return (
    <>
      {splitMath(text).map((part, index) => {
        if (part.kind === "text") return part.text
        // A changed formula needs a fresh node since KaTeX owns its children.
        if (plainFallback) {
          return <span key={index + part.raw} ref={node => typeset(node, part.raw, largeFractions)}>{mathToPlain(part.raw)}</span>
        }
        return <span key={index + part.raw} ref={typeset}>{part.raw}</span>
      })}
    </>
  )
}
