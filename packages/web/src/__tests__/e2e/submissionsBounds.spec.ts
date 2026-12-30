import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { EVENTS } from "@razzoozle/common/constants"
import type { Submission } from "@razzoozle/common/types/submission"
import de from "../../locales/de/manager.json" with { type: "json" }
import fr from "../../locales/fr/manager.json" with { type: "json" }

const web = fileURLToPath(new URL("../../../", import.meta.url))
const entry = fileURLToPath(new URL("../../../../../e2e/fixtures/console-harness.tsx", import.meta.url))
const origin = "https://submissions-fixture.invalid"
const path = "/manager/config/submissions"
let html = ""
let script = ""

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: web, configFile: false, envDir: false, logLevel: "error",
    plugins: [tailwindcss()],
    define: { __APP_VERSION__: '"e2e"' },
    resolve: {
      alias: { "@razzoozle/web": join(web, "src"), "@razzoozle/common": join(web, "../common/src") },
      dedupe: ["react", "react-dom", "@tanstack/react-router"],
    },
    build: {
      write: false, copyPublicDir: false, assetsInlineLimit: Infinity,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single fixture bundle")
  let css = ""
  for (const file of bundle.output) {
    if (file.type === "chunk") script += file.code
    else if (file.fileName.endsWith(".css")) css += String(file.source)
  }
  html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>'
    + css + '</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>'
})

const entries: Submission[] = Array.from({ length: 20 }, (_, i) => ({
  id: "s" + i, submittedBy: "Catherine de Montmorency-Wüthrich", submittedAt: "2026-12-24T10:00:00Z",
  status: "pending", version: 3, category: "geography",
  question: {
    type: i === 0 ? "sentence-builder" : "choice",
    question: i === 0 ? "Setze den Satz zusammen" : "Welche Bundesstadt hat die Schweiz? " + i,
    chunks: i === 0 ? ["Bern", "ist die", "Bundesstadt der Schweiz"] : undefined,
    answers: i === 0 ? [] : ["Zürich", "Bern"],
    solutions: i === 0 ? [] : [1], time: 20, cooldown: 5,
  },
}))
const quiz = "Géographie de la Suisse et préparation à la dernière évaluation de l’année scolaire"

async function deliver(page: Page, records: Submission[], token?: string) {
  await page.evaluate(([submissions, token, subject]) => {
    const harness = window as unknown as {
      setManagerConfig: (_patch: object) => void
      serverEvent: (_event: string, _payload: unknown) => void
    }
    harness.setManagerConfig({
      submitToken: token,
      quizz: [{ id: "q1", subject }, { id: "q2", subject: "Archived", archived: true }],
      submissions: submissions.map(({ question, ...entry }) => ({ ...entry, question: question.question })),
    })
    harness.serverEvent("manager:submissionsData", submissions)
  }, [records, token, quiz] as const)
}

