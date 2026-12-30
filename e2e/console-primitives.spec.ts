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
  await expect(page.getByRole("tabpanel")).toBeVisible()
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
  await expect(content).toHaveCSS("border-top-left-radius", "16px")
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
    await openTab(page, "quiz")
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
        name: tab === "achievements" ? "Reset to defaults" : "Reset",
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
    await openTab(page, "quiz")
    await page.getByRole("button", { name: "More options" }).click()
    const item = page.getByRole("menuitem", { name: "Delete quiz" })
    expect(await contrastRatio(item)).toBeGreaterThanOrEqual(4.5)
    await item.hover()
    await expect(item).toHaveCSS("background-color", "rgb(254, 226, 226)")
    expect(await contrastRatio(item)).toBeGreaterThanOrEqual(4.5)
  })

  test("delete confirmation", async ({ page }) => {
    await openTab(page, "quiz")
    await page.getByRole("button", { name: "More options" }).focus()
    await page.keyboard.press("Enter")
    await page.keyboard.press("End")
    await page.keyboard.press("Enter")

    const dialog = page.getByRole("alertdialog")
    await expectConsoleTheme(dialog)
    await page.keyboard.press("Tab")
    const confirm = dialog.getByRole("button").last()
    await expectFocusRing(confirm)
    await expect(confirm).toHaveCSS("color", "rgb(153, 27, 27)")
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
    await openTab(page, "results")
    // Details open only for the row the user asked for.
    await page
      .getByRole("button", { name: "Open result for “Result one”", exact: true })
      .click()
    await serverEvent(page, "results:data", {
      id: "result-1",
      subject: "Result one",
      date: "2026-01-01T10:00:00.000Z",
      players: [{ username: "Ada", points: 100, rank: 1 }],
      questions: [],
    })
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
    await page.getByRole("combobox", { name: "Assign label" }).click()
    await expectConsoleTheme(page.getByRole("listbox"))
  })

  test("active marker", async ({ page }) => {
    await openTab(page, "profile")
    const active = page.locator("header").first().locator('[aria-current="page"]')
    const pinned = await page.locator("section.console-shell").evaluate((shell) => {
      const probe = shell.appendChild(document.createElement("i"))
      probe.style.cssText =
        "background: var(--surface-4); color: var(--ink)"
      const { backgroundColor, color } = getComputedStyle(probe)
      probe.remove()
      return { backgroundColor, color }
    })

    await expect(active).toHaveCSS("background-color", pinned.backgroundColor)
    await expect(active).toHaveCSS("color", pinned.color)
  })

  test("console shell pins its radius, the theme preview does not", async ({
    page,
  }) => {
    await openTab(page, "design")
    await expect(page.locator("section.console-shell")).toHaveCSS(
      "border-top-left-radius",
      "16px",
    )
    await expect(
      page.locator('.scene-preview[data-scene="start"]').locator(".."),
    ).toHaveCSS("border-top-left-radius", "0px")
  })
})

test.describe("DP14 classes, students and confirmations", () => {
  const phone = { width: 390, height: 844 }
  const tablet = { width: 820, height: 1180 }
  const laptop = { width: 1366, height: 768 }
  const DANGER_TINT = "rgb(254, 226, 226)"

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
    await page.getByRole("button", { name: /share/i }).first().click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button").last()).toHaveCSS("background-color", CONSOLE_PRIMARY)
    await shot(page, "share-confirm", [PHONE, phone, laptop])
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole("button", { name: /delete/i }).first().click()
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
    await page.getByTestId("student-select-1").click()
    await expect(page.getByRole("button", { name: "Assign class" })).toBeEnabled()
    await shot(page, "students-bulk", [PHONE])
    await page.getByRole("button", { name: "More options" }).click()
    await expect(page.getByRole("menuitem")).toHaveCount(2)
  })

  test("gives user inputs the width of the role select", async ({ page }) => {
    await page.route(`${ORIGIN}/api/users`, (route) => route.fulfill({ json: [] }))
    await openTab(page, "users")
    await footer(page).getByRole("button").first().click()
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
    await page.setViewportSize(laptop)
    expect((await field.boundingBox())!.width).toBe(288)
  })
})

