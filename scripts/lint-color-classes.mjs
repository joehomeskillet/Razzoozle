#!/usr/bin/env node
/**
 * Finds colour classes that are used but have no effect:
 *   - Tailwind generates no CSS for them (e.g. `text-ink` without a `--color-ink`
 *     token, or a misspelt token name), or
 *   - they read a custom property nobody declares (e.g. `bg-[var(--typo)]`).
 *
 * Compiles packages/web/src/index.css with the real Tailwind compiler and asks it
 * for every class found in a string literal, so no prior build is needed. The
 * scripts that write or recommend classes are checked the same way.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const webDir = path.join(root, 'packages/web')
const srcDir = path.join(webDir, 'src')
const requireFromWeb = createRequire(path.join(webDir, 'package.json'))

// Scripts whose string literals end up as classes in product code or agent rules.
const CLASS_EMITTERS = [
  'ast-grep-tokens.mjs',
  'ast-morph-tailwind.mjs',
  'generate-component.mjs',
  'generate-console-component.mjs',
  'lint-design-tokens.mjs',
  'sync-agent-rules.mjs',
  'wasm-token-codemod.mjs',
]

const COLOR_CLASS =
  /(?:^|:)!?-?(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|inset-ring|outline|divide|fill|stroke|from|via|to|accent|caret|decoration|placeholder|(?:inset-|drop-|text-)?shadow)-[^\s-]/

// String literals that look like a colour class but are something else.
const NOT_CLASSES = new Set([
  'fill-blank', // question type
  'stroke-dasharray', // SVG property
  'border-box', // CSS keyword
  // Garden asset ids (garden-asset-manifest.ts)
  'bg-sky',
  'bg-horizon',
  'bg-ground',
  'bg-cloud',
  'bg-sun',
  'bg-hills',
  'bg-bush',
])

// Known dead classes in files owned by other running work packages. Remove an
// entry once its file is fixed; never add one for new code.
const KNOWN_DEAD = new Set([
  'packages/web/src/pages/quizz/$id/solo.tsx bg-color-field-cream',
  'packages/web/src/experiences/pyramid/PyramidPlayerStatus.tsx text-status-online',
  'packages/web/src/experiences/pyramid/PyramidPlayerStatus.tsx text-status-offline',
  'packages/web/src/experiences/pyramid/PyramidPresenterHud.tsx text-surface-accent',
  'packages/web/src/experiences/deep-sea/DeepSeaPresenterHud.tsx text-surface-accent',
])

function listFiles(dir, pattern) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : listFiles(full, pattern)
    return pattern.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : []
  })
}

/**
 * Collects the string literals of a source file: `classes` (colour classes with
 * their line) and `properties` (literals that name a custom property, i.e. ones
 * set from JS). Class fragments glued to a `${…}` are skipped: incomplete.
 */
export function extractLiterals(code, fileName, separator = /\s+/) {
  const ts = requireFromWeb('typescript')
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind)
  const classes = []
  const properties = []

  const visit = (node) => {
    const opensGap = ts.isTemplateHead(node) || ts.isTemplateMiddle(node)
    const closesGap = ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
    if (ts.isStringLiteralLike(node) || opensGap || closesGap) {
      const words = node.text.split(separator)
      if (closesGap) words.shift()
      if (opensGap) words.pop()
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      for (const word of words) {
        if (COLOR_CLASS.test(word) && !NOT_CLASSES.has(word)) classes.push({ name: word, line })
      }
      if (/^--[\w-]+$/.test(node.text)) properties.push(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { classes, properties }
}

/**
 * Compiles a Tailwind entry stylesheet with the given classes and returns a map
 * of those without effect to the reason.
 */
export async function findDeadClasses(css, classNames, declaredElsewhere = new Set()) {
  const { compile } = requireFromWeb('tailwindcss')
  const { build } = await compile(css, {
    base: srcDir,
    loadStylesheet: async (id, base) => {
      const file = id === 'tailwindcss' ? requireFromWeb.resolve('tailwindcss/index.css') : path.resolve(base, id)
      return { path: file, base: path.dirname(file), content: fs.readFileSync(file, 'utf-8') }
    },
    loadModule: async (id, base) => ({ path: requireFromWeb.resolve(id), base, module: requireFromWeb(id) }),
  })
  const output = build([...classNames])

  const generated = new Set()
  for (const [, selector] of output.matchAll(/\.((?:\\.|[\w-]|[^\x00-\x7f])+)/g)) {
    generated.add(selector.replace(/\\(.)/g, '$1'))
  }
  const declared = new Set(declaredElsewhere)
  for (const [, property] of output.matchAll(/(--[\w-]+)\s*:/g)) declared.add(property)

  const dead = new Map()
  for (const name of classNames) {
    if (!generated.has(name)) {
      dead.set(name, 'no CSS generated')
      continue
    }
    const missing = [...name.matchAll(/var\((--[\w-]+)\)/g)].find(([, property]) => !declared.has(property))
    if (missing) dead.set(name, `${missing[1]} is not declared`)
  }
  return dead
}

async function main() {
  const uses = new Map()
  const declared = new Set()
  const collect = (file, separator) => {
    const relative = path.relative(root, file)
    const { classes, properties } = extractLiterals(fs.readFileSync(file, 'utf-8'), file, separator)
    properties.forEach((property) => declared.add(property))
    for (const { name, line } of classes) {
      if (!uses.has(name)) uses.set(name, [])
      uses.get(name).push({ file: relative, line })
    }
  }
  listFiles(srcDir, /\.tsx?$/).forEach((file) => collect(file))
  CLASS_EMITTERS.forEach((name) => collect(path.join(root, 'scripts', name), /[\s"'`]+/))
  for (const file of listFiles(srcDir, /\.css$/)) {
    for (const [, property] of fs.readFileSync(file, 'utf-8').matchAll(/(--[\w-]+)\s*:/g)) declared.add(property)
  }

  const css = fs.readFileSync(path.join(srcDir, 'index.css'), 'utf-8')
  let failures = 0
  let known = 0
  for (const [name, reason] of await findDeadClasses(css, new Set(uses.keys()), declared)) {
    for (const { file, line } of uses.get(name)) {
      if (KNOWN_DEAD.has(`${file} ${name}`)) {
        known++
        console.log(`\x1b[33m⚠ known:\x1b[0m ${file}:${line} ${name} (${reason})`)
      } else {
        failures++
        console.log(`\x1b[31m✘\x1b[0m ${file}:${line} ${name} (${reason})`)
      }
    }
  }

  console.log(`\nColour classes checked: ${uses.size}, without effect: ${failures}, known: ${known}`)
  if (failures > 0) {
    console.log('Use an existing token class, or add the token to @theme in packages/web/src/index.css.')
    process.exit(1)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
