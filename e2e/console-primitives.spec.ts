// Browser checks for the manager console primitives: keyboard paths, portal
// theming and touch targets. These need real focus, layout and hit testing,
// which the node-only Vitest setup cannot provide.
//
// Needs no running twin: the harness page is bundled in memory and served
// through request interception.
import { expect, test, type Locator, type Page } from "@playwright/test"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ORIGIN = "http://localhost:4199"
const PHONE = { width: 375, height: 667 }
const PHONE_VIEWPORTS = [PHONE, { width: 390, height: 844 }, { width: 440, height: 956 }]
const DESKTOP = { width: 1280, height: 800 }
const CONSOLE_PRIMARY = "rgb(12, 49, 73)"
const MIN_TARGET = 44

const e2eDir = path.dirname(fileURLToPath(import.meta.url))
const webDir = path.resolve(e2eDir, "../packages/web")

const files = new Map<string, string | Uint8Array>()
let html = ""

const CONTENT_TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
}

test.beforeAll(async () => {
  test.setTimeout(300_000)
  // Vite and Tailwind are dependencies of packages/web, not of e2e.
  const fromWeb = (file: string) =>
    import(pathToFileURL(path.join(webDir, "node_modules", file)).href)
  const { build } = await fromWeb("vite/dist/node/index.js")
  const { default: tailwindcss } = await fromWeb(
    "@tailwindcss/vite/dist/index.mjs",
  )

  const result = await build({
    configFile: false,
    envDir: false,
    root: webDir,
    logLevel: "error",
    plugins: [tailwindcss()],
    define: { __APP_VERSION__: '"e2e"' },
    resolve: {
      alias: {
        "@razzoozle/web": path.join(webDir, "src"),
        "@razzoozle/common": path.resolve(webDir, "../common/src"),
      },
      // The harness lives outside packages/web, so resolve these from there.
      dedupe: ["react", "react-dom", "@tanstack/react-router"],
    },
    build: {
      write: false,
      copyPublicDir: false,
      minify: false,
      target: "esnext",
      rollupOptions: { input: path.join(e2eDir, "fixtures/console-harness.tsx") },
    },
  })

  let head = ""
  const output = [result].flat().flatMap((bundle) => bundle.output)
  // Like Vite's own HTML, link the styles of statically imported chunks first.
  const cssOf = (name: string, seen = new Set<string>()): string[] => {
    if (seen.has(name)) return []
    seen.add(name)
    const chunk = output.find((file) => file.fileName === name)
    if (chunk?.type !== "chunk") return []
    return [
      ...chunk.imports.flatMap((entry: string) => cssOf(entry, seen)),
      ...(chunk.viteMetadata?.importedCss ?? []),
    ]
  }
  for (const file of output) {
    files.set(`/${file.fileName}`, file.type === "chunk" ? file.code : file.source)
    if (file.type === "chunk" && file.isEntry) {
      head += `<script type="module" src="/${file.fileName}"></script>`
      for (const css of cssOf(file.fileName)) {
        head += `<link rel="stylesheet" href="/${css}">`
      }
    }
  }
  html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}</head><body><div id="root"></div></body></html>`
})

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "en"))
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname.startsWith("/manager/")) {
      return route.fulfill({ contentType: "text/html", body: html })
    }
    const file = files.get(pathname)
    if (file === undefined) return route.fulfill({ status: 404, body: "" })
    return route.fulfill({
      contentType:
        CONTENT_TYPES[path.extname(pathname)] ?? "application/octet-stream",
      body: typeof file === "string" ? file : Buffer.from(file),
    })
  })
})

const openTab = async (page: Page, tab: string, viewport = PHONE) => {
  await page.setViewportSize(viewport)
  await page.goto(`${ORIGIN}/manager/config/${tab}`)
  await expect(page.getByRole("tabpanel").first()).toBeVisible()
}

const serverEvent = (page: Page, event: string, payload: unknown) =>
  page.evaluate(
    ([name, data]) =>
      (
        window as unknown as {
          serverEvent: (_name: unknown, _data: unknown) => void
        }
      ).serverEvent(name, data),
    [event, payload] as const,
  )

const replyMediaList = (page: Page, items: typeof media) =>
  expect.poll(() => page.evaluate(
    (list) => (window as unknown as {
      replyMediaList: (_items: typeof media) => boolean
    }).replyMediaList(list),
    items,
  )).toBe(true)

const expectConsoleTheme = async (content: Locator) => {
  await expect(content).toBeVisible()
  await expect(content).toHaveCSS("border-top-left-radius", "4px")
  expect(
    await content.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--color-primary").trim(),
    ),
  ).toBe("#0c3149")
}

const expectFocusRing = async (control: Locator) => {
  await expect(control).toBeFocused()
  await expect(control).toHaveCSS("outline-style", "solid")
  await expect(control).toHaveCSS("outline-width", "2px")
  await expect(control).toHaveCSS("outline-color", CONSOLE_PRIMARY)
}

const expectTouchTarget = async (control: Locator) => {
  await control.scrollIntoViewIfNeeded()
  const box = (await control.boundingBox())!
  expect(box.height, String(control)).toBeGreaterThanOrEqual(MIN_TARGET)
  expect(box.width, String(control)).toBeGreaterThanOrEqual(MIN_TARGET)
}

// WCAG contrast against the first opaque surface behind the text.
const contrastRatio = (control: Locator) =>
  control.evaluate((el) => {
    const context = document.createElement("canvas").getContext("2d")!
    const luminance = (color: string) => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map(
        (channel) => {
          const value = channel / 255
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4
        },
      )
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const { color } = getComputedStyle(el)
    let surface = el
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") {
      surface = surface.parentElement
    }
    const { backgroundColor } = getComputedStyle(surface)
    const [dark, light] = [luminance(color), luminance(backgroundColor)].sort(
      (a, b) => a - b,
    )
    return (light + 0.05) / (dark + 0.05)
  })

// Clicks just inside the top and bottom edge of the 44px target, i.e. outside
// the painted track, and expects each click to flip the switch.
const expectSwitchTogglesAtEdges = async (page: Page, control: Locator) => {
  await control.evaluate((el) => el.scrollIntoView({ block: "center" }))
  const box = (await control.boundingBox())!
  expect(box.height).toBeLessThan(MIN_TARGET)
  const centerY = box.y + box.height / 2

  for (const offset of [1 - MIN_TARGET / 2, MIN_TARGET / 2 - 1]) {
    // Server-backed toggles are disabled until their optimistic write settles.
    await expect(control).toBeEnabled({ timeout: 15_000 })
    const before = await control.getAttribute("aria-checked")
    await page.mouse.click(box.x + box.width / 2, centerY + offset)
    await expect(control).toHaveAttribute(
      "aria-checked",
      before === "true" ? "false" : "true",
    )
    // Toggling can add or remove rows below; the switch itself must not move.
    expect((await control.boundingBox())!.y).toBeCloseTo(box.y, 0)
  }
}

test.describe("keyboard", () => {
  test("game options skip the disabled scoring fieldset on reopening", async ({ page }) => {
    await openTab(page, "play", DESKTOP)
    await page.getByTestId("quizz-row-quiz-1").press("Enter")
    if (await page.getByTestId("play-sheet-btn").isVisible()) await page.getByTestId("play-sheet-btn").click()
    const opener = page.getByTestId("play-options-btn")
    await opener.press("Enter")
    const limit = page.locator("#play-time-limit-switch")
    await limit.press("Space")
    await page.getByTestId("play-options-apply-btn").press("Enter")
    await expect(opener).toBeFocused()
    await opener.press("Enter")
    await expect(page.getByTestId("play-scoring-mode").getByRole("radio").first()).toBeDisabled()
    await expect(limit).toBeFocused()
  })

  test("quiz bulk delete returns to the opener on Escape and to Select all on confirmation", async ({ page }) => {
    await openTab(page, "play")
    await page.getByTestId("quiz-select").click()
    const all = page.getByTestId("quizz-select-all")
    await all.press("Space")
    const opener = page.getByRole("toolbar").getByRole("button", { name: "Delete", exact: true })
    await opener.press("Enter")
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(opener).toBeFocused()
    await opener.press("Enter")
    await dialog.getByRole("button", { name: "Delete", exact: true }).press("Enter")
    await expect(all).toBeFocused()
  })

  test("short names open a keyboard-scrollable sheet that resets and announces the next person", async ({ page }) => {
    await openTab(page, "results")
    await page.getByRole("button", { name: /Open result for .*Result one/ }).click()
    await serverEvent(page, "results:data", {
      id: "result-1", subject: "Result one", date: "2026-01-01T10:00:00.000Z",
      players: [{ username: "Li", points: 100, rank: 1 }, { username: "Bo", points: 0, rank: 2 }],
      questions: Array.from({ length: 30 }, (_, i) => ({
        question: `Question ${i + 1}`, type: "choice", cooldown: 3, time: 20, answers: ["Yes", "No"], solutions: [0],
        playerAnswers: [{ playerName: "Li", answerId: 0 }, { playerName: "Bo", answerId: 1 }],
      })),
    })
    await page.getByRole("button", { name: "Open analysis", exact: true }).click()
    const dialog = page.getByRole("dialog")
    const name = dialog.getByRole("button", { name: "Li", exact: true })
    await expectTouchTarget(name)
    await dialog.getByRole("radio", { name: "By person" }).press("Space")
    await expectTouchTarget(name)
    await name.press("Enter")
    const region = dialog.getByRole("region", { name: "Li" })
    await dialog.getByRole("button", { name: "Close" }).press("Tab")
    await expectFocusRing(region)
    await page.keyboard.press("End")
    await expect(region.getByText("Question 30")).toBeInViewport()
    const next = dialog.getByRole("button", { name: "Next person" })
    await next.press("Enter")
    await expect(dialog.getByRole("region", { name: "Bo" })).toHaveJSProperty("scrollTop", 0)
    await expect(next).toBeFocused()
    const status = dialog.getByRole("status")
    await expect(status).toHaveAttribute("aria-atomic", "true")
    await expect(status).toHaveText(/Bo.*0 of 30 correct/)
  })

  for (const viewport of PHONE_VIEWPORTS) {
    test(`reaches every drawer entry from the profile at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await openTab(page, "profile", viewport)
      await page.getByRole("button", { name: "Open navigation" }).focus()
      await page.keyboard.press("Enter")

      const drawer = page.getByRole("dialog")
      const tabs = drawer.getByRole("tab")
      await expect(drawer.getByRole("button", { name: "Close" })).toBeFocused()

      await page.keyboard.press("Tab")
      await expectFocusRing(tabs.first())
      const count = await tabs.count()
      for (let index = 1; index < count; index++) {
        await page.keyboard.press("ArrowDown")
        await expect(tabs.nth(index)).toBeFocused()
      }

      await page.keyboard.press("Home")
      await page.keyboard.press("ArrowDown")
      await page.keyboard.press("Enter")
      await expect(drawer).toBeHidden()
      await expect(page).toHaveURL(/\/manager\/config\/running$/)
    })
  }

  test("reaches the desktop tabs from the profile", async ({ page }) => {
    await openTab(page, "profile", DESKTOP)
    const tabs = page.locator("header").first().getByRole("tab")

    await page.locator("header").first().getByRole("button").first().focus()
    await page.keyboard.press("Tab")
    await expect(tabs.first()).toBeFocused()
    await page.keyboard.press("ArrowRight")
    await expect(tabs.nth(1)).toBeFocused()
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true")
  })

  test("moves through the quiz row menu with a visible ring", async ({
    page,
  }) => {
    await openTab(page, "play")
    const trigger = page.getByRole("button", { name: "More options" })
    await trigger.focus()
    await page.keyboard.press("Enter")

    const items = page.getByRole("menuitem")
    const last = (await items.count()) - 1
    await expectFocusRing(items.first())
    await page.keyboard.press("ArrowDown")
    await expectFocusRing(items.nth(1))
    await page.keyboard.press("End")
    await expect(items.nth(last)).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await expect(items.first()).toBeFocused()
    await page.keyboard.press("ArrowUp")
    await expect(items.nth(last)).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(trigger).toBeFocused()
  })

  test("shows the focus ring on both skeleton editors", async ({ page }) => {
    await openTab(page, "dev")
    for (const label of ["CSS code", "JavaScript code"]) {
      const editor = page.getByLabel(label, { exact: true })
      await editor.focus()
      await expectFocusRing(editor)
    }
  })

  for (const [tab, triggerId] of [
    ["dev", "dev-reset-btn"],
    ["achievements", "achievements-reset-btn"],
    ["dev", null],
  ] as const) {
    test(`restores focus after Escape, cancel and confirm on ${triggerId ?? "skeleton reset"}`, async ({ page }) => {
      await openTab(page, tab)
      const trigger = triggerId
        ? page.getByTestId(triggerId)
        : page.getByRole("button", { name: "Reset to defaults", exact: true }).last()
      const previous = tab === "dev"
        ? page.getByLabel("CSS code", { exact: true })
        : page.getByRole("spinbutton").first()

      await previous.focus()
      // Reproduce browsers that leave the previously focused field active on mouse clicks.
      await trigger.evaluate((button) => {
        button.addEventListener("mousedown", (event) => event.preventDefault(), { once: true })
      })
      await trigger.click()
      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await expect(trigger).toBeFocused()

      await trigger.click()
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
      await expect(dialog).toBeHidden()
      await expect(trigger).toBeFocused()

      const editor = page.getByLabel("CSS code", { exact: true })
      if (!triggerId) await editor.fill("body {}")
      await trigger.click()
      await dialog.getByRole("button", {
        name: tab === "achievements" ? "Reset all to default" : "Reset",
        exact: true,
      }).click()
      await expect(dialog).toBeHidden()

      if (triggerId) {
        await expect(trigger).toBeFocused()
      } else {
        await expect(page.getByRole("button", { name: /^Resetting/ })).toBeDisabled()
        await expect(page.getByRole("button", { name: "Upload skeleton (ZIP)" })).toBeFocused()
        await expect(editor).toHaveValue("body {}")

        await serverEvent(page, "manager:resetSkeletonSuccess", "")
        await expect(editor).toHaveValue("")
        await expect(trigger).toBeEnabled()
      }
    })
  }
})

