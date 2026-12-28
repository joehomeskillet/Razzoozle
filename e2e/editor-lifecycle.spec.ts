import { randomUUID } from "node:crypto"
import {
  test as base,
  expect,
  type Dialog,
  type Page,
  type WebSocketRoute,
} from "@playwright/test"
import {
  answerField,
  button,
  chooseType,
  cleanCatalog,
  cleanQuizzes,
  editQuiz,
  fillChoice,
  login,
  newQuiz,
  openSavedQuiz,
  questionField,
  quizListPath,
  saveButton,
  saveQuiz,
  searchCatalog,
  searchQuizzes,
  showArchive,
  slide,
  titleField,
  typeTrigger,
} from "./helpers/editor"

const sentenceField = (page: Page) =>
  page.getByPlaceholder(/^Gib den korrekten Satz ein/)

async function fillSentence(page: Page) {
  await chooseType(page, "Satzbau")
  await questionField(page).fill("Welcher Satz ist richtig?")
  await sentenceField(page).fill("Der Hund rennt.")
  await button(page, "In Bausteine teilen").click()
  await expect(
    page.getByPlaceholder("Baustein", { exact: true }).first(),
  ).toHaveValue("Der")
}

const test = base.extend<{
  fixture: {
    title: string
    catalogPrompt: string
    trackCatalogEntry: () => void
  }
}>({
  fixture: async ({ page }, use, testInfo) => {
    await login(page)
    const runId = randomUUID()
    const marker = `T1-${runId}`
    // Keep the accented text within the first ten characters used for the ID.
    const title = testInfo.title.startsWith("01 ")
      ? `T1-Übung Brüche ${runId}`
      : marker
    const catalogPrompt = `${marker}: Katalogfrage`
    let catalogCreated = false
    await use({
      title,
      catalogPrompt,
      trackCatalogEntry: () => {
        catalogCreated = true
      },
    })

    // Failed assertions may leave a dirty editor. Allow teardown to navigate.
    page.on("dialog", (dialog) => dialog.accept())
    await page.context().setOffline(false)
    try {
      if (catalogCreated) await cleanCatalog(page, catalogPrompt)
    } finally {
      await cleanQuizzes(page, title)
    }
  },
})

// Keep login credentials and authenticated traffic out of Playwright artifacts.
test.use({ trace: "off", screenshot: "off", video: "off" })
test.setTimeout(45_000)

base("cleanup accepts an empty quiz list", async ({ page }) => {
  await login(page)
  // Keep the test browser on polling and present an empty quiz list to it.
  await page.routeWebSocket(/\/(?:socket\.io|ws)\/?\?/, (socket) =>
    socket.close(),
  )
  await page.route(
    /\/(?:socket\.io|ws)\/?\?.*transport=polling/,
    async (route) => {
      if (route.request().method() !== "GET") return route.continue()

      const response = await route.fetch()
      const packets = (await response.text()).split("\x1e").map((packet) => {
        if (!packet.startsWith('42["manager:config",')) return packet
        const [event, config] = JSON.parse(packet.slice(2))
        return `42${JSON.stringify([event, { ...config, quizz: [] }])}`
      })
      await route.fulfill({ response, body: packets.join("\x1e") })
    },
  )

  try {
    await cleanQuizzes(page, `T1-${randomUUID()}`)
    await expect(
      page.getByText("Noch kein Quiz erstellt", { exact: true }),
    ).toBeVisible()
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" })
  }
})

base("CSV preview returns focus to the import button on Escape and Cancel", async ({ page }) => {
  await login(page)
  await page.goto(quizListPath)
  const trigger = page.getByTestId("quizz-import-btn")
  const preview = page.getByTestId("quizz-csv-preview")

  for (const close of ["Escape", "Cancel"]) {
    await trigger.press("Enter")
    const choose = preview.getByRole("button", { name: "Datei wählen" })
    await expect(choose).toBeFocused()
    const fileChooser = page.waitForEvent("filechooser")
    await choose.press("Enter")
    await (await fileChooser).setFiles({
      name: "Geografie.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("question,answer1,answer2,correctIndex\nBern?,Ja,Nein,0"),
    })
    await expect(preview.getByRole("textbox")).toHaveValue("Geografie")
    if (close === "Escape") await page.keyboard.press("Escape")
    else await preview.getByRole("button", { name: "Abbrechen", exact: true }).press("Enter")
    await expect(preview).toBeHidden()
    await expect(trigger).toBeFocused()
  }
})

