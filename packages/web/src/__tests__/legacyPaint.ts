import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { compile } from "tailwindcss"

const require = createRequire(import.meta.url)
const INDEX_CSS = fileURLToPath(new URL("../index.css", import.meta.url))
const { parse } = createRequire(require.resolve("vite/package.json"))("postcss")
const LEGACY_COLOR_CONDITION = "not (color: color-mix(in srgb, red, blue))"

interface CssRule {
  selectors: string[]
  parent?: { name?: string; params?: string; parent?: CssRule["parent"] }
  nodes: { type: string; prop: string; value: string }[]
}

/** Colours the product stylesheet gives an element at rest without color-mix(). */
export async function paint(className: string, resolveVariables = false) {
  const compiler = await compile(await readFile(INDEX_CSS, "utf8"), {
    base: dirname(INDEX_CSS),
    loadStylesheet: async (id, base) => {
      const path = id === "tailwindcss"
        ? require.resolve("tailwindcss/index.css")
        : createRequire(`${base}/`).resolve(id)
      return { path, base: dirname(path), content: await readFile(path, "utf8") }
    },
    loadModule: async (id, base) => {
      const path = createRequire(`${base}/`).resolve(id)
      return { path, base: dirname(path), module: (await import(path)).default }
    },
  })
  const names = className.split(/\s+/)
  const selectors = new Set(names.map((name) => `.${name.replace(/[^\w-]/g, "\\$&")}`))
  const colors: Record<string, string> = {}
  const variables = new Map<string, string>()
  parse(compiler.build(names)).walkRules((rule: CssRule) => {
    for (let scope = rule.parent; scope?.name; scope = scope.parent) {
      if (scope.name === "layer") continue
      if (scope.name !== "supports" || scope.params !== LEGACY_COLOR_CONDITION) return
    }
    const root = resolveVariables && rule.selectors.includes(":root")
    const utility = rule.selectors.some((selector) => selectors.has(selector))
    for (const { type, prop, value } of rule.nodes) {
      if (type !== "decl") continue
      if (root && prop.startsWith("--")) variables.set(prop, value)
      if (utility && ["color", "background-color", "border-color", "opacity"].includes(prop)) colors[prop] = value
    }
  })
  if (!resolveVariables) return colors

  // The theme alias can point to another token. An absent or unsupported
  // colour cannot count as a visible fallback.
  function resolve(value: string, seen: readonly string[] = []): string {
    return value.replace(/var\((--[\w-]+)\)/g, (_match, token: string) =>
      seen.includes(token) ? "" : resolve(variables.get(token) ?? "", [...seen, token]),
    )
  }
  for (const [property, value] of Object.entries(colors)) colors[property] = resolve(value)
  return colors
}
