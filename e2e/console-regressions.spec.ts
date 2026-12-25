import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import {
  answerField,
  button,
  login,
  questionField,
  quizListPath,
  searchCatalog,
} from "./helpers/editor"

const consolePath = "/manager/config"
const polling = /\/(?:socket\.io|ws)\/?\?.*transport=polling/
const websocket = /\/(?:socket\.io|ws)\/?\?.*transport=websocket/
const technicalSaveError =
  /error returned from database|safe_id_check|unsupported Unicode escape sequence/i
const catalogSaved = "Frage im Katalog gespeichert"
const catalogSaveFailed = "Frage konnte nicht im Katalog gespeichert werden."
const prefix = () => `CX09-${randomUUID().slice(0, 8)}`

test.use({ trace: "off", screenshot: "off", video: "off" })
test.setTimeout(60_000)
test.beforeEach(async ({ page }) => login(page))

function resultFixture(id: string) {
  const players = [3213, 2858, 898, 1796].map((points, index) => ({
    username: `${id} Kind ${index + 1}`,
    points,
    rank: [1, 2, 4, 3][index],
  }))
  return {
    id,
    subject: `${id} Winterquiz`,
    date: "2026-12-01T12:00:00Z",
    players,
    questions: [
      {
        question: "Welches Tier hält Winterschlaf?",
        answers: ["Igel", "Fuchs"],
        solutions: [0],
        time: 20,
        cooldown: 5,
        playerAnswers: players.map(({ username }, index) => ({
          playerName: username,
          answerId: index === 2 ? 1 : 0,
        })),
      },
    ],
  }
}

// Replace only the data needed for these UI cases in the authenticated browser.
// Neither seeded rows nor changes to class-mode availability reach the demo.
async function consoleFixtures(
  page: Page,
  {
    quizzes,
    classes,
    result,
  }: {
    quizzes?: string[]
    classes?: string[]
    result?: ReturnType<typeof resultFixture>
  },
) {
  const packet = (event: string, payload: unknown) =>
    `42${JSON.stringify([event, payload])}`
  const rewrite = (message: string) => {
    if (!message.startsWith('42["manager:config",')) return message
    const [event, config] = JSON.parse(message.slice(2))
    return packet(event, {
      ...config,
      ...(quizzes && {
        quizz: quizzes.map((subject) => ({
          id: subject,
          subject,
          questionCount: 1,
        })),
      }),
      ...(classes && { klassenEnabled: true }),
      ...(result && {
        results: [
          {
            id: result.id,
            subject: result.subject,
            date: result.date,
            playerCount: result.players.length,
          },
        ],
      }),
    })
  }

  await page.route(polling, async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    const response = await route.fetch()
    const body = (await response.text()).split("\x1e").map(rewrite).join("\x1e")
    await route.fulfill({ response, body })
  })
  let connected = false
  await page.routeWebSocket(websocket, (client) => {
    const server = client.connectToServer()
    client.onMessage((message) => {
      if (classes && message === '42["class:list"]') {
        client.send(
          packet(
            "class:data",
            classes.map((name, index) => ({
              id: -(index + 1),
              name,
              active: true,
              createdAt: "2026-12-01T12:00:00Z",
            })),
          ),
        )
        return
      }
      if (result && message === packet("results:get", result.id)) {
        client.send(packet("results:data", result))
        return
      }
      server.send(message)
      if (message === "5") connected = true
    })
    server.onMessage((message) => {
      // A direct WebSocket never upgrades. Its namespace connects on it instead.
      if (typeof message === "string" && message.startsWith("40"))
        connected = true
      client.send(typeof message === "string" ? rewrite(message) : message)
    })
  })
  return () =>
    expect
      .poll(() => connected, {
        message: "Manager socket connects over WebSocket",
        // A routed WebSocket can miss the server's flush of the open poll. The
        // upgrade then waits for the next ping, about ten seconds later.
        timeout: 20_000,
      })
      .toBe(true)
}

async function openCatalogForm(page: Page, prompt: string) {
  await page.goto(`${consolePath}/catalog`)
  await button(page, "Neue Frage anlegen").click()
  const form = page.getByRole("dialog", { name: "Neue Frage anlegen" })
  await questionField(page).fill(prompt)
  await answerField(page, "A").fill("Igel")
  await answerField(page, "B").fill("Fuchs")
  await button(page, "Antwort A als richtig markieren").click()
  const removeAnswer = form.getByRole("button", { name: "Antwort entfernen" })
  await removeAnswer.last().click()
  await removeAnswer.last().click()
  return form
}

