// The pages around the game: pairing, PIN, waiting, pause, notices and errors. Each stands on
// the ground of its scene, and the last row can read it, also as Chrome 100 paints it.
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import common from "../../locales/de/common.json" with { type: "json" }
import paired from "../../locales/de/display.json" with { type: "json" }
import game from "../../locales/de/game.json" with { type: "json" }
import quizz from "../../locales/de/quizz.json" with { type: "json" }
import frGame from "../../locales/fr/game.json" with { type: "json" }
import frQuizz from "../../locales/fr/quizz.json" with { type: "json" }
import zhGame from "../../locales/zh/game.json" with { type: "json" }
import zhQuizz from "../../locales/zh/quizz.json" with { type: "json" }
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

/** Beside the words of a board: about half its height, both eyes whole, and no word below it. */
async function expectFigure(art: Locator, words: Locator[]) {
  await expect(art).toBeVisible()
  const look = await art.evaluate((svg) => {
    const board = svg.closest("section")!.getBoundingClientRect()
    const body = svg.querySelector("path")!.getBoundingClientRect()
    const catchAll = document.head.appendChild(document.createElement("style"))
    catchAll.textContent = "svg, svg * { pointer-events: auto !important }"
    // Just inside the rim of an eye nothing else may lie on top, and nothing may cut it.
    const eyes = [...svg.querySelectorAll('circle[r="35"]')]
    const covers = eyes.flatMap((eye) => {
      // The box of a tilted circle is wider than the circle, so the radius comes from the matrix.
      const { a, b, e, f } = (eye as SVGCircleElement).getScreenCTM()!
      const radius = 34 * Math.hypot(a, b)
      return Array.from({ length: 24 }, (_, i) => i * Math.PI / 12).flatMap((angle) => {
        const top = document.elementFromPoint(e + radius * Math.cos(angle), f + radius * Math.sin(angle))
        return top && eye.parentElement!.contains(top) ? [] : top?.outerHTML.slice(0, 80) ?? "outside the window"
      })
    })
    catchAll.remove()
    return { share: body.height / board.height, eyes: eyes.length, covers: [...new Set(covers)], right: body.right - board.right }
  })
  expect(look.share).toBeGreaterThanOrEqual(.45)
  expect(look.share).toBeLessThanOrEqual(.6)
  expect(look.eyes).toBe(2)
  expect(look.covers).toEqual([])
  // It looks in from the right: only its side is cut.
  expect(look.right).toBeGreaterThan(0)
  const { x } = await box(art)
  for (const word of words) expect((await box(word)).right).toBeLessThanOrEqual(x)
}

/** The digit of the countdown ends above the margin of the board, below the title, and nothing scrolls. */
const expectDigitFits = async (heading: Locator, number: Locator) => {
  const look = await number.evaluate((digit) => {
    const board = digit.closest("section")!
    const scroller = board.closest(".overflow-y-auto")
    return {
      floor: board.getBoundingClientRect().bottom - parseFloat(getComputedStyle(board).paddingBottom),
      hidden: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    }
  })
  // The digit springs in, a little larger for a moment.
  await expect.poll(async () => (await box(number)).bottom - look.floor).toBeLessThanOrEqual(1)
  const digit = await box(number)
  expect(digit.y).toBeGreaterThanOrEqual((await box(heading)).bottom - 1)
  expect(look.hidden).toBeLessThanOrEqual(0)
}

