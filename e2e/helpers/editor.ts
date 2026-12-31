import { expect, type Page } from "@playwright/test"

export const quizListPath = "/manager/config/play"
export const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true })
export const saveButton = (page: Page) =>
  page.getByRole("button", {
    name: /^Speichern(?: Ungespeicherte Änderungen)?$/,
  })
export const titleField = (page: Page) =>
  page.getByRole("textbox", { name: "Quiz-Titel", exact: true })
export const questionField = (page: Page) =>
  page.getByRole("textbox", { name: "Fragetext", exact: true })
const quizSearchField = (page: Page) =>
  page.getByRole("textbox", { name: "Quiz suchen", exact: true })
export const answerField = (page: Page, letter: string) =>
  page.getByRole("textbox", { name: `Antwort ${letter}`, exact: true })
export const correctMark = (page: Page, letter: string) =>
  page.getByRole("radio", { name: `Antwort ${letter} als richtig markieren`, exact: true })
export const slide = (page: Page, index: number) =>
  button(page, `Frage ${index}`)
export const editQuiz = (page: Page, title: string) =>
  button(page, `«${title}» bearbeiten`)
export const typeTrigger = (page: Page) =>
  page.getByTestId("question-type-trigger")

export async function login(page: Page) {
  const { E2E_BASE_URL, E2E_USER, E2E_PW } = process.env
  if (!E2E_BASE_URL || !E2E_USER || !E2E_PW) {
    throw new Error("E2E_BASE_URL, E2E_USER and E2E_PW are required")
  }

  let status: number | undefined
  try {
    const response = await page.request.post("/api/login", {
      data: { username: E2E_USER, password: E2E_PW },
      timeout: 15_000,
    })
    status = response.status()
    if (!response.ok()) throw new Error("Login rejected")
    const { token, role, username } = await response.json()
    if (typeof token !== "string" || !token)
      throw new Error("Missing session token")

    // Use the production login endpoint and the editor's existing tab session.
    await page.addInitScript(
      ({ origin, session }) => {
        if (window.location.origin !== origin) return
        localStorage.setItem("i18nextLng", "de")
        if (!sessionStorage.getItem("razzoozle_auth_state")) {
          sessionStorage.setItem("razzoozle_auth_state", session)
        }
      },
      {
        origin: new URL(E2E_BASE_URL).origin,
        session: JSON.stringify({ token, role, username }),
      },
    )
  } catch {
    throw new Error(
      `Demo manager login failed (HTTP ${status ?? "unavailable"})`,
    )
  }
}

export async function newQuiz(page: Page, title: string) {
  await page.goto("/manager/quizz")
  await titleField(page).fill(title)
}

export async function fillChoice(
  page: Page,
  prompt = "Was ist die Hälfte von 8?",
) {
  await questionField(page).fill(prompt)
  await answerField(page, "A").fill("4")
  await answerField(page, "B").fill("2")
  await correctMark(page, "A").click()
}

export async function chooseType(page: Page, type: string) {
  await typeTrigger(page).click()
  const option = page
    .getByRole("listbox")
    .getByRole("option", { name: type, exact: true })
  await option.click()
  const confirm = page.getByRole("alertdialog").getByRole("button", {
    name: "Typ wechseln",
    exact: true,
  })
  // The question about lost answers can come a moment later.
  await confirm.or(typeTrigger(page).filter({ hasText: type })).first().waitFor()
  if (await confirm.isVisible()) await confirm.click()
  await expect(typeTrigger(page)).toHaveText(type)
}

/** A new question starts with the choice of its type. */
export async function addQuestion(page: Page, type = "Eine richtige Antwort") {
  await button(page, "Frage hinzufügen").click()
  const types = page.getByRole("listbox")
  await types.getByRole("option", { name: type, exact: true }).click()
  await expect(types).toBeHidden()
}

/** Only the open question and the one under the mouse show their menu. */
export async function questionAction(page: Page, index: number, name: string) {
  await slide(page, index).hover()
  await button(page, `Aktionen für Frage ${index}`).click()
  await page.getByRole("menuitem", { name, exact: true }).click()
}

export async function saveQuiz(page: Page) {
  await saveButton(page).click()
  await expect(
    page.getByText(/^Quiz erfolgreich (gespeichert|aktualisiert)$/),
    "Saving should report success",
  ).toBeVisible()
}