test.describe("game theme stays out of the console", () => {
  test("language selector keeps its trigger and portaled options readable", async ({ page }) => {
    await openTab(page, "profile")
    const trigger = page.locator("header").first().getByRole("combobox")
    expect(await contrastRatio(trigger)).toBeGreaterThanOrEqual(4.5)
    await trigger.click()
    const listbox = page.getByRole("listbox")
    await expectConsoleTheme(listbox)
    for (const option of await listbox.getByRole("option").all()) {
      expect(await contrastRatio(option)).toBeGreaterThanOrEqual(4.5)
    }
  })

  test("quiz delete action stays readable at rest and on hover", async ({ page }) => {
    await openTab(page, "play")
    await page.getByRole("button", { name: "More options" }).click()
    const item = page.getByRole("menuitem", { name: "Delete quiz" })
    expect(await contrastRatio(item)).toBeGreaterThanOrEqual(4.5)
    await item.hover()
    await expect(item).toHaveCSS("background-color", "rgb(251, 233, 234)")
    expect(await contrastRatio(item)).toBeGreaterThanOrEqual(4.5)
  })

  test("delete confirmation", async ({ page }) => {
    await openTab(page, "play")
    await page.getByRole("button", { name: "More options" }).focus()
    await page.keyboard.press("Enter")
    await page.keyboard.press("End")
    await page.keyboard.press("Enter")

    const dialog = page.getByRole("alertdialog")
    await expectConsoleTheme(dialog)
    await page.keyboard.press("Tab")
    const confirm = dialog.getByRole("button").last()
    await expectFocusRing(confirm)
    await expect(confirm).toHaveCSS("color", "rgb(156, 38, 50)")
    expect(await contrastRatio(confirm)).toBeGreaterThanOrEqual(4.5)
  })

  test("class select in the print dialog", async ({ page }) => {
    await openTab(page, "students")
    const sendLists = async () => {
      await serverEvent(page, "class:data", [
        { id: 1, name: "Class 1a", createdAt: "2026-01-01T10:00:00.000Z" },
      ])
      await serverEvent(page, "class:allStudentsData", {
        students: [
          { id: 1, displayName: "Ada", classes: [{ id: 1, name: "Class 1a" }] },
        ],
      })
    }
    await sendLists()
    await page.getByTestId("print-credentials-button").click()
    // The dialog mounts with the first student and requests its own lists.
    await sendLists()

    const trigger = page.getByTestId("print-dialog-class-select")
    await expectTouchTarget(trigger)
    await trigger.click()
    await expectConsoleTheme(page.getByRole("listbox"))
    await expectTouchTarget(page.getByRole("option", { name: "Class 1a" }))
  })

  test("result dialog", async ({ page }) => {
    // On a phone it fills the screen, without a radius (dialogSizes.spec.ts).
    await openTab(page, "results", DESKTOP)
    // Details open only for the row the user asked for.
    await page
      .getByRole("button", { name: /Open result for .*Result one/ })
      .click()
    await serverEvent(page, "results:data", {
      id: "result-1",
      subject: "Result one",
      date: "2026-01-01T10:00:00.000Z",
      players: [{ username: "Ada", points: 100, rank: 1 }],
      questions: [],
    })
    await page.getByRole("button", { name: "Open analysis", exact: true }).click()
    await expectConsoleTheme(page.getByRole("dialog"))
  })

  test("catalog label select", async ({ page }) => {
    await openTab(page, "catalog")
    await serverEvent(page, "label:data", {
      labels: [{ id: 1, name: "Maths", color: "blue" }],
    })
    await serverEvent(page, "catalog:data", [
      {
        id: "entry-1",
        addedAt: "2026-01-01T10:00:00.000Z",
        question: { type: "choice", question: "One plus one?", answers: [] },
      },
    ])
    await page.getByTestId("catalog-row-entry-1").getByRole("button").click()
    await page.getByRole("combobox", { name: "Assign label" }).click()
    await expectConsoleTheme(page.getByRole("listbox"))
  })

  test("active marker", async ({ page }) => {
    await openTab(page, "profile")
    const active = page.locator("header").first().locator('[aria-current="page"]')
    const pinned = await page.locator("section.console-shell").evaluate((shell) => {
      const probe = shell.appendChild(document.createElement("i"))
      probe.style.cssText =
        "background: var(--color-accent); color: var(--ink)"
      const { backgroundColor, color } = getComputedStyle(probe)
      probe.remove()
      return { backgroundColor, color }
    })

    expect(await active.evaluate((el) => getComputedStyle(el, "::after").backgroundColor)).toBe(pinned.backgroundColor)
    await expect(active).toHaveCSS("color", pinned.color)
  })

  // That the preview follows the design is in designEditor.spec.ts.
  test("console shell pins its radius", async ({
    page,
  }) => {
    await openTab(page, "design")
    expect(await page.locator("section.console-shell").evaluate((shell) =>
      getComputedStyle(shell).getPropertyValue("--radius-theme").trim(),
    )).toBe(".25rem")
  })
})

