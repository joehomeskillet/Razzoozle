// Real-browser geometry at 390px. The client bundle renders the real footer
// components with the real Tailwind build. A dirty-only footer must leave the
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
                  createElement(ActionFooter, { dirty: true }),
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
  await expect(page.locator("[data-footer-label]")).toBeVisible()

  const metrics = await page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return null
      const rect = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return {
        width: rect.width,
        height: rect.height,
        display: style.display,
        visibility: style.visibility,
        text: el.textContent ?? "",
      }
    }
    return {
      label: box(document.querySelector("[data-footer-label]")),
      secondary: box(document.querySelector('button[data-action-key="copy"]')),
      host: box(document.querySelector("[data-testid='console-action-footer-host']")),
    }
  })

  expect(metrics.label).not.toBeNull()
  expect(metrics.label?.display).not.toBe("none")
  expect(metrics.label?.visibility).toBe("visible")
  expect(metrics.label?.width ?? 0).toBeGreaterThan(0)
  expect(metrics.label?.height ?? 0).toBeGreaterThan(0)
  expect(metrics.label?.text).toContain("Speichern")

  expect(Math.round(metrics.secondary?.width ?? 0)).toBe(44)
  expect(Math.round(metrics.secondary?.height ?? 0)).toBe(44)

  expect(metrics.host?.display).toBe("none")
  expect(metrics.host?.height).toBe(0)
  expect(metrics.host?.text ?? "").not.toContain(UNSAVED)
})
