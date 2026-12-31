// Measures every text on a page against what lies behind it. The page stands still
// meanwhile: one screenshot without glyphs is the ground, one with marked glyphs
// tells which texts are visible at all.
import type { Page } from "@playwright/test"
import { contrastRatio } from "../../../features/manager/components/console/contrast"

export const MIN_CONTRAST = 4.5
/** Smallest type the last row can read, in px of a picture 1366 wide. */
export const MIN_STAGE_PX = 26
const STAGE_WIDTH = 1366

export interface Finding {
  kind: "contrast" | "size"
  text: string
  /** Contrast ratio, or px of a picture 1366 wide. */
  value: number
  /** Nearest test id or tag, to find the component. */
  where: string
  /** As it shows on that ground, a translucent colour is mixed. */
  color: string
  /** Ground the ratio was taken against. */
  ground: string
}

/** The clock of the question, a line and no text. */
export interface TimeBarContrast {
  /** Contrast of the unfilled track against the ground. */
  track: number
  /** Contrast of the elapsed portion against the track. */
  fill: number
  colors: { ground: string, track: string, fill: string }
}

export interface Measurement {
  /** Visible texts. */
  texts: string[]
  findings: Finding[]
}

interface Text {
  text: string
  where: string
  /** Colour as [r, g, b, a], the opacity of all parents included. */
  color: number[]
  /** Size in px of a picture 1366 wide, absent where no minimum applies. */
  size?: number
  /** One box per line, in CSS px. */
  boxes: { x: number, y: number, width: number, height: number }[]
}

/** Runs before the page's own scripts, so that freeze() can hold their timers and frames. */
export function preparePage() {
  const page = window as unknown as { frozen?: boolean }
  const clocks = window as unknown as Record<string, (run: unknown, ...rest: unknown[]) => unknown>
  for (const name of ["requestAnimationFrame", "setTimeout", "setInterval"]) {
    const start = clocks[name]!
    clocks[name] = (run, ...rest) => start.call(window, (...args: unknown[]) => {
      if (!page.frozen && typeof run === "function") run(...args)
    }, ...rest)
  }
}

/** Stops all motion where it is. The page is of no use afterwards but for measuring. */
export const freeze = (page: Page) => page.evaluate(() => {
  Object.assign(window, { frozen: true })
  for (const animation of document.getAnimations()) animation.pause()
  document.querySelectorAll("video, audio").forEach((media) => (media as HTMLMediaElement).pause())
})

/** Styles for the next screenshot only. */
const override = (page: Page, css: string) => page.evaluate((css) => {
  const style = document.getElementById("measuring") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "measuring" }))
  style.textContent = css
}, css)

/** Glyphs only: icons and borders in the text colour belong to the ground. */
const paintGlyphs = (page: Page, paint: string) => override(page, paint && `*, *::placeholder {
  -webkit-text-fill-color: ${paint} !important; caret-color: transparent !important; transition: none !important }
  svg text, svg tspan { fill: ${paint} !important }`)

/** For good: blocks for browsers with color-mix() stop to apply, those for browsers without it do. */
export const takeFallbacks = (page: Page) => page.evaluate(() => {
  function turn(rules: CSSStyleSheet | CSSGroupingRule) {
    for (const [index, rule] of Array.from(rules.cssRules).entries()) {
      if (rule instanceof CSSSupportsRule && rule.conditionText.includes("color-mix(")) {
        const condition = rule.conditionText.startsWith("not ") ? "(color: black)" : "(color: invalid)"
        const body = Array.from(rule.cssRules, (child) => child.cssText).join("\n")
        rules.deleteRule(index)
        rules.insertRule(`@supports ${condition} { ${body} }`, index)
      } else if (rule instanceof CSSGroupingRule) {
        turn(rule)
      }
    }
  }
  for (const sheet of document.styleSheets) turn(sheet)
})

/** The full time bar and its empty track, sampled along their centre line. */
export async function measureTimeBar(page: Page): Promise<TimeBarContrast | undefined> {
  const TRACK = '[data-testid="time-bar-track"]'
  const FILL = '[data-testid="time-bar-fill"]'
  const points = await page.evaluate((selector) => {
    const track = document.querySelector(selector)?.getBoundingClientRect()
    if (!track?.width) return []
    return Array.from({ length: 100 }, (_, i) => ({
      x: Math.floor(track.left + track.width * (i + 1) / 101),
      y: Math.floor(track.top + track.height / 2),
    })).filter(({ x, y }) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight)
  }, TRACK)
  if (!points.length) return
  const colours = async (css: string) => {
    await override(page, `${FILL} { animation: none !important; transform: none !important } ${css}`)
    const png = (await page.screenshot({ scale: "css" })).toString("base64")
    return page.evaluate(readPoints, { points, png })
  }
  const ground = await colours(`${TRACK} { visibility: hidden !important }`)
  const track = await colours(`${FILL} { visibility: hidden !important }`)
  const fill = await colours("")
  await override(page, "")
  // By the worst tenth, like the texts.
  const worst = (front: string[], behind: string[]) => front.map((color, i) => ({ ratio: contrastRatio(color, behind[i]!), i }))
    .sort((a, b) => a.ratio - b.ratio)[Math.floor(front.length / 10)]!
  const [gone, left] = [worst(track, ground), worst(fill, track)]
  return {
    track: Math.round(gone.ratio * 100) / 100,
    fill: Math.round(left.ratio * 100) / 100,
    colors: { ground: ground[gone.i]!, track: track[gone.i]!, fill: fill[left.i]! },
  }
}