/** The lines of a text as they are painted. */
const linesOf = (element: Locator) => element.evaluate((root) => {
  const text = root.firstChild!
  const lines: string[] = []
  let last = -Infinity
  for (let i = 0; i < text.textContent!.length; i++) {
    const range = document.createRange()
    range.setStart(text, i)
    range.setEnd(text, i + 1)
    const { top, height } = range.getBoundingClientRect()
    if (height && top > last + height / 2) {
      last = top
      lines.push("")
    }
    lines[lines.length - 1] += text.textContent![i]
  }
  return lines.map((line) => line.trim())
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
const BOARDS = [SIZES.presenter, SIZES.display, { width: 1024, height: 768 }, { width: 960, height: 540 }]

for (const viewport of BOARDS) {
  for (const audience of ["presenter", "display"] as const) {
    test(`Beamertafeln für ${audience} bei ${sizeOf(viewport)}`, async ({ page }) => {
      const title = "Schweizer Geografie"
      const tag = `${audience}-${sizeOf(viewport)}`
      let push: Parameters<NonNullable<Ansicht["act"]>>[1]["receive"] = async () => {}
      await open(page, { ...ansicht("12"), audience, settle: 250, act: async (_, game) => { push = game.receive } }, "", viewport)
      const heading = page.getByRole("heading", { name: title })
      await shoot(page, `titel-${tag}`)
      await expect(heading).toBeInViewport({ ratio: 1 })
      expect(await smallestType(heading)).toBeCloseTo(Math.min(viewport.height * .12, viewport.width * .07), 0)
      await expectFigure(page.getByTestId("start-figure"), [heading])
      // Nobody saw this start from the lobby: Zoo is there and stands still.
      await expect(page.locator(".figure-plays")).toHaveCount(0)

      // Späteinstieg erhält das Startsignal womöglich nicht mehr, aber den nächsten Tick.
      await push(EVENTS.GAME.COOLDOWN, 2)
      const number = page.getByTestId("start-countdown")
      await expect(number).toHaveText("2")
      await expect(number).toBeInViewport({ ratio: 1 })
      await page.waitForTimeout(250)
      await shoot(page, `countdown-${tag}`)
      const wanted = Math.min(viewport.height * .72, viewport.width * .4)
      // The toolbar of the host has two rows in a low window. There the digit follows the board.
      if (audience === "presenter" && viewport.height === 540) expect(await smallestType(number)).toBeLessThan(wanted - 5)
      else expect(await smallestType(number)).toBeCloseTo(wanted, 0)
      await expectDigitFits(heading, number)

      await push(EVENTS.GAME.UPDATE_QUESTION, { current: 1, total: 6 })
      await push(EVENTS.GAME.STATUS, { name: "SHOW_PREPARED", data: { questionNumber: 1, totalAnswers: 4, type: "choice" } })
      const progress = page.getByRole("heading", { name: /^Frage 1/ })
      await expect(progress).toBeInViewport({ ratio: 1 })
      await page.waitForTimeout(700)
      await shoot(page, `vorschau-${tag}`)
      await expect(progress).toHaveText("Frage 1 von 6")
      await expect(page.getByText(quizz.type.choice, { exact: true })).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId("start-figure")).toHaveCount(0)
      await expect(page.getByRole("timer")).toHaveCount(0)
      const edge = page.locator(".stage-board-below")
      const previewEdge = (await box(edge)).y
      await push(EVENTS.GAME.STATUS, { name: "SHOW_QUESTION", data: { question: "Welche Stadt?", cooldown: 0 } })
      await expect(page.getByTestId("question-text")).toBeVisible()
      expect(previewEdge).toEqual((await box(edge)).y)
      await expect(page.getByRole("timer")).toHaveCount(0)
    })
  }
}

for (const [name, settings] of [
  ["aus", { characterMode: "off" }],
  ["reduziert", { characterMode: "reduced" }],
  ["logo", { logo: "/theme/school.svg" }],
] as const) {
  for (const audience of ["presenter", "display"] as const) {
    test(`Beamertafeln für ${audience} mit Figuren «${name}»`, async ({ page }) => {
      let push: Parameters<NonNullable<Ansicht["act"]>>[1]["receive"] = async () => {}
      await open(page, { ...ansicht("11"), audience, act: async (_, game) => { push = game.receive } }, "", BOARDS[0])
      await push(EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, ...settings })
      await push(EVENTS.GAME.UPDATE_QUESTION, { current: 1, total: 6 })
      const start = { name: "SHOW_START", data: { subject: "Schweizer Geografie", time: 3 } }
      const views = [
        ["titel", EVENTS.GAME.STATUS, start, "start-figure", "Schweizer Geografie"],
        ["countdown", EVENTS.GAME.COOLDOWN, 2, undefined, "Schweizer Geografie"],
        ["vorschau", EVENTS.GAME.STATUS, { name: "SHOW_PREPARED", data: { questionNumber: 1, totalAnswers: 4, type: "choice" } }, undefined, "Frage 1 von 6"],
        ["pause", EVENTS.GAME.STATUS, { name: "PAUSED", data: {} }, "stage-pause-figure", game.pause.paused],
      ] as const
      for (const [view, event, data, id, title] of views) {
        await push(event, data)
        const heading = page.getByRole("heading", { name: title })
        for (const viewport of BOARDS) {
          await page.setViewportSize(viewport)
          await expect(heading).toBeInViewport({ ratio: 1 })
          await page.waitForTimeout(700)
          await shoot(page, `${view}-${name}-${audience}-${sizeOf(viewport)}`)
          if (name === "reduziert" && id) await expectFigure(page.getByTestId(id), [heading])
          else await expect(page.locator('[data-testid$="-figure"]')).toHaveCount(0)
          await expect(page.locator(".figure-plays")).toHaveCount(0)
        }
      }
    })
  }

  test(`Wartender Beamer mit Figuren «${name}»`, async ({ page }) => {
    await open(page, { ...ansicht("76"), act: (_, { receive }) => receive(EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, ...settings }) })
    const heading = page.getByRole("heading", { name: paired.waitingForGame })
    for (const viewport of BOARDS) {
      await page.setViewportSize(viewport)
      await expect(heading).toBeInViewport({ ratio: 1 })
      await page.waitForTimeout(250)
      await shoot(page, `wartet-${name}-display-${sizeOf(viewport)}`)
      if (name === "reduziert") await expectFigure(page.getByTestId("stage-waiting-figure"), [heading])
      else await expect(page.getByTestId("stage-waiting-figure")).toHaveCount(0)
      await expect(page.locator(".figure-plays")).toHaveCount(0)
      // Without a figure the ring says that something is going on.
      const ring = page.locator("section span:has(> .animate-loader)")
      if (name === "reduziert") await expect(ring).toHaveCount(0)
      else {
        await expect(ring).toBeInViewport({ ratio: 1 })
        expect((await box(ring)).x).toBeGreaterThanOrEqual((await box(heading)).right)
      }
    }
  })
}

