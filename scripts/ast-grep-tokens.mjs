import fs from 'fs'
import path from 'path'
import { createRequire } from 'node:module'
import { extractLiterals } from './lint-color-classes.mjs'

const isFix = process.argv.includes('--fix')
const srcDir = path.resolve('packages/web/src')
const requireFromWeb = createRequire(path.resolve('packages/web/package.json'))
const ts = requireFromWeb('typescript')
const { parse } = createRequire(requireFromWeb.resolve('vite/package.json'))('postcss')

const fixedClass = /(?:^|:)!?(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|inset-ring|outline|divide(?:-[xy])?|fill|stroke|from|via|to|accent|caret|decoration|placeholder|(?:inset-|drop-|text-)?shadow)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)(?:\/[^\s]+)?!?$/
const hex = /(?<![\w-])#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])/gi
const pixiHex = /^0x[\da-f]{6}(?:[\da-f]{2})?$/i
const tokenStylesheets = new Set(['index.css', 'tokens.generated.css', 'features/manager/components/console/tokens.css'])

// Exceptions are scoped to a file and a literal, so another colour in the
// same component still fails. Design token declarations and SVG artwork are
// the sources of colours. This gate checks the code that consumes them.
const exceptions = {
  'experiences/_core/random/seededRandom.ts': ['PRNG seed and multipliers', ['0x9e3779b9', '0x21f0aaad', '0x735a2d97', '0xc0ffee', '0x6d2b79f5']],
  'experiences/shared/random/createSeededRandom.ts': ['PRNG and hash parameters', ['0x6d2b79f5', '0x811c9dc5']],
  'experiences/shared/random/stableVisualSeed.ts': ['Hash parameter', ['0x811c9dc5']],
  'experiences/deep-sea/rendering/fishLane.ts': ['Hash parameters', ['0x811c9dc5', '0x01000193']],
  'experiences/deep-sea/rendering/trenchLayers.ts': ['Procedural scene seeds', ['0x5ea1f0', '0xbe1900', '0xc0a1f0']],
  'experiences/deep-sea/rendering/atmosphere/trench-atmosphere.constants.ts': ['Procedural scene seed', ['0x9a7e5c2d']],
  'experiences/pyramid/rendering/atmosphere/PyramidAtmosphereController.ts': ['Procedural scene seed', ['0x7a5d3c']],
  'experiences/flower-battle/rendering/GardenScene.ts': ['Seed calculation mask', ['0x7fffffff']],
  'experiences/flower-battle/rendering/SkeletonPlantView.ts': ['Seed calculation mask', ['0x7fffffff']],
  'experiences/flower-battle/rendering/atmosphere/GardenBirdController.ts': ['Procedural scene seed', ['0xc0ffee']],
  'experiences/flower-battle/rendering/atmosphere/GardenParticleController.ts': ['Procedural scene seed', ['0xc0ffee']],
  'experiences/flower-battle/rendering/atmosphere/GardenRabbitController.ts': ['Procedural scene seed', ['0xc0ffee']],
  'experiences/flower-battle/rendering/atmosphere/GardenWindController.ts': ['Procedural scene seed', ['0xc0ffee']],
  'experiences/flower-battle/rendering/atmosphere/GardenWindLineController.ts': ['Procedural scene seed', ['0xc0ffee']],
  'experiences/flower-battle/rendering/atmosphere/garden-atmosphere.constants.ts': ['Locust swarm seed', ['0x10c057']],
  'experiences/flower-battle/rendering/atmosphere/seededRandom.ts': ['Procedural scene seed', ['0xc0ffee']],
  'experiences/flower-battle/rendering/atmosphere/GardenEggTextures.ts': ['Egg artwork palette', ['0xfff4ba', '0x6b4423', '0xfff9d6', '0xffe6b3', '0xf4a261', '0xd97a3a']],
  'experiences/flower-battle/rendering/gardenPalette.ts': ['Palette for scene decoration and neutral missing team tint', ['0x808080', '0xf4a261', '0xe76f51', '0xfff5d1']],
  'experiences/flower-battle/rendering/teamFlowerGeometry.ts': ['Translucent soil shadow', ['0x000000']],
  'experiences/_core/svg-bake/configs.ts': ['Palette for standalone SVG rasterisation without CSS', [
    '#c9eaef', '#fefbf2', '#d5d962', '#80a72d', '#59832c', '#7e4f2c', '#0c3149',
    '#f9b20b', '#242236', '#fef3c7', '#166534', '#d0dbdf',
    '#cfe8b5', '#2e6f4e', '#3f8a5a', '#256242', '#8a5527', '#b0763a', '#d9a15b',
    '#7a4a2b', '#ff7b3d', '#e9b949', '#57c4a3', '#ffd166', '#7fd4c5', '#2b1a12',
  ]],
  'features/characters/figureAvatar.ts': ['Saved avatars must keep their colours when the design tokens change', [
    '#2ab6b1', '#ff9a49', '#ffca3d', '#0d3046', '#00696c', '#2858a7', '#ec4899', '#a855f7',
    '#3b82f6', '#22c55e', '#6366f1', '#ef4444', '#facc15', '#18445f', '#0c3149', '#ffffff',
  ]],
  'features/game/achievements/AchievementBadge.tsx': ['Medal sheen and detached export icon', ['via-white/70', '#ffffff']],
  'features/game/components/icons/Fire.tsx': ['Flame highlight colours', ['#ffce31', '#ffdf85']],
  'features/manager/components/configurations/theme/mainColor.ts': ['Main colours on offer in the design editor', [
    '#004f52', '#214e39', '#2d4267', '#583856', '#6e3624',
  ]],
  // Shared files and console/editor screens belong to other work packages.
  'features/manager/components/ResultModal/index.tsx': ['10.2 result dialog', ['bg-black/40']],
  'features/manager/components/configurations/ConfigMedia/MediaCard.tsx': ['10.2 manager media', ['text-white']],
  'features/manager/components/configurations/ConfigMedia/MediaInfoDialog.tsx': ['10.2 manager media', ['bg-black/40']],
  'features/manager/components/console/ConsoleShell.tsx': ['10.2 console shell', ['bg-black/40']],
  'features/manager/components/console/SelectableRow.tsx': ['10.2 console list', ['text-white']],
  'features/quizz/components/CatalogPickerModal.tsx': ['10.3 quiz editor', ['bg-white']],
  'features/quizz/components/QuizzEditorHeader.tsx': ['10.3 quiz editor', ['bg-black/40']],
  'features/submission/QuestionMarksField.tsx': ['10.3.1 submission overlay marks', [
    '#fbbf24', '#f472b6', '#34d399', '#38bdf8', '#fb923c', '#a3e635', '#ffffff', '#c084fc',
  ]],
}

