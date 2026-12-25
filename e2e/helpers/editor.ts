import { expect, type Page } from "@playwright/test"

export const quizListPath = "/manager/config/quiz"
export const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true })
export const saveButton = (page: Page) =>
  page.getByRole("button", {
    name: /^Speichern(?: Ungespeicherte Änderungen)?$/,
  })
export const titleField = (page: Page) =>
  page.getByRole("textbox", { name: "Quiz-Titel", exact: true })
export const questionField = (page: Page) =>
  page.getByRole("textbox", { name: "Frage", exact: true })
const quizSearchField = (page: Page) =>
  page.getByRole("textbox", { name: "Quiz suchen", exact: true })
export const answerField = (page: Page, letter: string) =>
  page.getByRole("textbox", { name: `Antwort ${letter}`, exact: true })
export const slide = (page: Page, index: number) =>
  button(page, `Folie ${index}`)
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
  await button(page, "Antwort A als richtig markieren").click()
}

export async function chooseType(page: Page, type: string) {
  await typeTrigger(page).click()
  const option = page
    .getByRole("listbox")
    .getByRole("option", { name: type, exact: true })
  await option.click()
  const confirm = page.getByRole("alertdialog").getByRole("button", {
    name: "Wechsel bestätigen",
    exact: true,
  })
  if (await confirm.isVisible()) await confirm.click()
  await expect(typeTrigger(page)).toHaveText(type)
}

export async function saveQuiz(page: Page) {
  await saveButton(page).click()
  await expect(
    page.getByText(/^Quiz erfolgreich (gespeichert|aktualisiert)$/),
    "Saving should report success",
  ).toBeVisible()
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
  await button(page, "Archiv anzeigen").click()
}

export async function cleanQuizzes(page: Page, title: string) {
  await page.goto(quizListPath)
  const search = quizSearchField(page)
  const empty = page.getByText("Noch kein Quiz erstellt", { exact: true })
  await search.or(empty).waitFor({ state: "visible" })
  if (await empty.isVisible()) return
  await search.fill(title)
  const archive = button(page, "Archiv anzeigen")
  if (await archive.isVisible()) await archive.click()

  const entries = editQuiz(page, title)
  const panel = page.getByRole("tabpanel", { name: "Quiz", exact: true })
  // The list has no semantic row container. Only use its overflow controls
  // after verifying every visible quiz has the exact title owned by this test.
  let count = await entries.count()
  while (count > 0) {
    await expect(
      panel.getByRole("button", { name: / bearbeiten$/ }),
    ).toHaveCount(count)
    await panel
      .getByRole("button", { name: "Weitere Optionen", exact: true })
      .first()
      .click()
    await page
      .getByRole("menuitem", { name: "Quiz löschen", exact: true })
      .click()
    const confirm = page.getByRole("alertdialog", {
      name: "Quiz löschen",
      exact: true,
    })
    await expect(confirm).toContainText(title)
    await confirm.getByRole("button", { name: "Löschen", exact: true }).click()
    count -= 1
    await expect(entries).toHaveCount(count)
  }
}

export async function searchCatalog(page: Page, prompt: string) {
  await page.goto("/manager/config/catalog")
  const panel = page.getByRole("tabpanel", { name: "Katalog", exact: true })
  await panel.getByRole("textbox", { name: "Suchen", exact: true }).fill(prompt)
  return panel
}

export async function cleanCatalog(page: Page, prompt: string) {
  const panel = await searchCatalog(page, prompt)
  const entry = panel.getByRole("button", {
    name: `«${prompt}» bearbeiten`,
    exact: true,
  })
  await expect(entry).toBeVisible()
  await expect(panel.getByRole("button", { name: / bearbeiten$/ })).toHaveCount(
    1,
  )
  await panel
    .getByRole("button", { name: "Aus Katalog entfernen", exact: true })
    .click()
  const confirm = page.getByRole("alertdialog", {
    name: "Aus Katalog entfernen",
    exact: true,
  })
  await confirm.getByRole("button", { name: "Löschen", exact: true }).click()
  await expect(entry).toHaveCount(0)
}
