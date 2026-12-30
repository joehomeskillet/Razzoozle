// Real-browser geometry on phones. The client bundle renders the real footer
// components with the real Tailwind build. A status-only footer must leave the
// host empty, the primary label stays visible, and secondary actions stay 44×44.
// In a full bar only the primary label gets shorter.
// Run from the worktree:
// playwright test --config packages/web/src/__tests__/e2e/playwright.config.ts action-footer-band
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

import de from "../../locales/de/manager.json" with { type: "json" }
import en from "../../locales/en/manager.json" with { type: "json" }
import es from "../../locales/es/manager.json" with { type: "json" }
import fr from "../../locales/fr/manager.json" with { type: "json" }
import it from "../../locales/it/manager.json" with { type: "json" }
import zh from "../../locales/zh/manager.json" with { type: "json" }

const WEB_ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const UNSAVED = "Ungespeicherte Änderungen"

let script = ""
let css = ""

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const entry = "action-footer-band-fixture"
  const bundle = await build({
    root: WEB_ROOT,
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(
          new URL("../../../../common/src", import.meta.url),
        ),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry) return `\0${entry}`
        },
        load(id) {
          if (id !== `\0${entry}`) return
          return `
            import "/src/index.css"
            import { createElement } from "react"
            import { createRoot } from "react-dom/client"
            import { createInstance } from "i18next"
            import { I18nextProvider } from "react-i18next"
            import { IconBarDock } from "@razzoozle/web/components/ui/ActionFooter.primitives"
            import ActionFooter from "@razzoozle/web/components/ui/ActionFooter"
            import { ActionFooterCompact } from "@razzoozle/web/components/ui/ActionFooter.compact"
            import { ActionFooterHostProvider, ActionFooterHostSlot } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"

            const i18n = createInstance()
            await i18n.init({
              lng: "de",
              fallbackLng: false,
              ns: ["manager"],
              resources: {
                de: {
                  manager: {
                    aria: { actionFooter: "Seitenaktionen" },
                    editor: { unsavedChanges: ${JSON.stringify(UNSAVED)} },
                  },
                },
              },
            })
            const actions = [
              {
                key: "copy",
                iconName: "Copy",
                label: "Kopieren",
                intent: "secondary",
                onClick() {},
              },
              {
                key: "save",
                iconName: "Save",
                label: "Speichern",
                intent: "primary",
                onClick() {},
              },
            ]
            // A test that sets playActions gets them in the bar of the real host.
            const root = createRoot(document.getElementById("root"))
            const { playActions } = globalThis
            if (playActions) root.render(
              createElement(
                I18nextProvider,
                { i18n },
                createElement(
                  ActionFooterHostProvider,
                  { activeKey: "play", footerPolicy: "required", strict: false, variant: "compact" },
                  createElement(
                    "main",
                    { className: "console-shell flex h-svh flex-col justify-end overflow-hidden" },
                    createElement(ActionFooterCompact, {
                      instanceId: "play",
                      actions: playActions.map((action) => ({ ...action, onClick() {} })),
                    }),
                    createElement(ActionFooterHostSlot),
                  ),
                ),
              ),
            )
            else root.render(
              createElement(
                I18nextProvider,
                { i18n },
                createElement(
                  ActionFooterHostProvider,
                  { activeKey: "play", footerPolicy: "optional", strict: false },
                  createElement(IconBarDock, { actions }),
                  createElement(ActionFooterHostSlot),
                  createElement(ActionFooter, {
                    status: createElement("span", { role: "status" }, ${JSON.stringify(UNSAVED)}),
                    primaryAction: false,
                  }),
                ),
              ),
            )
          `
        },
      },
    ],
    build: {
      write: false,
      target: "esnext",
      cssCodeSplit: false,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) {
    throw new Error("Expected an in-memory Vite build for the footer fixture")
  }
  const files = bundle.output
  const chunk = files.find((file) => file.type === "chunk")
  const style = files.find(
    (file) => file.type === "asset" && file.fileName.endsWith(".css"),
  )
  if (!chunk || chunk.type !== "chunk" || !style || style.type !== "asset") {
    throw new Error("Expected one JavaScript chunk and one CSS asset")
  }
  script = chunk.code
  css = String(style.source)
})

const open = async (page: Page, width: number, playActions?: object[]) => {
  await page.setViewportSize({ width, height: 700 })
  await page.setContent(
    `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div></body></html>`,
  )
  await page.evaluate((actions) => Object.assign(globalThis, { playActions: actions }), playActions)
  await page.addScriptTag({ type: "module", content: script })
}