test.describe("DP14 classes, students and confirmations", () => {
  const phone = { width: 390, height: 844 }
  const tablet = { width: 820, height: 1180 }
  const laptop = { width: 1366, height: 768 }
  const DANGER_TINT = "rgb(251, 233, 234)"

  const shot = async (page: Page, name: string, viewports = [PHONE, laptop]) => {
    const dir = process.env.DP14_SHOTS_DIR
    if (!dir) return
    const before = page.viewportSize()!
    for (const viewport of viewports) {
      await page.setViewportSize(viewport)
      // Let entry animations and reflow settle before the picture.
      await page.waitForTimeout(400)
      await page.screenshot({ path: path.join(dir, `${name}-${viewport.width}x${viewport.height}.png`) })
    }
    await page.setViewportSize(before)
  }

  const classes = [{ id: 1, name: "Class 1a", createdAt: "2026-01-01T10:00:00.000Z", studentCount: 1 }]
  const pupils = {
    students: [{ id: 1, displayName: "Ada Example", firstName: "Ada", lastName: "Example", classes: [{ id: 1, name: "Class 1a" }] }],
  }
  const sendLists = async (page: Page, classList: unknown[] = classes, list: unknown = pupils) => {
    await serverEvent(page, "class:data", classList)
    await serverEvent(page, "class:allStudentsData", list)
  }
  const footer = (page: Page) => page.getByTestId("console-action-footer-host")

  for (const viewport of [PHONE, DESKTOP]) {
    test(`creates a label from the footer at ${viewport.width}px`, async ({ page }) => {
      await openTab(page, "labels", viewport)
      const create = page.getByRole("button", { name: "Create label" })
      await expect(create).toHaveCount(1)
      await expect(footer(page).getByRole("button", { name: "Create label" })).toBeDisabled()
      await shot(page, "labels-empty", [viewport])
      const input = page.getByPlaceholder("Label name")
      await input.fill("Maths")
      await create.click()
      // The field empties only once the server lists the label.
      await expect(input).toHaveValue("Maths")
      await serverEvent(page, "label:error", { message: "create_failed" })
      await expect(input).toHaveValue("Maths")
      await create.click()
      await serverEvent(page, "label:data", { labels: [{ id: 1, name: "Maths", color: "blue" }] })
      await expect(input).toHaveValue("")
      await input.fill("Biology")
      await input.press("Enter")
      await serverEvent(page, "label:data", { labels: [{ id: 2, name: "Biology", color: "blue" }] })
      await expect(input).toHaveValue("")
    })
  }

  test("offers one create button on an empty class list", async ({ page }) => {
    await openTab(page, "classes")
    await serverEvent(page, "class:data", [])
    await expect(page.getByText("No classes created yet")).toBeVisible()
    await expect(page.getByRole("button", { name: "Create class" })).toHaveCount(1)
    await shot(page, "classes-empty")
  })

  test("shows a compact empty state for students", async ({ page }) => {
    await openTab(page, "students")
    await sendLists(page, [], { students: [] })
    const title = page.getByText("No students yet", { exact: true })
    await expect(title).toBeVisible()
    expect((await title.locator("..").boundingBox())!.height).toBeLessThanOrEqual(260)
    await shot(page, "students-empty")
  })

  test("colours sharing as an action and deleting as danger", async ({ page }) => {
    await openTab(page, "results")
    const actions = page.getByRole("button", { name: /^More options · Result one/ })
    await actions.click()
    await page.getByRole("menuitem", { name: /share/i }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button").last()).toHaveCSS("background-color", CONSOLE_PRIMARY)
    await shot(page, "share-confirm", [PHONE, phone, laptop])
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
    await actions.click()
    await page.getByRole("menuitem", { name: /delete/i }).click()
    await expect(dialog.getByRole("button").last()).toHaveCSS("background-color", DANGER_TINT)
  })

  test("keeps the class dialog and its name until the server confirms", async ({ page }) => {
    await openTab(page, "classes")
    await serverEvent(page, "class:data", classes)
    await page.getByRole("button", { name: "Create class" }).click()
    const dialog = page.getByRole("dialog")
    const submit = dialog.getByRole("button", { name: "Create", exact: true })
    await expect(submit).toBeDisabled()
    await shot(page, "class-new")
    const name = dialog.getByLabel("Class name")
    await name.fill("Class 2b")
    await submit.click()
    await expect(submit).toBeDisabled()
    await expect(name).toBeDisabled()
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeEnabled()
    await serverEvent(page, "class:error", "errors:class.createFailed")
    await expect(submit).toBeEnabled()
    await expect(name).toHaveValue("Class 2b")
    await expect(page.getByText("Could not create the class.", { exact: false })).toBeVisible()
    await shot(page, "class-error", [PHONE, tablet, laptop])
    await name.press("Enter")
    await serverEvent(page, "class:createSuccess", { id: 2, name: "Class 2b" })
    await expect(dialog).toBeHidden()
  })

  test("keeps the rename dialog until the server confirms", async ({ page }) => {
    await openTab(page, "classes", laptop)
    await serverEvent(page, "class:data", classes)
    await page.getByRole("button", { name: "Edit class" }).click()
    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Class name").fill("Class 1b")
    await dialog.getByRole("button", { name: "Save" }).click()
    await expect(dialog.getByLabel("Class name")).toBeDisabled()
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeEnabled()
    await serverEvent(page, "class:error", "errors:class.updateFailed")
    await expect(dialog.getByLabel("Class name")).toHaveValue("Class 1b")
    await dialog.getByRole("button", { name: "Save" }).click()
    await serverEvent(page, "class:updateSuccess", {})
    await expect(dialog).toBeHidden()
  })

  test("keeps the student form until the server confirms", async ({ page }) => {
    await openTab(page, "students")
    await sendLists(page)
    await footer(page).getByRole("button", { name: "Create student" }).click()
    const dialog = page.getByRole("dialog")
    const submit = dialog.getByRole("button", { name: "Create student" })
    await expect(submit).toBeDisabled()
    await dialog.getByLabel("First name").fill("Lin")
    await dialog.getByLabel("Last name").fill("Example")
    await expect(dialog.getByText("First name", { exact: true })).toBeVisible()
    await shot(page, "student-new")
    await submit.click()
    await expect(submit).toBeDisabled()
    for (const label of ["First name", "Last name", "Date of birth", "Class 1a"]) {
      await expect(dialog.getByLabel(label)).toBeDisabled()
    }
    await serverEvent(page, "class:error", "errors:class.createStudentFailed")
    await expect(dialog.getByLabel("First name")).toHaveValue("Lin")
    await expect(dialog.getByLabel("Last name")).toHaveValue("Example")
    // Cancelling dismisses the dialog while the request is still pending.
    await submit.click()
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
    await footer(page).getByRole("button", { name: "Create student" }).click()
    const form = page.getByRole("dialog", { name: "Create student" })
    await expect(form.getByLabel("First name")).toBeDisabled()
    await expect(form.getByRole("button", { name: "Create student" })).toBeDisabled()
    const created = (id: number, firstName: string) => serverEvent(page, "class:studentCreated", {
      id, displayName: `${firstName} Example`, firstName, lastName: "Example",
      pin: "🐱🕷️✈️🐶", labels: ["cat", "spider", "plane", "dog"], classes: [],
    })
    await created(2, "Lin")
    await expect(page.getByRole("dialog", { name: /login code/i })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(form.getByLabel("First name")).toHaveValue("")
    await form.getByLabel("First name").fill("Mia")
    await form.getByLabel("Last name").fill("Example")
    await form.getByRole("button", { name: "Create student" }).click()
    await created(3, "Mia")
    await expect(form).toHaveCount(0)
    // The login code takes over, and the next form starts empty.
    await expect(page.getByRole("dialog")).toContainText("Mia Example")
    await page.keyboard.press("Escape")
    await footer(page).getByRole("button", { name: "Create student" }).click()
    await expect(page.getByRole("dialog").getByLabel("First name")).toHaveValue("")
  })

  test("focuses the first name when it exceeds the UTF-8 limit", async ({ page }) => {
    await openTab(page, "students")
    await sendLists(page)
    await footer(page).getByRole("button", { name: "Create student" }).click()
    const dialog = page.getByRole("dialog")
    const name = dialog.getByLabel("First name")
    await name.fill("é".repeat(128))
    await dialog.getByRole("button", { name: "Create student" }).click()
    await expect(name).toBeFocused()
    await expect(name).toHaveAttribute("aria-invalid", "true")
    await expect(name).toHaveAccessibleDescription("Enter a first name of 1 to 255 UTF-8 bytes.")
    await name.fill(`${"é".repeat(127)}a`)
    await expect(name).not.toHaveAttribute("aria-invalid", "true")
    await dialog.getByRole("button", { name: "Create student" }).click()
    await expect(name).toBeDisabled()
    await serverEvent(page, "class:error", "errors:class.invalidName")
    await expect(name).toBeFocused()
    await expect(name).toHaveAttribute("aria-invalid", "true")
    await expect(name).toHaveValue(`${"é".repeat(127)}a`)
    await expect(page.getByText("Invalid class name")).toHaveCount(0)
  })

  test("can reach both student form actions on a short phone with four classes", async ({ page }) => {
    await openTab(page, "students", { width: 375, height: 600 })
    await sendLists(page, Array.from({ length: 4 }, (_, index) => ({
      ...classes[0], id: index + 1, name: `Class ${index + 1}a`,
    })))
    await footer(page).getByRole("button", { name: "Create student" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toHaveCSS("overflow-y", "auto")
    await dialog.getByLabel("First name").fill("Lin")
    const submit = dialog.getByRole("button", { name: "Create student" })
    const cancel = dialog.getByRole("button", { name: "Cancel" })
    await submit.scrollIntoViewIfNeeded()
    await expect(submit).toBeInViewport()
    await expect(cancel).toBeInViewport()
    await cancel.click()
    await expect(dialog).toBeHidden()
  })

  test("prints the selected students and keeps the trigger at control height", async ({ page }) => {
    await openTab(page, "students", laptop)
    await sendLists(page)
    const trigger = page.getByTestId("print-credentials-button")
    expect((await trigger.boundingBox())!.height).toBeLessThanOrEqual(MIN_TARGET)
    await page.getByTestId("student-select-1").click()
    await shot(page, "students-selected")
    await trigger.click()
    await sendLists(page)
    await expect(page.getByTestId("print-scope-selected")).toBeEnabled()
    await page.getByTestId("print-scope-selected").check()
    await serverEvent(page, "class:pinsData", {
      classId: 1, pins: [{ studentId: 1, pin: "🐱🕷️✈️🐶", active: true }],
    })
    const dialog = page.getByRole("dialog")
    await expect(dialog).toContainText("Currently selected (1)")
    await expect(dialog.getByRole("button", { name: "Print credentials" })).toBeEnabled()
    await shot(page, "print-selected", [PHONE, phone, tablet, laptop])
  })

  test("explains an empty print dialog", async ({ page }) => {
    await openTab(page, "students")
    const lonely = { students: [{ id: 1, displayName: "Ada", classes: [] }] }
    await sendLists(page, [], lonely)
    await page.getByTestId("print-credentials-button").click()
    await sendLists(page, [], lonely)
    const dialog = page.getByRole("dialog")
    await expect(dialog).toContainText("Assign the students to a class first")
    await expect(dialog.getByRole("button", { name: "Print credentials" })).toHaveCount(0)
    await shot(page, "print-no-class")
  })

  test("merges the assignment actions and lists student rows with one button", async ({ page }) => {
    await openTab(page, "students", phone)
    await sendLists(page)
    await shot(page, "students-list", [PHONE, phone])
    const tick = page.getByTestId("student-select-1")
    await tick.click()
    await page.getByRole("toolbar").getByRole("button", { name: "More options" }).click()
    await expect(page.getByRole("menuitem")).toHaveCount(4)
    await expect(page.getByRole("menuitem", { name: "Assign class" })).toBeEnabled()
    await shot(page, "students-bulk", [PHONE])
    await page.keyboard.press("Escape")
    await tick.locator("xpath=ancestor::label/..").getByRole("button", { name: "More options" }).click()
    await expect(page.getByRole("menuitem")).toHaveCount(2)
  })

  test("gives user inputs the width of the role select", async ({ page }) => {
    await page.route(`${ORIGIN}/api/users`, (route) => route.fulfill({ json: [] }))
    await openTab(page, "users")
    await page.getByTestId("users-create-btn").click()
    const dialog = page.getByRole("dialog")
    const name = (await dialog.locator("#create-user-username").boundingBox())!
    const role = (await dialog.locator("#create-user-role").boundingBox())!
    expect(Math.abs(name.width - role.width)).toBeLessThanOrEqual(1)
    await shot(page, "user-new")
  })

  test("sizes the password fields of the profile", async ({ page }) => {
    await openTab(page, "profile")
    const field = page.locator("#current-password")
    const column = (await field.locator("..").boundingBox())!
    expect((await field.boundingBox())!.width).toBeCloseTo(column.width, 0)
    await shot(page, "profile")
    // On a laptop the three fields share one row across the whole column.
    await page.setViewportSize(laptop)
    const panel = (await page.getByRole("tabpanel").locator(":scope > div").boundingBox())!
    const boxes = []
    for (const id of ["current", "new", "confirm"]) {
      boxes.push((await page.locator(`#${id}-password`).boundingBox())!)
    }
    expect(new Set(boxes.map((box) => box.y)).size).toBe(1)
    for (const box of boxes) expect(box.width).toBeCloseTo((panel.width - 2 * 16) / 3, 0)
  })
})

test("game mode sections follow the page heading", async ({ page }) => {
  await openTab(page, "gamemode")
  const panel = page.getByRole("tabpanel").first()
  await expect(panel.getByRole("heading", { level: 1 })).toHaveCount(1)
  await expect(panel.getByRole("tab")).toHaveText([
    "Game flow",
    "Game worlds",
    "End screen",
    "School",
  ])
  await page.getByTestId("gamemode-worlds").click()
  await expect(panel.getByRole("heading", { name: "Flower Battle" })).toBeVisible()
})

const useLanguage = (page: Page, language: string) =>
  page.route(`${ORIGIN}/manager/**`, (route) => route.fulfill({
    contentType: "text/html",
    body: html.replace("</head>", `<script>localStorage.setItem('i18nextLng', ${JSON.stringify(language)})</script></head>`),
  }))

test.describe("DP10 console lists", () => {
  const phone = { width: 390, height: 844 }
  const tablet = { width: 820, height: 1180 }
  const laptop = { width: 1366, height: 768 }
  const questions = Array.from({ length: 6 }, (_, i) => ({
    id: String(i + 1),
    question: { type: "choice", question: `Question ${i + 1}?`, answers: [] },
    addedAt: "2026-01-01T10:00:00.000Z",
  }))
  const media = questions.map(({ id, addedAt }) => ({
    id, filename: `Mountain landscape ${id}.webp`, type: "image", category: "questions",
    source: "upload", uploadedAt: addedAt, size: 204800, width: 1920, height: 1080,
    url: `/media/questions/${id}.webp`,
    usage: id === "6" ? [{ quizTitle: "Example", questionIndex: 0, questionLabel: "Mountain?" }] : [],
  }))
  const labels = { labels: [{ id: 1, name: "Maths", color: "blue" }] }
  const capture = async (page: Page, name: string, target?: Locator) => {
    const dir = process.env.DP10_SHOTS_DIR
    if (!dir) return
    await target?.evaluate((node) => node.scrollIntoView({ block: "center" }))
    await page.screenshot({ path: path.join(dir, `${name}-${page.viewportSize()!.width}.png`) })
  }

  for (const size of [PHONE, DESKTOP]) {
    test(`select all and toolbar hit areas at ${size.width}`, async ({ page }) => {
      await openTab(page, "play", size)
      await page.getByTestId("quiz-select").click()
      const row = page.getByTestId("quizz-select-all")
      const label = row.locator("xpath=ancestor::label[1]")
      await label.click({ position: { x: 40, y: 4 } })
      await expect(row).toBeChecked()
      await expectTouchTarget(label)
      const toolbar = page.getByRole("toolbar")
      await capture(page, "quiz-bulk", toolbar)
      for (const action of await toolbar.getByRole("button").all()) {
        await expect(action).toHaveCSS("height", "44px")
      }
      if (size === DESKTOP) {
        await page.setViewportSize(tablet)
        await capture(page, "quiz-bulk", toolbar)
      }
      await toolbar.getByRole("button", { name: "Delete", exact: true }).click()
      await expect(page.getByRole("alertdialog")).toHaveAccessibleDescription(/Quiz one/)
      if (size === PHONE) {
        await page.setViewportSize(phone)
        await capture(page, "quiz-confirm")
      }
    })

    test(`catalog filters have the same height at ${size.width}`, async ({ page }) => {
      await openTab(page, "catalog", size)
      await serverEvent(page, "catalog:data", questions)
      const panel = page.getByRole("tabpanel", { name: "Catalog", exact: true })
      await expect(panel.getByRole("group", { name: "Labels" })).toHaveCount(0)
      await serverEvent(page, "label:data", labels)
      const tabs = panel.getByRole("tab")
      await expect(tabs).toHaveCount(3)
      for (const tab of await tabs.all()) await expectTouchTarget(tab)
      const pills = panel.getByRole("group", { name: "Labels" }).locator("button[aria-pressed]")
      await expect(pills).toHaveCount(2)
      for (const pill of await pills.all()) {
        await expect(pill).toHaveCSS("height", "44px")
      }
      await capture(page, "catalog")
      if (size === DESKTOP) {
        await page.setViewportSize(tablet)
        await capture(page, "catalog")
      }
      await panel.getByRole("button", { name: "Maths", exact: true }).click()
      await expect(page.getByTestId("catalog-row-1")).toHaveCount(0)
      await panel.getByRole("button", { name: "Reset filters" }).click()
      await expect(page.getByTestId("catalog-row-1")).toBeVisible()
    })
  }

  const selectAllIds = {
    play: "quizz", results: "results", catalog: "catalog", media: "media",
    users: "users", classes: "classes", students: "schueler",
  }
  for (const [tab, id] of Object.entries(selectAllIds)) {
    for (const size of [phone, laptop]) {
      test(`${tab}: the first tick moves nothing at ${size.width}`, async ({ page }) => {
        await page.route(`${ORIGIN}/api/users`, (route) => route.fulfill({
          json: [{ id: 1, username: "alice", role: "user", active: true, created_at: "2026-01-01" }],
        }))
        await openTab(page, tab, size)
        if (tab === "catalog") await serverEvent(page, "catalog:data", questions)
        if (tab === "catalog" || tab === "results") await page.getByRole("button", { name: "Select", exact: true }).click()
        if (tab === "media") {
          await replyMediaList(page, media)
          await page.getByRole("button", { name: "Select", exact: true }).click()
        }
        if (tab === "classes" || tab === "students") {
          await serverEvent(page, "class:data", [{ id: 1, name: "Class 1a", active: true, createdAt: "2026-01-01T10:00:00.000Z" }])
          await serverEvent(page, "class:allStudentsData", { students: [{ id: 1, displayName: "Ada", classes: [] }] })
        }
        if (tab === "play") await page.getByTestId("quiz-select").click()
        const all = page.locator(`#${id}-select-all`)
        if (tab === "users") await page.getByRole("button", { name: "Select", exact: true }).click()
        await expect(all).toHaveAccessibleName(["play", "catalog", "media", "results", "users"].includes(tab) ? "All visible" : "Select all")
        const bar = ["catalog", "media", "results"].includes(tab) ? page.getByTestId(`${tab}-bulk-toolbar`) : all.locator("xpath=ancestor::label/../..")
        const tick = page.getByRole("tabpanel").first().getByRole("checkbox").nth(1)
        const row = tab === "media"
          ? page.getByRole("article").first()
          : tab === "catalog" ? page.getByTestId("catalog-row-1")
          : ["play", "results", "users"].includes(tab) ? page.locator(".workspace-row").first() : tick.locator("xpath=ancestor::label/../..")
        const place = async () => {
          const [barBox, rowBox] = [(await bar.boundingBox())!, (await row.boundingBox())!]
          return { height: barBox.height, gap: rowBox.y - barBox.y - barBox.height, y: rowBox.y }
        }
        const before = await place()
        if (tab === "catalog" || tab === "media") expect(before.height).toBeGreaterThanOrEqual(44)
        // On a phone the results keep room for a second line, which longer languages need.
        else expect(before).toMatchObject({ height: 44, gap: tab === "results" && size === phone ? 50 : 2 })
        await tick.click()
        await expect(page.getByRole("toolbar")).toHaveCount(1)
        if (tab === "catalog" || tab === "media") expect((await place()).y).toEqual(before.y)
        else expect(await place()).toEqual(before)
        const inside = await bar.evaluate((el) => {
          const { right } = el.getBoundingClientRect()
          return [...el.querySelectorAll("button")].every((button) => button.getBoundingClientRect().right <= right)
        })
        expect(inside).toBe(true)
        await capture(page, `bar-${tab}`)
      })
    }
  }

  test("the delete dialogs of the results give the focus back to their opener", async ({ page }) => {
    await openTab(page, "results", phone)
    const dialog = page.getByRole("alertdialog")
    const row = page.locator(".workspace-row").getByRole("button", { name: /Result one/, expanded: false }).last()
    await row.click()
    await page.getByRole("menuitem", { name: /Delete result.*Result one.*2026/ }).click()
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(row).toBeFocused()

    await page.getByRole("button", { name: "Select", exact: true }).click()
    const all = page.locator("#results-select-all")
    await all.click()
    const word = page.getByRole("toolbar").getByRole("button", { name: "Delete", exact: true })
    await word.click()
    await page.keyboard.press("Escape")
    await expect(word).toBeFocused()

    // The button is locked while the server deletes.
    await word.click()
    await dialog.getByRole("button", { name: "Delete", exact: true }).click()
    await expect(word).toBeDisabled()
    await expect(all).toBeFocused()
  })

  for (const tab of ["catalog", "media"]) {
    test(`${tab} explains and resets an empty search`, async ({ page }) => {
      await openTab(page, tab, phone)
      if (tab === "media") await replyMediaList(page, media)
      else await serverEvent(page, "catalog:data", questions)
      const search = page.locator(`#${tab}-search`)
      await search.fill("missing")
      await expect(page.getByText(`No matching ${tab === "media" ? "media" : "questions"}`, { exact: true })).toBeVisible()
      const reset = page.getByRole("button", { name: "Reset filters" })
      await capture(page, `${tab}-empty`, reset)
      await reset.click()
      await expect(search).toHaveValue("")
      await expect(page.getByText(tab === "media" ? "Mountain landscape 1" : "Question 1?", { exact: true })).toBeVisible()
    })
  }

  for (const tab of ["catalog", "results", "media"]) {
    test(`${tab} shows selected rows and previews deletion targets`, async ({ page }) => {
      await openTab(page, tab, DESKTOP)
      if (tab === "media") {
        await replyMediaList(page, media)
        await page.getByRole("button", { name: "Select", exact: true }).click()
        const boxes = page.getByRole("article").getByRole("checkbox")
        await expect(boxes).toHaveCount(6)
        await page.setViewportSize(laptop)
        await capture(page, "media")
        await boxes.first().click()
        await boxes.last().click({ modifiers: ["Shift"] })
      } else {
        if (tab === "catalog") await serverEvent(page, "catalog:data", questions)
        if (tab === "catalog" || tab === "results") await page.getByRole("button", { name: "Select", exact: true }).click()
        await page.getByTestId(`${tab}-select-all`).click()
      }
      const toolbar = page.getByRole("toolbar")
      await expect(toolbar).toContainText(tab === "results" ? "1 selected" : "6 selected")
      if (tab === "catalog") {
        await expect(toolbar.getByTestId("catalog-bulk-delete-btn")).toBeVisible()
        await expect(page.getByRole("button", { name: "Create new question" })).toBeVisible()
      } else if (tab === "results") {
        const row = page.locator(".workspace-row").filter({ has: page.getByTestId("result-select-result-1") })
        const tint = await row.evaluate((node) => {
          const probe = node.appendChild(document.createElement("i"))
          probe.style.backgroundColor = "var(--accent-tint)"
          const color = getComputedStyle(probe).backgroundColor
          probe.remove()
          return color
        })
        await expect(row).toHaveCSS("background-color", tint)
      }
      await capture(page, `${tab}-bulk`, toolbar)
      await page.setViewportSize(tablet)
      await capture(page, `${tab}-bulk`, toolbar)
      await page.setViewportSize(phone)
      await capture(page, `${tab}-bulk`, toolbar)
      if (tab === "media") {
        await expectTouchTarget(page.getByRole("article").first().getByRole("checkbox"))
      }
      await toolbar.getByRole("button", { name: "Delete", exact: true }).click()
      const dialog = page.getByRole("alertdialog")
      if (tab === "results") {
        await expect(dialog).toHaveAccessibleDescription(/Result one.*2026/)
      } else {
        const names = tab === "media" ? media.map((item) => item.filename) : questions.map((item) => item.question.question)
        for (const name of names.slice(0, 5)) await expect(dialog).toContainText(name)
        await expect(dialog).not.toContainText(names[5])
        await expect(dialog).toHaveAccessibleDescription(/and 1 more/)
      }
      if (tab === "media") await expect(dialog).toContainText("Used once")
      await page.setViewportSize(tab === "results" ? tablet : tab === "media" ? PHONE : phone)
      await capture(page, `${tab}-confirm`)
    })
  }

  test("M08 catalog excludes read-only hits and cancels a revoked deletion", async ({ page }) => {
    await openTab(page, "catalog", DESKTOP)
    const own = { ...questions[0], tags: ["Mars"], canEdit: true }
    const locked = { ...questions[1], tags: ["Mars"], canEdit: false }
    await serverEvent(page, "catalog:data", [own, locked, questions[2]])
    await page.locator("#catalog-search").fill("Mars")
    await page.getByTestId("catalog-row-2").getByRole("button").click()
    const detail = page.locator(".workspace-detail")
    await expect(detail).toContainText("Read-only")
    await expect(detail.getByRole("button")).toHaveCount(1)
    await expect(detail.getByRole("button")).toHaveAccessibleName("View")
    await page.getByRole("button", { name: "Select", exact: true }).click()
    await page.getByTestId("catalog-select-all").check()
    await expect(page.getByTestId("catalog-row-1").getByRole("checkbox")).toBeChecked()
    await expect(page.getByTestId("catalog-row-2").getByRole("checkbox")).toHaveCount(0)
    await page.getByTestId("catalog-bulk-delete-btn").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("Question 1?")
    await expect(dialog).not.toContainText("Question 2?")
    await serverEvent(page, "catalog:data", [{ ...own, canEdit: false }, locked, questions[2]])
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId("catalog-bulk-delete-btn")).toHaveCount(0)
  })

  test("catalog delete confirms the question", async ({ page }) => {
    await openTab(page, "catalog")
    const question = "Question 1? " + "VeryLongWord".repeat(12)
    await serverEvent(page, "catalog:data", [{ ...questions[0], question: { type: "choice", question, answers: [] } }])
    await page.getByTestId("catalog-row-1").getByRole("button").click()
    await page.getByRole("button", { name: "Remove from catalog" }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText(question)
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await capture(page, "catalog-delete")
  })

  test("empty French library stays below filters and upload is reachable", async ({ page }) => {
    await useLanguage(page, "fr")
    await openTab(page, "media")
    await replyMediaList(page, [])
    const group = page.getByRole("combobox", { name: "Visibilité" })
    const empty = page.getByText("La bibliothèque est vide").locator("..")
    await expect(empty).toBeVisible()
    const last = (await group.boundingBox())!
    expect((await empty.boundingBox())!.y).toBeGreaterThanOrEqual(last.y + last.height)
    await capture(page, "media-fr")
    const upload = page.getByRole("button", { name: "Importer", exact: true })
    await upload.click({ trial: true })
    await expect(upload).toBeInViewport({ ratio: 1 })
    await capture(page, "media-fr-end", upload)
  })

  test("class list and selection keep touch targets", async ({ page }) => {
    await openTab(page, "classes")
    await serverEvent(page, "class:data", [{ id: 1, name: "Class 1a", active: true, createdAt: "2026-01-01T10:00:00.000Z" }])
    const select = page.getByTestId("classes-select-all")
    await expectTouchTarget(select.locator(".."))
    await capture(page, "class-list")
    await select.click()
    const toolbar = page.getByTestId("classes-bulk-toolbar")
    await expect(toolbar).toBeVisible()
    for (const action of await toolbar.getByRole("button").all()) await expectTouchTarget(action)
    await capture(page, "class-bulk", toolbar)
  })

  test("reset password identifies the account", async ({ page }) => {
    await page.route(`${ORIGIN}/api/users`, (route) => route.fulfill({
      json: [{ id: 1, username: "alice", role: "user", active: true, created_at: "2026-01-01" }],
    }))
    await openTab(page, "users", phone)
    await page.getByRole("button", { name: "Select", exact: true }).click()
    await page.locator("#users-select-all").click()
    const toolbar = page.getByRole("toolbar")
    await expect(toolbar).toBeVisible()
    for (const action of await toolbar.getByRole("button").all()) await expectTouchTarget(action)
    await capture(page, "users-bulk", toolbar)
    await page.getByRole("button", { name: "Cancel", exact: true }).click()
    await page.getByTestId("user-select-1").click()
    await page.getByRole("button", { name: "Reset password" }).click()
    await expect(page.getByRole("dialog")).toContainText("alice")
    await capture(page, "user-reset")
  })

  test.describe("touch", () => {
    test.use({ hasTouch: true })
    test("media actions are visible, sized and identify the file", async ({ page }) => {
      await page.route(`${ORIGIN}/media/questions/1.webp`, (route) =>
        route.fulfill({ path: path.join(webDir, "public/og-image.webp") }))
      await openTab(page, "media")
      await replyMediaList(page, media.slice(0, 2))
      const card = page.getByRole("article").first()
      await expect(card).toBeVisible()
      expect((await card.boundingBox())!.width).toBeGreaterThanOrEqual(150)
      const details = card.getByRole("button", { name: "Details · Mountain landscape 1" })
      await expectTouchTarget(details)
      const size = card.getByText("Uploaded · 200 KB", { exact: true })
      await expect(size).toBeVisible()
      expect(await size.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      await capture(page, "media-end", card)
      await details.tap()
      const dialog = page.getByRole("dialog", { name: "Media details" })
      await expect(dialog).toContainText("1920 × 1080 px")
      const remove = dialog.getByRole("button", { name: "Delete", exact: true })
      await expectTouchTarget(remove)
      await remove.tap()
      await expect(page.getByRole("alertdialog")).toHaveAccessibleDescription(/Mountain landscape 1.webp/)
      await capture(page, "media-delete")
      await page.keyboard.press("Escape")
      await expect(dialog).toBeVisible()
      await expect(dialog).not.toContainText("Assign label")
      await capture(page, "media-info")
      await page.setViewportSize(laptop)
      await capture(page, "media-info")
      await serverEvent(page, "label:data", labels)
      await page.setViewportSize(PHONE)
      await details.tap()
      await expect(dialog.getByText("Assign label")).toBeVisible()
      const assignments: unknown[] = []
      await page.exposeFunction("recordMediaLabelAssignment", (data: unknown) => assignments.push(data))
      await page.evaluate(() => {
        const fixture = window as Window & { recordMediaLabelAssignment: (data: unknown) => void }
        Object.assign(fixture, { onSocketEmit: (event: string, data: unknown) => {
          if (event === "label:assign") fixture.recordMediaLabelAssignment(data)
        } })
      })
      await dialog.getByRole("combobox", { name: "Subject", exact: true }).tap()
      await page.getByRole("option", { name: "Maths" }).tap()
      const assignment = { entityType: "media", entityId: "1", labelIds: [1] }
      await expect.poll(() => assignments).toEqual([assignment])
      await serverEvent(page, "label:assigned", assignment)
      await replyMediaList(page, [{ ...media[0], labelIds: [1] }, media[1]])
      await expect(dialog.getByText("Maths", { exact: true })).toBeVisible()
      await expect(dialog).toBeInViewport({ ratio: 1 })
      await dialog.getByRole("button", { name: "Close" }).last().click({ trial: true })
      await capture(page, "media-info-label")
      await page.keyboard.press("Escape")
      await page.setViewportSize(phone)
      await capture(page, "media", card)
    })
  })
})

test.describe("M004 settings rows", () => {
  test("native segmented arrow keys skip a disabled option and keep numeric values", async ({ page }) => {
    await page.goto(`${ORIGIN}/manager/fixture-controls`)
    const teams = page.getByRole("group", { name: "Team count" })
    const one = teams.getByRole("radio", { name: "One team" })
    const two = teams.getByRole("radio", { name: "Two teams" })
    await expect(one).toBeChecked()
    await expect(teams.getByRole("radio", { name: "Automatic" })).toBeDisabled()
    await one.focus()
    await page.keyboard.press("ArrowRight")

    await expect(two).toBeFocused()
    await expect(two).toBeChecked()
    await expect(page.getByTestId("selected-team-count")).toHaveText("number: 2")
    const selected = teams.getByText("Two teams")
    await expect(selected).toHaveCSS("border-top-width", "2px")
    await expect(selected).toHaveCSS("border-top-color", await selected.evaluate((option) => getComputedStyle(option).color))
    await expect(selected).not.toHaveCSS("background-color", CONSOLE_PRIMARY)
    await expect(selected).toHaveCSS("outline-style", "solid")
  })

  test("stacked rows keep the label above the full-width field on desktop", async ({ page }) => {
    await page.setViewportSize(DESKTOP)
    await page.goto(`${ORIGIN}/manager/fixture-controls`)

    for (const [rowId, control] of [
      ["nickname-row", page.getByRole("textbox", { name: "Nickname" })],
      ["fixture-sound", page.getByRole("switch", { name: "Sound" })],
    ] as const) {
      const row = page.locator(`#${rowId}`)
      await expect(control).toBeVisible()
      const labelBox = (await row.locator("label").boundingBox())!
      const controlBox = (await control.boundingBox())!
      expect(controlBox.y).toBeGreaterThanOrEqual(labelBox.y + labelBox.height)
      expect(controlBox.x).toBeCloseTo(labelBox.x, 0)
      const fieldBox = (await row.locator(":scope > div").first().boundingBox())!
      expect(fieldBox.width).toBeCloseTo(labelBox.width, 0)
    }
  })

  test("game flow keeps scoring available with school mode disabled", async ({ page }) => {
    await openTab(page, "gamemode", DESKTOP)
    await page.evaluate(() => {
      (window as unknown as { setManagerConfig: (patch: { klassenEnabled: boolean }) => void })
        .setManagerConfig({ klassenEnabled: false })
    })
    await page.getByTestId("gamemode-school").click()
    await expect(page.locator("#setting-klassen-mode-switch")).not.toBeChecked()
    await page.getByTestId("gamemode-flow").click()

    const scoring = page.locator("#setting-scoring-mode")
    await expect(scoring).toHaveCSS("border-bottom-width", "1px")
    await expect(scoring.getByRole("group")).toBeVisible()
    await expect(scoring.getByRole("radio")).toHaveCount(2)
  })
})

test.describe("DP17 console settings", () => {
  const phone = { width: 390, height: 844 }
  const desktop = { width: 1366, height: 768 }
  const tablet = { width: 820, height: 1180 }
  const wide = { width: 1920, height: 1080 }

  const capture = async (
    page: Page,
    name: string,
    viewports: (typeof phone)[],
    align?: (page: Page) => Promise<unknown>,
  ) => {
    const dir = process.env.DP17_SHOTS_DIR
    if (!dir) return
    for (const viewport of viewports) {
      await page.setViewportSize(viewport)
      await align?.(page)
      await page.screenshot({ path: path.join(dir, `${name}-${viewport.width}.png`) })
    }
  }

  const serveUsers = (page: Page, role = "lehrkraft") => {
    let status = 200
    const users = [
      { id: 1, username: "ada", role, active: true, created_at: "2026-01-01" },
      { id: 2, username: "ben", role: "user", active: true, created_at: "2026-01-02" },
    ]
    return {
      route: page.route(`${ORIGIN}/api/users`, (route) =>
        route.fulfill({ status, json: status === 200 ? users : {} }),
      ),
      setStatus: (value: number) => { status = value },
    }
  }

  const scrollTo = (target: Locator) => target.evaluate((node) => {
    node.scrollIntoView({ block: "center" })
  })

  test("offers retry after a failed user load and then shows the list", async ({ page }) => {
    const users = serveUsers(page)
    await users.route
    users.setStatus(503)
    await openTab(page, "users", phone)
    const panel = page.getByRole("tabpanel")
    const empty = panel.getByText("No users yet", { exact: true })
    const error = panel.getByText("Failed to load users", { exact: true })
    await expect(empty.or(error)).toBeVisible()
    const retry = panel.getByRole("button", { name: "Try again" })
    await expect(retry).toBeVisible()
    await capture(page, "users-fail", [phone, desktop])
    await expect(error).toBeVisible()
    await expect(empty).toHaveCount(0)
    users.setStatus(200)
    await retry.click()
    await expect(panel.getByText("ada", { exact: true })).toBeVisible()
    await expect(error).toHaveCount(0)
    await capture(page, "users", [desktop])
  })

  test("users search has an accessible name, icon and working filter", async ({ page }) => {
    await serveUsers(page).route
    await openTab(page, "users", phone)
    await expect(page.getByText("ada", { exact: true })).toBeVisible()
    const search = page.getByRole("textbox", { name: "Search by username…" })
    await expect(search).toHaveAttribute("id", "users-search")
    await expect(search.locator("..").locator("svg.lucide-search")).toBeVisible()
    await search.fill("ben")
    await expect(page.getByText("ada", { exact: true })).toHaveCount(0)
    await expect(page.getByText("ben", { exact: true })).toBeVisible()
  })

  for (const role of ["lehrkraft", "user"]) {
    test(`bulk deletion confirmation for ${role}`, async ({ page }) => {
      await serveUsers(page, role).route
      await openTab(page, "users", phone)
      await page.getByRole("button", { name: "Select", exact: true }).click()
      await page.locator("#users-select-all").click()
      await page.getByRole("toolbar").getByRole("button", { name: "More options" }).click()
      await page.getByRole("menuitem", { name: "Delete", exact: true }).click()
      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible()
      const warning = dialog.getByText(/all classes and students/i)
      if (role === "lehrkraft") await capture(page, "users-confirm", [phone])
      // Classes belong to an account of any role.
      await expect(warning).toBeVisible()
      await expect(dialog).toHaveAccessibleDescription(/ada, ben/)
      await expect(dialog.getByRole("button", { name: "Delete", exact: true })).toBeEnabled()
    })
  }

  test("labels the design page in German and shows none of the old controls", async ({ page }) => {
    await useLanguage(page, "de")
    await openTab(page, "design", tablet)
    await capture(page, "design", [phone, tablet, desktop, wide])
    const panel = page.getByRole("tabpanel")
    await expect(panel.getByRole("heading", { level: 2 })).toHaveText(["Logo", "Hauptfarbe", "Ton", "Bewegung", "Figuren"])
    await expect(panel.getByRole("radio", { name: "Tannengrün" })).toBeVisible()
    await expect(panel.getByRole("switch")).toHaveCount(0)
    await expect(panel.locator('input[type="color"]')).toHaveCount(1)
  })

  test("profile footer names its actions and clears local drafts", async ({ page }) => {
    await openTab(page, "profile", phone)
    await serverEvent(page, "user:externalProviders", {
      providers: [{ id: "openai", label: "OpenAI" }],
    })
    await capture(page, "profile", [phone])
    const fields = page.getByRole("tabpanel").locator('input[type="password"]')
    await expect(fields).toHaveCount(4)
    for (const input of await fields.all()) await input.fill("draft-value")
    const save = page.getByTestId("profile-save-btn")
    const clear = page.getByTestId("profile-reset-btn")
    await expect(save).toHaveAccessibleName("Change Password")
    await expect(clear).toHaveAccessibleName("Clear inputs")
    await clear.click()
    for (const input of await fields.all()) await expect(input).toHaveValue("")
    await expect(save).toBeDisabled()
  })

  test("achievement overrides have visible labels and 44px targets", async ({ page }) => {
    await openTab(page, "achievements", PHONE)
    const name = page.getByRole("textbox", { name: "Name", exact: true }).first()
    const description = page.getByRole("textbox", { name: "Description", exact: true }).first()
    await capture(page, "achievements", [PHONE], () => scrollTo(name))
    for (const input of [name, description]) {
      const id = await input.getAttribute("id")
      await expect(page.locator(`label[for="${id}"]`)).toBeVisible()
      await expectTouchTarget(input)
    }
    await description.fill("A longer description")
    await expect(page.getByTestId("achievements-save-btn")).toBeEnabled()
  })

  for (const tab of ["design", "profile", "achievements", "dev", "ai"]) {
    test(`${tab} ends at the panel padding above the footer`, async ({ page }) => {
      await openTab(page, tab, phone)
      if (tab === "ai") {
        await serverEvent(page, "ai:settings", {
          text: { activeProvider: "off", providers: [] },
          image: { activeProvider: "off", providers: [] },
        })
        await expect(page.getByTestId("config-ai-save-btn")).toBeVisible()
      }
      const panel = page.getByRole("tabpanel")
      const scrollToEnd = () => panel.evaluate((node) => { node.scrollTop = node.scrollHeight })
      // The trophies stand in a fieldset, which locks them all while saving.
      const section = panel.locator(":scope > div > :is(div, fieldset)").last()
      // The preview of the design page comes last in the document but stands on top.
      const content = tab === "design" ? section.locator(":scope > div > div").last() : section
      const viewports = tab === "design" ? [phone, desktop] : tab === "profile"
        ? [PHONE] : tab === "achievements" ? [phone] : []
      await capture(page, `${tab}-end`, viewports, scrollToEnd)
      // The short profile fits on the taller phone.
      await page.setViewportSize(tab === "profile" ? PHONE : phone)
      await scrollToEnd()
      await expect(content).toHaveCSS("padding-bottom", "0px")
      const gap = await content.evaluate((node) => {
        const scroller = node.closest('[role="tabpanel"]')!
        const bottom = node.lastElementChild!.getBoundingClientRect().bottom
        return scroller.getBoundingClientRect().bottom - bottom
      })
      expect(gap).toBeGreaterThanOrEqual(16)
      await expect.poll(() => panel.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0)
      expect(gap).toBeLessThanOrEqual(24)
    })
  }
})

for (const viewport of PHONE_VIEWPORTS) {
  test.describe(`44px touch targets at ${viewport.width}x${viewport.height}`, () => {
    test("logo and profile form", async ({ page }) => {
      await openTab(page, "profile", viewport)
      await expectTouchTarget(
        page.locator("header").first().getByRole("button", { name: "Quiz", exact: true }),
      )
      await serverEvent(page, "user:externalProviders", {
        providers: [{ id: "openai", label: "OpenAI" }],
      })

      const panel = page.getByRole("tabpanel")
      await expect(panel.getByRole("button")).toHaveCount(2)
      for (const control of [
        ...(await panel.getByRole("button").all()),
        ...(await panel.locator("input").all()),
      ]) {
        await expectTouchTarget(control)
      }
    })

    test("last active end screen shows why it is locked", async ({ page }) => {
      await openTab(page, "gamemode", viewport)
      await page.getByTestId("gamemode-endScreen").click()
      const control = page.locator("#setting-end-screen-full-switch")
      await expect(control).toBeDisabled()
      await expect(control).toHaveAccessibleDescription(
        /At least one end screen option must remain active\./,
      )

      const reason = page.locator("#setting-end-screen-full-reason")
      await expect(reason).toHaveText("At least one end screen option must remain active.")
      await reason.scrollIntoViewIfNeeded()
      const box = (await reason.boundingBox())!
      // Readable text below the switch row, not a clipped screen-reader-only box.
      expect(box.width).toBeGreaterThan(100)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
      const toggle = (await control.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(toggle.y + toggle.height)
      // The switch stands to the right of its name on the same line.
      const label = (await page.locator('label[for="setting-end-screen-full-switch"]').boundingBox())!
      expect(toggle.x).toBeGreaterThanOrEqual(label.x + label.width)
      const description = (await page.locator("#setting-end-screen-full-desc").boundingBox())!
      expect((label.y + description.y + description.height) / 2).toBeCloseTo(toggle.y + toggle.height / 2, 0)
      expect(box.x).toBeCloseTo(label.x, 0)
    })

    test("settings toggle", async ({ page }) => {
      await openTab(page, "gamemode", viewport)
      await expectSwitchTogglesAtEdges(
        page,
        page.getByRole("tabpanel").first().getByRole("switch").first(),
      )
    })
  })
}
