#!/usr/bin/env node
/**
 * Finds colour classes that are used but have no effect:
 *   - Tailwind generates no CSS for them (e.g. `text-ink` without a `--color-ink`
 *     token, or a misspelt token name), or
 *   - they read a custom property nobody declares (e.g. `bg-[var(--typo)]`).
 *
 * Default: compiles packages/web/src/index.css with the real Tailwind compiler and
 * asks it for every class found in a string literal, so no prior build is needed.
 * The scripts that write or recommend classes are checked the same way.
 *
 * --dist: checks the classes used in packages/web/src against the CSS files of the
 * production build instead. `pnpm tokens:classes:dist` builds first, then checks.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = path.resolve(import.meta.dirname, '..')
const webDir = path.join(root, 'packages/web')
const srcDir = path.join(webDir, 'src')
const requireFromWeb = createRequire(path.join(webDir, 'package.json'))
const requireFromVite = createRequire(requireFromWeb.resolve('vite/package.json'))
const postcss = requireFromVite('postcss')
const { transform } = requireFromVite('lightningcss')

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
 * Returns why a CSS value has no colour to offer (a `var()` without fallback whose
 * property is undeclared or cyclic), or null if every reference resolves. The CSS
 * declarations decide; properties set from JS count only if CSS declares none.
 */
function findBrokenReference(value, declarations, jsProperties, seen = []) {
  let end = 0
  for (let start = value.indexOf('var('); start !== -1; start = value.indexOf('var(', end)) {
    end = start + 4
    for (let depth = 1; depth > 0 && end < value.length; end++) {
      if (value[end] === '(') depth++
      if (value[end] === ')') depth--
    }
    const [, property, fallback] = value.slice(start + 4, end - 1).match(/^\s*(--[^\s,]+)\s*(?:,([^]*))?$/) ?? []
    if (!property || property.startsWith('--tw-')) continue // Tailwind registers its own

    let reason = null
    if (seen.includes(property)) {
      reason = `${property} refers to itself`
    } else if (declarations.has(property)) {
      const reasons = declarations
        .get(property)
        .map((declared) => findBrokenReference(declared, declarations, jsProperties, [...seen, property]))
      if (!reasons.includes(null)) reason = reasons[0]
    } else if (!jsProperties.has(property)) {
      reason = `${property} is not declared`
    }
    if (reason && fallback !== undefined) {
      reason = findBrokenReference(fallback, declarations, jsProperties, seen)
    }
    if (reason) return reason
  }
  return null
}

/**
 * Names the classes a selector needs to be present to match. A class inside
 * `:not()` is excluded by the rule, one inside `:has()` is only a condition.
 */
function findMatchingClasses(selector) {
  const names = new Set()
  const visit = (parts, negated) => {
    for (const part of parts) {
      if (part.type === 'class' && !negated) names.add(part.name)
      if (part.kind === 'has') continue
      const nested = part.selectors ?? part.of ?? (part.selector ? [part.selector] : [])
      nested.forEach((inner) => visit(inner, part.kind === 'not' ? !negated : negated))
    }
  }
  transform({
    filename: 'selector.css',
    code: Buffer.from(`${selector}{color:red}`),
    errorRecovery: true, // browsers drop a rule with an invalid selector, too
    visitor: { Selector: (parts) => visit(parts, false) },
  })
  return names
}

/** Returns a map of the classes without effect in finished CSS to the reason. */
export function findDeadClassesInCss(css, classNames, jsProperties = new Set()) {
  const declarations = new Map()
  const valuesByClass = new Map()
  const push = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value])

  const stylesheet = postcss.parse(css)
  stylesheet.walkDecls(/^--/, (decl) => push(declarations, decl.prop, decl.value))
  stylesheet.walkRules((rule) => {
    if (!rule.selector.includes('.') || /keyframes$/i.test(rule.parent.name ?? '')) return
    for (const name of findMatchingClasses(rule.selector)) {
      if (classNames.has(name)) rule.walkDecls((decl) => push(valuesByClass, name, decl.value))
    }
  })

  const dead = new Map()
  for (const name of classNames) {
    const reason = valuesByClass.has(name)
      ? valuesByClass
          .get(name)
          .map((value) => findBrokenReference(value, declarations, jsProperties))
          .find(Boolean)
      : 'no CSS generated'
    if (reason) dead.set(name, reason)
  }
  return dead
}

/**
 * Compiles a Tailwind entry stylesheet with the given classes and returns a map
 * of those without effect to the reason. `otherCss`: stylesheets loaded next to it.
 */
export async function findDeadClasses(css, classNames, jsProperties = new Set(), otherCss = '') {
  const { compile } = requireFromWeb('tailwindcss')
  const { build } = await compile(css, {
    base: srcDir,
    loadStylesheet: async (id, base) => {
      const file = id === 'tailwindcss' ? requireFromWeb.resolve('tailwindcss/index.css') : path.resolve(base, id)
      return { path: file, base: path.dirname(file), content: fs.readFileSync(file, 'utf-8') }
    },
    loadModule: async (id, base) => ({ path: requireFromWeb.resolve(id), base, module: requireFromWeb(id) }),
  })
  return findDeadClassesInCss(`${build([...classNames])}\n${otherCss}`, classNames, jsProperties)
}

async function main() {
  const { values: options } = parseArgs({ options: { dist: { type: 'boolean', default: false } } })
  const uses = new Map()
  const jsProperties = new Set()
  const collect = (file, separator) => {
    const relative = path.relative(root, file)
    const { classes, properties } = extractLiterals(fs.readFileSync(file, 'utf-8'), file, separator)
    properties.forEach((property) => jsProperties.add(property))
    for (const { name, line } of classes) {
      if (!uses.has(name)) uses.set(name, [])
      uses.get(name).push({ file: relative, line })
    }
  }
  listFiles(srcDir, /\.tsx?$/).forEach((file) => collect(file))

  let dead
  if (options.dist) {
    const distDir = path.join(webDir, 'dist')
    const files = fs.existsSync(distDir) ? listFiles(distDir, /\.css$/) : []
    if (files.length === 0) {
      console.error('No CSS in packages/web/dist. Run: pnpm tokens:classes:dist')
      process.exit(1)
    }
    files.forEach((file) => console.log(`Checking ${path.relative(root, file)} (${fs.statSync(file).size} bytes)`))
    const css = files.map((file) => fs.readFileSync(file, 'utf-8')).join('\n')
    dead = findDeadClassesInCss(css, new Set(uses.keys()), jsProperties)
  } else {
    CLASS_EMITTERS.forEach((name) => collect(path.join(root, 'scripts', name), /[\s"'`]+/))
    const entry = path.join(srcDir, 'index.css')
    const otherCss = listFiles(srcDir, /\.css$/)
      .filter((file) => file !== entry)
      .map((file) => fs.readFileSync(file, 'utf-8'))
      .join('\n')
    dead = await findDeadClasses(fs.readFileSync(entry, 'utf-8'), new Set(uses.keys()), jsProperties, otherCss)
  }

  let failures = 0
  let known = 0
  for (const [name, reason] of dead) {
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