/** The bar of the "Spielen" tab. The assignment button needs the class mode. */
const playBar = (texts: typeof de, withAssignment: boolean) => [
  { key: "copy", iconName: "Copy", intent: "secondary", label: texts.selectQuizz.copySoloLink },
  { key: "study", iconName: "Eye", intent: "secondary", label: texts.selectQuizz.copyStudyLink },
  ...(withAssignment
    ? [{ key: "assign", iconName: "Assign", intent: "secondary", showLabelOnLaptop: true, label: texts.assignments.createTitle }]
    : []),
  { key: "options", iconName: "SlidersHorizontal", intent: "secondary", label: texts.play.allOptions },
  { key: "start", iconName: "Play", intent: "primary", label: texts.quizz.openLobby },
]

for (const count of [4, 5]) {
  test(`${count} Aktionen liegen bei 360px ganz im Bild, je mindestens 44 × 44px`, async ({ page }) => {
    let shortened = 0
    for (const [language, texts] of Object.entries({ de, en, es, fr, it, zh })) {
      await open(page, 360, playBar(texts as typeof de, count === 5))
      const buttons = page.getByTestId("action-footer-compact").getByRole("button")
      await expect(buttons).toHaveCount(count)
      const boxes = await buttons.evaluateAll((elements) => elements.map((element) => {
        const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
        const icon = element.querySelector("svg")!.getBoundingClientRect()
        const label = element.querySelector("[data-footer-label]")
        return {
          left, top, right, bottom, width, height,
          iconInside: icon.width === 20 && icon.left >= left && icon.right <= right,
          labelInside: !label || label.getBoundingClientRect().right <= right,
          shortened: Boolean(label && label.clientWidth > 0 && label.scrollWidth > label.clientWidth),
        }
      }))
      for (const [index, box] of boxes.entries()) {
        const name = `${language}, Knopf ${index + 1}`
        expect(box.left, name).toBeGreaterThanOrEqual(index === 0 ? 16 : boxes[index - 1].right)
        expect(box.right, name).toBeLessThanOrEqual(360 - 16)
        expect(box.top, name).toBeGreaterThanOrEqual(0)
        expect(box.bottom, name).toBeLessThanOrEqual(700)
        expect(box.width, name).toBeGreaterThanOrEqual(44)
        expect(box.height, name).toBeGreaterThanOrEqual(44)
        expect(box.iconInside, name).toBe(true)
        expect(box.labelInside, name).toBe(true)
      }
      if (boxes.at(-1)!.shortened) shortened += 1
    }
    // Proves that five actions really cover a label that is too long.
    if (count === 5) expect(shortened).toBeGreaterThan(0)
  })
}

test("a visible label needs no hint, an icon alone does", async ({ page }) => {
  const hint = (key: string) => page.locator(`[data-action-key="${key}"] > span[aria-hidden="true"]`)
  for (const [width, display] of [[1023, "block"], [1024, "none"]] as const) {
    await open(page, width, playBar(de, true))
    await page.getByRole("button", { name: de.assignments.createTitle }).hover()
    // Open in both cases, but beside the visible label it is not drawn.
    await expect(hint("assign")).toHaveCSS("visibility", "visible")
    await expect(hint("assign")).toHaveCSS("display", display)
    await page.getByRole("button", { name: de.quizz.openLobby }).hover()
    await expect(hint("start")).toHaveCount(0)
  }
})

test("primary label is visible at 390px, secondary stays 44px, empty host has no height", async ({
  page,
}) => {
  await open(page, 390)
  const primary = page.getByRole("button", { name: "Speichern" })
  const label = primary.locator('[data-footer-label="true"]')
  await expect(label).toBeVisible()
  await expect(label).toHaveText("Speichern")
  const labelBox = (await label.boundingBox())!
  const iconBox = (await primary.locator("svg").boundingBox())!
  expect(labelBox.width).toBeGreaterThan(1)
  expect(labelBox.height).toBeGreaterThan(1)
  expect(labelBox.x).toBeGreaterThan(iconBox.x + iconBox.width)
  expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(390)

  const secondary = page.getByRole("button", { name: "Kopieren" })
  await expect(secondary.locator("[data-footer-label]")).toHaveCount(0)
  expect(await secondary.boundingBox()).toMatchObject({ width: 44, height: 44 })

  const host = page.getByTestId("console-action-footer-host")
  await expect(host).toBeEmpty()
  await expect(host).toHaveCSS("display", "none")
  expect(await host.evaluate((el) => el.getBoundingClientRect().height)).toBe(0)
})