async function open(page: Page, width: number, height: number, lang: "de" | "fr") {
  await page.setViewportSize({ width, height })
  await page.addInitScript((language) => localStorage.setItem("i18nextLng", language), lang)
  await page.route(origin + "/**", (route) => {
    const url = route.request().url()
    if (url === origin + path) return route.fulfill({ contentType: "text/html", body: html })
    if (url === origin + "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
    return route.abort()
  })
  await page.goto(origin + path)
  await expect(page.getByTestId("submissions-review")).toBeVisible()
}

/** The decision buttons, row by row from the top, with their widths. */
const actionRows = (page: Page) => page.getByTestId("submission-actions").getByRole("button").evaluateAll((buttons) => {
  const rows = new Map<number, number[]>()
  for (const button of buttons) {
    const { top, width } = button.getBoundingClientRect()
    rows.set(top, [...rows.get(top) ?? [], Math.round(width)])
  }
  return [...rows.values()]
})
/** The pinned primary of the console. */
const FILLED = "rgb(12, 49, 73)"

for (const { width, height } of [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 1024, height: 768 }, { width: 1366, height: 768 }]) {
  for (const lang of ["de", "fr"] as const) {
    test(`list, detail, actions and share at ${width} × ${height} (${lang})`, async ({ page, context }) => {
      const copy = (lang === "de" ? de : fr).submissions
      await open(page, width, height, lang)
      await expect(page.getByText(copy.submitLinkUnavailable, { exact: true })).toBeVisible()
      await deliver(page, entries, "fixture+/token")
      const list = page.getByTestId("submission-list")
      const detail = page.getByTestId("submission-detail")
      const row = page.getByTestId("submission-row-s0")
      await expect(row).toContainText("Bern ist die Bundesstadt der Schweiz")
      if (width < 768) {
        await expect(detail).toBeHidden()
        await row.getByRole("button").click()
        await expect(list).toBeHidden()
      } else {
        await expect(list).toBeVisible()
        const left = (await list.boundingBox())!
        const right = (await detail.boundingBox())!
        expect(right.x).toBeGreaterThanOrEqual(left.x + left.width)
      }
      await expect(detail.getByText("Bundesstadt der Schweiz", { exact: true })).toBeVisible()
      await expect(detail.getByText("Catherine de Montmorency-Wüthrich", { exact: true })).toBeVisible()
      await expect(detail.getByText(copy.category.geography, { exact: true })).toBeVisible()
      const approve = page.getByTestId("submission-approve")
      const target = detail.getByRole("button", { name: copy.editor.target, exact: true })
      await expect(approve).toHaveCount(0)
      await page.mouse.move(0, 0)
      await expect(target).toHaveCSS("background-color", FILLED)
      if (width < 768) expect(await actionRows(page)).toEqual([[width - 32], Array(2).fill((width - 40) / 2)])
      await target.click()
      await expect(page.getByRole("dialog").getByRole("button", { name: "Archived" })).toHaveCount(0)
      await page.getByRole("dialog").getByRole("button", { name: quiz }).click()
      await expect(approve).toBeEnabled()
      await expect(target).toBeFocused()
      await page.mouse.move(0, 0)
      await expect(approve).toHaveCSS("background-color", FILLED)
      await expect(approve).toHaveAccessibleName(copy.editor.approve + " " + quiz)
      await expect(approve.getByText(quiz, { exact: true })).toBeVisible()
      await expect(target).not.toHaveCSS("background-color", FILLED)
      await expect(page.getByTestId("submission-actions").getByRole("button").first()).toHaveAttribute("data-testid", "submission-approve")
      if (width < 768) expect(await actionRows(page)).toEqual(Array(2).fill(Array(2).fill((width - 40) / 2)))
      await expect(row).toContainText("Bern ist die Bundesstadt der Schweiz")

      await detail.getByRole("button", { name: copy.rejectMenu }).click()
      await expect(page.getByText(copy.rejectPrivate, { exact: true })).toBeVisible()
      await page.getByRole("menuitem", { name: copy.reasons.other }).click()
      const reason = page.getByRole("dialog", { name: copy.rejectTitle })
      await expect(reason.getByRole("textbox", { name: copy.rejectReason.label })).toBeVisible()
      await reason.getByRole("button", { name: lang === "de" ? "Abbrechen" : "Annuler", exact: true }).click()
      await expect(detail.getByRole("button", { name: copy.rejectMenu })).toBeFocused()

      if (width < 768) await detail.getByRole("button", { name: lang === "de" ? "Zurück" : "Retour", exact: true }).click()
      await row.getByRole("checkbox").check()
      const selection = page.getByRole("toolbar")
      await expect(selection).toBeVisible()
      if (width < 768) {
        await selection.getByRole("button", { name: (lang === "de" ? de : fr).quizz.moreActions }).click()
        await page.getByRole("menuitem", { name: copy.editor.approve }).click()
        const picker = page.getByRole("dialog", { name: copy.approveCount.replace("{{count}}", "1") })
        await expect(picker.getByRole("button", { name: quiz }).first()).toBeVisible()
        await picker.getByRole("button", { name: copy.editor.catalog, exact: true }).click()
        await expect(picker.getByRole("button", { name: copy.editor.catalog, pressed: true })).toBeVisible()
        await page.keyboard.press("Escape")
        await selection.getByRole("button", { name: (lang === "de" ? de : fr).quizz.moreActions }).click()
        await page.getByRole("menuitem", { name: copy.reject }).click()
        await expect(page.getByRole("dialog", { name: copy.rejectTitle }).getByText(copy.rejectPrivate)).toBeVisible()
        await page.keyboard.press("Escape")
      } else {
        await expect(approve).toHaveAccessibleName(copy.approveCount.replace("{{count}}", "1") + " " + quiz)
        await expect(selection.getByRole("button", { name: copy.editor.approve })).toHaveCount(0)
      }
      await page.getByRole("button", { name: copy.submitLink, exact: true }).click()
      const share = page.getByRole("dialog", { name: copy.submitLink })
      const expectedLink = origin + "/submit#token=fixture%2B%2Ftoken"
      await expect(share.getByRole("link")).toHaveAttribute("href", expectedLink)
      await expect(share.getByRole("link").locator("..").locator("svg")).toBeVisible()
      await expect(share.getByRole("button", { name: copy.copyLink })).toBeVisible()
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin })
      await share.getByRole("button", { name: copy.copyLink }).click()
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expectedLink)
      const boxes = await share.evaluate((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect()
        return { left, right, top, bottom, width: innerWidth, height: innerHeight }
      })
      expect(boxes.left).toBeGreaterThanOrEqual(0)
      expect(boxes.right).toBeLessThanOrEqual(boxes.width)
      expect(boxes.top).toBeGreaterThanOrEqual(0)
      expect(boxes.bottom).toBeLessThanOrEqual(boxes.height)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    })
  }
}