interface SizeException { selector: string, text?: string }

export async function measure(page: Page, stage: boolean, sizeExceptions: SizeException[] = []): Promise<Measurement> {
  await paintGlyphs(page, "")
  const texts = await page.evaluate(collectTexts, { stage, stageWidth: STAGE_WIDTH, sizeExceptions })
  const shoot = async (paint: string) => {
    await paintGlyphs(page, paint)
    return (await page.screenshot({ scale: "css" })).toString("base64")
  }
  const [ground, marked] = [await shoot("transparent"), await shoot("#f0f")]
  await paintGlyphs(page, "")
  const samples = await page.evaluate(sampleBoxes, { texts, ground, marked })
  return rateSamples(samples, MIN_CONTRAST, MIN_STAGE_PX)
}

/** In the page: every text that is on screen and not behind a veil such as the one of a dialog. */
function collectTexts({ stage, stageWidth, sizeExceptions }: { stage: boolean, stageWidth: number, sizeExceptions: SizeException[] }): Text[] {
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
  const rgba = (color: string) => {
    pen.clearRect(0, 0, 1, 1)
    pen.fillStyle = "#000"
    pen.fillStyle = color
    pen.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data
    return [r!, g!, b!, a! / 255]
  }
  const opacity = (element: Element | null): number =>
    element ? Number(getComputedStyle(element).opacity) * opacity(element.parentElement) : 1
  const isVeil = (element: Element) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(element)
    return (backgroundImage !== "none" || rgba(backgroundColor)[3]! > 0.05) && opacity(element) > 0.05
  }
  /** Transparent layers above a text do not count, whether they take clicks or not. */
  const isVeiled = (owner: Element, { x, y, width, height }: DOMRect) => {
    for (const element of document.elementsFromPoint(x + width / 2, y + height / 2)) {
      if (element.contains(owner) || owner.contains(element)) return false
      if (isVeil(element)) return true
    }
    return false
  }
  const scale = (element: Element) => {
    const { height } = element.getBoundingClientRect()
    const own = element instanceof HTMLElement ? element.offsetHeight : 0
    const factor = own ? height / own : 1
    // offsetHeight is a whole number.
    return Math.abs(factor - 1) > 0.05 ? factor : 1
  }
  /** What the scrollers and clipped parents leave of a line. */
  const clip = (owner: Element, line: DOMRect) => {
    let { left, top, right, bottom } = line
    // A box placed in an outer frame is not clipped by the scrollers in between.
    let frame: Element | null = null
    for (let parent: Element | null = owner; parent; parent = parent.parentElement) {
      if (frame && parent !== frame) continue
      const { overflow, position } = getComputedStyle(parent)
      frame = position === "absolute" && parent instanceof HTMLElement ? parent.offsetParent : null
      if (overflow === "visible") continue
      const box = parent.getBoundingClientRect()
      left = Math.max(left, box.left); top = Math.max(top, box.top)
      right = Math.min(right, box.right); bottom = Math.min(bottom, box.bottom)
    }
    return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top))
  }
  const describe = (element: Element) => {
    const named = element.closest("[data-testid]")
    const tag = [element.localName, ...[...element.classList].slice(0, 3)].join(".")
    return named ? `${named.getAttribute("data-testid")} ${tag}` : tag
  }

  const found: Text[] = []
  const add = (owner: Element, text: string, rects: DOMRect[], style: CSSStyleDeclaration) => {
    // The colour of the text does not reach an emoji.
    const letters = text.replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200d|\ufe0f|\s/gu, "")
    if (!letters || getComputedStyle(owner).visibility !== "visible") return
    const boxes = rects.map((rect) => clip(owner, rect)).filter((rect) => rect.width > 1 && rect.height > 1 && rect.right > 0 && rect.bottom > 0
      && rect.left < innerWidth && rect.top < innerHeight && !isVeiled(owner, rect))
    if (!boxes.length) return
    const [r, g, b, a] = rgba(owner instanceof SVGElement ? style.fill : style.webkitTextFillColor)
    const label = text.replace(/\s+/g, " ").trim()
    const checkSize = stage && !owner.closest('[data-testid="presenter-toolbar"]') &&
      !sizeExceptions.some(({ selector, text }) => (text === undefined || text === label) && owner.closest(selector))
    found.push({
      text: label,
      where: describe(owner),
      color: [r!, g!, b!, a! * opacity(owner)],
      ...(checkSize && {
        size: parseFloat(style.fontSize) * scale(owner) * stageWidth / innerWidth,
      }),
      boxes: boxes.map(({ x, y, width, height }) => ({ x, y, width, height })),
    })
  }

  const clickable = document.head.appendChild(document.createElement("style"))
  clickable.textContent = "* { pointer-events: auto !important }"
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const owner = walker.currentNode.parentElement!
    if (owner.closest("script, style, noscript, option, textarea")) continue
    const range = document.createRange()
    range.selectNodeContents(walker.currentNode)
    add(owner, walker.currentNode.textContent ?? "", [...range.getClientRects()], getComputedStyle(owner))
  }
  for (const field of document.querySelectorAll<HTMLInputElement>("input, textarea, select")) {
    if (["checkbox", "radio", "range", "color", "file", "hidden"].includes(field.type)) continue
    const value = field instanceof HTMLSelectElement ? field.selectedOptions[0]?.text : field.value
    add(field, value || (field.placeholder ?? ""), [field.getBoundingClientRect()], getComputedStyle(field, value ? null : "::placeholder"))
  }
  clickable.remove()
  return found
}

