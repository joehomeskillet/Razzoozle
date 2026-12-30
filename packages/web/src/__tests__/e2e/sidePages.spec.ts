// The pages around the game: pairing, PIN, waiting, pause, notices and errors. Each stands on
// the ground of its scene, and the last row can read it, also as Chrome 100 paints it.
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import common from "../../locales/de/common.json" with { type: "json" }
import paired from "../../locales/de/display.json" with { type: "json" }
import game from "../../locales/de/game.json" with { type: "json" }
import joinCopy from "../../locales/de/join.json" with { type: "json" }
import manager from "../../locales/de/manager.json" with { type: "json" }
import { ANSICHTEN, GAME_ID, type Ansicht } from "./fixtures/ansichten"
import { buildApp, open, SIZES } from "./fixtures/app"
import { freeze, measure, takeFallbacks, type Finding } from "./fixtures/kontrast"

const PHONE_PX = 16
const shots = process.env.STAGE_SHOTS_DIR

// Traces of the whole app would not fit into memory.
test.use({ trace: "off" })

test.beforeAll(async () => {
  test.setTimeout(300_000)
  if (shots) await mkdir(shots, { recursive: true })
  await buildApp()
})

const ansicht = (id: string) => ANSICHTEN.find((candidate) => candidate.id === id)!
const sizeOf = ({ width, height }: { width: number, height: number }) => `${width}x${height}`
const shoot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) })
}

const box = async (locator: Locator) => {
  const { x, y, width, height } = (await locator.boundingBox())!
  return { x, y, width, height, right: x + width, bottom: y + height }
}

/** Contrast and stage type size, in both passes. An expected text without a measurement counts. */
async function findings(page: Page, stage: boolean, expected: string[], counts = (_: Finding) => true) {
  const pass = async () => {
    const { texts, findings } = await measure(page, stage)
    return [
      ...expected.filter((text) => !texts.includes(text.replace(/\s+/g, " "))).map((text) => `nicht gemessen: ${text}`),
      ...findings.filter(counts).map(({ kind, text, value }) => `${kind} ${text}: ${value}`),
    ]
  }
  await freeze(page)
  const modern = await pass()
  await takeFallbacks(page)
  return [...modern, ...await pass()]
}

/** Only <body> paints the ground: whatever lies between it and the element is transparent. */
async function expectSceneGround(element: Locator) {
  expect(await element.evaluate((start) => {
    const probe = document.body.appendChild(document.createElement("i"))
    probe.style.background = "var(--scene-bg)"
    const scene = getComputedStyle(probe).backgroundColor
    probe.remove()
    const own: string[] = []
    for (let node = start.parentElement!; node !== document.body; node = node.parentElement!) {
      const { backgroundColor, backgroundImage } = getComputedStyle(node)
      if (backgroundColor !== "rgba(0, 0, 0, 0)" || backgroundImage !== "none") own.push(node.className)
    }
    return { own, onScene: getComputedStyle(document.body).backgroundColor === scene }
  })).toEqual({ own: [], onScene: true })
}

/** The smallest type in the element, in CSS px. */
const smallestType = (element: Locator) => element.evaluate((root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const sizes: number[] = []
  while (walker.nextNode()) {
    if (walker.currentNode.textContent!.trim()) sizes.push(parseFloat(getComputedStyle(walker.currentNode.parentElement!).fontSize))
  }
  return Math.min(...sizes)
})

const typedPin: Ansicht = {
  ...ansicht("74a"), id: "74c", name: "PIN halb eingetippt", content: [game.pinLabel, "1", "2", "3"],
  act: async (page) => {
    await page.locator("form input").first().click()
    await page.keyboard.type("123")
    for (const [index, value] of ["1", "2", "3", "", "", ""].entries()) {
      const field = page.getByTestId(`display-pin-input-digit-${index}`)
      await expect(field).toHaveValue(value)
      await expect(field).toBeInViewport({ ratio: 1 })
      expect(await field.evaluate((input) => input.scrollWidth - input.clientWidth)).toBeLessThanOrEqual(0)
    }
  },
}
const satellite: Ansicht = { ...ansicht("76"), id: "76b", name: "Satellit wartet auf Spielstart", path: `/satellite/${GAME_ID}` }

for (const [view, onGround] of [
  [ansicht("72"), paired.enterCode],
  [ansicht("73"), common.connecting],
  [ansicht("74a"), game.pinLabel],
  [ansicht("74b"), joinCopy.game.notFound],
  [typedPin, game.pinLabel],
  [ansicht("75"), paired.pairingLost],
  [ansicht("76"), paired.waitingForGame],
  [satellite, paired.waitingForGame],
] as const) {
  for (const viewport of [SIZES.presenter, SIZES.display]) {
    test(`${view.name} ist bei ${sizeOf(viewport)} aus der letzten Reihe lesbar`, async ({ page }) => {
      await open(page, view, "", viewport)
      await shoot(page, `${view.id}-${sizeOf(viewport)}`)
      const text = page.getByText(onGround, { exact: true })
      await expectSceneGround(text)
      const landscape = page.locator(".landscape")
      if (await landscape.count()) expect((await box(text)).bottom).toBeLessThan((await box(landscape)).y)
      expect(await findings(page, true, view.content)).toEqual([])
    })
  }
}

