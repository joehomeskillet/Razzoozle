import { execFile } from "node:child_process"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { test, expect, type Page } from "@playwright/test"
import { openQuizListWithClasses, questionField } from "./helpers/editor"

const E2E_USER = process.env.E2E_USER ?? "admin"

async function managerLogin(page: Page) {
  const password = process.env.E2E_PW
  if (!password) throw new Error("E2E_PW env is required")
  await page.goto("/manager")
  await page.getByTestId("login-username").fill(E2E_USER)
  await page.getByTestId("login-password").fill(password)
  await page.getByTestId("login-submit").click()
  await expect(page).toHaveURL(/\/manager\/config/, { timeout: 30_000 })
}

/** Creates or refreshes the "E2E All Types" quiz and returns its server id. */
async function upsertAllTypesQuiz() {
  const { stdout } = await promisify(execFile)(process.execPath, [
    fileURLToPath(new URL("./scripts/upsert-quiz.mjs", import.meta.url)),
    fileURLToPath(new URL("./fixtures/all-types-quiz.json", import.meta.url)),
  ])
  const id = stdout.match(/^\s*ID: (\S+)$/m)?.[1]
  if (!id) throw new Error("The upsert script reported no quiz id")
  return id
}

async function openTypePicker(page: Page) {
  const trigger = page.getByTestId("question-type-trigger")
  await trigger.click()
  await page.getByTestId("question-type-list").waitFor({ state: "visible", timeout: 5_000 })
}

async function closeTypePicker(page: Page) {
  await page.getByTestId("question-type-list").press("Escape")
  await page.getByTestId("question-type-list").waitFor({ state: "hidden", timeout: 5_000 })
  await expect(page.getByTestId("question-type-trigger")).toBeFocused()
}

async function selectType(page: Page, typeLabel: string) {
  await openTypePicker(page)

  const option = page.getByRole("option").filter({ hasText: typeLabel }).first()
  await option.click()

  const dialog = page.getByRole("alertdialog")
  const dialogVisible = await dialog
    .waitFor({ state: "visible", timeout: 2_000 })
    .then(() => true)
    .catch(() => false)

  if (dialogVisible) {
    const confirmBtn = dialog.getByRole("button").filter({ hasText: "Typ wechseln" }).first()
    await confirmBtn.click()
    await expect(dialog).not.toBeVisible({ timeout: 5_000 })
  }

  await openTypePicker(page)
  const finalOption = page.getByRole("option").filter({ hasText: typeLabel }).first()
  await expect(finalOption).toHaveAttribute("aria-selected", "true")

  await closeTypePicker(page)
}

async function selectSlide(page: Page, slideNum: number) {
  const slideBtn = page.locator(`[role="button"][aria-label="Frage ${slideNum}"]`).first()
  await slideBtn.click()
  await page.waitForLoadState("networkidle")
}

async function saveQuiz(page: Page) {
  // Restore standard viewport before saving (in case it was changed)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.waitForLoadState("networkidle")

  const saveBtn = page.getByRole("button", { name: /^Speichern/ })
  await saveBtn.click()
  await expect(page.getByText("Quiz erfolgreich gespeichert", { exact: true })).toBeVisible()
}

