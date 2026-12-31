// Formulas on the host and on the projector: the smallest figure of a fraction or a
// power is large enough for the last row, and the tiles grow with it.
import { join } from "node:path"
import { expect, test, type Locator } from "@playwright/test"
import { ANSICHTEN } from "./fixtures/ansichten"
import { buildApp, open, SIZES } from "./fixtures/app"

const question = ANSICHTEN.find(({ id }) => id === "16")!
const QUESTIONS = [
  { name: "bruch", tiles: 54,
    question: "Wie viel ist \\(\\frac{1}{2} + \\frac{1}{4}\\)?",
    answers: ["\\(\\frac{3}{4}\\)", "\\(\\frac{2}{6}\\)", "\\(\\frac{1}{6}\\)", "\\(\\frac{1}{8}\\)"] },
  // The long question takes the tiles back to their smaller letters.
  { name: "lange-frage", tiles: 28,
    question: "Ein Rezept für acht Personen braucht \\(\\frac{3}{4}\\) Liter Milch und \\(1\\frac{1}{2}\\) Kilogramm Mehl. Lena kocht nur für zwei Personen und misst alles genau ab. Wie viel Milch braucht sie dafür?",
    answers: ["Sie braucht \\(\\frac{3}{16}\\) Liter", "\\(2^{10}\\) Milliliter", "\\(\\frac{x^2}{3}\\) Liter", "\\(\\sqrt[3]{8}\\) Liter"] },
]

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

/** Font size and box of every figure KaTeX has drawn, and of the plain text around it. */
const figures = (text: Locator) => text.evaluate((element) => {
  const found: { text: string, size: number, box: DOMRect }[] = []
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    // KaTeX fills its columns with zero-width spaces.
    if (!node.parentElement!.closest(".katex") || !node.textContent!.replace(/\u200b/g, "").trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    found.push({ text: node.textContent!, size: parseFloat(getComputedStyle(node.parentElement!).fontSize), box: range.getBoundingClientRect().toJSON() as DOMRect })
  }
  return { found, plain: parseFloat(getComputedStyle(element).fontSize) }
})

const VIEWS = [
  { audience: "presenter", viewport: SIZES.presenter },
  { audience: "display", viewport: SIZES.presenter },
  { audience: "display", viewport: SIZES.display },
] as const

for (const { audience, viewport } of VIEWS) {
  for (const { name, tiles, ...data } of QUESTIONS) {
    test(`the last row reads the formulas of «${name}» on the ${audience} at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      const px = (size: number) => size * viewport.width / 1366
      await open(page, { ...question, audience, data: { ...question.data, ...data }, content: [] }, "", viewport)
      const heading = page.getByTestId("question-text")
      const answers = page.locator('[data-testid^="answer-btn-"]')
      await expect(answers).toHaveCount(4)
      await expect(answers.locator(".katex")).toHaveCount(4)
      await page.evaluate(() => document.fonts.ready)
      const track = (await page.getByTestId("time-bar-track").boundingBox())!
      expect(track.x).toBe(0)
      expect(track.width).toBe(viewport.width)
      expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(track.y + track.height)
      const dir = process.env.STAGE_SHOTS_DIR
      if (dir) await page.screenshot({ path: join(dir, `formel-${name}-${audience}-${viewport.width}x${viewport.height}.png`) })

      for (const part of [heading, ...await answers.all()]) {
        const { found, plain } = await figures(part === heading ? part : part.locator("[data-tile-text]"))
        expect(found.length).toBeGreaterThan(0)
        for (const { text, size } of found) expect.soft(size, `«${text}» in ${await part.textContent()}`).toBeGreaterThanOrEqual(px(26) - 0.1)
        // The formula grows, the words around it keep the size of the tile.
        if (part !== heading) expect.soft(Math.abs(plain - px(tiles))).toBeLessThanOrEqual(1)
        // Every figure lies inside its tile or in the question area below the bar.
        const frame = (await part.boundingBox())!
        const top = part === heading ? track.y + track.height : frame.y
        const bottom = part === heading ? (await answers.first().boundingBox())!.y : frame.y + frame.height
        for (const { text, box } of found) {
          expect.soft(box.x, text).toBeGreaterThanOrEqual(frame.x)
          expect.soft(box.x + box.width, text).toBeLessThanOrEqual(frame.x + frame.width)
          expect.soft(box.y, text).toBeGreaterThanOrEqual(top)
          expect.soft(box.y + box.height, text).toBeLessThanOrEqual(bottom)
        }
        await expect.soft(part).toBeInViewport({ ratio: 1 })
      }
    })
  }
}

test("a phone keeps the formulas in proportion to its text", async ({ page }) => {
  await open(page, { ...question, audience: "player", data: { ...question.data, ...QUESTIONS[1] }, shows: '[data-testid="answer-btn-0"]', content: [] })
  const formulas = page.locator('[data-testid^="answer-btn-"] .katex')
  await expect(formulas).toHaveCount(4)
  for (const formula of await formulas.all()) {
    const [size, around] = await formula.evaluate((el) => [el, el.parentElement!].map((node) => parseFloat(getComputedStyle(node).fontSize)))
    expect(size! / around!).toBeCloseTo(1.21, 2)
  }
})