async function removeCatalogQuestion(page: Page, prompt: string) {
  const panel = await searchCatalog(page, prompt)
  const row = panel.getByTestId(/^catalog-row-/).filter({
    has: page.getByText(prompt, { exact: true }),
  })
  await row
    .getByRole("button", { name: "Aus Katalog entfernen", exact: true })
    .click()
  const confirm = page.getByRole("alertdialog", {
    name: "Aus Katalog entfernen",
    exact: true,
  })
  await confirm.getByRole("button", { name: "Löschen", exact: true }).click()
  await expect(row).toHaveCount(0)
}

// Toasts carry no role of their own; the Toaster around them is the live region.
function saveStatus(page: Page) {
  return page
    .locator('[aria-live="polite"]')
    .getByText(
      new RegExp(`Frage .*gespeichert|${technicalSaveError.source}`, "i"),
    )
}

test("P44 persists a catalog question containing an umlaut", async ({
  page,
}) => {
  const prompt = `${prefix()} Welches Tier hält Winterschlaf?`
  const form = await openCatalogForm(page, prompt)
  await form.getByRole("button", { name: "Speichern", exact: true }).click()
  let saved = false
  try {
    const status = saveStatus(page)
    await expect(
      status,
      "The catalog reports the outcome of saving",
    ).toBeVisible()
    const message = await status.innerText()
    saved = message === catalogSaved
    expect(message, "The umlaut question saves successfully").toBe(catalogSaved)
    await expect(form).toBeHidden()
    const panel = await searchCatalog(page, prompt)
    await expect(panel.getByText(prompt, { exact: true })).toBeVisible()
  } finally {
    if (saved || (await form.isHidden())) {
      await removeCatalogQuestion(page, prompt)
    }
  }
})

test("P46 translates a catalog save failure and preserves the input", async ({
  page,
}) => {
  const prompt = `${prefix()} Welche Antwort ist richtig?`
  const form = await openCatalogForm(page, prompt)
  // A NUL in a tag exercises the storage failure independently of slug creation.
  const tag = form.getByRole("textbox", { name: "Schlagwörter", exact: true })
  await tag.fill("Winter\u0000Frage")
  await expect(tag).toHaveValue("Winter\u0000Frage")
  await form.getByRole("button", { name: "Speichern", exact: true }).click()
  let saved = false
  try {
    const status = saveStatus(page)
    await expect(
      status,
      "The catalog reports the outcome of the rejected save",
    ).toBeVisible()
    const message = await status.innerText()
    saved = message === catalogSaved
    expect
      .soft(message, "The save failure is translated without database details")
      .toBe(catalogSaveFailed)
    await expect(
      status.locator('xpath=ancestor-or-self::*[@aria-hidden="true"]'),
      "The open dialog does not hide the message from screen readers",
    ).toHaveCount(0)
    await expect(form).toBeVisible()
    await expect(questionField(page)).toHaveValue(prompt)
    await expect(tag).toHaveValue("Winter\u0000Frage")
  } finally {
    if (saved || (await form.isHidden())) {
      await removeCatalogQuestion(page, prompt)
    }
  }
})

test("P47 shows why the start button is disabled", async ({ page }) => {
  const quiz = `${prefix()} Winterquiz`
  await consoleFixtures(page, { quizzes: [quiz] })
  await page.goto(`${consolePath}/play`)
  await expect(page.getByText(quiz, { exact: true })).toBeVisible({
    timeout: 30_000,
  })
  const start = page.locator('button[data-action-key="play-start"]')
  await expect(start).toBeDisabled()
  await start.hover()
  await expect
    .poll(
      async () => {
        const reasons = page.getByText("Bitte wähle ein Quiz aus", {
          exact: true,
        })
        return reasons.evaluateAll((nodes) =>
          nodes.some((node) => {
            const box = node.getBoundingClientRect()
            return (
              node.checkVisibility({
                opacityProperty: true,
                visibilityProperty: true,
              }) &&
              box.width > 1 &&
              box.height > 1 &&
              box.left >= 0 &&
              box.right <= innerWidth &&
              box.top >= 0 &&
              box.bottom <= innerHeight
            )
          }),
        )
      },
      { message: "The disabled reason is visible on screen" },
    )
    .toBe(true)
})