test("01 saves and reopens Übung Brüche", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await fillChoice(page)
  await saveQuiz(page)
  await openSavedQuiz(page, title)
  await expect(questionField(page)).toHaveValue("Was ist die Hälfte von 8?")
})

test("02 two Ctrl+S saves create exactly one quiz", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await fillChoice(page)
  await page.keyboard.press("Control+s")
  await expect(
    page.getByText("Quiz erfolgreich gespeichert", { exact: true }),
  ).toBeVisible()
  await page.keyboard.press("Control+s")
  // Observe the second save's outcome before reading a fresh manager list.
  await expect(saveButton(page)).toBeEnabled()
  await searchQuizzes(page, title)
  await expect(editQuiz(page, title)).toHaveCount(1)
})

test("03 reconnect keeps unsaved questions", async ({
  page,
  context,
  fixture: { title },
}) => {
  let transport: { client: WebSocketRoute; server: WebSocketRoute } | undefined
  // Chromium's offline emulation alone can leave an established WS open.
  await page.routeWebSocket(
    /\/(?:socket\.io|ws)\/?.*transport=websocket/,
    (client) => {
      transport = { client, server: client.connectToServer() }
    },
  )

  await newQuiz(page, title)
  await questionField(page).fill("Erster Entwurf")
  await button(page, "Frage hinzufügen").click()
  await questionField(page).fill("Zweiter Entwurf")
  const editorUrl = page.url()

  const active = transport
  if (!active) throw new Error("The editor did not establish a WebSocket")
  await context.setOffline(true)
  try {
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false)
    await Promise.all([active.client.close(), active.server.close()])
  } finally {
    await context.setOffline(false)
  }

  await expect
    .poll(() => transport !== active, { message: "WebSocket reconnects" })
    .toBe(true)
  await expect(page).toHaveURL(editorUrl)
  await expect(slide(page, 1)).toContainText("Erster Entwurf")
  await expect(slide(page, 2)).toContainText("Zweiter Entwurf")
})

test("04 browser Back asks before leaving a dirty editor", async ({
  page,
  fixture: { title },
}) => {
  await page.goto(quizListPath)
  await page.getByTestId("quizz-create-btn").click()
  await titleField(page).fill(title)
  await questionField(page).fill("Ungespeicherte Frage")
  const editorUrl = page.url()
  let nativePrompt = false
  const onDialog = async (dialog: Dialog) => {
    nativePrompt = dialog.type() === "beforeunload"
    await dialog.dismiss()
  }
  page.on("dialog", onDialog)
  const prompt = page.getByRole("alertdialog", {
    name: "Ungespeicherte Änderungen",
    exact: true,
  })
  try {
    await page.evaluate(() => window.history.back())
    await expect
      .poll(async () => nativePrompt || (await prompt.isVisible()), {
        message: "Browser Back prompts about unsaved changes",
      })
      .toBe(true)
  } finally {
    page.off("dialog", onDialog)
  }
  if (!nativePrompt) {
    await prompt.getByRole("button", { name: "Abbrechen", exact: true }).click()
  }
  await expect(page).toHaveURL(editorUrl)
  await expect(questionField(page)).toHaveValue("Ungespeicherte Frage")
})

test("05 saves a sentence builder converted to choice", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await chooseType(page, "Satzbau")
  await questionField(page).fill("Welcher Satz ist richtig?")
  // Switching an unfinished sentence should discard its empty word chunks.
  await chooseType(page, "Auswahl")
  await answerField(page, "A").fill("Rennt Hund der.")
  await answerField(page, "B").fill("Der Hund rennt.")
  await button(page, "Antwort B als richtig markieren").click()
  await saveQuiz(page)
  await openSavedQuiz(page, title)
  await expect(typeTrigger(page)).toHaveText("Auswahl")
  await expect(answerField(page, "B")).toHaveValue("Der Hund rennt.")
  await expect(button(page, "Antwort B als richtig markieren")).toHaveAttribute(
    "aria-pressed",
    "true",
  )
})