test("Neben der Figur bricht kein Wort, in keiner Sprache mit Leerzeichen", async ({ context }) => {
  test.setTimeout(120_000)
  for (const language of ["de", "en", "es", "fr", "it"]) {
    for (const [view, id] of [[ansicht("47a"), "stage-pause-figure"], [{ ...ansicht("76"), shows: "h1" }, "stage-waiting-figure"]] as const) {
      const page = await context.newPage()
      // 4:3 leaves the words the least room.
      await open(page, view, "", BOARDS[2], language)
      await shoot(page, `${view.id}-${language}-1024x768`)
      const heading = page.locator("h1, h2").first()
      await expectFigure(page.getByTestId(id), [heading])
      expect((await linesOf(heading)).join(" ")).toBe((await heading.textContent())!)
      await page.close()
    }
  }
})

for (const audience of ["presenter", "display"] as const) {
  test(`Ein langer Titel lässt für ${audience} die Figur und die Zahl stehen`, async ({ page }) => {
    const subject = "Naturwissenschaften und Technik im 21. Jahrhundert, Wiederholung vor der Prüfung"
    let push: Parameters<NonNullable<Ansicht["act"]>>[1]["receive"] = async () => {}
    await open(page, { ...ansicht("12"), audience, data: { time: 3, subject }, settle: 250, act: async (_, game) => { push = game.receive } })
    const heading = page.getByRole("heading", { name: subject })
    const number = page.getByTestId("start-countdown")
    for (const view of ["titel", "countdown"]) {
      if (view === "countdown") await push(EVENTS.GAME.COOLDOWN, 2)
      for (const viewport of BOARDS) {
        await page.setViewportSize(viewport)
        await page.waitForTimeout(250)
        await shoot(page, `${view}-lang-${audience}-${sizeOf(viewport)}`)
        await expect(heading).toBeInViewport({ ratio: 1 })
        expect(await smallestType(heading)).toBeGreaterThanOrEqual(26)
        if (view === "titel") await expectFigure(page.getByTestId("start-figure"), [heading])
        else await expectDigitFits(heading, number)
      }
    }
  })
}

