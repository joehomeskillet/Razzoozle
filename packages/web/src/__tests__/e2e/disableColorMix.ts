import type { Page } from "@playwright/test"

/** Exercise the shipped @supports fallbacks in Chromium. */
export const disableColorMix = (page: Page) =>
  page.evaluate(() => {
    function changeSupport(rules: CSSStyleSheet | CSSGroupingRule) {
      for (const [index, rule] of Array.from(rules.cssRules).entries()) {
        if (rule instanceof CSSSupportsRule && rule.conditionText.includes("color-mix(")) {
          const condition = rule.conditionText.startsWith("not ") ? "(color: black)" : "(color: invalid)"
          const body = Array.from(rule.cssRules, (child) => child.cssText).join("\n")
          rules.deleteRule(index)
          rules.insertRule(`@supports ${condition} { ${body} }`, index)
        } else if (rule instanceof CSSGroupingRule) {
          changeSupport(rule)
        }
      }
    }
    for (const sheet of document.styleSheets) changeSupport(sheet)
  })
