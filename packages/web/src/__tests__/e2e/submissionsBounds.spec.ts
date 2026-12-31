import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { EVENTS } from "@razzoozle/common/constants"
import type { Submission } from "@razzoozle/common/types/submission"
import common from "../../locales/de/common.json" with { type: "json" }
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
  // With --fully-parallel one worker can come here again.
  script = ""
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

async function deliver(page: Page, records: Submission[], token?: string, allArchived = false) {
  await page.evaluate(([submissions, token, subject, allArchived]) => {
    const harness = window as unknown as {
      setManagerConfig: (_patch: object) => void
      serverEvent: (_event: string, _payload: unknown) => void
    }
    harness.setManagerConfig({
      submitToken: token,
      quizz: [{ id: "q1", subject, archived: allArchived }, { id: "q2", subject: "Archived", archived: true }],
      submissions: submissions.map(({ question, ...entry }) => ({ ...entry, question: question.question })),
    })
    harness.serverEvent("manager:submissionsData", submissions)
  }, [records, token, quiz, allArchived] as const)
}

async function open(page: Page, width: number, height: number, lang: "de" | "fr", at = path) {
  await page.setViewportSize({ width, height })
  await page.addInitScript((language) => localStorage.setItem("i18nextLng", language), lang)
  await page.route(origin + "/**", (route) => {
    const url = route.request().url()
    if (url === origin + at) return route.fulfill({ contentType: "text/html", body: html })
    if (url === origin + "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
    return route.abort()
  })
  await page.goto(origin + at)
  if (at === path) await expect(page.getByTestId("submissions-review")).toBeVisible()
}

test("filters proposals by title, author and category", async ({ page }) => {
  await open(page, 768, 1024, "de")
  const [first, second] = entries
  await deliver(page, [first, { ...second, submittedBy: "Weltraumfan", category: "history" }])
  await page.getByTestId("submission-select-mode").click()
  const selection = page.getByTestId("submission-select-s0")
  await selection.check()
  const search = page.getByRole("textbox", { name: "Vorschläge durchsuchen" })
  for (const query of ["   weltraumFAN ", de.submissions.category.history, second.question.question]) {
    await search.fill(query)
    await expect(page.getByTestId("submission-row-s0")).toHaveCount(0)
    await expect(page.getByTestId("submission-row-s1")).toBeVisible()
    await expect(page.getByRole("toolbar")).toContainText(de.bulk.hiddenSelected.replace("{{count}}", "1"))
  }
  await search.fill("ohne Treffer")
  await expect(page.getByText(de.submissions.noMatches)).toBeVisible()
  await page.getByRole("button", { name: de.classes.resetFilters }).click()
  await expect(search).toBeFocused()
  await expect(selection).toBeChecked()
})

const capture = process.env.M015_CAPTURE
test("proposal screenshot comparison", async ({ page }) => {
  test.skip(!capture, "Set M015_CAPTURE to before or after to capture the comparison")
  const topics = [
    ["Bei wie viel Grad Celsius gefriert Wasser?", "Blitzfuchs", "science"],
    ["In welchem Jahr landeten Menschen erstmals auf dem Mond?", "Weltraumfan", "history"],
    ["Welcher Fluss fliesst durch Bern?", "Aarefisch", "geography"],
    ["Was bedeutet die Abkürzung CPU?", "Pixelpanda", "technology"],
  ] as const
  const proposals = topics.map(([question, submittedBy, category], index): Submission => ({
    ...entries[index], submittedBy, category, submittedAt: `2026-12-${30 - index}T10:00:00Z`,
    question: { ...entries[1].question, question, answers: ["0 °C", "10 °C", "−10 °C", "100 °C"], solutions: [0] },
  }))
  const output = fileURLToPath(new URL("../../../../../scratchpad/m015b-bilder/", import.meta.url))
  for (const [width, height] of [[1440, 960], [768, 1024], [390, 844], [360, 640], [1366, 768]]) {
    await open(page, width, height, "de")
    await deliver(page, proposals, "fixture-token")
    const row = page.locator("#submission-open-s0")
    await expect(row).toBeVisible()
    await page.screenshot({ path: join(output, `${capture}-${width}x${height}.png`), animations: "disabled" })
    if (width <= 960) await row.click()
    await page.screenshot({ path: join(output, `${capture}-${width}x${height}-detail.png`), animations: "disabled" })
    if (width === 1440) {
      await page.getByRole("button", { name: de.submissions.editor.target, exact: true }).click()
      await expect(page.getByRole("dialog")).toBeVisible()
      await page.screenshot({ path: join(output, `${capture}-1440x960-target.png`), animations: "disabled" })
      await page.getByRole("dialog").getByRole("button", { name: quiz, exact: true }).first().click()
      const rejection = await openReason(page)
      await expect(rejection).toBeVisible()
      await page.screenshot({ path: join(output, `${capture}-1440x960-reject.png`), animations: "disabled" })
    }
  }
})

/** The decision buttons, row by row from the top, with their widths. */
const actionRows = (page: Page) => page.getByTestId("submission-actions").getByRole("button").evaluateAll((buttons) => {
  const rows = new Map<number, number[]>()
  for (const button of buttons) {
    const { top, width } = button.getBoundingClientRect()
    rows.set(top, [...rows.get(top) ?? [], Math.round(width)])
  }
  return [...rows.values()]
})
/** The workspace's yellow primary action. */
const FILLED = "rgb(255, 229, 119)"

for (const { width, height } of [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1366, height: 768 }]) {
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
      if (width <= 960) {
        await expect(detail).toBeHidden()
        await row.getByRole("button").click()
        await expect(page.getByRole("dialog", { name: copy.review }).getByTestId("submission-detail")).toBeVisible()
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
      expect((await actionRows(page)).map((buttons) => buttons.length)).toEqual([1, 2])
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
      expect((await actionRows(page)).map((buttons) => buttons.length)).toEqual([1, 1, 2])
      await expect(row).toContainText("Bern ist die Bundesstadt der Schweiz")

      await detail.getByRole("button", { name: copy.rejectMenu }).click()
      await expect(page.getByText(copy.rejectPrivate, { exact: true })).toBeVisible()
      await page.getByRole("menuitem", { name: copy.reasons.other }).click()
      const reason = page.getByRole("dialog", { name: copy.rejectTitle })
      await expect(reason.getByRole("textbox", { name: copy.rejectReason.label })).toBeVisible()
      await reason.getByRole("button", { name: lang === "de" ? "Abbrechen" : "Annuler", exact: true }).click()
      await expect(detail.getByRole("button", { name: copy.rejectMenu })).toBeFocused()

      if (width <= 960) await page.getByRole("dialog", { name: copy.review }).locator("[data-dialog-close-button]").click()
      await page.getByTestId("submission-select-mode").click()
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
      } else if (width <= 960) {
        await selection.getByRole("button", { name: copy.editor.approve }).click()
        const picker = page.getByRole("dialog", { name: copy.approveCount.replace("{{count}}", "1") })
        await expect(picker.getByRole("button", { name: quiz }).first()).toBeVisible()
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
  await page.getByRole("tab", { name: /^Übernommen/ }).click()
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
  await page.getByTestId("submission-select-mode").click()
  await row.getByRole("checkbox").check()
  await expect(page.getByRole("toolbar").getByRole("button", { name: "Löschen" })).toBeVisible()
  await page.getByRole("tab", { name: /^Abgelehnt/ }).click()
  await expect(page.getByTestId("submission-row-s1")).toContainText("Gibt es schon")
})

