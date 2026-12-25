// Real-browser geometry at 390px. The client bundle renders the real footer
// components with the real Tailwind build. A status-only footer must leave the
// host empty, the primary label stays visible, and secondary actions stay 44×44.
// Run from the worktree:
// playwright test --config packages/web/src/__tests__/e2e/playwright.config.ts action-footer-band
import { fileURLToPath } from "node:url"

import { expect, test } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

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
            createRoot(document.getElementById("root")).render(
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

test("primary label is visible at 390px, secondary stays 44px, empty host has no height", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await page.setContent(
    `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div></body></html>`,
  )
  await page.addScriptTag({ type: "module", content: script })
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
