// e2e/drop-pin-editor.spec.ts — zones of the drop-pin question editor.
// Renders the real editor through packages/web/drop-pin-preview.html. Runs with
// playwright.preview.config.ts, which starts the Vite dev server it needs; no
// game server.
import { expect, test, type Page } from "@playwright/test"

interface Zone {
  x: number
  y: number
  w: number
  h: number
}

test.use({ locale: "de-DE", viewport: { width: 600, height: 960 }, hasTouch: true })

const open = async (page: Page, query = "") => {
  await page.goto(`/drop-pin-preview.html${query}`)
  await expect(page.getByTestId("drop-pin-zone-0")).toBeVisible()
}

const saved = async (page: Page): Promise<{ hotspots: Zone[]; hotspotSpace?: string }> =>
  JSON.parse(await page.getByTestId("saved").innerText())

const zoneBox = async (page: Page, testId = "drop-pin-zone-0") => {
  const box = await page.getByTestId(testId).boundingBox()

  if (!box) {
    throw new Error(`${testId} has no box`)
  }

  return { ...box, cx: box.x + box.width / 2, cy: box.y + box.height / 2 }
}

// Real touch input: the browser itself picks the element under the finger.
const touchDrag = async (page: Page, x: number, y: number, dx: number, dy: number) => {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: "touchStart" | "touchMove" | "touchEnd", step = 0) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd" ? [] : [{ x: x + (dx * step) / 4, y: y + (dy * step) / 4 }],
    })
  await send("touchStart")
  for (let step = 1; step <= 4; step++) {
    await send("touchMove", step)
  }
  await send("touchEnd")
}

test("a finger in the middle of a 22px wide zone moves it", async ({ page }) => {
  await open(page, "?w=0.05")
  const picture = (await zoneBox(page)).width / 0.05
  await open(page, `?w=${22 / picture}`)
  const before = (await saved(page)).hotspots[0]
  const box = await zoneBox(page)
  expect(box.width).toBeCloseTo(22, 0)

  await touchDrag(page, box.cx, box.cy, 40, 20)

  const after = (await saved(page)).hotspots[0]
  expect(after.w).toBeCloseTo(before.w, 3)
  expect(after.h).toBeCloseTo(before.h, 3)
  expect(after.x).toBeGreaterThan(before.x + 0.05)
  expect(after.y).toBeGreaterThan(before.y + 0.02)
})

test("a finger on the corner grip resizes the same narrow zone", async ({ page }) => {
  await open(page, "?w=0.1")
  const before = (await saved(page)).hotspots[0]
  const grip = await zoneBox(page, "drop-pin-zone-0-resize-se")

  await touchDrag(page, grip.cx, grip.cy, 30, 20)

  const after = (await saved(page)).hotspots[0]
  expect(after.x).toBeCloseTo(before.x, 3)
  expect(after.y).toBeCloseTo(before.y, 3)
  expect(after.w).toBeGreaterThan(before.w + 0.05)
  expect(after.h).toBeGreaterThan(before.h + 0.02)
})

test("drawing the first zone stores only that zone", async ({ page }) => {
  await open(page)
  expect((await saved(page)).hotspots).toEqual([])
  const placeholder = await zoneBox(page)

  // Right below the placeholder, inside the picture.
  await touchDrag(
    page,
    placeholder.x + placeholder.width + 20,
    placeholder.y + placeholder.height + 20,
    40,
    40,
  )

  const { hotspots, hotspotSpace } = await saved(page)
  expect(hotspots).toHaveLength(1)
  expect(hotspots[0].x).toBeGreaterThan(0.5)
  expect(hotspots[0].y).toBeGreaterThan(0.5)
  expect(hotspotSpace).toBe("image")
})

test("arrow keys stay a draft until Enter, Escape drops it", async ({ page }) => {
  await open(page, "?w=0.3")
  const before = await saved(page)
  const zone = page.getByTestId("drop-pin-zone-0")
  const start = await zoneBox(page)

  await zone.focus()
  await page.keyboard.press("ArrowRight")
  expect((await zoneBox(page)).x).toBeGreaterThan(start.x)
  expect(await saved(page)).toEqual(before)

  await page.keyboard.press("Escape")
  expect((await zoneBox(page)).x).toBeCloseTo(start.x, 1)

  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  expect((await saved(page)).hotspots[0].x).toBeCloseTo(0.41, 3)
})

test("a cleared coordinate stays empty and decimals can be typed", async ({ page }) => {
  await open(page, "?w=0.3")
  const x = page.getByTestId("droppin-x-0")

  await x.click()
  await x.press("ControlOrMeta+a")
  await x.press("Delete")
  await expect(x).toHaveValue("")
  expect((await saved(page)).hotspots[0].x).toBe(0.4)

  await x.pressSequentially("0.15")
  await expect(x).toHaveValue("0.15")
  expect((await saved(page)).hotspots[0].x).toBe(0.15)
})

test("a legacy question switches to picture coordinates without moving the zone", async ({
  page,
}) => {
  await open(page, "?w=0.1&space=frame")
  const before = await zoneBox(page)
  expect((await saved(page)).hotspotSpace).toBeUndefined()

  await page.getByTestId("drop-pin-use-image-space").click()

  expect((await saved(page)).hotspotSpace).toBe("image")
  const after = await zoneBox(page)
  expect(after.x).toBeCloseTo(before.x, 0)
  expect(after.width).toBeCloseTo(before.width, 0)
  await expect(page.getByTestId("drop-pin-use-image-space")).toHaveCount(0)
})
