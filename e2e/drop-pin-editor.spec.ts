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

/** The number fields of a zone are folded away. */
const openFields = (page: Page, zone = 0) => page.locator("summary").nth(zone).click()

const saved = async (page: Page): Promise<{ hotspots: Zone[]; hotspotSpace?: string }> =>
  JSON.parse(await page.getByTestId("saved").innerText())

// The coordinate fields take percent; a zone is stored from 0 to 1.
const percent = (fraction: number) => String(fraction * 100)

const zoneBox = async (page: Page, testId = "drop-pin-zone-0") => {
  const box = await page.getByTestId(testId).boundingBox()

  if (!box) {
    throw new Error(`${testId} has no box`)
  }

  return { ...box, cx: box.x + box.width / 2, cy: box.y + box.height / 2 }
}

// Real touch input: the browser itself picks the element under the finger.
const touchDrag = async (
  page: Page,
  x: number,
  y: number,
  dx: number,
  dy: number,
  end: "touchEnd" | "touchCancel" = "touchEnd",
) => {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", step = 0) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === end ? [] : [{ x: x + (dx * step) / 4, y: y + (dy * step) / 4 }],
    })
  await send("touchStart")
  for (let step = 1; step <= 4; step++) {
    await send("touchMove", step)
  }
  await send(end)
}

const openNarrow = async (page: Page, query = "") => {
  await open(page, `?w=0.05${query}`)
  const picture = (await zoneBox(page)).width / 0.05
  await open(page, `?w=${22 / picture}${query}`)
  expect((await zoneBox(page)).width).toBeCloseTo(22, 0)
}

test("a finger in the middle of a 22px wide zone moves it", async ({ page }) => {
  await openNarrow(page)
  const before = (await saved(page)).hotspots[0]
  const box = await zoneBox(page)

  await touchDrag(page, box.cx, box.cy, 40, 20)

  const after = (await saved(page)).hotspots[0]
  expect(after.w).toBeCloseTo(before.w, 3)
  expect(after.h).toBeCloseTo(before.h, 3)
  expect(after.x).toBeGreaterThan(before.x + 0.05)
  expect(after.y).toBeGreaterThan(before.y + 0.02)
})

for (const [width, height, deviceScaleFactor] of [
  [375, 667, 2],
  [390, 844, 3],
  [440, 956, 3],
] as const) {
  test.describe(`on a ${width}px touch viewport`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor })

    test("both 22px zone centres take precedence over the neighbouring grip", async ({ page }) => {
      await openNarrow(page)
      const [left] = (await saved(page)).hotspots
      await openFields(page)
      // The field already shows the rounded width, so only a detour stores it.
      await page.getByTestId("droppin-w-0").fill("20")
      await page.getByTestId("droppin-w-0").fill((left.w * 100).toFixed(2))
      await page.getByTestId("droppin-add-zone").click()
      await openFields(page, 1)
      await page.getByTestId("droppin-w-1").fill(percent(left.w))
      await page.getByTestId("droppin-y-1").fill(percent(left.y))
      await page.getByTestId("droppin-h-1").fill(percent(left.h))
      await page.getByTestId("droppin-x-1").fill(percent(left.x + (24 * left.w) / 22))
      const before = (await saved(page)).hotspots
      const leftBox = await zoneBox(page)
      const rightBox = await zoneBox(page, "drop-pin-zone-1")
      expect(rightBox.width).toBeCloseTo(22, 0)
      expect(rightBox.x - leftBox.x - leftBox.width).toBeCloseTo(2, 0)

      await touchDrag(page, rightBox.cx, rightBox.cy, 0, 8)
      const rightMoved = (await saved(page)).hotspots
      expect(rightMoved[0]).toEqual(before[0])
      expect(rightMoved[1]).toEqual({ ...before[1], y: rightMoved[1].y })
      expect(rightMoved[1].y).toBeGreaterThan(before[1].y)

      await touchDrag(page, leftBox.cx, leftBox.cy, 0, 16)
      const leftMoved = (await saved(page)).hotspots
      expect(leftMoved[1]).toEqual(rightMoved[1])
      expect(leftMoved[0]).toEqual({ ...before[0], y: leftMoved[0].y })
      expect(leftMoved[0].y).toBeGreaterThan(before[0].y)
    })

    test("the zone keeps its selection fill and loses its outline when tabbing on", async ({ page }) => {
      await openNarrow(page)
      const zone = page.getByTestId("drop-pin-zone-0")
      await zone.focus()
      await expect(zone).toHaveCSS("outline-style", "solid")
      await expect(zone).toHaveCSS("outline-width", "2px")
      await expect(zone).toHaveCSS("outline-offset", "2px")
      const selectionFill = await zone.evaluate((element) => getComputedStyle(element).backgroundColor)

      await page.keyboard.press("Tab")
      await expect(page.locator("summary")).toBeFocused()
      await expect(zone).toHaveCSS("outline-style", "none")
      await expect(zone).toHaveCSS("box-shadow", "none")
      await expect(zone).toHaveCSS("background-color", selectionFill)
    })
  })
}

