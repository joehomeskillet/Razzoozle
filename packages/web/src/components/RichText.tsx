import type { JSX } from "react"

function typeset(target: HTMLSpanElement | null) {
  if (!target) return
  const literal = target.textContent
  let current = true
  void import("./rich-text-katex")
    .then(({ renderFormula }) => {
      if (current) renderFormula(literal.slice(2, -2), target)
    })
    .catch(() => {
      // KaTeX clears its target before parsing, even when parsing fails.
      if (current) target.textContent = literal
    })
  return () => {
    current = false
  }
}

export function RichText({ text }: { text: string }): JSX.Element {
  // Count UTF-16 units (no Unicode flag) and bound the search after an unmatched opener.
  const parts = text.split(/\\\((.{0,512}?)\\\)/s)
  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 0) return part
        const literal = "\\(" + part + "\\)"
        if (!part.trim()) return literal
        // A changed formula needs a fresh node since KaTeX owns its children.
        return <span key={index + literal} ref={typeset}>{literal}</span>
      })}
    </>
  )
}