test.describe("P47 on a 390 px touch screen", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  const reason = "Bitte wähle ein Quiz aus"
  const hint = (page: Page, key: string) =>
    page.locator(`button[data-action-key="${key}"] > span[aria-hidden="true"]`)

  async function expectHintInsideConsole(target: Locator) {
    await expect(target).toHaveText(reason)
    // toBeVisible() ignores opacity, so a transparent hint would pass it.
    await expect
      .poll(
        () =>
          target.evaluate((node) =>
            node.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            }),
          ),
        { message: "The reason is visible and not transparent" },
      )
      .toBe(true)
    const fits = await target.evaluate((node) => {
      const shell = node.closest(".console-shell")!.getBoundingClientRect()
      const box = node.getBoundingClientRect()
      return (
        box.width > 1 &&
        box.height > 1 &&
        node.scrollWidth <= node.clientWidth &&
        box.left >= Math.max(0, shell.left) &&
        box.right <= Math.min(innerWidth, shell.right) &&
        box.top >= Math.max(0, shell.top) &&
        box.bottom <= Math.min(innerHeight, shell.bottom)
      )
    })
    expect(fits, "The console does not cut off the reason").toBe(true)
  }

  test.beforeEach(async ({ page }) => {
    const quiz = `${prefix()} Winterquiz`
    // The console slides in otherwise and a forced tap would not wait for it.
    await page.emulateMedia({ reducedMotion: "reduce" })
    await consoleFixtures(page, { quizzes: [quiz] })
    await page.goto(`${consolePath}/play`)
    await expect(page.getByText(quiz, { exact: true })).toBeVisible()
  })

  test("shows one full reason per tap and closes it outside or with Escape", async ({
    page,
  }) => {
    // Playwright waits for enabled targets; aria-disabled needs force to be tapped.
    const tap = (key: string) =>
      page.locator(`button[data-action-key="${key}"]`).tap({ force: true })
    await tap("play-start")
    await expectHintInsideConsole(hint(page, "play-start"))

    await tap("play-copy")
    await expectHintInsideConsole(hint(page, "play-copy"))
    await expect(hint(page, "play-start")).toBeHidden()

    await page.getByRole("heading", { level: 1 }).tap()
    await expect(hint(page, "play-copy")).toBeHidden()

    await tap("play-start")
    await expect(hint(page, "play-start")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(hint(page, "play-start")).toBeHidden()
  })

  test("shows the full reason on keyboard focus and hides it on blur", async ({
    page,
  }) => {
    await page.locator('button[data-action-key="play-options"]').focus()
    await page.keyboard.press("Tab")
    await expect(
      page.locator('button[data-action-key="play-start"]'),
    ).toBeFocused()
    await expectHintInsideConsole(hint(page, "play-start"))
    await expect(hint(page, "play-options")).toBeHidden()

    await page.keyboard.press("Shift+Tab")
    await expect(hint(page, "play-start")).toBeHidden()
  })
})

test("P48 asks before copying a public result link", async ({ page }) => {
  const result = resultFixture(prefix())
  await consoleFixtures(page, { result })
  await page.addInitScript(() => {
    let text = ""
    Object.defineProperty(navigator, "clipboard", {
      value: {
        readText: async () => text,
        writeText: async (value: string) => {
          text = value
        },
      },
    })
  })
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())

  await page.goto(`${consolePath}/results`)
  await expect(page.getByText(result.subject, { exact: true })).toBeVisible()
  const share = button(page, "Link teilen")
  await share.click()
  expect(
    await clipboard(),
    "Opening the share action must not copy the link",
  ).toBe("")
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText(
    "Alle mit diesem Link sehen Namen und Punkte, ohne Anmeldung.",
  )
  await dialog.getByRole("button", { name: "Abbrechen", exact: true }).click()
  expect(await clipboard(), "Cancelling must not copy the link").toBe("")
  await expect(share).toBeFocused()

  await share.click()
  await dialog
    .getByRole("button", { name: "Link kopieren", exact: true })
    .click()
  await expect.poll(clipboard).toBe(new URL(`/r/${result.id}`, page.url()).href)
  await expect(page.getByText("Link kopiert", { exact: true })).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(share).toBeFocused()
})

test("P49 previews five quiz titles and counts the remaining selection", async ({
  page,
}) => {
  const id = prefix()
  const quizzes = Array.from(
    { length: 7 },
    (_, index) => `${id} Quiz ${index + 1}`,
  )
  await consoleFixtures(page, { quizzes })
  await page.goto(quizListPath)
  await expect(
    page.getByRole("checkbox", {
      name: new RegExp(`${id} Quiz [1-7].* auswählen$`),
    }),
  ).toHaveCount(7)
  await page
    .getByRole("checkbox", { name: "Alle auswählen", exact: true })
    .check()
  await button(page, "Ausgewählte löschen").click()
  const dialog = page.getByRole("alertdialog", { name: "Quizze löschen" })
  await expect(dialog).toBeVisible()
  const preview = await dialog.innerText()
  for (const title of quizzes.slice(0, 5)) {
    expect(
      preview,
      "The dialog previews the first five selected quiz titles",
    ).toContain(title)
  }
  for (const title of quizzes.slice(5)) {
    expect(preview).not.toContain(title)
  }
  expect(preview).toContain("und 2 weitere")
  await dialog.getByRole("button", { name: "Abbrechen", exact: true }).click()
})