test("A start seen from the lobby plays one flag gesture and the start signal removes it", async ({ page }) => {
  let push: Parameters<NonNullable<Ansicht["act"]>>[1]["receive"] = async () => {}
  await open(page, { ...ansicht("11"), act: async (_, game) => { push = game.receive } }, "", SIZES.presenter)
  const start = { name: "SHOW_START", data: { subject: "Schweizer Geografie", time: 3 } }
  await push(EVENTS.GAME.STATUS, start)
  const art = page.getByTestId("start-figure")
  const flag = art.locator(".figure-flag")
  await expect(flag).toHaveCSS("animation-name", "figure-flag")
  await expect(flag).toHaveCSS("animation-iteration-count", "1")
  const first = await flag.elementHandle()
  await push(EVENTS.GAME.STATUS, start)
  expect(await flag.evaluate((element, previous) => element === previous, first)).toBe(true)
  await push(EVENTS.GAME.START_COOLDOWN)
  await expect(page.getByTestId("start-countdown")).toHaveText("3")
  await expect(art).toHaveCount(0)
})

for (const viewport of [SIZES.player, { width: 360, height: 640 }]) {
  test(`Handy behält bei ${sizeOf(viewport)} den Titel neben der Zahl`, async ({ page }) => {
    let push: Parameters<NonNullable<Ansicht["act"]>>[1]["receive"] = async () => {}
    await open(page, {
      ...ansicht("12"), audience: "player", shows: '[data-testid="start-subject"]',
      data: { time: 3, subject: "Schweizer Geografie", questionCount: 12 },
      act: async (_, game) => { push = game.receive },
    }, "", viewport)
    const board = page.locator("[data-phone-board]")
    const title = board.getByTestId("start-subject")
    const number = board.locator("h1 + span")
    await expect(title).toBeInViewport({ ratio: 1 })
    await expect(number).toBeInViewport({ ratio: 1 })
    await expect(number).toHaveText("3", { useInnerText: true })
    await shoot(page, `titel-handy-${sizeOf(viewport)}`)
    await push(EVENTS.GAME.START_COOLDOWN)
    await shoot(page, `countdown-handy-${sizeOf(viewport)}`)
    await push(EVENTS.GAME.COOLDOWN, 2)
    await expect(number).toHaveText("2", { useInnerText: true })
    await expect(title).toBeInViewport({ ratio: 1 })
  })
}

