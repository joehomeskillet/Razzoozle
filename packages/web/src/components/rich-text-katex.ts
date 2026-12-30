import { mathToPlain } from "@razzoozle/common/utils/mathText"
import katex from "katex"
import "katex/dist/katex.css"

/** `largeFractions` sets numerator and denominator in the size of the formula, not smaller. */
export function renderFormula(raw: string, target: HTMLElement, largeFractions = false): void {
  katex.render((largeFractions ? "\\displaystyle " : "") + raw.slice(2, -2), target, {
    output: "html",
    trust: false,
    throwOnError: true,
    maxExpand: 100,
    maxSize: 20,
    macros: {},
  })
  // Fractions and powers are set at 0.7 em, inside one another at 0.5 em (index.css).
  const smallest = target.querySelector(".katex-sizing.size1") ? 0.5 : target.querySelector(".katex-sizing.size3") ? 0.7 : 1
  target.style.setProperty("--formula-smallest", String(smallest))
  target.setAttribute("role", "math")
  target.setAttribute("aria-label", mathToPlain(raw))
}
