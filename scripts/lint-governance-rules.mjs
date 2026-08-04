import fs from 'fs'
import path from 'path'

const srcDir = path.resolve('packages/web/src')
const tokensPath = path.resolve('design.tokens.json')

const rawTokens = fs.readFileSync(tokensPath, 'utf-8')
const _dtcgTokens = JSON.parse(rawTokens)

// UNSCOPED_ROUTE_PREFIXES — file-path prefixes verified to never render
// inside GameWrapper.tsx's or SoloShell.tsx's DOM subtree. Both wrappers
// apply an inline style `--game-fg: #0E1120` on their root element, and
// CSS custom properties inherit down the DOM tree, so anything rendered
// UNDER either wrapper renders with dark-ink --game-fg (legible on white
// surfaces). The two prefixes below are routes that mount elsewhere in
// the React tree — the pre-game join screen and the quiz-authoring admin
// screen — and therefore never inherit that override; their className
// tokens fall back to the white :root default and CAN render invisible
// text. Must be re-verified if either wrapper's mount points ever
// change, since CSS custom properties follow the DOM tree, not the
// React tree. Keys match the format of CONTRAST_BASELINE entries
// (relative path with trailing slash for prefix matching).
const UNSCOPED_ROUTE_PREFIXES = [
  'packages/web/src/features/game/components/join/',
  'packages/web/src/features/quizz/components/QuestionEditor/',
]

// CONTRAST_BASELINE — freezes today's pre-existing --game-fg-on-light-surface
// debt, discovered 2026-08-04 (root-caused by the Powerup vote dialog
// rendering invisible text — --game-fg and --surface are both white in the
// default theme).
//
// As of this change the baseline starts EMPTY: the repo-wide sweep (PR #1145,
// merged into main) fixed every previously-tracked instance — PlayerNameSelect
// now uses text-ink, Room now uses text-ink, QuestionEditorWortarten has zero
// remaining game-fg hits. The Set itself is intentionally kept (not deleted):
// the moment a new game-fg-on-light-surface combo regresses, adding it here
// turns the gate green again, so the regression-prevention mechanism stays
// armed and ready without further code changes.
//
// Scope refinement: same-element bg-plus-game-fg combos safely covered by
// the GameWrapper.tsx or SoloShell.tsx dark-ink inline override are NOT
// real bugs and are excluded from this Set entirely (skipped in main()
// before any baseline check). Only combos provably reachable outside that
// override — either in a route that never mounts under either wrapper, or
// inside a Radix Portal block that escapes to document.body — are tracked
// here. This baseline ONLY prevents regressions: fixing an entry means
// removing it from this Set; a brand-new violation anywhere (including a
// new line in an already-listed file) must fail the gate.
//
// Keys are formatted as `packages/web/src/SOMEFILE.tsx:123` — relative path
// colon line number, matching the format pnpm tokens:ai-audit emits.
const CONTRAST_BASELINE = new Set([])

const LIGHT_SURFACE_RE = /bg-\[var\(--surface\)\]|bg-\[var\(--surface-cream\)\]|\bbg-white\b/
const GAME_FG_RE = /text-\[var\(--game-fg\)\]|text-\[color:var\(--game-fg\)\]/

function walkDir(dir, callback) {
  const files = fs.readdirSync(dir)
  for (const file of files) {
    const filePath = path.join(dir, file)
    const stat = fs.statSync(filePath)
    if (stat.isDirectory()) {
      if (file !== 'node_modules' && file !== 'dist' && file !== '__tests__') {
        walkDir(filePath, callback)
      }
    } else if (file.endsWith('.tsx') || file.endsWith('.ts')) {
      callback(filePath)
    }
  }
}

function extractClassNameBlocks(code) {
  const blocks = []
  const re = /className\s*=\s*/g
  let m
  while ((m = re.exec(code))) {
    let i = re.lastIndex
    while (i < code.length && /\s/.test(code[i])) i++
    const opener = code[i]
    if (opener === '"' || opener === '\'') {
      const quote = opener
      let j = i + 1
      let val = ''
      while (j < code.length && code[j] !== quote) { val += code[j]; j++ }
      blocks.push({ value: val, index: i })
    } else if (opener === '{') {
      let depth = 0, j = i, val = ''
      do {
        if (code[j] === '{') depth++
        else if (code[j] === '}') depth--
        val += code[j]
        j++
      } while (j < code.length && depth > 0)
      blocks.push({ value: val, index: i })
    }
  }
  return blocks
}

function lineOf(code, index) {
  return code.slice(0, index).split('\n').length
}

function findContrastViolations(code) {
  const violations = []
  const blocks = extractClassNameBlocks(code)
  for (const block of blocks) {
    const surfaceMatch = block.value.match(LIGHT_SURFACE_RE)
    const fgMatch = block.value.match(GAME_FG_RE)
    if (surfaceMatch && fgMatch) {
      violations.push({
        line: lineOf(code, block.index),
        surfaceToken: surfaceMatch[0],
        gameFgToken: fgMatch[0],
      })
    }
  }
  return violations
}