for (const [language, messages, types] of [["fr", frGame, frQuizz], ["zh", zhGame, zhQuizz]] as const) {
  test(`Vorschau in ${language} mit allen Angaben und ohne Zeitbalken`, async ({ page }) => {
    await open(page, { ...ansicht("14"), audience: "display" }, "", BOARDS[3], language)
    const heading = messages.hud.questionOf.replace("{{current}}", "2").replace("{{total}}", "6")
    const label = types.type.choice
    await expect(page.getByRole("heading", { name: heading })).toBeInViewport({ ratio: 1 })
    await expect(page.getByText(label, { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole("timer")).toHaveCount(0)
    expect(await findings(page, true, [heading, label])).toEqual([])
  })
}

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
  for (const viewport of view.id.startsWith("76") ? BOARDS : [SIZES.presenter, SIZES.display]) {
    test(`${view.name} ist bei ${sizeOf(viewport)} aus der letzten Reihe lesbar`, async ({ page }) => {
      await open(page, view, "", viewport)
      await shoot(page, `${view.id}-${sizeOf(viewport)}`)
      const text = page.getByText(onGround, { exact: true })
      await expectSceneGround(text)
      if (view.id.startsWith("76")) {
        const heading = page.getByRole("heading", { name: onGround })
        await expect(heading).toBeInViewport({ ratio: 1 })
        await expectFigure(page.getByTestId("stage-waiting-figure"), [heading])
        expect(await linesOf(heading)).toEqual(["Warten auf", "den\u00a0Spielstart\u00a0…"])
      }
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

for (const viewport of BOARDS) {
  test(`Pause ist bei ${sizeOf(viewport)} am Beamer und bei der Lehrperson lesbar`, async ({ page, context }) => {
    for (const [id, tab] of [["47b", page], ["47a", await context.newPage()]] as const) {
      await open(tab, ansicht(id), "", viewport)
      await shoot(tab, `${id}-${sizeOf(viewport)}`)
      const heading = tab.getByRole("heading", { name: game.pause.paused })
      // A classic game pauses on the night itself: no card, and the drawing instead of the landscape.
      await expectSceneGround(heading)
      await expect(heading).toBeInViewport({ ratio: 1 })
      await expect(tab.locator(".landscape")).toHaveCount(0)
      // The restored pause shows a still beside the text.
      const words = id === "47a" ? tab.getByTestId("resume-game") : tab.getByText(game.pause.resumeHint, { exact: true })
      await expectFigure(tab.getByTestId("stage-pause-figure"), [heading, words])
      await expect(tab.locator(".figure-plays")).toHaveCount(0)
      expect(await smallestType(heading)).toBeCloseTo(Math.min(viewport.height * .12, viewport.width * .07), 0)
      const resume = tab.getByTestId("resume-game")
      if (id === "47a") {
        await expect(resume).toBeInViewport({ ratio: 1 })
        expect((await box(resume)).height).toBeGreaterThanOrEqual(56)
        const label = Math.min(viewport.height * .034, viewport.width * .0191)
        expect(await smallestType(resume)).toBeGreaterThanOrEqual(label)
        await expect(resume).toHaveCSS("background-color", "rgb(255, 229, 119)")
      } else {
        await expect(resume).toHaveCount(0)
      }
      expect(await findings(tab, true, ansicht(id).content), id).toEqual([])
    }
  })
}

for (const viewport of [SIZES.player, { width: 375, height: 667 }, { width: 440, height: 956 }, { width: 360, height: 640 }, { width: 320, height: 600 }]) {
  test(`Pause steht auf dem Handy bei ${sizeOf(viewport)} über der Landschaft`, async ({ page }) => {
    const { lead, word, description } = game.phone.notices.paused
    await open(page, { ...ansicht("47b"), audience: "player", shows: "h1", content: [description] }, "", viewport)
    await shoot(page, `pause-handy-${sizeOf(viewport)}`)
    const board = page.locator("[data-phone-board]")
    await expect(page.getByRole("heading", { name: `${lead} ${word}` })).toBeInViewport({ ratio: 1 })
    const text = board.getByText(description, { exact: true })
    await expect(text).toBeInViewport({ ratio: 1 })
    await expect(board.getByRole("button")).toHaveCount(0)
    const landscape = await box(page.locator(".landscape"))
    expect((await box(text)).bottom).toBeLessThanOrEqual(landscape.y)
    // Raz and Zoo rest on the lower end of the screen, below the words.
    const figure = await box(page.getByTestId("phone-figure"))
    expect(figure.bottom).toBeCloseTo(landscape.bottom, 0)
    expect(figure.y).toBeGreaterThanOrEqual((await box(text)).bottom)
    expect(await smallestType(board)).toBeGreaterThanOrEqual(PHONE_PX)
    expect(await findings(page, false, [description])).toEqual([])
  })
}

for (const viewport of [SIZES.display, SIZES.presenter, SIZES.player]) {
  test(`Seite nicht gefunden füllt ${sizeOf(viewport)} mit einer Tafel`, async ({ page }) => {
    await open(page, ansicht("78"), "", viewport)
    await shoot(page, `78-${sizeOf(viewport)}`)
    const board = page.locator("[data-phone-board]")
    // From 768px on the board is a column in the middle, on a ground of its own colour.
    const width = Math.min(viewport.width, 768)
    const left = (viewport.width - width) / 2
    expect(await board.boundingBox()).toEqual({ x: left, y: 0, width, height: viewport.height })
    const paint = (el: Element) => getComputedStyle(el).backgroundColor
    expect(await board.locator("..").evaluate(paint)).toBe(await board.locator(".phone-board-above").evaluate(paint))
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
        expect(x).toBeCloseTo(left + 1.25 * rem)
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
