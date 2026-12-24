import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import { build } from "vite"
import { EVENTS } from "../../../../common/src/constants"

test("retries bulk result deletion after a server error", async ({ page }) => {
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const entry = "d7-results-fixture"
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
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry) return `\0${entry}`
        },
        load(id) {
          if (id !== `\0${entry}`) return
          return `
          import { createElement, useEffect } from "react"
          import { createRoot } from "react-dom/client"
          import { Toaster } from "react-hot-toast"
          import ConfigResults from "@razzoozle/web/features/manager/components/configurations/ConfigResults"
          import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
          import i18n from "@razzoozle/web/i18n"

          const socket = { emit: (...args) => window.recordSocketEmit(args) }
          export const useSocket = () => ({ socket })
          export const useEvent = (event, callback) => {
            useEffect(() => {
              const listener = ({ detail }) => callback(detail)
              window.addEventListener(event, listener)
              return () => window.removeEventListener(event, listener)
            }, [event, callback])
          }

          await i18n.changeLanguage("en")
          const results = [{ id: "result-1", subject: "Test quiz", date: "2026-12-24", playerCount: 1 }]
          createRoot(document.getElementById("root")).render(
            createElement(ConfigProvider, { data: { quizz: [], results, submissions: [] } },
              createElement(ConfigResults), createElement(Toaster)),
          )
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
    throw new Error("Expected a JavaScript bundle for the results fixture")
  }

  const emitted: unknown[][] = []
  await page.exposeFunction("recordSocketEmit", (args: unknown[]) => {
    emitted.push(args)
  })
  await page.setContent('<div id="root"></div>')
  await page.addScriptTag({ type: "module", content: bundle.output[0].code })

  await page.getByTestId("result-select-result-1").check()
  const deleteSelected = page
    .getByTestId("results-bulk-toolbar")
    .getByRole("button", { name: "Delete selected" })
  const confirm = page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete selected" })
  const request = [EVENTS.RESULTS.BULK_DELETE, { ids: ["result-1"] }]
  await deleteSelected.click()
  await confirm.click()
  await expect.poll(() => emitted).toEqual([request])
  await expect(deleteSelected).toBeDisabled()

  await page.evaluate((event) => {
    window.dispatchEvent(
      new CustomEvent(event, { detail: "errors:results.bulkTooMany" }),
    )
  }, EVENTS.MANAGER.ERROR_MESSAGE)
  await expect(
    page.getByText("Too many results at once (max. 200).", { exact: true }),
  ).toBeVisible()
  await expect(deleteSelected).toBeEnabled()
  await deleteSelected.click()
  await confirm.click()
  await expect.poll(() => emitted).toEqual([request, request])
})