for (const [grip, dx, dy] of [
  ["nw", -20, -16],
  ["n", 0, -16],
  ["ne", 20, -16],
  ["e", 20, 0],
  ["se", 20, 16],
  ["s", 0, 16],
  ["sw", -20, 16],
  ["w", -20, 0],
] as const) {
  test(`the selected zone resizes from the centre and inner half of the ${grip} grip`, async ({
    page,
  }) => {
    for (const inset of [0, 8]) {
      await open(page, "?w=0.5&x=0.2")
      const before = (await saved(page)).hotspots[0]
      const box = await zoneBox(page)
      expect(Math.min(box.width, box.height)).toBeGreaterThan(48)
      const target = await zoneBox(page, `drop-pin-zone-0-resize-${grip}`)
      expect([target.width, target.height]).toEqual([24, 24])

      await touchDrag(
        page,
        target.cx - Math.sign(dx) * inset,
        target.cy - Math.sign(dy) * inset,
        dx,
        dy,
      )

      const after = (await saved(page)).hotspots[0]
      expect(after.w).toBeCloseTo(before.w * (1 + Math.abs(dx) / box.width), 3)
      expect(after.h).toBeCloseTo(before.h * (1 + Math.abs(dy) / box.height), 3)
    }
  })
}

test("the selected inner zone moves and resizes above the surrounding zone", async ({ page }) => {
  await open(page, "?w=0.35&x=0.3")
  await page.getByTestId("droppin-add-zone").click()
  await openFields(page, 1)
  for (const [field, value] of Object.entries({ x: "10", y: "10", w: "75", h: "80" })) {
    await page.getByTestId(`droppin-${field}-1`).fill(value)
  }
  const [inner, outer] = (await saved(page)).hotspots
  expect(outer).toEqual({ x: 0.1, y: 0.1, w: 0.75, h: 0.8 })
  await page.getByTestId("drop-pin-zone-1").focus()
  await page.keyboard.press("Shift+Tab")
  await expect(page.getByTestId("drop-pin-zone-0")).toBeFocused()
  const box = await zoneBox(page)

  await touchDrag(page, box.cx, box.cy, 0, 16)

  const [movedInner, unchangedOuter] = (await saved(page)).hotspots
  expect(unchangedOuter).toEqual(outer)
  expect(movedInner).toEqual({ ...inner, y: movedInner.y })
  expect(movedInner.y).toBeGreaterThan(inner.y)

  const grip = await zoneBox(page, "drop-pin-zone-0-resize-w")
  await touchDrag(page, grip.cx + 8, grip.cy, -16, 0)

  const [resizedInner, stillUnchangedOuter] = (await saved(page)).hotspots
  expect(stillUnchangedOuter).toEqual(outer)
  expect(resizedInner.w).toBeGreaterThan(movedInner.w)
  expect(resizedInner.x + resizedInner.w).toBeCloseTo(movedInner.x + movedInner.w, 3)
})