test("06 reselecting the same type keeps its content", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await fillSentence(page)
  await chooseType(page, "Satzbau")
  await expect(questionField(page)).toHaveValue("Welcher Satz ist richtig?")
  const chunks = page.getByPlaceholder("Baustein", { exact: true })
  await expect(chunks).toHaveCount(3)
  await expect(chunks.nth(0)).toHaveValue("Der")
  await expect(chunks.nth(1)).toHaveValue("Hund")
  await expect(chunks.nth(2)).toHaveValue("rennt.")
})

test("07 editing an archived quiz keeps it archived", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await fillChoice(page)
  await saveQuiz(page)
  await searchQuizzes(page, title)
  await expect(editQuiz(page, title)).toBeVisible()
  await button(page, "Weitere Optionen").click()
  await page.getByRole("menuitem", { name: "Archivieren", exact: true }).click()
  await showArchive(page)
  await expect(button(page, "Wiederherstellen")).toBeVisible()
  await editQuiz(page, title).click()
  await questionField(page).fill("Bearbeitete Archivfrage")
  await saveQuiz(page)
  await searchQuizzes(page, title)
  await expect(
    editQuiz(page, title),
    "Quiz should be absent from the active list",
  ).toHaveCount(0)
  await showArchive(page)
  await expect(button(page, "Wiederherstellen")).toBeVisible()
  await editQuiz(page, title).click()
  await expect(questionField(page)).toHaveValue("Bearbeitete Archivfrage")
})

test("08 a missing quiz link offers a way back", async ({
  page,
  fixture: { title },
}) => {
  await page.goto(`/manager/quizz/${title.toLowerCase()}`)
  await expect(
    page.getByText(/^(Quiz nicht gefunden|Kein Quiz gefunden)\.?$/),
  ).toBeVisible()
  const backName =
    /^(Zurück(?: (?:zur Quizliste|zu den Quizzen|zur Übersicht))?|Schliessen)$/
  await page
    .getByRole("link", { name: backName })
    .or(page.getByRole("button", { name: backName }))
    .click()
  await expect(page).toHaveURL(/\/manager(?:\/config(?:\/quiz)?)?\/?$/)
})

test("09 deleting one slide keeps the other selected questions", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await questionField(page).fill("Einzeln löschen")
  for (const prompt of ["Auswahl A", "Behalten", "Auswahl B"]) {
    await button(page, "Frage hinzufügen").click()
    await questionField(page).fill(prompt)
  }
  await slide(page, 2).click({ modifiers: ["Control"] })
  await slide(page, 4).click({ modifiers: ["Control"] })
  await expect(slide(page, 2)).toHaveAttribute("aria-pressed", "true")
  await expect(slide(page, 4)).toHaveAttribute("aria-pressed", "true")
  // Only the open card and the one with the keyboard focus show their actions.
  await slide(page, 1).focus()
  await slide(page, 1).locator("..").getByRole("button", { name: "Frage löschen" }).click()
  await expect(page.getByRole("alertdialog")).toContainText("Frage 1 «Einzeln löschen» löschen?")
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Löschen", exact: true })
    .click()
  await expect(slide(page, 1)).toContainText("Auswahl A")
  await expect(slide(page, 3)).toContainText("Auswahl B")
  await expect(slide(page, 1)).toHaveAttribute("aria-pressed", "true")
  await expect(slide(page, 3)).toHaveAttribute("aria-pressed", "true")
  await expect(slide(page, 2)).not.toHaveAttribute("aria-pressed", "true")
})

test("10 catalog picker loads a known entry", async ({ page, fixture }) => {
  const { title, catalogPrompt, trackCatalogEntry } = fixture
  await newQuiz(page, title)
  await fillChoice(page, catalogPrompt)
  await button(page, "Antwort D entfernen").click()
  await button(page, "Antwort C entfernen").click()
  await button(page, "Frage 1 in Katalog speichern").click()
  trackCatalogEntry()
  await expect(
    page.getByText("Frage im Katalog gespeichert", { exact: true }),
  ).toBeVisible()
  await button(page, "Schliessen").click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Verwerfen", exact: true })
    .click()
  const panel = await searchCatalog(page, catalogPrompt)
  await expect(panel.getByText(catalogPrompt, { exact: true })).toBeVisible()

  await newQuiz(page, title)
  await button(page, "Aus Katalog").click()
  const picker = page.getByRole("dialog", {
    name: "Frage aus Katalog wählen",
    exact: true,
  })
  await picker
    .getByRole("textbox", { name: "Suchen", exact: true })
    .fill(catalogPrompt)
  await expect(picker.getByText(catalogPrompt, { exact: true })).toBeVisible()
  await picker
    .getByRole("button", { name: "Einfügen", exact: true })
    .click()
  await expect(picker).toBeHidden()
  await expect(questionField(page)).toHaveValue(catalogPrompt)
})