test("P25/P26 names the total and sorts result rows by descending total points", async ({
  page,
}) => {
  const result = resultFixture(prefix())
  const waitForSocket = await consoleFixtures(page, { result })
  await page.goto(`${consolePath}/results`)
  await waitForSocket()
  await page
    .getByRole("button", { name: /^Ergebnis für .+ öffnen$/ })
    .filter({ has: page.getByText(result.subject, { exact: true }) })
    .click()
  const table = page.getByRole("table")
  await expect(table).toBeVisible()
  const headers = table.getByRole("columnheader")
  const rows = table.getByRole("row").filter({ has: page.getByRole("cell") })
  expect
    .soft(
      (await headers.last().innerText()).trim(),
      "P25 labels the total points column",
    )
    .toMatch(/^Gesamtpunkte$/i)
  await expect(rows, "All four players are listed").toHaveCount(4)
  const points = await rows.evaluateAll((elements) =>
    elements.map((row) => row.lastElementChild?.textContent?.trim()),
  )
  expect(points, "P26 sorts totals in descending order").toEqual([
    "3213",
    "2858",
    "1796",
    "898",
  ])
})

test("P53 explains unavailable AI keys without exposing the variable name", async ({
  page,
}) => {
  try {
    await page.goto(`${consolePath}/profile`)
    const notice = page.getByText(
      "Eigene Schlüssel sind auf dieser Instanz nicht eingerichtet. Du musst nichts tun.",
      { exact: true },
    )
    const rawError = page.getByText(/AI_KEY_ENCRYPTION_KEY/)
    await expect(
      notice.or(rawError).first(),
      "The profile reports that own keys are unavailable",
    ).toBeVisible()
    expect(
      await rawError.count(),
      "The profile leaks no environment variable name",
    ).toBe(0)
    await expect(notice).toBeVisible()
  } finally {
    // The profile heading contains the login name. Exclude it from error snapshots.
    await page.close()
  }
})

async function expectTitleFits(title: Locator) {
  await expect(title).toBeVisible()
  await title.scrollIntoViewIfNeeded()
  const fits = await title.evaluate(async (node) => {
    await document.fonts.ready
    const text = node.lastChild
    if (
      !(text instanceof Text) ||
      !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    ) {
      return false
    }
    const suffix = document.createRange()
    suffix.setStart(text, text.length - 2)
    suffix.setEnd(text, text.length)
    const textBox = suffix.getBoundingClientRect()
    const titleBox = node.getBoundingClientRect()
    return (
      textBox.width > 0 &&
      textBox.height > 0 &&
      textBox.right <= Math.min(titleBox.right, innerWidth) + 1 &&
      textBox.left >= Math.max(0, titleBox.left) - 1 &&
      textBox.top >= Math.max(0, titleBox.top) - 1 &&
      textBox.bottom <= Math.min(titleBox.bottom, innerHeight) + 1
    )
  })
  expect
    .soft(
      fits,
      `The distinguishing suffix of ${await title.innerText()} fits inside the row title`,
    )
    .toBe(true)
}

for (const { tab, label, kind } of [
  { tab: "quiz", label: "Quiz", kind: "Mathequiz" },
  { tab: "classes", label: "Klassen", kind: "Testklasse" },
]) {
  test(`P51 distinguishes two ${tab} titles at 390 px`, async ({ page }) => {
    // Fixed, because a random id is sometimes wider than the 114 px title column.
    // It then breaks at its hyphen and needs a third line, which D13 clips.
    const id = "CX09-ba189110"
    const titles = [`${id} ${kind} 3a`, `${id} ${kind} 3b`]
    await page.setViewportSize({ width: 390, height: 844 })
    const waitForSocket = await consoleFixtures(
      page,
      tab === "quiz" ? { quizzes: titles } : { classes: titles },
    )
    await page.goto(quizListPath)
    if (tab === "classes") {
      await waitForSocket()
      await button(page, "Navigation öffnen").click()
      await page.getByRole("tab", { name: label, exact: true }).click()
    }
    const panel = page.getByRole("tabpanel", { name: label, exact: true })
    for (const text of titles) {
      await expectTitleFits(panel.getByText(text, { exact: true }))
    }
  })
}