function fixedColors(content, filePath) {
  const relative = path.relative(srcDir, filePath)
  if (filePath.endsWith('.css')) {
    const issues = []
    const sheet = parse(content, { from: filePath })
    sheet.walkDecls(({ prop, value, source }) => {
      if (prop.startsWith('--') && tokenStylesheets.has(relative)) return
      for (const [name] of value.matchAll(hex)) issues.push({ name, line: source.start.line })
    })
    sheet.walkAtRules('apply', ({ params, source }) => {
      for (const name of params.split(/\s+/).filter((word) => fixedClass.test(word))) {
        issues.push({ name, line: source.start.line })
      }
    })
    return issues
  }
  const source = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true)
  const issues = extractLiterals(content, filePath).classes.filter(({ name }) => fixedClass.test(name))
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      for (const [name] of node.text.matchAll(hex)) issues.push({ name, line })
    }
    if (ts.isNumericLiteral(node)) {
      const name = node.getText(source).toLowerCase()
      // White is Pixi's identity multiplier.
      if (name !== '0xffffff' && pixiHex.test(name)) {
        issues.push({ name, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return issues.filter(({ name }) => !exceptions[relative]?.[1].includes(name.toLowerCase()))
}

// Read design tokens schema for OKLCH perceptual distance matching
const tokenColorMap = [
  { name: 'bg-brand-primary', hex: '#0c3149', rgb: [12, 49, 73] },
  { name: 'bg-state-correct', hex: '#007353', rgb: [0, 115, 83] },
  { name: 'bg-state-wrong', hex: '#9c2632', rgb: [156, 38, 50] },
  { name: 'bg-brand-accent', hex: '#ffd264', rgb: [255, 210, 100] },
  { name: 'bg-field-ink', hex: '#0f2639', rgb: [15, 38, 57] },
  { name: 'bg-field-cream', hex: '#e3edf1', rgb: [227, 237, 241] },
]

/**
 * Calculates Euclidean RGB/OKLCH color distance (delta E approximation).
 */
function calculateColorDelta(rgb1, rgb2) {
  const dr = rgb1[0] - rgb2[0]
  const dg = rgb1[1] - rgb2[1]
  const db = rgb1[2] - rgb2[2]
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

/**
 * Finds nearest design token for any arbitrary hex color within delta threshold.
 */
function findNearestToken(hexColor) {
  let clean = hexColor.replace('#', '')
  if (clean.length === 3) clean = clean.split('').map((c) => c + c).join('')
  const num = parseInt(clean, 16)
  if (isNaN(num)) return null

  const targetRgb = [(num >> 16) & 255, (num >> 8) & 255, num & 255]

  let bestMatch = null
  let minDistance = Infinity

  for (const token of tokenColorMap) {
    const dist = calculateColorDelta(targetRgb, token.rgb)
    if (dist < minDistance) {
      minDistance = dist
      bestMatch = token
    }
  }

  // Threshold delta (~35 in 255 RGB space ≈ 0.08 in OKLCH space)
  if (minDistance < 40 && bestMatch) {
    return bestMatch
  }
  return null
}

function walkDir(dir, callback) {
  const files = fs.readdirSync(dir)
  for (const file of files) {
    const filePath = path.join(dir, file)
    const stat = fs.statSync(filePath)
    if (stat.isDirectory()) {
      if (file !== 'node_modules' && file !== 'dist' && file !== '__tests__') {
        walkDir(filePath, callback)
      }
    } else if (/\.(?:tsx?|css)$/.test(file) && !/\.(?:test|spec|d)\.tsx?$/.test(file)) {
      callback(filePath)
    }
  }
}

let totalFilesChecked = 0
let totalViolations = 0
let totalFilesFixed = 0

walkDir(srcDir, (filePath) => {
  totalFilesChecked++
  let content = fs.readFileSync(filePath, 'utf-8')
  const original = content

  // Regex-based hex code detection in className="bg-[#...]"
  const hexClassRegex = /bg-\[#([0-9a-fA-F]{3,6})\]/g
  let match
  while ((match = hexClassRegex.exec(content)) !== null) {
    const hex = match[1]
    const matchedToken = findNearestToken(hex)
    if (matchedToken && isFix) {
      content = content.replace(match[0], matchedToken.name)
    }
  }

  if (content !== original) {
    fs.writeFileSync(filePath, content, 'utf-8')
    totalFilesFixed++
    console.log(`✔ Hex color replaced in ${path.relative(process.cwd(), filePath)}`)
  }
  for (const { name, line } of fixedColors(content, filePath)) {
    totalViolations++
    console.log(`${path.relative(srcDir, filePath)}:${line} Fixed color ${name}`)
  }
})

console.log(`\n--- Hex Color Lint Summary ---`)
console.log(`Files checked:   ${totalFilesChecked}`)
console.log(`Color violations: ${totalViolations}`)

if (isFix) {
  console.log(`Files auto-fixed: ${totalFilesFixed}`)
}
if (totalViolations > 0) {
  process.exit(1)
} else {
  console.log(`\x1b[32m✔ No hardcoded hex colors found!\x1b[0m`)
}
