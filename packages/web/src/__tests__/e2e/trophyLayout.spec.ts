import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build, type Rollup } from "vite"

async function loadTrophies(
  page: Page,
  language: string,
) {
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const entry = "trophy-layout-fixture"
  const bundle = await build({
    root,
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": entry,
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
          import "@razzoozle/web/index.css"
          import { createElement, useEffect } from "react"
          import { createRoot } from "react-dom/client"
          import { Toaster } from "react-hot-toast"
          import ConfigView from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/ConfigAchievements"
          import { ActionFooterHostProvider, ActionFooterHostSlot } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
          import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
          import { SelectConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/select-console-tab"
          import i18n from "@razzoozle/web/i18n"

          const socket = {
            connected: true,
            emit: (...args) => window.recordSocketEmit(args),
            timeout: () => ({
              emitWithAck: (...args) => new Promise((resolve) => {
                window.addEventListener("socket-ack", ({ detail }) => resolve(detail), { once: true })
                window.recordSocketEmit(args)
              }),
            }),
            on: (event, callback) => {
              window.addEventListener(event, ({ detail }) => callback(detail))
            },
          }
          export const getClientId = () => "server-errors-fixture"
          export const useSocket = () => ({ socket })
          export const useEvent = (event, callback) => {
            useEffect(() => {
              const listener = ({ detail }) => callback(detail)
              window.addEventListener(event, listener)
              return () => window.removeEventListener(event, listener)
            }, [event, callback])
          }

          await i18n.changeLanguage(${JSON.stringify(language)})
          const results = [{ id: "result-1", subject: "Test quiz", date: "2026-12-24", playerCount: 1 }]
          createRoot(document.getElementById("root")).render(
            createElement(ConfigProvider, { data: { quizz: [], results, submissions: [], lowLatencyEnabled: false } },
              createElement(SelectConsoleTabProvider, { onSelect: () => {} },
                createElement(ActionFooterHostProvider, { variant: "compact" },
                  createElement(ConfigView), createElement(ActionFooterHostSlot))),
              createElement(Toaster)),
          )
        `
        },
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  const { output } = bundle as Rollup.RollupOutput
  const css = output
    .map((file) => (file.type === "asset" && file.fileName.endsWith(".css") ? String(file.source) : ""))
    .join("")

  await page.exposeFunction("recordSocketEmit", () => {})
  await page.route("https://trophy-fixture.invalid/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<meta charset="utf-8"><div id="root" style="max-width:1248px;margin:0 auto;padding:16px"></div>',
    }),
  )
  await page.goto("https://trophy-fixture.invalid/")
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: output[0].code })
}

test("trophy lines do not overlap with the longest unit at 1024 px", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await loadTrophies(page, "it")
  const field = page.locator("#ach-thresh-climber")
  await expect(field).toBeVisible()

  const input = (await field.boundingBox())!
  const unit = (await field.locator("xpath=following-sibling::span").boundingBox())!
  const bonus = (await page.locator("#ach-bonus-climber").boundingBox())!

  expect(unit.x).toBeGreaterThanOrEqual(input.x + input.width)
  expect(unit.x + unit.width).toBeLessThanOrEqual(bonus.x)
  // Wide enough to read a threshold, not squeezed by the unit word.
  expect(input.width).toBeGreaterThanOrEqual(80)
})