test("decided rows show their destination or reason and ask before deletion", async ({ page }) => {
  await open(page, 1024, 768, "de")
  const [initial, second] = entries
  await deliver(page, [
    { ...initial, status: "approved", decidedAt: initial.submittedAt, target: { kind: "quiz", id: "q1", subject: quiz } },
    { ...second, status: "rejected", decidedAt: second.submittedAt, rejectionReason: "Gibt es schon" },
  ])
  await page.getByRole("button", { name: /^Übernommen/ }).click()
  const row = page.getByTestId("submission-row-s0")
  await expect(row.getByRole("link")).toHaveAttribute("href", "/manager/quizz/q1")
  await expect(row).toContainText("24.12.26")
  const remove = row.getByRole("button", { name: de.submissions.delete })
  const rest = await remove.evaluate((button) => getComputedStyle(button).color)
  await remove.hover()
  await expect.poll(() => remove.evaluate((button) => getComputedStyle(button).color)).not.toBe(rest)
  await remove.click()
  const confirm = page.getByRole("alertdialog", { name: de.submissions.deleteTitle_one })
  await expect(confirm).toContainText("Bern ist die Bundesstadt der Schweiz")
  await confirm.getByRole("button", { name: "Abbrechen" }).click()
  await expect(remove).toBeFocused()
  await row.getByRole("checkbox").check()
  await expect(page.getByRole("toolbar").getByRole("button", { name: "Löschen" })).toBeVisible()
  await page.getByRole("button", { name: /^Abgelehnt/ }).click()
  await expect(page.getByTestId("submission-row-s1")).toContainText("Gibt es schon")
})

