import { expect, test, type Locator } from "@playwright/test"
import { join } from "node:path"
import { ANSICHTEN } from "./fixtures/ansichten"
import { buildApp, open, SIZES } from "./fixtures/app"

const chunks = ["den Hund", "heute", "auf dem Heimweg", "Meine Schwester", "beim Spielplatz", "trifft", "mit ihrem Freund", "aus der Schule"]
const steps = ["Tee einschenken", "Wasser kochen", "Kanne vorbereiten", "Tasse holen", "Ziehen lassen", "Teebeutel entfernen", "Wasser eingiessen", "Teebeutel einlegen"]
const slots = [
  ["Bern", "Chur", "Uri", "Zug"],
  ["Aare", "Rhein", "Inn", "Reuss"],
  ["Norden", "Süden", "Osten", "Westen"],
  ["Tal", "Berg", "Wald", "See"],
  ["Ente", "Fisch", "Igel", "Hase"],
  ["klein", "gross", "leise", "laut"],
]
const matchItems = [
  { label: "Frankreich", options: ["Rom", "Paris", "Berlin"] },
  { label: "Deutschland", options: ["Berlin", "Bern", "Paris"] },
  { label: "Italien", options: ["Rom", "Berlin", "Bern"] },
]
const boards = [
  { id: "22", type: "multiple-select", control: "answer-btn-0", texts: ["2", "3", "4", "6"] },
  { id: "24", type: "slider", control: "slider-input", size: 39, data: { question: "Wie lang ist dieser Wanderweg?", min: 1000, max: 9000, unit: "m" }, texts: ["1000 m", "5000", "9000 m"] },
  { id: "26", type: "sentence-builder", control: "sentence-chunk-0", data: { shuffledChunks: chunks }, texts: chunks },
  { id: "27", type: "wortarten", control: "wortarten-pos-0-", size: 39, texts: ["Der Hund läuft schnell"] },
  { id: "28", type: "sequencing", control: "sequencing-item-0", data: {
    shuffledItems: steps.map((label, i) => ({ id: String(steps.length - i), label })),
  }, texts: steps },
  { id: "29", type: "fill-blank", control: "slot-option-0-", data: {
    segments: ["In ", " fliesst die ", " nach ", " durch das ", ". Dort ist ein ", ", der ist ", "."],
    slotOptions: slots,
  }, texts: slots.flat() },
  { id: "30", type: "matching", control: "slot-option-0-", size: 39, data: { matchItems },
    texts: ["Frankreich", "Deutschland", "Italien", "Rom", "Paris", "Berlin", "Bern"] },
  { id: "31", type: "drop-pin", control: "hotspot-image", texts: [] },
  { id: "32", type: "brainstorm", control: "brainstorm-input", data: { answers: ["Bewegung", "Keine Abgase"] },
    texts: ["Tippe deine Idee ins Handy.", "Beispiele · Bewegung"] },
  { id: "33", type: "confidence", control: "confidence-option-medium", size: 36, texts: ["Geht so", "Unsicher"] },
  { id: "34", type: "micro-lesson", control: "microlesson-next", size: 39, texts: ["Der Aletschgletscher ist der grösste Gletscher der Alpen."] },
  { id: "35", type: "word-cloud", control: "word-cloud-input", data: { answers: ["Sonne", "Meer"] }, texts: ["Tippe ein Wort ins Handy.", "Beispiele · Sonne"] },
]

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