test("Eine Ziffer der PIN, die nicht zu sehen ist, fällt in beiden Durchgängen auf", async ({ page }) => {
  await open(page, typedPin, '[data-testid="display-pin-input-digit-1"] { opacity: 0 !important }')
  expect(await findings(page, true, typedPin.content)).toEqual(["nicht gemessen: 2", "nicht gemessen: 2"])
})

test("Die Kopplungsseite sagt einen Abbruch in einer Region an, die schon da war", async ({ page }) => {
  let drop = () => Promise.resolve()
  const code = ansicht("72")
  await open(page, {
    ...code,
    act: async (page, game) => {
      await code.act!(page, game)
      drop = game.drop
    },
  })
  const region = page.getByRole("status")
  await expect(region).toHaveCount(1)
  await expect(region).toHaveText("")
  const before = await region.elementHandle()
  await drop()
  await expect(region).toHaveCount(1)
  await expect(region).toHaveText(common.connecting)
  expect(await region.evaluate((element, old) => element === old, before)).toBe(true)
})

test("Die Kopplungsseite sagt nur einmal, dass die Verbindung fehlt, und lässt das Logo frei", async ({ page }) => {
  await open(page, ansicht("73"))
  await expect(page.getByText(common.connecting, { exact: true })).toBeVisible()
  await expect(page.getByText(joinCopy.connection.lost)).toHaveCount(0)
})

const lost: Pick<Ansicht, "act"> = { act: (_page, { drop }) => drop() }
const wrongPin: Pick<Ansicht, "act"> = { act: (_page, { receive }) => receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound") }

// A phone says in its own view that the connection is gone, so it shows another notice here.
for (const [size, path, text, cause, smallest] of [
  ["display", "/display/play", joinCopy.connection.lost, lost, 26 * SIZES.display.width / 1366],
  ["presenter", "/display/play", joinCopy.connection.lost, lost, 26],
  ["player", "/", joinCopy.game.notFound, wrongPin, PHONE_PX],
] as const) {
  test(`Meldungen tragen Fläche und Tinte des Themas (${sizeOf(SIZES[size])})`, async ({ page }) => {
    await open(page, { ...ansicht("74a"), path, shows: `text=${text}`, ...cause },
      ":root { --surface: #fff7e0 !important; --ink: #402010 !important }", SIZES[size])
    await shoot(page, `meldung-${sizeOf(SIZES[size])}`)
    const message = page.getByText(text)
    const bar = message.locator("..")
    await expect(bar).toHaveCSS("background-color", "rgb(255, 247, 224)")
    await expect(bar).toHaveCSS("color", "rgb(64, 32, 16)")
    const fontSize = await message.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))
    expect(fontSize).toBeGreaterThanOrEqual(smallest - 0.05)
    if (size === "player") expect(fontSize).toBe(PHONE_PX)
    const { x, right } = await box(bar)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(right).toBeLessThanOrEqual(SIZES[size].width)
  })
}

test("Am Handy steht die verlorene Verbindung im Formular und nicht in einer Meldung darüber", async ({ page }) => {
  await open(page, { ...ansicht("74a"), path: "/", shows: `text=${common.reconnecting}`, ...lost }, "", SIZES.player)
  await shoot(page, `verbindung-${sizeOf(SIZES.player)}`)
  const message = page.getByText(common.reconnecting)
  await expect(message).toHaveRole("status")
  await expect(message).toBeInViewport({ ratio: 1 })
  expect(await smallestType(message)).toBeGreaterThanOrEqual(PHONE_PX)
  await expect(page.getByText(joinCopy.connection.lost)).toHaveCount(0)
  expect(await findings(page, false, [common.reconnecting])).toEqual([])
})

const pauseCard = (page: Page) => page.getByRole("heading", { name: game.pause.paused }).locator("../..")

for (const viewport of [SIZES.presenter, SIZES.display]) {
  test(`Pause ist bei ${sizeOf(viewport)} am Beamer und bei der Lehrperson lesbar`, async ({ page, context }) => {
    for (const [id, tab] of [["47b", page], ["47a", await context.newPage()]] as const) {
      await open(tab, ansicht(id), "", viewport)
      await shoot(tab, `${id}-${sizeOf(viewport)}`)
      const card = pauseCard(tab)
      await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)")
      await expectSceneGround(card)
      expect((await box(card)).bottom).toBeLessThan((await box(tab.locator(".landscape"))).y)
      expect(await findings(tab, true, ansicht(id).content), id).toEqual([])
    }
  })
}