test("draft_survives_a_new_list", async ({ page }) => {
  await open(page, 1366, 768, "de")
  await deliver(page, entries)
  const list = page.getByTestId("submission-list")
  const row = page.getByTestId("submission-row-s15")
  await row.scrollIntoViewIfNeeded()
  await row.getByRole("button").click()
  const scroll = await list.evaluate((el) => el.scrollTop)
  expect(scroll).toBeGreaterThan(0)
  await page.getByTestId("submission-edit").click()
  const question = page.locator("#question-text")
  await expect(question).toBeVisible()
  await question.fill("Mein Entwurf bleibt erhalten")
  const revised = entries.map((entry) => entry.id === "s15"
    ? { ...entry, version: 4, question: { ...entry.question, question: "Neue Fassung vom Server" } } : entry)
  await deliver(page, revised)
  await expect(question).toHaveValue("Mein Entwurf bleibt erhalten")
  await expect(row.getByRole("button", { includeHidden: true })).toHaveAttribute("aria-current", "true")
  expect(await list.evaluate((el) => el.scrollTop)).toBe(scroll)
})

const manager = EVENTS.MANAGER
type DecisionCall = { event: string; payload: unknown }
async function watchDecisions(page: Page) {
  await page.evaluate((events) => {
    const decisions: DecisionCall[] = []
    let reply: ((_error: null, _result: unknown) => void) | undefined
    Object.assign(window, {
      decisions,
      replyToDecision: (result: unknown) => reply?.(null, result),
      onSocketEmit: (event: string, payload: unknown, ack: typeof reply) => {
        if (!events.includes(event)) return
        decisions.push({ event, payload })
        reply = ack
      },
    })
  }, [manager.APPROVE_SUBMISSION, manager.REJECT_SUBMISSION, manager.REOPEN_SUBMISSION] as string[])
}

const decisions = (page: Page) => page.evaluate(() => (window as unknown as { decisions: DecisionCall[] }).decisions)
const answerDecision = (page: Page, result: unknown) => page.evaluate((result) => {
  (window as unknown as { replyToDecision: (_result: unknown) => void }).replyToDecision(result)
}, result)

const copy = de.submissions
const proposal = entries[1]
const newcomer = entries[2]
const customReason = "Die Fragestellung ist mehrdeutig."

async function openReason(page: Page) {
  await page.getByRole("button", { name: copy.rejectMenu }).click()
  await page.getByRole("menuitem", { name: copy.reasons.other }).click()
  const dialog = page.getByRole("dialog", { name: copy.rejectTitle })
  await dialog.getByRole("textbox").fill(customReason)
  return dialog
}

for (const scenario of ["A", "B"] as const) {
  test(`decision identity ${scenario}: custom reason stays with the original proposal`, async ({ page }) => {
    await open(page, 1024, 768, "de")
    await watchDecisions(page)
    await deliver(page, [proposal, newcomer])
    if (scenario === "B") await page.locator("#submission-open-s1").click()
    const dialog = await openReason(page)
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await deliver(page, scenario === "A" ? [newcomer, proposal] : [newcomer, { ...proposal, status: "approved", version: 4 }])
    await dialog.getByRole("button", { name: copy.reject, exact: true }).click()
    expect(await decisions(page)).toEqual([{
      event: manager.REJECT_SUBMISSION, payload: { id: proposal.id, version: proposal.version, reason: customReason },
    }])
    await expect(dialog).toContainText(proposal.question.question)
  })
}