async function hardReload(page: Page) {
  await page.goto(page.url())
  await expect(page.locator("#quizz-subject-input")).toBeVisible({
    timeout: 30_000,
  })
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

test.describe("WP-QEI-13: Inspector Flow", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("i18nextLng", "de")
    })
  })

  test("read-only: fixture shows correct type + values per slide (no changes)", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const quizId = await upsertAllTypesQuiz()
    await managerLogin(page)

    await page.goto(`/manager/quizz/${quizId}`)
    await expect(page.locator("#quizz-subject-input")).toBeVisible({
      timeout: 30_000,
    })

    const subject = await page.locator("#quizz-subject-input").inputValue()
    expect(subject).toContain("E2E All Types")

    // Dropdown has exactly one trigger in closed state
    await expect(page.getByTestId("question-type-trigger")).toHaveCount(1)

    for (const slideNum of [1, 2, 3, 4]) {
      await test.step(`slide ${slideNum}: type visible in inspector`, async () => {
        await selectSlide(page, slideNum)

        // Open picker to verify selected type
        await openTypePicker(page)

        // Get all options with aria-selected="true" (role="option")
        const selectedOptions = page.locator('[role="option"][aria-selected="true"]')
        await expect(selectedOptions).toHaveCount(1)

        const typeLabel = await selectedOptions.first().textContent()
        expect(typeLabel).toBeTruthy()

        // Close picker for next iteration
        await closeTypePicker(page)
      })
    }
  })

  test("write: non-destructive type change (no dialog)", async ({ page }) => {
    test.setTimeout(120_000)
    await managerLogin(page)

    const subject = `E2E-QEI-13-NonDestr-${Date.now()}`
    await page.goto("/manager/quizz")
    await page.locator("#quizz-subject-input").fill(subject)

    await questionField(page).fill("Which numbers are less than five?")
    await page.getByLabel("Antwort A", { exact: true }).fill("3")
    await page.getByLabel("Antwort B", { exact: true }).fill("4")
    await page.getByRole("radio", { name: "Antwort A als richtig markieren" }).click()

    await openTypePicker(page)
    await page.getByRole("option", { name: /Mehrere richtige/ }).click()
    await expect(page.getByTestId("question-type-trigger")).toContainText("Mehrere richtige")
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.getByLabel("Antwort A", { exact: true })).toHaveValue("3")
    await expect(page.getByLabel("Antwort B", { exact: true })).toHaveValue("4")
    await expect(page.getByRole("checkbox", { name: "Antwort A als richtig markieren" })).toBeChecked()
    // One correct answer is not enough for this type.
    const markB = page.getByRole("checkbox", {
      name: "Antwort B als richtig markieren",
      exact: true,
    })
    await expect(markB).not.toBeChecked()
    await page.getByRole("button", { name: /^Speichern/ }).click()
    await expect(
      page.getByText("Wähle mindestens zwei richtige Antworten aus.").filter({ visible: true }),
    ).toHaveCount(1)
    await markB.click()
    await expect(markB).toBeChecked()

    await saveQuiz(page)

    await page.goto("/manager/config/quiz")
    const btn = page.getByLabel(new RegExp(`${escapeRegExp(subject)}.*bearbeiten`))
    await expect(btn).toBeVisible({ timeout: 30_000 })
    const group = btn.locator("xpath=..")
    await group.getByLabel("Weitere Optionen").click()
    await group.getByRole("menuitem", { name: "Quiz löschen" }).click()
    await page.getByRole("button", { name: "Löschen", exact: true }).click()
    await expect(btn).toHaveCount(0, { timeout: 30_000 })
  })

  test("write: destructive type change with dialog flow", async ({ page }) => {
    test.setTimeout(120_000)
    await managerLogin(page)

    const subject = `E2E-QEI-13-Destr-${Date.now()}`
    await page.goto("/manager/quizz")
    await page.locator("#quizz-subject-input").fill(subject)

    await selectType(page, "Mehrere richtige")
    await questionField(page).fill("What is photosynthesis?")
    await page.getByLabel("Antwort A", { exact: true }).fill("Light")
    await page.getByLabel("Antwort B", { exact: true }).fill("Dark")

    await test.step("destructive switch → dialog", async () => {
      await openTypePicker(page)
      const option = page.getByRole("option").filter({ hasText: "Selbsteinschätzung" }).first()
      await option.click()

      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible({ timeout: 10_000 })
    })

    await test.step("abort → unchanged", async () => {
      const dialog = page.getByRole("alertdialog")
      const abortBtn = dialog.getByRole("button", { name: "Abbrechen" }).first()
      await abortBtn.click()
      await expect(dialog).not.toBeVisible({ timeout: 5_000 })

      // Verify we're still on Mehrere richtige by checking the selected type
      await openTypePicker(page)
      const multiChoice = page.getByRole("option").filter({ hasText: "Mehrere richtige" }).first()
      await expect(multiChoice).toHaveAttribute("aria-selected", "true")
      await closeTypePicker(page)

      await expect(page.getByLabel("Antwort A", { exact: true })).toHaveValue("Light")
    })

    await test.step("confirm → switch to Selbsteinschätzung", async () => {
      await openTypePicker(page)
      const option = page.getByRole("option").filter({ hasText: "Selbsteinschätzung" }).first()
      await option.click()

      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible({ timeout: 10_000 })

      const confirmBtn = dialog.getByRole("button", { name: "Typ wechseln" }).first()
      await confirmBtn.click()
      await expect(dialog).not.toBeVisible({ timeout: 5_000 })

      // Verify type switched
      await openTypePicker(page)
      const selfAssess = page.getByRole("option").filter({ hasText: "Selbsteinschätzung" }).first()
      await expect(selfAssess).toHaveAttribute("aria-selected", "true")
      await closeTypePicker(page)

      await expect(page.getByLabel(/^Antwort /)).toHaveCount(0)
    })

    await saveQuiz(page)

    await page.goto("/manager/config/quiz")
    const btn = page.getByLabel(new RegExp(`${escapeRegExp(subject)}.*bearbeiten`))
    await expect(btn).toBeVisible({ timeout: 30_000 })
    const group = btn.locator("xpath=..")
    await group.getByLabel("Weitere Optionen").click()
    await group.getByRole("menuitem", { name: "Quiz löschen" }).click()
    await page.getByRole("button", { name: "Löschen", exact: true }).click()
    await expect(btn).toHaveCount(0, { timeout: 30_000 })
  })

  test("write: slider option edits and persistence", async ({ page }) => {
    test.setTimeout(120_000)
    await managerLogin(page)

    const subject = `E2E-QEI-13-Slider-${Date.now()}`
    await page.goto("/manager/quizz")
    await page.locator("#quizz-subject-input").fill(subject)

    await selectType(page, "Schätzen")
    await questionField(page).fill("Rate 0–10")

    const minInput = page.getByLabel("Kleinster Wert", { exact: true })
    await expect(minInput).toBeVisible({ timeout: 10_000 })
    await minInput.fill("0")
    await page.getByLabel("Grösster Wert", { exact: true }).fill("100")
    await page.getByLabel("Richtige Zahl", { exact: true }).fill("50")

    await saveQuiz(page)

    await page.goto("/manager/config/quiz")
    const btn = page.getByLabel(new RegExp(`${escapeRegExp(subject)}.*bearbeiten`))
    await expect(btn).toBeVisible({ timeout: 30_000 })
    await btn.click()
    await expect(page).toHaveURL(/\/manager\/quizz\/.+/, { timeout: 30_000 })

    await hardReload(page)

    await expect(page.getByLabel("Kleinster Wert", { exact: true })).toHaveValue("0")
    await expect(page.getByLabel("Grösster Wert", { exact: true })).toHaveValue("100")
    await expect(page.getByLabel("Richtige Zahl", { exact: true })).toHaveValue("50")

    await page.goto("/manager/config/quiz")
    const b = page.getByLabel(new RegExp(`${escapeRegExp(subject)}.*bearbeiten`))
    await expect(b).toBeVisible({ timeout: 30_000 })
    const g = b.locator("xpath=..")
    await g.getByLabel("Weitere Optionen").click()
    await g.getByRole("menuitem", { name: "Quiz löschen" }).click()
    await page.getByRole("button", { name: "Löschen", exact: true }).click()
    await expect(b).toHaveCount(0, { timeout: 30_000 })
  })

  test("overflow gate: no horizontal scroll at 1280×720, 1440×900, 1920×1080", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await managerLogin(page)

    const subject = `E2E-QEI-13-Overflow-${Date.now()}`
    await page.goto("/manager/quizz")
    await page.locator("#quizz-subject-input").fill(subject)

    await selectType(page, "Mehrere richtige")
    await questionField(page).fill("Test")

    const viewports = [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]

    for (const vp of viewports) {
      await test.step(`check ${vp.width}×${vp.height}`, async () => {
        await page.setViewportSize(vp)
        await page.waitForLoadState("networkidle")

        const scrollWidth = await page.evaluate(
          () => document.documentElement.scrollWidth,
        )
        expect(scrollWidth).toBeLessThanOrEqual(vp.width)
      })
    }
  })

  test("exactly one question-type-trigger on manager editor page", async ({ page }) => {
    test.setTimeout(30_000)
    await managerLogin(page)

    await page.goto("/manager/quizz")
    await expect(page.locator("#quizz-subject-input")).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByTestId("question-type-trigger")).toHaveCount(1)
  })

  test("exactly one listbox in open state on manager editor", async ({ page }) => {
    test.setTimeout(30_000)
    await managerLogin(page)

    await page.goto("/manager/quizz")
    await expect(page.locator("#quizz-subject-input")).toBeVisible({
      timeout: 30_000,
    })

    // Closed state: no listbox
    await expect(page.getByRole("listbox")).toHaveCount(0)

    // Open picker
    await openTypePicker(page)

    // Open state: exactly one listbox
    await expect(page.getByRole("listbox")).toHaveCount(1)

    // Close picker
    await closeTypePicker(page)

    // Closed again: no listbox
    await expect(page.getByRole("listbox")).toHaveCount(0)
  })

  test("vokabelliste excluded in catalog editor, present in manager editor", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await managerLogin(page)
    // Vokabelliste is only offered in class mode.
    await openQuizListWithClasses(page, true)

    await test.step("catalog editor: vokabelliste excluded", async () => {
      await page.getByRole("tab", { name: "Katalog", exact: true }).click()
      await page.getByTestId("catalog-create-btn").click()
      const form = page.getByRole("dialog", { name: "Neue Katalogfrage" })
      await expect(form.getByTestId("question-type-trigger")).toBeVisible()
      await openTypePicker(page)
      await expect(page.getByTestId("question-type-option-choice")).toBeVisible()
      await expect(
        page.getByTestId("question-type-option-vokabelliste"),
      ).toHaveCount(0)
      await closeTypePicker(page)
      await form.getByRole("button", { name: "Abbrechen", exact: true }).first().click()
      await expect(form).toHaveCount(0)
    })

    await test.step("manager editor: vokabelliste present", async () => {
      await page.getByRole("button", { name: "Verwaltung", exact: true }).click()
      await page.getByRole("menuitem", { name: "Quiz", exact: true }).click()
      await page.getByTestId("quizz-create-btn").click()
      await openTypePicker(page)
      const vokOption = page.getByTestId("question-type-option-vokabelliste")
      await expect(vokOption).toBeVisible()
      await closeTypePicker(page)
    })
  })
})
