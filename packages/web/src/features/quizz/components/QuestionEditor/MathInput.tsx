import Markdown, { splitMarkdownMath } from "@razzoozle/web/components/Markdown"
import { useLayoutEffect, useMemo, useRef } from "react"
import { fromField, toField, type FieldState } from "../../markedField"
import { MarkedInput, type FieldAttributes } from "./MarkedInput"

interface Props extends FieldAttributes {
  text: string
  onText: (text: string) => void
}

export function MathInput({ text, onText, ...props }: Props) {
  // An unfinished opener in the current edit must not consume a later formula.
  const published = useRef<{ text: string; state: FieldState }>(null)
  const state = useMemo(() => published.current?.text === text ? published.current.state : toField(text), [text])
  useLayoutEffect(() => {
    if (published.current?.text !== text) published.current = null
  }, [text])
  const preview = state.value.includes("\\(")
    ? fromField(state, part => splitMarkdownMath(part).map(piece =>
      piece.kind === "literalMath" ? piece.raw : (piece.kind === "math" ? piece.raw : piece.text).replaceAll("\\(", "&#92;("),
    ).join(""))
    : text
  return (
    <MarkedInput
      {...props}
      state={state}
      onState={state => {
        const text = fromField(state)
        published.current = { text, state }
        onText(text)
      }}
      preview={<Markdown editor largeFractions={!props.multiline}>{preview}</Markdown>}
    />
  )
}
