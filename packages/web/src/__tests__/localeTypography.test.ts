import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const root = fileURLToPath(new URL("../locales", import.meta.url))
const locales = ["de", "en", "es", "fr", "it", "zh"]
const nbsp = "\u00a0"

// These two values are editable source examples, so their punctuation is syntax.
const sourceExamples = new Set(["manager.json#skeleton.css.placeholder", "manager.json#skeleton.js.placeholder"])

// “Versuch's” is a German elision. The apostrophe rule applies to en, fr and it.
const germanElision = "game.json#flowerBattle.reveal.incorrect.subline"

function walk(value: unknown, path: string, visit: (path: string, text: string) => void): void {
  if (typeof value === "string") {
    visit(path, value)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${path}[${index}]`, visit))
    return
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      walk(child, path ? `${path}.${key}` : key, visit)
    }
  }
}

function typographyProblems(locale: string, id: string, value: string): string[] {
  if (sourceExamples.has(id)) return []

  // Ignore syntax, URLs, and the model ID example. Keep interpolations as
  // stand-ins for numbers so “{{value}} s” still exercises the unit rule.
  const text = value
    .replace(/\{\{[^{}]*\}\}/g, "0")
    .replace(/\$t\([^)]*\)|`[^`]*`|<\/?[A-Za-z][^>\n]*>|&(?:#\w+|[A-Za-z]+);/g, "x")
    .replace(/https?:\/\/[^\s)）"'«»“”]+|\bllama3\.2:3b\b|\b\d{1,2}:\d{2}\b/g, "x")
  const problems: string[] = []

  if (text.includes("\u202f")) problems.push("use U+00A0 instead of U+202F")
  if (/\.{3,}/.test(text)) problems.push("use … instead of three dots")

  const quoteText = locale === "de" && id === germanElision ? text.replace("Versuch's", "Versuchs") : text
  const quotePattern = locale === "en" || locale === "zh" ? /["'«»„‟‘]/ : /["'“”„‟‘]/
  if (quotePattern.test(quoteText)) problems.push("use the locale’s quotation marks and apostrophes")

  if (locale === "de") {
    if (/[ßẞ]/.test(text)) problems.push("use ss")
    if (/(^|[^\p{L}])z\.(?!\u00a0B\.)[^\S\r\n]*B\./u.test(text)) problems.push("use a no-break space in z. B.")
    const units = /\d+(?:[.,]\d+)?([^\S\r\n]*)(?:%|ms|s|MB|GB|KB|kB|Min\.|Sekunden?|Minuten?|Stunden?)(?![\p{L}\p{N}])/gu
    if ([...text.matchAll(units)].some((match) => match[1] !== nbsp)) {
      problems.push("use a no-break space between number and unit")
    }
    // Allow a leading ellipsis. If a translation ever clips a word (Dipl…),
    // document that specific value as an exception.
    if (/[^\u00a0]…/.test(text) || /[^\S\r\n]\u00a0…/.test(text)) {
      problems.push("use one no-break space before a German ellipsis")
    }
  } else if (locale !== "zh" && /\s…/.test(text)) {
    problems.push("attach the ellipsis to the preceding word")
  }

  if (locale === "fr") {
    if (/(?<!\u00a0)[?!:;»]|«(?!\u00a0)|[^\S\r\n]\u00a0[?!:;»]|«\u00a0[^\S\r\n]/.test(text)) {
      problems.push("use one no-break space before ? ! : ; » and after «")
    }
  } else if (locale === "de" || locale === "es" || locale === "it") {
    if (/«\s|\s»/.test(text)) problems.push("omit spaces inside guillemets")
  }

  return problems
}

it.each(locales)("keeps %s locale typography to the house rules", (locale) => {
  const directory = join(root, locale)
  const files = readdirSync(directory).filter((name) => name.endsWith(".json")).sort()
  const findings: string[] = []
  expect(files.length).toBeGreaterThan(0)

  for (const file of files) {
    const data: unknown = JSON.parse(readFileSync(join(directory, file), "utf8"))
    walk(data, "", (path, value) => {
      const id = `${file}#${path}`
      for (const problem of typographyProblems(locale, id, value)) {
        findings.push(`${id}: ${problem} [${value.replaceAll(nbsp, "<NBSP>")}]`)
      }
    })
  }

  expect(findings.length, findings.slice(0, 12).join("\n")).toBe(0)
})
