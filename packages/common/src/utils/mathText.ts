export type MathPart =
  | { kind: "text"; text: string }
  | { kind: "math"; tex: string; raw: string }

export function splitMath(text: string): MathPart[] {
  const parts: MathPart[] = []
  let offset = 0
  // No Unicode flag: the renderer's 512-unit limit counts UTF-16 code units.
  for (const match of text.matchAll(/\\\((.{0,512}?)\\\)/gs)) {
    const raw = match[0]
    const tex = match[1]!
    if (!tex.trim()) continue
    if (offset < match.index) parts.push({ kind: "text", text: text.slice(offset, match.index) })
    parts.push({ kind: "math", tex, raw })
    offset = match.index + raw.length
  }
  if (offset < text.length || parts.length === 0) {
    parts.push({ kind: "text", text: text.slice(offset) })
  }
  return parts
}

const symbols = new Map([
  ["cdot", "·"], ["times", "×"], ["div", "÷"], ["pm", "±"],
  ["le", "≤"], ["leq", "≤"], ["ge", "≥"], ["geq", "≥"],
  ["ne", "≠"], ["neq", "≠"], ["pi", "π"], ["text", ""],
])
const superscripts = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻"
const parenthesize = (text: string) => /^[\p{L}\p{N}.]+$/u.test(text) ? text : "(" + text + ")"

function texToPlain(tex: string): string {
  const tokens = tex.match(/\\(?:[a-zA-Z]+|.)|./gsu) ?? []
  let index = 0

  function readArgument(): string {
    while (index < tokens.length && /^\s$/u.test(tokens[index]!)) index++
    return index < tokens.length && tokens[index] !== "}" ? readAtom() : ""
  }

  function readAtom(): string {
    const token = tokens[index++]!
    if (token === "{") {
      let value = ""
      while (index < tokens.length && tokens[index] !== "}") value += readAtom()
      if (tokens[index] === "}") index++
      return value
    }
    if (token === "^") {
      const exponent = readArgument()
      return /^[+-]?\d+$/u.test(exponent)
        ? exponent.replace(/[0-9+-]/gu, char => superscripts["0123456789+-".indexOf(char)]!)
        : "^" + parenthesize(exponent)
    }
    if (!token.startsWith("\\")) return token

    const command = token.slice(1)
    if (command === "frac") {
      const numerator = readArgument()
      const denominator = readArgument()
      return parenthesize(numerator) + "/" + parenthesize(denominator)
    }
    if (command === "sqrt") return "√" + parenthesize(readArgument())
    return symbols.get(command) ?? command
  }

  let plain = ""
  while (index < tokens.length) plain += readAtom()
  return plain.trim() || tex.replaceAll("\\", "").trim() || "?"
}

export function mathToPlain(text: string): string {
  return splitMath(text).map(part => part.kind === "text" ? part.text : texToPlain(part.tex)).join("")
}
