export type SimpleFormula =
  | { kind: "fraction"; a: string; b: string }
  | { kind: "root"; a: string }
  | { kind: "power"; a: string; b: string }

// Inside a formula, TeX has no plain backslash or tilde. These two look the
// same, KaTeX sets them, and the text field shows them instead of a command name.
const LOOKALIKES: Record<string, string> = { "\\": "∖", "~": "∼" }

/** What was typed, as TeX. Words stand upright and keep the spaces between them. */
const toTex = (text: string) =>
  text.trim().replace(
    /([\p{L}\p{M}]{2,}(?: +[\p{L}\p{M}]+)*)|( *\* *)|([{}%&#_])|[\\~]/gu,
    (char, words?: string, times?: string, special?: string) =>
      words ? `\\text{${words}}` : times ? " \\cdot " : special ? `\\${special}` : LOOKALIKES[char]!,
  )

const fromTex = (tex: string) =>
  tex
    .replace(/\\text\{([^{}]*)\}/gu, "$1")
    .replaceAll(" \\cdot ", "*")
    .replace(/\\([{}%&#_])/gu, "$1")
    .replaceAll("∖", "\\")
    .replaceAll("∼", "~")

export function formulaTex(formula: SimpleFormula): string {
  const a = toTex(formula.a)
  if (formula.kind === "root") return `\\sqrt{${a}}`
  const b = toTex(formula.b)
  return formula.kind === "fraction" ? `\\frac{${a}}{${b}}` : `{${a}}^{${b}}`
}

/** The parts of a formula written by formulaTex. Any other formula is null. */
export function readFormula(tex: string): SimpleFormula | null {
  const [, fraction, b, root, base, exponent] =
    /^(?:\\frac\{(.*)\}\{(.*)\}|\\sqrt\{(.*)\}|\{(.*)\}\^\{(.*)\})$/su.exec(tex) ?? []
  const formula: SimpleFormula | null =
    fraction !== undefined ? { kind: "fraction", a: fromTex(fraction), b: fromTex(b!) }
    : root !== undefined ? { kind: "root", a: fromTex(root) }
    : base !== undefined ? { kind: "power", a: fromTex(base), b: fromTex(exponent!) }
    : null
  // Changing it must not lose anything, so it has to come out the same again.
  return formula && formulaTex(formula) === tex ? formula : null
}