/**
 * Opens the quiz list as if the class mode were on or off, for this browser
 * only. The settings of the server stay untouched. Move on inside the app: a
 * new document would ask for its settings before the routed socket is there.
 */
export async function openQuizListWithClasses(page: Page, klassenEnabled: boolean) {
  const withClasses = (packet: string) => {
    if (!packet.startsWith('42["manager:config",')) return packet
    const [event, config] = JSON.parse(packet.slice(2))
    return `42${JSON.stringify([event, { ...config, klassenEnabled }])}`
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
          typeof message === "string" ? withClasses(message) : message,
        )
      })
    },
  )
  await page.goto(quizListPath)
  await expect
    .poll(() => socketReady, {
      message: "The socket upgrades to WebSocket",
      // A routed WebSocket can miss the server's flush of the open poll. The
      // upgrade then waits for the next ping, about ten seconds later.
      timeout: 20_000,
    })
    .toBe(true)
}

export async function searchQuizzes(page: Page, title: string) {
  await page.goto(quizListPath)
  await quizSearchField(page).fill(title)
}

export async function openSavedQuiz(page: Page, title: string) {
  await searchQuizzes(page, title)
  await editQuiz(page, title).click()
  await expect(titleField(page)).toHaveValue(title)
}

export async function showArchive(page: Page) {
  await page.getByRole("tab", { name: /^Archiv/ }).click()
}

export async function cleanQuizzes(page: Page, title: string) {
  // A narrow list hides the button that names its quiz.
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto(quizListPath)
  const search = quizSearchField(page)
  const empty = page.getByText("Noch kein Quiz. Erstelle dein erstes.", { exact: true })
  await search.or(empty).waitFor({ state: "visible" })
  if (await empty.isVisible()) return
  await search.fill(title)

  const entries = page.getByTestId(/^quizz-row-/).filter({ has: page.getByText(title, { exact: true }) })
  const panel = page.getByRole("tabpanel", { name: "Quiz", exact: true })
  // Only delete after verifying every visible quiz has the exact title owned by
  // this test.
  for (const name of [/^Aktiv/, /^Archiv/]) {
    await page.getByRole("tab", { name }).click()
    let count = await entries.count()
    while (count > 0) {
      await expect(
        panel.getByTestId(/^quizz-row-/),
      ).toHaveCount(count)
      // Drafts of this browser stand above the quizzes, with a menu of their own.
      await entries
        .first()
        .locator("xpath=ancestor::*[contains(@class,'workspace-row')]")
        .getByRole("button", { name: /^Weitere Optionen/ })
        .click()
      await page
        .getByRole("menuitem", { name: "Quiz löschen", exact: true })
        .click()
      const confirm = page.getByRole("alertdialog", {
        name: "Quiz löschen?",
        exact: true,
      })
      await expect(confirm).toContainText(title)
      await confirm.getByRole("button", { name: "Löschen", exact: true }).click()
      count -= 1
      await expect(entries).toHaveCount(count)
    }
  }
  await page.getByRole("tab", { name: /^Aktiv/ }).click()
}

export async function searchCatalog(page: Page, prompt: string) {
  await page.goto("/manager/config/catalog")
  const panel = page.getByRole("tabpanel", { name: "Katalog", exact: true })
  await panel.getByRole("textbox", { name: "Suchen", exact: true }).fill(prompt)
  return panel
}

export async function cleanCatalog(page: Page, prompt: string) {
  const panel = await searchCatalog(page, prompt)
  // The search matches words, so similar questions can stand beside it. A row
  // looks for the button inside itself, so it must not start at the panel.
  const row = panel.getByTestId(/^catalog-row-/).filter({
    has: page.getByText(prompt, { exact: true }),
  })
  await expect(row).toHaveCount(1)
  await row.getByRole("button").click()
  await page.getByRole("button", { name: "Aus Katalog entfernen", exact: true }).click()
  const confirm = page.getByRole("alertdialog", { name: "Frage aus dem Katalog entfernen?", exact: true })
  await confirm.getByRole("button", { name: "Entfernen", exact: true }).click()
  await expect(row).toHaveCount(0)
}