/** In the page: the colours of some points of a screenshot. */
export async function readPoints({ points, png }: { points: { x: number, y: number }[], png: string }) {
  const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
  const pen = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true })!
  pen.drawImage(bitmap, 0, 0)
  return points.map(({ x, y }) => `#${[...pen.getImageData(x, y, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, "0")).join("")}`)
}

export interface SampledText {
  text: string
  where: string
  color: number[]
  size?: number
  grounds: [rgb: number, count: number][]
}

/** In the page: ground RGB distribution behind each visible text box. */
async function sampleBoxes({ texts, ground, marked }: {
  texts: Text[], ground: string, marked: string
}): Promise<SampledText[]> {
  const pixels = async (png: string) => {
    const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
    const pen = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!
    pen.drawImage(bitmap, 0, 0)
    return pen.getImageData(0, 0, bitmap.width, bitmap.height)
  }
  const [{ data, width, height }, { data: glyphs }] = await Promise.all([pixels(ground), pixels(marked)])

  const sampled: SampledText[] = []
  for (const { text, where, color, size, boxes } of texts) {
    const counts = new Map<number, number>()
    for (const box of boxes) {
      const left = Math.max(0, Math.floor(box.x)), right = Math.min(width, Math.ceil(box.x + box.width))
      const top = Math.max(0, Math.floor(box.y)), bottom = Math.min(height, Math.ceil(box.y + box.height))
      // The part of the box in which glyphs show: a line is taller than its letters, and
      // a scroller or a card on top can cut it off.
      let [x0, x1, y0, y1, count] = [right, left, bottom, top, 0]
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const at = (y * width + x) * 4
          if (Math.max(...[0, 1, 2].map((i) => Math.abs(data[at + i]! - glyphs[at + i]!))) < 24) continue
          x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1)
          count++
        }
      }
      if (count < 6) continue
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const at = (y * width + x) * 4
          const rgb = (data[at]! << 16) | (data[at + 1]! << 8) | data[at + 2]!
          counts.set(rgb, (counts.get(rgb) ?? 0) + 1)
        }
      }
    }
    if (!counts.size) continue
    sampled.push({ text, where, color, ...(size !== undefined && { size }), grounds: [...counts] })
  }
  return sampled
}

/** Colour of each visible text against the ground, by the worst tenth of sampled pixels. */
export function rateSamples(
  samples: SampledText[],
  minContrast = MIN_CONTRAST,
  minSize = MIN_STAGE_PX,
): Measurement {
  const hex = (color: number[]) =>
    `#${color.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`
  const round = (n: number) => Math.round(n * 100) / 100

  const result: Measurement = { texts: [], findings: [] }
  for (const { text, where, color, size, grounds } of samples) {
    const alpha = color[3]!
    let total = 0
    const entries = grounds.flatMap(([rgb, count]) => {
      if (count <= 0) return []
      total += count
      const behind = [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255]
      const blended = behind.map((n, i) => color[i]! * alpha + n * (1 - alpha))
      const groundHex = hex(behind)
      const colorHex = hex(blended)
      const ratio = contrastRatio(
        { r: blended[0]!, g: blended[1]!, b: blended[2]! },
        { r: behind[0]!, g: behind[1]!, b: behind[2]! },
      )
      return [{ ratio, colorHex, groundHex, count }]
    })
    if (!total) continue
    result.texts.push(text)
    entries.sort((a, b) => a.ratio - b.ratio)
    const nth = Math.ceil(total / 10) - 1
    let seen = 0
    let picked = entries[0]!
    for (const entry of entries) {
      seen += entry.count
      if (seen > nth) {
        picked = entry
        break
      }
    }
    const finding = { text: text.slice(0, 60), where, color: picked.colorHex, ground: picked.groundHex }
    if (picked.ratio < minContrast) result.findings.push({ kind: "contrast", value: round(picked.ratio), ...finding })
    // Rounding of vh and vw must not fail a text of exactly 26 px.
    if (size !== undefined && size < minSize - 0.05) result.findings.push({ kind: "size", value: round(size), ...finding })
  }
  return result
}
