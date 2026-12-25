import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { compile } from "tailwindcss"

const require = createRequire(import.meta.url)
const INDEX_CSS = fileURLToPath(new URL("../index.css", import.meta.url))

/** Colours the product stylesheet gives an element at rest without color-mix(). */
export async function paint(className: string) {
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
  const css = compiler.build(names)
  const colors: Record<string, string> = {}
  for (const name of names) {
    // The rule of a plain utility up to its first nested block. The color-mix()
    // variant sits in an @supports block of its own.
    const selector = `.${name.replace(/[^\w-]/g, "\\$&")} {`
    const start = css.indexOf(`  ${selector}`)
    if (start < 0) continue
    const body = css.slice(start + selector.length + 2).split(/[{}]/)[0]
    for (const [, property, value] of body.matchAll(/^\s*(color|background-color|border-color): ([^;]+);/gm)) {
      colors[property] = value
    }
  }
  return colors
}