test("game mode sections follow the page heading", async ({ page }) => {
  await openTab(page, "gamemode")
  const panel = page.getByRole("tabpanel")
  await expect(panel.getByRole("heading", { level: 1 })).toHaveCount(1)
  await expect(panel.getByRole("heading", { level: 2 })).toHaveCount(6)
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
      await openTab(page, "quiz", size)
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
      await toolbar.getByRole("button", { name: "Delete selected" }).click()
      await expect(page.getByRole("alertdialog")).toHaveAccessibleDescription(/Quiz one/)
      if (size === PHONE) {
        await page.setViewportSize(phone)
        await capture(page, "quiz-confirm")
      }
    })

    test(`catalog filters have the same height at ${size.width}`, async ({ page }) => {
      await openTab(page, "catalog", size)
      await serverEvent(page, "catalog:data", questions)
      const panel = page.getByRole("tabpanel")
      await expect(panel.getByRole("group", { name: "Labels" })).toHaveCount(0)
      await serverEvent(page, "label:data", labels)
      const pills = panel.locator("button[aria-pressed]")
      await expect(pills).toHaveCount(5)
      for (const pill of await pills.all()) {
        await expect(pill).toHaveCSS("height", size === PHONE ? "44px" : "36px")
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

  for (const tab of ["catalog", "media"]) {
    test(`${tab} explains and resets an empty search`, async ({ page }) => {
      await openTab(page, tab, phone)
      if (tab === "media") await replyMediaList(page, media)
      else await serverEvent(page, "catalog:data", questions)
      const search = page.locator(`#${tab}-search`)
      await search.fill("missing")
      await expect(page.getByText(/Adjust your search or filters/)).toBeVisible()
      const reset = page.getByRole("button", { name: "Reset filters" })
      await capture(page, `${tab}-empty`, reset)
      await reset.click()
      await expect(search).toHaveValue("")
      await expect(page.getByText(tab === "media" ? media[0].filename : "Question 1?", { exact: true })).toBeVisible()
    })
  }

  for (const tab of ["catalog", "results", "media"]) {
    test(`${tab} shows selected rows and previews deletion targets`, async ({ page }) => {
      await openTab(page, tab, DESKTOP)
      if (tab === "media") {
        await replyMediaList(page, media)
        const boxes = page.getByRole("article").getByRole("checkbox")
        await expect(boxes).toHaveCount(6)
        await page.setViewportSize(laptop)
        await capture(page, "media")
        const card = page.getByRole("article").first()
        for (const name of ["Details", "Delete"]) {
          const action = card.getByRole("button", { name, exact: true })
          await expect(action).toBeVisible()
          await expect(action).toHaveCSS("opacity", "1")
          await expect(action.locator("..")).toHaveCSS("opacity", "1")
        }
        await boxes.first().click()
        await boxes.last().click({ modifiers: ["Shift"] })
      } else {
        if (tab === "catalog") await serverEvent(page, "catalog:data", questions)
        await page.getByTestId(`${tab}-select-all`).click()
      }
      const toolbar = page.getByRole("toolbar")
      await expect(toolbar).toContainText(tab === "results" ? "1 selected" : "6 selected")
      if (tab === "catalog") {
        await expect(toolbar.getByTestId("catalog-bulk-delete-btn")).toBeVisible()
        await expect(page.getByTestId("console-action-footer-host").getByTestId("catalog-create-btn")).toBeVisible()
      } else if (tab === "results") {
        const row = page.getByRole("button", { name: "Open result for “Result one”" }).locator("../..")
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
        const remove = page.getByRole("article").first().getByRole("button", { name: "Delete" })
        await expect(remove.locator("..")).toHaveCSS("opacity", "1")
        await expectTouchTarget(remove)
      }
      await toolbar.getByRole("button", { name: "Delete selected" }).click()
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

  test("catalog delete confirms the question", async ({ page }) => {
    await openTab(page, "catalog")
    const question = "Question 1? " + "VeryLongWord".repeat(12)
    await serverEvent(page, "catalog:data", [{ ...questions[0], question: { type: "choice", question, answers: [] } }])
    await page.getByTestId("catalog-row-1").getByRole("button", { name: "Remove from catalog" }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText(question)
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await capture(page, "catalog-delete")
  })

  test("empty French library stays below filters and upload is reachable", async ({ page }) => {
    await useLanguage(page, "fr")
    await openTab(page, "media")
    await replyMediaList(page, [])
    const group = page.getByRole("group", { name: "Visibilité" })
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
    await page.locator("#users-select-all").click()
    const toolbar = page.getByRole("toolbar")
    await expect(toolbar).toBeVisible()
    for (const action of await toolbar.getByRole("button").all()) await expectTouchTarget(action)
    await capture(page, "users-bulk", toolbar)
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
      const details = card.getByRole("button", { name: "Details" })
      const remove = card.getByRole("button", { name: "Delete" })
      await expect(details.locator("..")).toHaveCSS("opacity", "1")
      await expectTouchTarget(details)
      await expectTouchTarget(remove)
      const size = card.getByText("200 KB · 1920×1080", { exact: true })
      await expect(size).toBeVisible()
      expect(await size.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      await capture(page, "media-end", card)
      await remove.tap()
      await expect(page.getByRole("alertdialog")).toHaveAccessibleDescription(/Mountain landscape 1.webp/)
      await capture(page, "media-delete")
      await page.keyboard.press("Escape")
      await details.tap()
      const dialog = page.getByRole("dialog")
      await expect(dialog).toBeVisible()
      await expect(dialog).not.toContainText("Assign label")
      await capture(page, "media-info")
      await page.setViewportSize(laptop)
      await capture(page, "media-info")
      await serverEvent(page, "label:data", labels)
      await expect(dialog.getByText("Assign label")).toBeVisible()
      await page.setViewportSize(PHONE)
      await expect(dialog).toBeInViewport({ ratio: 1 })
      await dialog.getByRole("button", { name: "Close" }).last().click({ trial: true })
      await capture(page, "media-info-label")
      await page.keyboard.press("Escape")
      await page.setViewportSize(phone)
      await capture(page, "media", card)
    })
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
      await page.locator("#users-select-all").click()
      await page.getByRole("button", { name: "Delete selected" }).click()
      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible()
      const warning = dialog.getByText(/all classes and students/i)
      if (role === "lehrkraft") {
        await capture(page, "users-confirm", [phone])
        await expect(warning).toBeVisible()
      } else {
        await expect(warning).toHaveCount(0)
      }
      await expect(dialog).toHaveAccessibleDescription(/ada, ben/)
      await expect(dialog.getByRole("button", { name: "Delete selected" })).toBeEnabled()
    })
  }

  test("design preview uses independent landscapes and game colours", async ({ page }) => {
    await useLanguage(page, "de")
    const viewport = { width: 1600, height: 900 }
    await openTab(page, "design", viewport)
    const start = page.locator('.scene-preview[data-scene="start"]')
    const question = page.locator('.scene-preview[data-scene="question"]')
    const ranking = page.locator('.scene-preview[data-scene="ranking"]')
    const phoneArt = 'svg[viewBox="0 0 390 214"]'
    const stageArt = 'svg[viewBox="0 0 1366 176"]'
    const phoneLandscape = start.locator(phoneArt)
    const stageLandscape = ranking.locator(stageArt)
    await expect(ranking).toBeVisible()
    await capture(page, "design", [viewport], () => scrollTo(question))
    await expect(phoneLandscape).toBeVisible()
    await expect(stageLandscape).toBeVisible()
    await expect(question.locator(`${phoneArt}, ${stageArt}`)).toHaveCount(0)
    const pick = async (field: string, source: string) => {
      const value = await page.getByLabel(source, { exact: true }).inputValue()
      await page.getByLabel(field, { exact: true }).fill(value)
      return page.evaluate(hex => {
        const style = document.createElement("span").style
        style.color = hex
        return style.color
      }, value)
    }
    const text = await pick("Text", "Fussleistentext")
    const primary = await pick("Primärfarbe", "Team Adler")
    const answer = await pick("Antwortfarben A", "Team Biber")
    const accent = await pick("Akzent", "Abstieg")
    // The preview must resolve the draft even if the document still uses the saved theme.
    await page.evaluate(() => document.documentElement.style.removeProperty("--answer-1"))
    await capture(page, "design-farben", [...PHONE_VIEWPORTS, viewport], () => scrollTo(question))
    const first = question.getByText("Antwort A", { exact: true }).locator("..")
    await expect(start.getByText("Mitspielen")).toHaveCSS("background-color", primary)
    await expect(first).toHaveCSS("background-color", answer)
    await expect(first.getByText("Antwort A")).toHaveCSS("color", text)
    // The ring keeps its own colour, so it stays readable with every school colour.
    await expect(question.getByRole("timer").locator("circle").last()).not.toHaveCSS("stroke", accent)
    for (const rank of [1, 2, 3]) {
      const row = ranking.getByText(`Spieler ${rank}`, { exact: true }).locator("..")
      await expect(row).toHaveCSS("background-color", "rgb(255, 255, 255)")
      await expect(row).toHaveCSS("border-top-width", "1px")
    }
    const phoneSwitch = page.getByRole("switch", { name: "Handys", exact: true })
    await phoneSwitch.click()
    await expect(phoneLandscape).toHaveCount(0)
    await expect(stageLandscape).toHaveCount(1)
    await phoneSwitch.click()
    await page.getByRole("switch", { name: "Beamer", exact: true }).click()
    await expect(phoneLandscape).toHaveCount(1)
    await expect(stageLandscape).toHaveCount(0)
  })

  test("renders a French preview with four game shapes and tile borders", async ({ page }) => {
    await useLanguage(page, "fr")
    await openTab(page, "design", desktop)
    const question = page.getByText(/Welche Farbe hat der Himmel|Quel signe vois-tu/)
    await expect(question).toBeVisible()
    await capture(page, "fr-design", [phone, desktop], () => scrollTo(question))
    await expect(page.getByText("Quel signe vois-tu ?", { exact: true })).toBeVisible()
    for (const letter of ["A", "B", "C", "D"]) {
      const tile = page.getByText(`Réponse ${letter}`, { exact: true }).locator("..")
      await expect(tile.locator("svg")).toBeVisible()
      await expect(tile).toHaveCSS("border-top-width", "2px")
    }
  })

  test("labels the theme form in German", async ({ page }) => {
    await useLanguage(page, "de")
    await openTab(page, "design", tablet)
    const question = page.getByText(/Welche Farbe hat der Himmel|Welches Symbol siehst du/)
    const teams = page.getByRole("heading", { name: /Teams & Tiers|Teams und Stufen/ })
    const logo = page.getByRole("heading", { name: "Logo", exact: true })
    await capture(page, "design", [tablet], () => scrollTo(question))
    await capture(page, "design-tokens", [tablet], () => scrollTo(teams))
    await capture(page, "brand", [tablet, desktop, wide], () => scrollTo(logo))
    await expect(teams).toHaveText("Teams und Stufen")
    await expect(page.getByRole("heading", { name: "Landschaft", exact: true })).toBeVisible()
    await expect(page.getByRole("switch", { name: "Beamer", exact: true })).toBeVisible()
    await expect(page.getByRole("switch", { name: "Handys", exact: true })).toBeVisible()
    await expect(page.locator("#theme-scrim")).toHaveCount(0)
    await expect(page.getByText("Team Fuchs", { exact: true })).toBeVisible()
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
    await expect(description).toHaveAttribute("rows", "2")
    await description.fill("A longer description\nwith a second line")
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
      const section = panel.locator(":scope > div > div").last()
      const content = tab === "design" ? section.locator(":scope > div").last() : section
      const viewports = tab === "design" ? [phone, desktop] : tab === "profile"
        ? [PHONE] : tab === "achievements" ? [phone] : []
      await capture(page, `${tab}-end`, viewports, scrollToEnd)
      await page.setViewportSize(phone)
      await scrollToEnd()
      await expect(content).toHaveCSS("padding-bottom", "0px")
      const gap = await content.evaluate((node) => {
        const scroller = node.closest('[role="tabpanel"]')!
        const bottom = node.lastElementChild!.getBoundingClientRect().bottom
        return scroller.getBoundingClientRect().bottom - bottom
      })
      expect(gap).toBeGreaterThanOrEqual(0)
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
        page.locator("header").first().getByRole("button", { name: "Play" }),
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

    test("landscape switches", async ({ page }) => {
      await openTab(page, "design", viewport)
      for (const name of ["Projector", "Phones"]) {
        await expectSwitchTogglesAtEdges(page, page.getByRole("switch", { name, exact: true }))
      }
    })

    test("last active end screen shows why it is locked", async ({ page }) => {
      await openTab(page, "gamemode", viewport)
      const control = page.locator("#setting-end-screen-full-switch")
      await expect(control).toBeDisabled()
      await expect(control).toHaveAccessibleDescription(
        /At least one end screen option must remain active\./,
      )

      const reason = page.getByText(
        "At least one end screen option must remain active.",
      )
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
      expect(label.y + label.height / 2).toBeCloseTo(toggle.y + toggle.height / 2, 0)
      expect(box.x).toBeCloseTo(label.x, 0)
    })

    test("settings toggle", async ({ page }) => {
      await openTab(page, "gamemode", viewport)
      await expectSwitchTogglesAtEdges(
        page,
        page.getByRole("tabpanel").getByRole("switch").first(),
      )
    })
  })
}