// isInsidePortalBlock — pure function: given a code string and a 1-based
// line number, returns true if that line sits inside a Radix-style Portal
// JSX block (e.g. <AlertDialog.Portal>...</AlertDialog.Portal>). Radix
// Portal mounts to document.body regardless of route, so anything inside
// such a block escapes ancestor inline-style overrides — meaning a
// --game-fg text token inside a Portal CAN fall back to the white :root
// default and render invisible on a white surface, even if the Portal is
// itself rendered from inside GameWrapper or SoloShell. The walker uses a
// single combined regex matching either an opening tag whose name ends
// in "Portal" (e.g. <AlertDialog.Portal ...>) or a closing tag
// (</AlertDialog.Portal>). Opening matches whose matched text ends with
// "/>" (self-closing) are rejected. Matches are walked left-to-right with
// a stack of {name, line} entries; each closing tag pops the most recent
// stack entry with the matching name and records an inclusive
// [openLine, closeLine] range. The function takes only a code string and
// a line number — no filesystem access — so it stays unit-testable.
function isInsidePortalBlock(code, line) {
  // Combined regex: <optional "/" + tag-name-ending-in-"Portal" + attrs + close ">"
  // Group 1: "/" present iff closing tag
  // Group 2: tag name (e.g. "AlertDialog.Portal", "Dialog.Portal")
  // Group 3: attributes text (non-">", non-greedy via *?)
  const portalTagRe = /<(\/?)([A-Za-z][A-Za-z0-9.]*Portal)([^>]*?)>/g
  const stack = []
  const ranges = []
  let m
  while ((m = portalTagRe.exec(code)) !== null) {
    const isClosing = m[1] === '/'
    const name = m[2]
    const attrs = m[3]
    const tagLine = code.slice(0, m.index).split('\n').length
    if (isClosing) {
      // Pop the most recent stack entry with the matching name (LIFO).
      let popIdx = -1
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name === name) { popIdx = i; break }
      }
      if (popIdx >= 0) {
        const openEntry = stack.splice(popIdx, 1)[0]
        ranges.push({ openLine: openEntry.line, closeLine: tagLine })
      }
    } else if (!attrs.endsWith('/')) {
      // Opening tag — only push if not self-closing (rejects <Foo.Portal />).
      stack.push({ name, line: tagLine })
    }
  }
  return ranges.some((r) => line >= r.openLine && line <= r.closeLine)
}

// isReportableContrastScope — pure function: given a relative file path,
// code string, and 1-based line number, returns true if the finding at
// that location is potentially a real contrast bug (i.e. reachable
// outside the GameWrapper/SoloShell dark-ink override). Two conditions
// qualify: the file lives under a UNSCOPED_ROUTE_PREFIXES entry (the
// entire file is mounted outside both wrappers, so every className in
// it falls back to the white :root --game-fg default), or the line sits
// inside a Radix Portal block in the file's source (Radix portals mount
// to document.body and escape ancestor inline-style overrides regardless
// of route). Otherwise returns false.
function isReportableContrastScope(relFilePath, code, line) {
  if (UNSCOPED_ROUTE_PREFIXES.some((prefix) => relFilePath.startsWith(prefix))) {
    return true
  }
  return isInsidePortalBlock(code, line)
}

export { findContrastViolations, isInsidePortalBlock, isReportableContrastScope }

function main() {
  const auditViolations = []
  let filesAudited = 0
  let knownContrastViolations = 0
  let newContrastViolations = 0

  walkDir(srcDir, (filePath) => {
    filesAudited++
    const code = fs.readFileSync(filePath, 'utf-8')

    // Rule A: Enforce W3C Token Compliance over hardcoded hex in inline styles
    const hexMatch = code.match(/style=\{\{\s*[^}]*#([0-9a-fA-F]{3,6})/g)
    if (hexMatch) {
      auditViolations.push({
        filePath: path.relative(process.cwd(), filePath),
        ruleId: 'NO_INLINE_HEX_STYLE',
        message: 'Inline hex color in style attribute violates W3C Design Token governance.',
        snippet: hexMatch[0],
      })
    }

    // Rule B: Enforce Encapsulation over raw HTML button primitives in feature modules
    if (filePath.includes('/features/') && /<button\b/.test(code) && !filePath.includes('Button.tsx')) {
      auditViolations.push({
        filePath: path.relative(process.cwd(), filePath),
        ruleId: 'ENFORCE_DESIGN_SYSTEM_PRIMITIVES',
        message: 'Raw HTML <button> primitive used in feature code. Consider using design system <Button> component.',
        snippet: '<button ...>',
      })
    }

    // Rule C: CONTRAST_SURFACE_ON_GAME_FG — element-level invisible-text detection
    const relFile = path.relative(process.cwd(), filePath)
    const contrastFindings = findContrastViolations(code)
    for (const finding of contrastFindings) {
      if (!isReportableContrastScope(relFile, code, finding.line)) continue
      const key = `${relFile}:${finding.line}`
      if (!CONTRAST_BASELINE.has(key)) {
        console.log(
          `  \x1b[33m[CONTRAST_SURFACE_ON_GAME_FG]\x1b[0m ${key} combines light surface token '${finding.surfaceToken}' with --game-fg text token '${finding.gameFgToken}' on the same element -- the text can render invisible on a light surface. Use a mapped ink token (e.g. text-color-field-ink) for text on light surfaces instead.`,
        )
        newContrastViolations++
      } else {
        knownContrastViolations++
      }
    }
  })

  console.log(`\n✅ --- Design Governance Compliance Linter ---`)
  console.log(`Files Audited: ${filesAudited}`)
  console.log(`Violations Found: ${auditViolations.length}`)

  if (auditViolations.length > 0) {
    console.log(`\nTop Violations:`)
    auditViolations.slice(0, 5).forEach((v) => {
      console.log(`  \x1b[33m[${v.ruleId}]\x1b[0m ${v.filePath}: ${v.message}`)
    })
  }

  console.log(
    `\n\x1b[33m[CONTRAST_SURFACE_ON_GAME_FG]\x1b[0m summary: ${knownContrastViolations} known baseline, ${newContrastViolations} new`,
  )

  console.log(`\n\x1b[32m✔ Linting complete: Governance rules validated!\x1b[0m`)

  if (newContrastViolations > 0) {
    process.exit(1)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
}