for (const viewport of [SIZES.player, { width: 360, height: 640 }, { width: 320, height: 600 }]) {
  test(`Pause steht auf dem Handy bei ${sizeOf(viewport)} über der Landschaft`, async ({ page }) => {
    const { lead, word, description } = game.phone.notices.paused
    await open(page, { ...ansicht("47b"), audience: "player", shows: "h1", content: [description] }, "", viewport)
    await shoot(page, `pause-handy-${sizeOf(viewport)}`)
    const board = page.locator("[data-phone-board]")
    await expect(page.getByRole("heading", { name: `${lead} ${word}` })).toBeInViewport({ ratio: 1 })
    const text = board.getByText(description, { exact: true })
    await expect(text).toBeInViewport({ ratio: 1 })
    await expect(board.getByRole("button")).toHaveCount(0)
    expect((await box(text)).bottom).toBeLessThanOrEqual((await box(page.locator(".landscape"))).y)
    expect(await smallestType(board)).toBeGreaterThanOrEqual(PHONE_PX)
    expect(await findings(page, false, [description])).toEqual([])
  })
}

for (const viewport of [SIZES.display, SIZES.presenter, SIZES.player]) {
  test(`Seite nicht gefunden füllt ${sizeOf(viewport)} mit einer Tafel`, async ({ page }) => {
    await open(page, ansicht("78"), "", viewport)
    await shoot(page, `78-${sizeOf(viewport)}`)
    const board = page.locator("[data-phone-board]")
    expect(await board.boundingBox()).toEqual({ x: 0, y: 0, ...viewport })
    await expect(page.locator(".landscape")).toHaveCount(0)
    const { lead, word, description } = common.phone.notices.notFound
    const heading = page.getByRole("heading", { name: `${lead} ${word}` })
    await expect(heading).toBeInViewport({ ratio: 1 })
    const back = page.getByRole("button", { name: common.phone.notices.actions.pin })
    await expect(back).toBeFocused()
    await expect(back).toBeInViewport({ ratio: 1 })
    expect((await box(back)).height).toBeGreaterThanOrEqual(44)
    if (viewport.width >= 768) {
      const rem = await page.locator("html").evaluate((element) => parseFloat(getComputedStyle(element).fontSize))
      for (const content of [heading, board.getByText(description, { exact: true }), back]) {
        const { x, width } = await box(content)
        expect(x).toBeCloseTo(1.25 * rem)
        expect(width).toBeLessThanOrEqual(24 * rem)
      }
    }
    expect(await smallestType(board)).toBeGreaterThanOrEqual(PHONE_PX)
    expect(await findings(page, false, ansicht("78").content)).toEqual([])
    await back.click()
    await expect(page.getByTestId("pin-input-digit-0")).toBeVisible()
  })

  test(`Fehlerseite steht bei ${sizeOf(viewport)} auf dem Grund der Szene`, async ({ page }) => {
    await open(page, ansicht("79"), "", viewport)
    await shoot(page, `79-${sizeOf(viewport)}`)
    const card = page.locator("section[aria-labelledby]").locator("..")
    await expectSceneGround(card)
    await expectSceneGround(page.getByRole("link", { name: /Razzoozle - v/ }))
    expect(await smallestType(page.locator("section").first())).toBeGreaterThanOrEqual(PHONE_PX)
    expect(await findings(page, false, ansicht("79").content)).toEqual([])
  })
}

for (const connected of [false, true]) {
  for (const viewport of [SIZES.presenter, SIZES.player]) {
    test(`Fenster «Anzeige» ist ${connected ? "gekoppelt" : "ungekoppelt"} bei ${sizeOf(viewport)} lesbar`, async ({ page }) => {
      const view = ansicht("9")
      await open(page, {
        ...view,
        act: async (page, game) => {
          if (connected) await game.receive(EVENTS.DISPLAY.STATUS, { displays: [{ socketId: "d1", name: "Beamer", lastPingAt: Math.floor(Date.now() / 1000) }] })
          await view.act!(page, game)
        },
      }, "", viewport)
      await shoot(page, `9-${connected ? "gekoppelt" : "ungekoppelt"}-${sizeOf(viewport)}`)
      const popover = page.locator("#display-control-popover")
      await expect(popover.getByText(manager.satellite.paired)).toHaveCount(connected ? 1 : 0)
      expect(await smallestType(popover)).toBeGreaterThanOrEqual(PHONE_PX)
      const expected = connected ? [...view.content, manager.satellite.paired] : view.content
      expect(await findings(page, false, expected, ({ where }) => where.startsWith("presenter-toolbar"))).toEqual([])
    })
  }
}