test("11 vocabulary generation leaves the following question intact", async ({
  page,
  fixture: { title },
}) => {
  // Enable the class-gated editor option for this browser's config only.
  // The server's settings and the actual question editor stay untouched.
  const enableClasses = (packet: string) => {
    if (!packet.startsWith('42["manager:config",')) return packet
    const [event, config] = JSON.parse(packet.slice(2))
    return `42${JSON.stringify([event, { ...config, klassenEnabled: true }])}`
  }
  let socketReady = false
  await page.routeWebSocket(
    /\/(?:socket\.io|ws)\/?.*transport=websocket/,
    (client) => {
      const server = client.connectToServer()
      client.onMessage((message) => {
        server.send(message)
        if (message === "5") socketReady = true
      })
      server.onMessage((message) => {
        if (typeof message === "string" && message.startsWith("40"))
          socketReady = true
        client.send(
          typeof message === "string" ? enableClasses(message) : message,
        )
      })
    },
  )
  // Enter the editor after the polling-to-WebSocket upgrade, so its own
  // configuration request uses the routed socket.
  await page.goto(quizListPath)
  await expect
    .poll(() => socketReady, {
      message: "Editor socket upgrades to WebSocket",
      // A routed WebSocket can miss the server's flush of the open poll. The
      // upgrade then waits for the next ping, about ten seconds later.
      timeout: 20_000,
    })
    .toBe(true)
  await page.getByTestId("quizz-create-btn").click()
  await titleField(page).fill(title)
  await chooseType(page, "Vokabelliste")
  await button(page, "Frage hinzufügen").click()
  await fillChoice(page, "Nachfolgende Frage")
  await slide(page, 1).click()
  await page.getByPlaceholder("Wort", { exact: true }).fill("Hund")
  await page.getByPlaceholder("Übersetzung", { exact: true }).fill("dog")
  await button(page, "Fragen erstellen").click()
  const slides = page.getByRole("button", { name: /^Frage \d+$/ })
  await expect(slides.filter({ hasText: "Hund" })).toHaveCount(1)
  const following = slides.filter({ hasText: "Nachfolgende Frage" })
  await expect(following).toHaveCount(1)
  await following.click()
  await expect(answerField(page, "A")).toHaveValue("4")
})

test("12 solo accepts the correct half-step slider answer", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await chooseType(page, "Zahl schätzen")
  await questionField(page).fill("Welche Zahl liegt zwischen 1 und 2?")
  for (const [name, value] of Object.entries({
    "Kleinster Wert": "0",
    "Grösster Wert": "4",
    "Richtige Zahl": "1.5",
    Schrittweite: "0.5",
  })) {
    await page.getByRole("spinbutton", { name, exact: true }).fill(value)
  }
  await saveQuiz(page)
  await openSavedQuiz(page, title)
  const popup = page.waitForEvent("popup")
  await button(page, "Probe spielen").click()
  const solo = await popup
  await solo
    .getByRole("textbox", { name: "Dein Name", exact: true })
    .fill("E2E T1")
  await button(solo, "Spiel starten").click()
  const slider = solo.getByRole("slider", { name: "Antwort", exact: true })
  await slider.press("Home")
  for (let step = 0; step < 3; step++) await slider.press("ArrowRight")
  await expect(slider).toHaveValue("1.5")
  const result = solo.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/check-answer"),
  )
  await button(solo, "Bestätigen").click()
  const response = await result
  expect(response.status(), "Solo answer endpoint should accept 1.5").toBe(200)
  expect(await response.json()).toMatchObject({ correct: true })
  await expect(solo.getByText(/^Richtig \+\d+$/)).toBeVisible()
})

test("13 Save stays visible in a 375 px editor", async ({
  page,
  fixture: { title },
}) => {
  await newQuiz(page, title)
  await fillChoice(page)
  await saveQuiz(page)
  await openSavedQuiz(page, title)
  await page.setViewportSize({ width: 375, height: 667 })
  const save = saveButton(page)
  await expect(save).toBeVisible()
  await expect(save).toBeInViewport({ ratio: 1 })
})
