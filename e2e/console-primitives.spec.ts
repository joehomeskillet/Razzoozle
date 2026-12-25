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
const CONSOLE_PRIMARY = "rgb(124, 58, 237)"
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

const expectConsoleTheme = async (content: Locator) => {
  await expect(content).toBeVisible()
  await expect(content).toHaveCSS("border-top-left-radius", "16px")
  expect(
    await content.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--color-primary").trim(),
    ),
  ).toBe("#7c3aed")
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
    for (const placeholder of [/Custom CSS/, /Custom JS/]) {
      const editor = page.getByPlaceholder(placeholder)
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
        : page.getByRole("button", { name: "Alle Skripte zurücksetzen" })
      const previous = tab === "dev"
        ? page.getByPlaceholder(/Custom CSS/)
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

      const editor = page.getByPlaceholder(/Custom CSS/)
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
        await expect(page.getByRole("button", { name: "Zurücksetzen...", exact: true })).toBeDisabled()
        await expect(page.getByRole("button", { name: "Import (ZIP)" })).toBeFocused()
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
      .getByRole("button", { name: 'Open result for "Result one"', exact: true })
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
        "background: var(--accent-tint); color: var(--accent-contrast)"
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
      page
        .getByRole("heading", { name: "Preview", exact: true })
        .locator("xpath=ancestor::div[contains(@class, 'isolate')]"),
    ).toHaveCSS("border-top-left-radius", "0px")
  })
})

test("game mode sections follow the page heading", async ({ page }) => {
  await openTab(page, "gamemode")
  const panel = page.getByRole("tabpanel")
  await expect(panel.getByRole("heading", { level: 1 })).toHaveCount(1)
  await expect(panel.getByRole("heading", { level: 2 })).toHaveCount(6)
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

    test("animated background switch", async ({ page }) => {
      await openTab(page, "design", viewport)
      await expectSwitchTogglesAtEdges(
        page,
        page.locator("#anim-bg-auth-toggle"),
      )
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
      // Readable text beside the switch, not a clipped screen-reader-only box.
      expect(box.width).toBeGreaterThan(100)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
      expect(box.x).toBeGreaterThan((await control.boundingBox())!.x)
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
