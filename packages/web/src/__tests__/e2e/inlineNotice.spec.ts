// A real click, not the React prop. A disabled button must not count.
// Run: playwright test --config src/__tests__/e2e/playwright.config.ts inlineNotice
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import { build } from "vite"

let script = ""

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const entry = "inline-notice-fixture"
  const bundle = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(new URL("../../../../common/src", import.meta.url)),
      },
    },
    plugins: [
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry) return `\0${entry}`
        },
        load(id) {
          if (id !== `\0${entry}`) return
          return `
            import { createElement } from "react"
            import { createRoot } from "react-dom/client"
            import { InlineNotice } from "@razzoozle/web/components/manager/InlineNotice"

            globalThis.__noticeClicks = 0
            const root = document.getElementById("root")
            if (!root) throw new Error("Missing root")
            createRoot(root).render(createElement(InlineNotice, {
              tone: "info",
              action: {
                label: "Nochmal",
                onClick() { globalThis.__noticeClicks += 1 },
              },
            }, "Hinweis"))
          `
        },
      },
    ],
    build: {
      write: false,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle) || bundle.output[0]?.type !== "chunk") {
    throw new Error("Expected a JavaScript bundle for the notice fixture")
  }
  script = bundle.output[0].code
})

test("InlineNotice Aktion ruft onClick genau einmal auf", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setContent('<div id="root"></div>')
  await page.addScriptTag({ type: "module", content: script })
  await page.getByRole("button", { name: "Nochmal" }).click()
  const clicks: unknown = await page.evaluate(() => Reflect.get(globalThis, "__noticeClicks"))
  expect(clicks).toBe(1)
})
