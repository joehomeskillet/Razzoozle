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
  { id: "24", type: "slider", control: "slider-input", size: 39, room: "beside", data: { question: "Wie lang ist dieser Wanderweg?", min: 1000, max: 9000, unit: "m" }, texts: ["1000 m", "5000", "9000 m"] },
  { id: "26", type: "sentence-builder", control: "sentence-chunk-0", room: "below", data: { shuffledChunks: chunks }, texts: chunks },
  { id: "27", type: "wortarten", control: "wortarten-pos-0-", size: 39, room: "beside", texts: ["Der Hund läuft schnell"] },
  { id: "28", type: "sequencing", control: "sequencing-item-0", room: "below", data: {
    shuffledItems: steps.map((label, i) => ({ id: String(steps.length - i), label })),
  }, texts: steps },
  { id: "29", type: "fill-blank", control: "slot-option-0-", room: "below", data: {
    segments: ["In ", " fliesst die ", " nach ", " durch das ", ". Dort ist ein ", ", der ist ", "."],
    slotOptions: slots,
  }, texts: ["Zur Auswahl", ...slots.flat()] },
  { id: "30", type: "matching", control: "slot-option-0-", size: 39, room: "below", data: { matchItems },
    texts: ["Frankreich", "Deutschland", "Italien", "Rom", "Paris", "Berlin", "Bern"] },
  { id: "31", type: "drop-pin", control: "hotspot-image", texts: [] },
  { id: "32", type: "brainstorm", control: "brainstorm-input", room: "below", data: { answers: ["Bewegung", "Keine Abgase"] },
    texts: ["Bewegung", "Keine Abgase"] },
  { id: "33", type: "confidence", control: "confidence-option-medium", size: 36, room: "below", texts: ["Unsicher", "Geraten"] },
  { id: "34", type: "micro-lesson", control: "microlesson-next", size: 39, room: "beside", texts: ["Der Aletschgletscher ist der grösste Gletscher der Alpen."] },
  { id: "35", type: "word-cloud", control: "word-cloud-input", room: "below", data: { answers: ["Sonne", "Meer"] }, texts: ["Sonne", "Meer"] },
]

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

for (const { id, type, control, data, texts, size = 26, room } of boards) {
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
      if (room) {
        // The board stands in the middle of the room it has: between the clock and the
        // count of the answers, or below both.
        const [question, clock, count, frame] = await Promise.all([
          page.getByTestId("question-text"), page.getByRole("timer"), page.getByText("Geantwortet", { exact: true }).locator(".."),
          board.locator(":scope > *").last(),
        ].map(async (part) => (await part.boundingBox())!))
        const top = room === "beside" ? question.y + question.height : Math.max(clock.y + clock.height, count.y + count.height)
        const above = frame.y - top
        const below = height - frame.y - frame.height
        expect(above).toBeGreaterThanOrEqual(0)
        if (room === "beside") {
          expect(frame.x).toBeGreaterThanOrEqual(clock.x + clock.width)
          expect(frame.x + frame.width).toBeLessThanOrEqual(count.x)
          expect(Math.abs(frame.y + frame.height / 2 - clock.y - clock.height / 2)).toBeLessThanOrEqual(height * 0.05)
        }
        expect(Math.abs(above - below), `${above} über, ${below} unter dem Inhalt`).toBeLessThanOrEqual(height * 0.12)
      }
      if (type === "fill-blank") {
        await expect(board.locator("p > span > span")).toHaveText(["1", "2", "3", "4", "5", "6"])
        const rows = board.getByRole("listitem")
        await expect(rows).toHaveCount(6)
        for (let i = 0; i < slots.length; i++) {
          await expect(rows.nth(i).locator("span")).toHaveText([String(i + 1), ...slots[i]!])
          const positions = await Promise.all(slots[i]!.map(async (option) =>
            (await rows.nth(i).getByText(option, { exact: true }).boundingBox())!.y,
          ))
          expect(new Set(positions).size).toBe(1)
        }
      }
      if (type === "matching" || type === "sequencing" || type === "sentence-builder") {
        await expect(board.getByRole("listitem")).toHaveText(texts)
      }
      if (type === "matching") {
        const lefts = await board.getByRole("listitem").evaluateAll((items) => items.map((item) => item.getBoundingClientRect()).map(({ left, right }) => ({ left, right })))
        const [labels, options] = [lefts.slice(0, matchItems.length), lefts.slice(matchItems.length)]
        const column = (await board.getByText("Zur Auswahl", { exact: true }).boundingBox())!.x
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
  { name: "a sentence beside the clock", id: "27", data: { sentence: sentence.repeat(1) + "sprang über den Bach." } },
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
      } }, "", viewport)
      await page.evaluate(() => document.fonts.ready)
      if (process.env.STAGE_SHOTS_DIR) {
        await page.screenshot({ path: join(process.env.STAGE_SHOTS_DIR, `voll-${name.replaceAll(" ", "-")}-${audience}.png`) })
      }
      const box = async (part: Locator) => (await part.boundingBox())!
      const board = await box(page.locator("fieldset[disabled] > *").last())
      const sides = [page.getByRole("timer"), page.getByText("Geantwortet", { exact: true }).locator("..")]
      expect(board.y + board.height, audience).toBeLessThanOrEqual(viewport.height - 8)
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