test("draft_survives_a_new_list", async ({ page }) => {
  await open(page, 1366, 768, "de")
  await deliver(page, entries)
  const list = page.getByTestId("submission-list")
  const row = page.getByTestId("submission-row-s15")
  await row.scrollIntoViewIfNeeded()
  await row.getByRole("button").click()
  const scrollPosition = () => list.evaluate((el) => el.closest(".console-scroll")?.scrollTop ?? 0)
  const scroll = await scrollPosition()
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
  expect(await scrollPosition()).toBe(scroll)
})

test("keeps the selected question on screen in a tall detail column", async ({ page }) => {
  await open(page, 1366, 768, "de")
  await deliver(page, entries.map(({ question, ...entry }) => ({
    ...entry, question: { ...question, answers: ["Zürich", "Bern", "Genf", "Lausanne"] },
  })))
  const column = page.getByRole("complementary", { name: de.submissions.review })
  await expect(column).toBeVisible()
  await expect.poll(() => column.evaluate(element =>
    element.getBoundingClientRect().bottom - element.closest(".console-scroll")!.getBoundingClientRect().bottom,
  )).toBeLessThanOrEqual(1)
  await page.getByTestId("submission-row-s15").getByRole("button").click()
  const detail = page.getByTestId("submission-detail")
  const title = detail.getByRole("heading", { name: entries[15].question.question })
  await expect(title).toBeInViewport({ ratio: 1 })
  await detail.getByRole("button", { name: de.submissions.editor.target, exact: true }).click()
  await page.getByRole("dialog").getByRole("button", { name: quiz }).click()
  expect(await column.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
  await page.getByTestId("submission-approve").scrollIntoViewIfNeeded()
  await expect(page.getByTestId("submission-approve")).toBeInViewport()
  await expect(title).toBeInViewport({ ratio: 1 })
  if (capture === "after") await page.screenshot({
    path: fileURLToPath(new URL("../../../../../scratchpad/m015b-bilder/after-1366x768-long-list.png", import.meta.url)),
    animations: "disabled",
  })
})

test("shows the in-game name and its visibility before direct approval", async ({ page }) => {
  await open(page, 1440, 960, "de")
  await deliver(page, [entries[1], { ...entries[2], submittedBy: "" }])
  const detail = page.getByTestId("submission-detail")
  await expect(detail.getByText(de.submissions.editor.gameName, { exact: true })).toBeVisible()
  await expect(detail.getByText(entries[1].submittedBy, { exact: true })).toBeVisible()
  await expect(detail.getByText(de.submissions.editor.gameNameHint, { exact: true })).toBeVisible()
  await page.locator("#submission-open-s2").click()
  await expect(detail.getByText(de.submissions.editor.gameNameHint, { exact: true })).toHaveCount(0)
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

test("keeps the proposal and checkboxes when reactivating the current tab", async ({ page }) => {
  await open(page, 1440, 960, "de")
  await deliver(page, [proposal, newcomer])
  await page.getByTestId("submission-select-mode").click()
  await page.getByTestId("submission-select-s1").check()
  const row = page.locator("#submission-open-s2")
  await row.click()
  await page.getByTestId("submission-filter-pending").click()
  await expect(page.getByTestId("submission-select-s1")).toBeChecked()
  await expect(row).toHaveAttribute("aria-current", "true")
})

test("names the proposal and describes its metadata to assistive technology", async ({ page }) => {
  await open(page, 1440, 960, "de")
  await deliver(page, [proposal, { ...newcomer, status: "approved", target: { kind: "quiz", id: "q1", subject: quiz } }])
  const row = page.locator("#submission-open-s1")
  await expect(row).toHaveAccessibleName(proposal.question.question)
  await expect(row).toHaveAccessibleDescription(/Geografie.*Catherine de Montmorency-Wüthrich.*24\.12\.26/)
  await page.getByTestId("submission-filter-approved").click()
  await expect(page.locator("#submission-open-s2")).toHaveAccessibleDescription(new RegExp(quiz))
})

test("shows complete phone titles and only shows checkboxes in selection mode", async ({ page }) => {
  await open(page, 360, 640, "de")
  const question = "In welchem Jahr landeten Menschen erstmals auf dem Mond?"
  await deliver(page, [{ ...proposal, question: { ...proposal.question, question } }])
  const row = page.getByTestId("submission-row-s1")
  const title = row.getByText(question, { exact: true })
  await expect(title).toBeVisible()
  expect(await title.evaluate(element => element.scrollHeight <= element.clientHeight)).toBe(true)
  await expect(page.getByRole("checkbox")).toHaveCount(0)
  await page.getByRole("button", { name: de.result.select, exact: true }).click()
  await row.getByRole("checkbox").check()
  await page.getByRole("button", { name: common.cancel, exact: true }).click()
  await expect(page.getByRole("checkbox")).toHaveCount(0)
  await page.getByRole("button", { name: de.result.select, exact: true }).click()
  await expect(row.getByRole("checkbox")).not.toBeChecked()
})

test("labels submission and decision dates, including older records with neither decision date nor target", async ({ page }) => {
  await open(page, 1440, 960, "de")
  await deliver(page, [
    { ...proposal, status: "approved", decidedAt: "2026-12-26T10:00:00Z" },
    { ...newcomer, status: "approved" },
  ])
  await page.getByTestId("submission-filter-approved").click()
  const detail = page.getByTestId("submission-detail")
  await expect(detail.getByText("Eingereicht am", { exact: true })).toBeVisible()
  await expect(detail.getByText("Entschieden am", { exact: true })).toBeVisible()
  await expect(detail.getByText(/^24\.12\.26/)).toBeVisible()
  await expect(detail.getByText(/^26\.12\.26/)).toBeVisible()
  await page.locator("#submission-open-s2").click()
  await expect(detail.getByText("Eingereicht am", { exact: true })).toBeVisible()
  await expect(detail.getByText("Entschieden am", { exact: true })).toHaveCount(0)
})

test("renders formulas in the detail heading and avoids repeating legacy questions", async ({ page }) => {
  await open(page, 1440, 960, "de")
  const question = String.raw`Was ist \(\frac{1}{2}\)?`
  const olderQuestion = "Ergänze den Satz"
  await deliver(page, [
    { ...proposal, question: { ...proposal.question, question } },
    { ...newcomer, question: { ...newcomer.question, question: olderQuestion, type: "fill-blank" } },
  ])
  const detail = page.getByTestId("submission-detail")
  await expect(detail.getByRole("heading").locator(".katex")).toBeVisible()
  await expect(detail.locator("details")).not.toHaveAttribute("open", "")
  await page.locator("#submission-open-s2").click()
  await expect(detail.getByText(olderQuestion, { exact: true })).toHaveCount(1)
})

test("keeps focus in search when an approval is acknowledged", async ({ page }) => {
  await open(page, 1440, 960, "de")
  await deliver(page, [proposal, newcomer])
  await watchDecisions(page)
  await page.getByRole("button", { name: copy.editor.target, exact: true }).click()
  await page.getByRole("dialog").getByRole("button", { name: copy.editor.catalog, exact: true }).click()
  await page.getByTestId("submission-approve").click()
  const search = page.getByRole("textbox", { name: copy.search })
  await search.fill("Bundesstadt")
  await answerDecision(page, { ok: true, version: 4 })
  await expect(page.getByTestId("submission-filter-pending")).toHaveText("Offen1")
  await expect(search).toBeFocused()
  await page.keyboard.press("Space")
  await expect(search).toHaveValue("Bundesstadt ")
})

test("tablet detail actions apply only to the displayed proposal during bulk selection", async ({ page }) => {
  await open(page, 768, 1024, "de")
  await deliver(page, [proposal, newcomer])
  await watchDecisions(page)
  await page.getByTestId("submission-select-mode").click()
  const selected = page.getByTestId("submission-select-s1")
  await selected.check()
  await page.locator("#submission-open-s2").click()
  const sheet = page.getByRole("dialog", { name: copy.review })
  await expect(sheet.getByRole("heading", { name: newcomer.question.question })).toBeVisible()
  await sheet.getByRole("button", { name: copy.editor.target, exact: true }).click()
  await page.getByRole("dialog").getByRole("button", { name: copy.editor.catalog, exact: true }).click()
  await sheet.getByTestId("submission-approve").click()
  expect(await decisions(page)).toEqual([
    { event: manager.APPROVE_SUBMISSION, payload: { id: newcomer.id, version: newcomer.version, toCatalog: true } },
  ])
  await answerDecision(page, { ok: true, version: 4 })
  await expect(sheet.getByText(proposal.question.question, { exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(selected).toBeChecked()
})

async function openReason(page: Page) {
  await page.getByRole("button", { name: copy.rejectMenu }).click()
  await page.getByRole("menuitem", { name: copy.reasons.other }).click()
  const dialog = page.getByRole("dialog", { name: copy.rejectTitle })
  await dialog.getByRole("textbox").fill(customReason)
  return dialog
}

test("M10 sends one destination per approval and presents a remotely decided proposal as read-only", async ({ page }) => {
  await open(page, 1440, 960, "de")
  await watchDecisions(page)
  const remote = entries[3]
  await deliver(page, [proposal, newcomer, remote])
  const openTab = page.getByTestId("submission-filter-pending")
  const target = page.getByRole("button", { name: copy.editor.target, exact: true })
  const approve = page.getByTestId("submission-approve")
  await target.click()
  await page.getByRole("dialog").getByRole("button", { name: quiz }).first().click()
  await approve.click()
  await expect(openTab).toHaveText("Offen3")
  await answerDecision(page, { ok: true, version: 4 })
  await expect(openTab).toHaveText("Offen2")
  await expect(page.locator("#submission-open-s2")).toBeFocused()

  const approved: Submission = { ...proposal, status: "approved", version: 4, target: { kind: "quiz", id: "q1", subject: quiz } }
  await deliver(page, [approved, newcomer, remote], undefined, true)
  await expect(approve).toHaveCount(0)
  await target.click()
  const picker = page.getByRole("dialog")
  await expect(picker.getByRole("button", { name: quiz })).toHaveCount(0)
  await expect(picker.getByRole("button", { name: "Archived" })).toHaveCount(0)
  await picker.getByRole("button", { name: copy.editor.catalog, exact: true }).click()
  await approve.click()
  await answerDecision(page, { ok: true, version: 4 })
  await expect(openTab).toHaveText("Offen1")

  const inCatalog: Submission = { ...newcomer, status: "approved", version: 4, target: { kind: "catalog", id: "c1" } }
  await deliver(page, [approved, inCatalog, { ...remote, status: "approved", version: 4 }], undefined, true)
  await expect(openTab).toHaveText("Offen0")
  await expect(page.locator("#submission-open-s3")).toHaveCount(0)
  await page.getByTestId("submission-filter-approved").click()
  await page.locator("#submission-open-s3").click()
  await expect(page.getByTestId("submission-detail")).toContainText(remote.question.question)
  await expect(approve).toHaveCount(0)
  expect(await decisions(page)).toEqual([
    { event: manager.APPROVE_SUBMISSION, payload: { id: proposal.id, version: 3, quizzId: "q1" } },
    { event: manager.APPROVE_SUBMISSION, payload: { id: newcomer.id, version: 3, toCatalog: true } },
  ])
})

test("after the last approval the mobile sheet returns keyboard focus to the open tab", async ({ page }) => {
  await open(page, 390, 844, "de")
  await watchDecisions(page)
  await deliver(page, [proposal])
  await page.locator("#submission-open-s1").click()
  const sheet = page.getByRole("dialog", { name: copy.review })
  await sheet.getByRole("button", { name: copy.editor.target }).click()
  await page.getByRole("dialog").getByRole("button", { name: copy.editor.catalog, exact: true }).click()
  await sheet.getByTestId("submission-approve").click()
  await answerDecision(page, { ok: true, version: 4 })
  await expect(sheet).toBeHidden()
  await expect(page.getByTestId("submission-filter-pending")).toBeFocused()
})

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
  await page.getByTestId("submission-select-mode").click()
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
  await page.getByRole("tab", { name: /^Übernommen/ }).click()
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
  await page.getByRole("tab", { name: /^Übernommen/ }).click()
  const row = page.getByTestId("submission-row-s1")
  await expect(row.getByRole("link")).toHaveCount(0)
  await expect(row).toContainText(copy.statusFilter.approved)
  await expect(row).not.toContainText(target.id)
  await page.getByRole("button", { name: copy.reopen, exact: true }).click()
  await answerDecision(page, { error: "errors:submission.targetChanged" })
  await expect(page.getByRole("alertdialog")).toContainText("Die Frage lässt sich nicht aus dem Ziel entfernen.")
})

/** The wheel over a detail column that has nothing to scroll moves the page. */
async function wheelOverColumn(page: Page) {
  const column = page.locator("aside.workspace-split-column")
  await expect(column).toBeVisible()
  expect(await column.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0)
  const pageTop = () => column.evaluate(element => element.closest(".console-scroll")!.scrollTop)
  expect(await pageTop()).toBe(0)
  await column.hover()
  await page.mouse.wheel(0, 400)
  await expect.poll(pageTop).toBeGreaterThan(0)
}

test("the wheel over the proposal details scrolls the page", async ({ page }) => {
  await open(page, 1440, 1200, "de")
  await deliver(page, entries)
  await wheelOverColumn(page)
})

test("the wheel over the result details scrolls the page", async ({ page }) => {
  await open(page, 1440, 960, "de", "/manager/config/results")
  await page.evaluate(() => (window as unknown as { setManagerConfig: (_patch: object) => void }).setManagerConfig({
    results: Array.from({ length: 30 }, (_, i) => ({ id: "r" + i, subject: "Result " + i, date: "2026-12-24T10:00:00Z", playerCount: 1 })),
  }))
  await page.getByText("Result 29", { exact: true }).waitFor()
  await page.locator(".workspace-row button[aria-pressed]").first().click()
  await page.evaluate(() => document.querySelector(".workspace-split")!.closest(".console-scroll")!.scrollTo(0, 0))
  await wheelOverColumn(page)
})

const long = entries.slice(0, 3).map((entry, i): Submission => ({
  ...entry,
  question: { ...entries[1].question, question: "Welche Stadt ist gemeint? ".repeat(6) + i, answers: ["Zürich", "Bern", "Genf", "Lausanne"] },
}))

const shots = process.env.M019_CAPTURE
const scrollSizes = shots
  ? [{ width: 1440, height: 960 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]
  : [{ width: 360, height: 640 }, { width: 1366, height: 768 }]

for (const { width, height } of scrollSizes) {
  test(`the next proposal starts at the top after an approval at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height, "de")
    await deliver(page, long)
    await watchDecisions(page)
    const phone = width <= 960
    if (phone) await page.locator("#submission-open-s0").click()
    const scroller = phone
      ? page.getByRole("dialog", { name: copy.review }).locator("[data-dialog-body]")
      : page.locator("aside.workspace-split-column")
    await scroller.getByRole("button", { name: copy.editor.target, exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name: copy.editor.catalog, exact: true }).click()
    await scroller.evaluate(element => { element.scrollTop = element.scrollHeight })
    if (!shots) expect(await scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    await page.getByTestId("submission-approve").click()
    await answerDecision(page, { ok: true, version: 4 })
    await expect(scroller.getByRole("heading", { name: long[1].question.question })).toBeAttached()
    if (shots) await page.screenshot({
      path: fileURLToPath(new URL(`../../../../../scratchpad/m019-bilder/${shots}-${width}x${height}.png`, import.meta.url)),
      animations: "disabled",
    })
    if (shots !== "before") await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBe(0)
  })
}

test("keeps focus in search when a reopening is acknowledged", async ({ page }) => {
  await open(page, 1440, 960, "de")
  await deliver(page, [proposal, newcomer].map(entry => ({
    ...entry, status: "approved" as const, target: { kind: "quiz" as const, id: "q1", subject: quiz },
  })))
  await watchDecisions(page)
  await page.getByTestId("submission-filter-approved").click()
  await page.getByTestId("submission-detail").getByRole("button", { name: copy.reopen }).click()
  const search = page.getByRole("textbox", { name: copy.search })
  await search.fill("Bundesstadt")
  await answerDecision(page, { ok: true, version: 4 })
  await expect(page.getByTestId("submission-filter-approved")).toHaveText("Übernommen1")
  await expect(search).toBeFocused()
})