for (const [grip, dx, dy, edges] of [
  ["se", 30, 20, ["x", "y"]],
  ["e", 30, 0, ["x", "y", "h"]],
  ["s", 0, 20, ["x", "y", "w"]],
  ["nw", -30, -20, []],
] as const) {
  test(`a finger near the rim of the 24px ${grip} grip resizes the same zone`, async ({ page }) => {
    await openNarrow(page)
    const before = (await saved(page)).hotspots[0]
    const target = await zoneBox(page, `drop-pin-zone-0-resize-${grip}`)
    expect(target.width).toBeCloseTo(24, 1)
    expect(target.height).toBeCloseTo(24, 1)

    await touchDrag(page, target.cx + 9, target.cy + 9, dx, dy)

    const after = (await saved(page)).hotspots[0]
    for (const edge of edges) {
      expect(after[edge]).toBeCloseTo(before[edge], 3)
    }
    if (dx) expect(after.w).toBeGreaterThan(before.w + 0.05)
    if (dy) expect(after.h).toBeGreaterThan(before.h + 0.02)
  })
}

// Legacy coordinates cover the whole frame, so this zone touches the frame edge.
test("a finger moves a 22px wide zone at the left frame edge", async ({ page }) => {
  await openNarrow(page, "&space=frame&x=0")
  const before = (await saved(page)).hotspots[0]
  const box = await zoneBox(page)

  await touchDrag(page, box.cx, box.cy, 40, 20)

  const after = (await saved(page)).hotspots[0]
  expect(after.w).toBeCloseTo(before.w, 3)
  expect(after.x).toBeGreaterThan(before.x + 0.05)
  expect(after.y).toBeGreaterThan(before.y + 0.02)
})

for (const [grip, dx, dy] of [
  ["w", 12, 0],
  ["sw", 0, 20],
  ["nw", 0, -20],
  ["e", 30, 0],
] as const) {
  test(`a finger reaches the whole ${grip} grip at the left frame edge`, async ({ page }) => {
    await openNarrow(page, "&space=frame&x=0")
    const before = (await saved(page)).hotspots[0]
    const grips = await zoneBox(page, `drop-pin-zone-0-resize-${grip}`)
    expect([Math.round(grips.width), Math.round(grips.height)]).toEqual([24, 24])
    const testId = `drop-pin-zone-0-resize-${grip}`
    for (const [x, y] of [
      [grips.x + 2, grips.y + 2],
      [grips.x + 22, grips.y + 22],
    ]) {
      const hit = await page.evaluate(
        ([px, py]) =>
          document.elementFromPoint(px, py)?.closest("[data-testid]")?.getAttribute("data-testid"),
        [x, y],
      )
      expect(hit).toBe(testId)
    }

    await touchDrag(page, grips.cx, grips.cy, dx, dy)

    const after = (await saved(page)).hotspots[0]
    if (grip === "w") {
      expect(after.x).toBeGreaterThan(before.x + 0.01)
      expect(after.x + after.w).toBeCloseTo(before.w, 3)
    } else if (grip === "e") {
      expect(after.x).toBe(before.x)
      expect(after.w).toBeGreaterThan(before.w + 0.03)
    } else {
      expect(after.w).toBeCloseTo(before.w, 3)
      expect(after.h).toBeGreaterThan(before.h + 0.02)
    }
  })
}

for (const [what, from] of [
  ["a zone", "drop-pin-zone-0-move"],
  ["a grip", "drop-pin-zone-0-resize-s"],
] as const) {
  test(`dragging ${what} off the picture stores nothing`, async ({ page }) => {
    await open(page, "?w=0.3")
    const before = await saved(page)
    const start = await zoneBox(page)
    const target = await zoneBox(page, from)
    const canvas = await zoneBox(page, "drop-pin-canvas")

    await touchDrag(page, target.cx, target.cy, 0, canvas.y + canvas.height + 10 - target.cy)

    expect(await saved(page)).toEqual(before)
    expect((await zoneBox(page)).y).toBeCloseTo(start.y, 1)
    expect((await zoneBox(page)).height).toBeCloseTo(start.height, 1)
  })
}

test("a grip drag leaves the keyboard draft open for Escape", async ({ page }) => {
  await open(page, "?w=0.3")
  const before = (await saved(page)).hotspots[0]
  const start = await zoneBox(page)

  await page.getByTestId("drop-pin-zone-0").focus()
  await page.keyboard.press("ArrowRight")
  const grip = await zoneBox(page, "drop-pin-zone-0-resize-s")
  await touchDrag(page, grip.cx, grip.cy, 0, 20)

  const after = (await saved(page)).hotspots[0]
  expect(after.h).toBeGreaterThan(before.h + 0.02)
  expect(after).toEqual({ ...before, h: after.h })
  expect((await zoneBox(page)).x).toBeGreaterThan(start.x)

  await page.keyboard.press("Escape")
  expect((await zoneBox(page)).x).toBeCloseTo(start.x, 1)
  expect((await saved(page)).hotspots[0]).toEqual(after)
})