test("decision identity C: mobile approval keeps its selection across refresh", async ({ page }) => {
  await open(page, 390, 844, "de")
  await watchDecisions(page)
  await deliver(page, [proposal, newcomer])
  await page.getByTestId("submission-select-s1").check()
  await page.getByRole("toolbar").getByRole("button", { name: de.quizz.moreActions }).click()
  await page.getByRole("menuitem", { name: copy.editor.approve }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("button", { name: copy.editor.catalog, exact: true }).click()
  await deliver(page, [newcomer, { ...proposal, status: "approved", version: 4 }])
  const approve = dialog.getByRole("button", { name: /^\d+ übernehmen$/ })
  const label = await approve.textContent()
  await approve.click()
  expect(await decisions(page)).toEqual([{
    event: manager.APPROVE_SUBMISSION, payload: { id: proposal.id, version: proposal.version, toCatalog: true },
  }])
  expect(label).toBe(copy.approveCount.replace("{{count}}", "1"))
})

test("decision identity D: approval stays on the displayed proposal when focus refreshes under the pointer", async ({ page }) => {
  await open(page, 1024, 768, "de")
  await watchDecisions(page)
  await deliver(page, [proposal])
  await page.getByRole("button", { name: copy.editor.target }).click()
  await page.getByRole("dialog").getByRole("button", { name: quiz }).click()
  const approve = page.getByTestId("submission-approve")
  await approve.hover()
  await page.mouse.down()
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await deliver(page, [newcomer, proposal])
  await expect(page.locator("#submission-open-s2")).toBeVisible()
  await page.mouse.up()
  expect(await decisions(page)).toEqual([{
    event: manager.APPROVE_SUBMISSION, payload: { id: proposal.id, version: proposal.version, quizzId: "q1" },
  }])
})

test("failed custom rejection keeps the text for retry", async ({ page }) => {
  await open(page, 1024, 768, "de")
  await watchDecisions(page)
  await deliver(page, [proposal])
  const dialog = await openReason(page)
  const reject = dialog.getByRole("button", { name: copy.reject, exact: true })
  await reject.click()
  await answerDecision(page, { error: "errors:submission.changed" })
  await expect(dialog.getByRole("textbox")).toHaveValue(customReason)
  await reject.click()
  expect(await decisions(page)).toHaveLength(2)
  await answerDecision(page, { ok: true, version: 4 })
  await expect(dialog).toBeHidden()
})

test("reject menu keeps the proposal that was displayed when it opened", async ({ page }) => {
  await open(page, 1024, 768, "de")
  await watchDecisions(page)
  await deliver(page, [proposal, newcomer])
  await page.getByRole("button", { name: copy.rejectMenu }).click()
  await deliver(page, [newcomer, { ...proposal, status: "approved", version: 4 }])
  await page.getByRole("menuitem", { name: copy.reasons.unclear }).click()
  expect(await decisions(page)).toEqual([{
    event: manager.REJECT_SUBMISSION, payload: { id: proposal.id, version: proposal.version, reason: copy.reasons.unclear },
  }])
})

test("legacy approvals warn before reopening", async ({ page }) => {
  await open(page, 1024, 768, "de")
  await watchDecisions(page)
  await deliver(page, [{ ...proposal, status: "approved", version: 0 }])
  await page.getByRole("button", { name: /^Übernommen/ }).click()
  await expect(page.getByTestId("submission-row-s1")).toContainText("Ziel nicht gespeichert")
  await page.getByRole("button", { name: copy.reopen, exact: true }).click()
  expect(await decisions(page)).toEqual([])
  const confirm = page.getByRole("alertdialog")
  await expect(confirm).toContainText("Die Frage bleibt dort, wo sie ist.")
  await confirm.getByRole("button", { name: copy.reopen }).click()
  expect(await decisions(page)).toEqual([{
    event: manager.REOPEN_SUBMISSION, payload: { id: proposal.id, version: 0, keepInTarget: true },
  }])
})

test("foreign quiz IDs stay hidden and targetChanged explains that removal failed", async ({ page }) => {
  await open(page, 1024, 768, "de")
  await watchDecisions(page)
  const target = { kind: "quiz", id: "private-quiz-title" } as const
  await deliver(page, [{ ...proposal, status: "approved", target }])
  await page.getByRole("button", { name: /^Übernommen/ }).click()
  const row = page.getByTestId("submission-row-s1")
  await expect(row.getByRole("link")).toHaveCount(0)
  await expect(row).toContainText(copy.statusFilter.approved)
  await expect(row).not.toContainText(target.id)
  await page.getByRole("button", { name: copy.reopen, exact: true }).click()
  await answerDecision(page, { error: "errors:submission.targetChanged" })
  await expect(page.getByRole("alertdialog")).toContainText("Die Frage lässt sich nicht aus dem Ziel entfernen.")
})