for (const { id, type, control, data, texts, size = 26 } of boards) {
  const inventory = ANSICHTEN.find((view) => view.id === id)!
  const view = { ...inventory, data: { ...inventory.data, ...data }, settle: 0 }

  for (const audience of ["presenter", "display"] as const) {
    test(`${type}: ${audience} shows readable content without controls`, async ({ page }) => {
      await open(page, { ...view, audience })
      const board = page.locator("fieldset[disabled]")
      await expect(board.locator("button, select, input, textarea")).toHaveCount(0, { timeout: 500 })
      const { width, height } = SIZES[audience]
      for (const text of texts) {
        const content = board.getByText(text, { exact: true })
        await expect(content).toBeVisible({ timeout: 1000 })
        await expect(content).toBeInViewport({ ratio: 1 })
        const fontSize = await content.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
        expect(fontSize * 1366 / width, text).toBeGreaterThanOrEqual(size)
      }
      if (type !== "drop-pin") {
        const below = page.locator(".stage-board-below")
        await expect(below.locator("fieldset[disabled]")).toBeAttached()
        const [question, count, field, frame] = await Promise.all([
          page.getByTestId("question-text"), page.getByText("Geantwortet", { exact: true }).locator(".."),
          below, board.locator(":scope > *").last(),
        ].map(async (part) => (await part.boundingBox())!))
        expect(count.y + count.height).toBeLessThanOrEqual(question.y)
        expect(question.y + question.height).toBeLessThanOrEqual(field.y)
        expect(frame.y).toBeGreaterThanOrEqual(field.y)
        expect(frame.y + frame.height).toBeLessThanOrEqual(height + 1)
        if (type === "confidence" || type === "multiple-select") {
          expect(frame.x).toBe(0)
          expect(frame.width).toBe(width)
          expect(frame.y + frame.height).toBeCloseTo(height, 0)
        }
      }
      if (type === "fill-blank") {
        await expect(board.locator("p > span > span")).toHaveText(slots.map((_, i) => `${i + 1} ?`))
        const rows = board.getByRole("list")
        await expect(rows).toHaveCount(6)
        await expect(board.getByRole("listitem")).toHaveCount(slots.flat().length)
        for (let i = 0; i < slots.length; i++) {
          await expect(rows.nth(i).locator("..").locator(":scope > span")).toHaveText(String(i + 1))
          expect((await rows.nth(i).getByRole("listitem").allTextContents()).sort()).toEqual([...slots[i]!].sort())
          const positions = await Promise.all(slots[i]!.map(async (option) =>
            (await rows.nth(i).getByText(option, { exact: true }).boundingBox())!.y,
          ))
          expect(new Set(positions).size).toBe(1)
        }
      }
      if (type === "sequencing" || type === "sentence-builder") {
        await expect(board.getByRole("listitem")).toHaveText(texts)
      }
      if (type === "matching") {
        const lists = board.getByRole("list")
        await expect(lists.first().getByRole("listitem")).toHaveText(texts.slice(0, matchItems.length))
        expect((await lists.last().getByRole("listitem").allTextContents()).sort()).toEqual(texts.slice(matchItems.length).sort())
        const lefts = await board.getByRole("listitem").evaluateAll((items) => items.map((item) => item.getBoundingClientRect()).map(({ left, right }) => ({ left, right })))
        const [labels, options] = [lefts.slice(0, matchItems.length), lefts.slice(matchItems.length)]
        const column = (await lists.last().boundingBox())!.x
        expect(Math.max(...labels.map(({ right }) => right))).toBeLessThan(column)
        for (const { left } of options) expect(left).toBeGreaterThanOrEqual(column - 1)
        expect(Math.min(...options.map(({ left }) => left))).toBeCloseTo(column, 0)
      }
      if (type === "sequencing" || type === "sentence-builder") {
        await expect(board.getByRole("list")).toHaveCount(1)
        await expect(board.getByText(/Tippe|Wortbank|Kärtchen \(/)).toHaveCount(0)
      }
      if (type === "drop-pin") {
        await expect(page.locator(view.shows)).toBeInViewport({ ratio: 1 })
      }
      if (process.env.STAGE_SHOTS_DIR) {
        await page.screenshot({ path: join(process.env.STAGE_SHOTS_DIR, `${type}-${width}x${height}.png`) })
      }
      if (type === "fill-blank" && audience === "presenter") {
        // The toolbar wraps onto two lines here. The sixth group must still fit in full.
        await page.setViewportSize({ width: 960, height: 540 })
        await expect(board.getByRole("listitem").last()).toBeInViewport({ ratio: 0.99 })
      }
    })
  }

  test(`${type}: player keeps the answer control`, async ({ page }) => {
    // Steps have one control per tile, so the id is a prefix.
    const controls = `[data-testid^="${control}"]`
    await open(page, { ...view, audience: "player", shows: controls })
    await expect(page.locator(controls).first()).toBeEnabled()
    if (process.env.STAGE_SHOTS_DIR) {
      await page.screenshot({ path: join(process.env.STAGE_SHOTS_DIR, `${type}-390x844.png`) })
    }
  })
}

const sentence = "Am frühen Morgen lief der kleine Hund der Nachbarin schnell über die nasse Wiese, bellte laut und "
const capitals = ["Bern", "Paris", "Rom", "Wien", "Berlin", "Madrid", "Lissabon", "Kopenhagen"]
const word = "DONAUDAMPFSCHIFFFAHRTSGESELLSCHAFTSKAPITÄN"
const compound = "Geschwindigkeitsbegrenzung"
for (const { name, id, data, breaks = false } of [
  { name: "a short sentence", id: "27", data: { sentence: sentence + "sprang über den Bach." } },
  { name: "a long sentence", id: "27", data: { sentence: sentence.repeat(3) } },
  { name: "a long lesson", id: "34", data: { answers: [sentence, sentence, sentence, sentence] } },
  { name: "a lesson of short lines", id: "34", data: { answers: ["1. Wasser kochen", "2. Tee eingiessen", "3. Warten", "4. Trinken", "5. Abwaschen", "6. Aufräumen"] } },
  { name: "large numbers with a unit", id: "24", data: { min: 1_000_000, max: 9_000_000, unit: "Einwohner" } },
  { name: "four pairs", id: "30", data: { matchItems: capitals.slice(0, 4).map((_, i) => ({ label: `Hauptstadt ${i + 1}`, options: capitals })) } },
  { name: "eight pairs", id: "30", data: { matchItems: capitals.map((_, i) => ({ label: `Hauptstadt ${i + 1}`, options: capitals })) } },
  { name: "three blanks", id: "29", data: { segments: [sentence, " und ", " oder ", "."], slotOptions: slots.slice(0, 3) } },
  { name: "a very long word in a sentence", id: "27", data: { sentence: `Der ${word} schläft.` } },
  { name: "a very long word in a lesson", id: "34", data: { answers: [`Der ${word} schläft.`] } },
  { name: "a very long word around a blank", id: "29", data: { segments: [`Der ${word} fährt nach `, "."], slotOptions: [[word, "Bern", "Chur"]] } },
  { name: "compounds in both columns", id: "30", data: { matchItems: [compound, "Rom", "Wien"].map((label) => ({ label, options: [compound, "Italien", "Österreich"] })) } },
  // Half the stage is too narrow for it in any size the last row can read.
  { name: "a very long word in both columns", id: "30", breaks: true, data: { matchItems: [word, "Rom", "Wien", "Bern"].map((label) => ({ label, options: [word, "Italien", "Österreich", "Schweiz"] })) } },
]) {
  test(`the stage keeps ${name} whole`, async ({ page }) => {
    const view = ANSICHTEN.find((candidate) => candidate.id === id)!
    for (const audience of ["presenter", "display"] as const) {
      const viewport = SIZES.presenter
      await open(page, { ...view, audience, settle: 0, content: [], data: {
        ...view.data, ...data, question: "Lies genau und löse die Aufgabe, bevor die Zeit abgelaufen ist und alle fertig sind.",
        ...(data.sentence && { tokens: data.sentence.trim().split(/\s+/) }),
      } }, "", viewport)
      await page.evaluate(() => document.fonts.ready)
      if (data.sentence) await expect(page.locator("fieldset[disabled] > p")).toHaveText(data.sentence)
      if (process.env.STAGE_SHOTS_DIR) {
        await page.screenshot({ path: join(process.env.STAGE_SHOTS_DIR, `voll-${name.replaceAll(" ", "-")}-${audience}.png`) })
      }
      const box = async (part: Locator) => (await part.boundingBox())!
      const board = await box(page.locator("fieldset[disabled] > *").last())
      const sides = [page.getByRole("timer"), page.getByText("Geantwortet", { exact: true }).locator("..")]
      expect(board.y + board.height, audience).toBeLessThanOrEqual(viewport.height + 1)
      for (const side of [...sides, page.getByTestId("question-text")]) {
        const other = await box(side)
        await expect(side).toBeInViewport({ ratio: 1 })
        const apart = other.x + other.width <= board.x + 1 || board.x + board.width <= other.x + 1 || other.y + other.height <= board.y + 1
        expect(apart, `${audience}: ${await side.textContent()}`).toBe(true)
      }
      // Without the emergency break a word that is too long sticks out.
      expect(await page.locator("fieldset[disabled]").evaluate((element, breaks) => {
        const parts = [...element.querySelectorAll<HTMLElement>("*")]
        if (!breaks) parts.forEach((part) => { part.style.overflowWrap = "normal" })
        const broken = parts.filter((part) => part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent)
        parts.forEach((part) => { part.style.overflowWrap = "" })
        return broken
      }, breaks), audience).toEqual([])
      // Nothing scrolls on a projector, so nothing may be taller than its box.
      expect(await page.locator("fieldset[disabled]").evaluate((element) => {
        const cut: string[] = []
        for (let node = element.parentElement; node; node = node.parentElement) {
          if (node.scrollHeight > node.clientHeight + 3 && getComputedStyle(node).overflowY !== "visible") cut.push(node.className.slice(0, 60))
        }
        return cut
      }), audience).toEqual([])
    }
  })
}