test("a cancelled touch gesture stores nothing", async ({ page }) => {
  await openNarrow(page)
  const before = await saved(page)
  const box = await zoneBox(page)

  await touchDrag(page, box.cx, box.cy, 40, 20, "touchCancel")

  expect(await saved(page)).toEqual(before)
  expect((await zoneBox(page)).x).toBeCloseTo(box.x, 1)
})

test("drawing the first zone stores only that zone", async ({ page }) => {
  await page.goto("/drop-pin-preview.html")
  const canvas = page.getByTestId("drop-pin-canvas")
  await expect.poll(() => canvas.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  expect((await saved(page)).hotspots).toEqual([])
  await expect(page.getByTestId("drop-pin-zone-0")).toHaveCount(0)
  const picture = await zoneBox(page, "drop-pin-canvas")

  await touchDrag(page, picture.cx + 20, picture.cy + 20, 40, 40)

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

test("adding a zone leaves the keyboard draft open for Escape", async ({ page }) => {
  await open(page, "?w=0.3")
  const before = (await saved(page)).hotspots[0]
  const zone = page.getByTestId("drop-pin-zone-0")
  const start = await zoneBox(page)

  await zone.focus()
  await page.keyboard.press("ArrowRight")
  await page.getByTestId("droppin-add-zone").click()
  expect((await saved(page)).hotspots).toHaveLength(2)
  expect((await saved(page)).hotspots[0]).toEqual(before)

  await zone.focus()
  await page.keyboard.press("Escape")
  expect((await zoneBox(page)).x).toBeCloseTo(start.x, 1)
  expect((await saved(page)).hotspots).toHaveLength(2)
  expect((await saved(page)).hotspots[0]).toEqual(before)
})

test("a cleared coordinate stays empty and decimals can be typed", async ({ page }) => {
  await open(page, "?w=0.3")
  await openFields(page)
  const x = page.getByTestId("droppin-x-0")

  await x.click()
  await x.press("ControlOrMeta+a")
  await x.press("Delete")
  await expect(x).toHaveValue("")
  expect((await saved(page)).hotspots[0].x).toBe(0.4)

  await x.pressSequentially("15.5")
  await expect(x).toHaveValue("15.5")
  expect((await saved(page)).hotspots[0].x).toBe(0.155)
})

test("a coordinate beyond the picture is refused with the allowed range", async ({ page }) => {
  await open(page, "?w=0.25")
  await openFields(page)
  const x = page.getByTestId("droppin-x-0")

  await x.fill("90")
  await expect(x).toHaveAttribute("aria-invalid", "true")
  await expect(page.getByTestId("droppin-range-error-0-x")).toContainText("0 bis 75")
  expect((await saved(page)).hotspots[0].x).toBe(0.4)

  await x.fill("75")
  await expect(page.getByTestId("droppin-range-error-0-x")).toHaveCount(0)
  expect((await saved(page)).hotspots[0].x).toBe(0.75)
})

test("switching to picture coordinates asks before it deletes a margin zone", async ({ page }) => {
  await open(page, "?w=0.1&space=frame&margin=1")
  const before = await saved(page)
  expect(before.hotspots).toHaveLength(2)

  await page.getByTestId("drop-pin-use-image-space").click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("Trefferbereich 2, x 0.02")
  await expect(dialog).not.toContainText("Trefferbereich 1")
  expect(await saved(page)).toEqual(before)

  await dialog.getByRole("button", { name: "Abbrechen" }).click()
  await expect(dialog).toHaveCount(0)
  expect(await saved(page)).toEqual(before)

  await page.getByTestId("drop-pin-use-image-space").click()
  await dialog.getByRole("button", { name: "Umstellen und löschen" }).click()
  const after = await saved(page)
  expect(after.hotspots).toHaveLength(1)
  expect(after.hotspotSpace).toBe("image")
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
