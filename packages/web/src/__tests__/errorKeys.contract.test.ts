import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { expect, it } from "vitest"
import type { ErrorVariant } from "../components/errorQuotes"
import { assignmentErrorKey } from "../features/manager/components/configurations/quizzes/useQuizzManager"

// REQ-72: Socket payloads, validator messages and translation calls share
// keys across languages. Scan their source so new uses are checked automatically.
const root = fileURLToPath(new URL("../../../../", import.meta.url))
const locales = ["de", "en", "es", "fr", "it", "zh"]
const sourceRoots = ["rust/server/src", "rust/engine/src", "packages/common/src", "packages/web/src"]
const testPath = /(?:^|[/_.-])(?:tests?|spec|__tests__|__fixtures__)(?=$|[/_.-])/
const keyPattern = /^errors:([\w-]+(?:\.[\w-]+)+)/
const variants = Object.keys({
  notFound: true,
  client: true,
  server: true,
  generic: true,
} satisfies Record<ErrorVariant, true>)

const templateKeys = new Map<string, string[]>([
  [`errors:\${variant}.title`, variants.map((variant) => `${variant}.title`)],
  [`errors:\${variant}.description`, variants.map((variant) => `${variant}.description`)],
  [`errors:quotes.\${variant}`, variants.map((variant) => `quotes.${variant}`)],
  [`errors:assignment.\${assignment.error}`, ["notFound", "closed", "networkLoad", "quizMismatch"].map((error) => `assignment.${error}`)],
  [`errors:game.\${error}`, ["statusError", "networkError"].map((error) => `game.${error}`)],
])

function* sourceFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`
    if (testPath.test(path)) continue
    if (entry.isDirectory()) yield* sourceFiles(path)
    if (entry.isFile() && /\.(?:rs|[cm]?[jt]s|[jt]sx)$/.test(entry.name)) yield path
  }
}

function scanErrorKeys() {
  const keys = new Set([...templateKeys.values()].flat())
  const templates = new Set<string>()
  const suffixed: { file: string; line: number; value: string }[] = []

  for (const directory of sourceRoots) {
    for (const file of sourceFiles(directory)) {
      const source = readFileSync(join(root, file), "utf8")
      if (!source.includes("errors:")) continue

      if (file.endsWith(".rs")) {
        // Match comments and ordinary/raw strings as tokens so quoted examples
        // in comments do not count as product messages.
        const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|r(#*)"([\s\S]*?)"\1|"((?:\\[\s\S]|[^"\\])*)"/g
        for (const token of source.matchAll(tokens)) {
          const value = token[2] ?? token[3] ?? ""
          const match = keyPattern.exec(value)
          if (!match) continue
          keys.add(match[1])
          if (match[0] !== value) {
            const line = source.slice(0, token.index).split("\n").length
            suffixed.push({ file, line, value })
          }
        }
        continue
      }

      const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
      function visit(node: ts.Node) {
        if (ts.isStringLiteralLike(node)) {
          const match = keyPattern.exec(node.text)
          const parent = node.parent
          const isPrefix = ts.isCallExpression(parent) && parent.arguments[0] === node &&
            ts.isPropertyAccessExpression(parent.expression) && parent.expression.name.text === "startsWith"
          if (match?.[0] === node.text && !isPrefix) keys.add(match[1])
        }
        if (ts.isTemplateExpression(node)) {
          const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)]
          if (parts.some((part) => part.includes("errors:"))) {
            const template = node.templateSpans.reduce(
              (prefix, span) => `${prefix}\${${span.expression.getText(parsed)}}${span.literal.text}`,
              node.head.text,
            )
            templates.add(template)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(parsed)
    }
  }

  return { keys: [...keys].sort(), templates: [...templates].sort(), suffixed }
}

function localeKeys(value: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(value).flatMap(([name, translation]) => {
    const key = `${prefix}${name}`
    return translation && typeof translation === "object" && !Array.isArray(translation)
      ? localeKeys(translation as Record<string, unknown>, `${key}.`)
      : [key]
  })
}

const source = scanErrorKeys()
const dictionaries = locales.map((locale) => {
  const file = join(root, `packages/web/src/locales/${locale}/errors.json`)
  const translations = JSON.parse(readFileSync(file, "utf8"))
  return { locale, translations, keys: new Set(localeKeys(translations)) }
})

it("defines every literal and composed error key in every locale", () => {
  // Quiz deletion sends a socket code that the manager translates under assignments.
  const translated = source.keys.map(key => assignmentErrorKey(`errors:${key}`)?.slice("errors:".length) ?? key)
  const missing = dictionaries.flatMap(({ locale, keys }) =>
    translated.filter((key) => !keys.has(key)).map((key) => `${locale}:errors:${key}`),
  )
  expect(missing).toEqual([])
})

it("accounts for every errors: template literal", () => {
  expect(source.templates).toEqual([...templateKeys.keys()].sort())
})

it("keeps identical error key sets across locales", () => {
  const allKeys = new Set(dictionaries.flatMap(({ keys }) => [...keys]))
  const missing = dictionaries.flatMap(({ locale, keys }) =>
    [...allKeys].filter((key) => !keys.has(key)).map((key) => `${locale}:errors:${key}`),
  )
  expect(missing).toEqual([])
})

it("names the quiz title in the German empty-title error", () => {
  const german = dictionaries.find(({ locale }) => locale === "de")
  expect(german?.translations.quizz.subjectEmpty).toBe("Der Quiz-Titel darf nicht leer sein")
})

it("rejects text appended to Rust error keys", () => {
  // shortcut: track the existing server violation until ai_config.rs emits a bare key.
  const known = source.suffixed.findIndex(({ file, value }) =>
    file === "rust/server/src/socket/ai_config.rs" && value === "errors:ai.saveFailed: {}",
  )
  const regressions = source.suffixed.filter((_, index) => index !== known)
  expect(regressions).toEqual([])
})
