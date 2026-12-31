import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import { build } from "vite"
import { EVENTS } from "../../../../common/src/constants"

async function loadFixture(
  page: Page,
  component: "ConfigResults" | "ConfigGameMode" | "ConfigAchievements/ConfigAchievements",
) {
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const entry = "d7-server-errors-fixture"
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
          import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
          import { Toaster } from "react-hot-toast"
          import ConfigView from "@razzoozle/web/features/manager/components/configurations/${component}"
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

          await i18n.changeLanguage("en")
          await i18n.loadNamespaces(["errors", "game"])
          const results = [{ id: "result-1", subject: "Test quiz", date: "2026-12-24", playerCount: 1 }]
          const rootRoute = createRootRoute()
          const router = createRouter({
            routeTree: rootRoute.addChildren([
              createRoute({ getParentRoute: () => rootRoute, path: "/manager/config/$tab", component: ConfigView }),
            ]),
            history: createMemoryHistory({ initialEntries: ["/manager/config/results"] }),
          })
          createRoot(document.getElementById("root")).render(
            createElement(ConfigProvider, { data: { quizz: [], results, submissions: [], lowLatencyEnabled: false } },
              createElement(SelectConsoleTabProvider, { onSelect: () => {} },
                createElement(ActionFooterHostProvider, { variant: "compact" },
                  createElement(RouterProvider, { router }), createElement(ActionFooterHostSlot))),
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
  if (!("output" in bundle) || bundle.output[0]?.type !== "chunk") {
    throw new Error("Expected a JavaScript bundle for the server errors fixture")
  }

  const emitted: unknown[][] = []
  await page.exposeFunction("recordSocketEmit", (args: unknown[]) => {
    emitted.push(args)
  })
  await page.route("https://d7-fixture.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  )
  await page.goto("https://d7-fixture.invalid/")
  await page.addScriptTag({ type: "module", content: bundle.output[0].code })
  return emitted
}

test("retries bulk result deletion after a server error", async ({ page }) => {
  const emitted = await loadFixture(page, "ConfigResults")
  await page.getByRole("button", { name: "Select", exact: true }).click()
  await page.getByTestId("result-select-result-1").check()
  const deleteSelected = page
    .getByTestId("results-bulk-toolbar")
    .getByRole("button", { name: "Delete", exact: true })
  const confirm = page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete", exact: true })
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

test("rolls back an optimistic game setting when the server rejects it", async ({ page }) => {
  const emitted = await loadFixture(page, "ConfigGameMode")
  const toggle = page.locator("#setting-low-latency").getByRole("switch")
  const request = [EVENTS.MANAGER.SET_GAME_CONFIG, { lowLatencyEnabled: true }]
  const readLocalPreference = () =>
    page.evaluate(() => localStorage.getItem("razzoozle_low_latency_enabled"))

  await toggle.click()
  await expect.poll(() => emitted).toEqual([request])
  await expect(toggle).toBeChecked()
  await expect.poll(readLocalPreference).toBe("1")

  await page.evaluate((event) => {
    window.dispatchEvent(
      new CustomEvent(event, { detail: "errors:manager.saveFailed" }),
    )
  }, EVENTS.MANAGER.ERROR_MESSAGE)
  await expect(page.getByText("Could not save the settings.", { exact: true })).toBeVisible()
  await expect(toggle).not.toBeChecked()
  await expect(toggle).toBeEnabled()
  await expect.poll(readLocalPreference).toBe("0")

  await toggle.click()
  await expect.poll(() => emitted).toEqual([request, request])
  await page.evaluate((event) => {
    window.dispatchEvent(new CustomEvent(event, { detail: { lowLatencyEnabled: true } }))
  }, EVENTS.MANAGER.CONFIG)
  await expect(toggle).toBeChecked()
  await expect(toggle).toBeEnabled()
  await expect(page.getByText("Low-latency mode enabled", { exact: true })).toBeVisible()
})

test("keeps the achievement draft when the server rejects a reset", async ({ page }) => {
  const emitted = await loadFixture(page, "ConfigAchievements/ConfigAchievements")
  const name = page.locator("#ach-name-streak_3")
  const threshold = page.locator("#ach-thresh-streak_3")
  await name.fill("Draft streak")
  await threshold.fill("7")
  await page.getByTestId("achievements-reset-btn").click()
  const dialog = page.getByRole("alertdialog", { name: "Reset all trophies?" })
  await expect(dialog).toBeVisible()
  expect(emitted).toEqual([])
  await expect(dialog).toContainText(
    "Saved custom names, descriptions and bonus points are preserved.",
  )
  await expect(dialog).toContainText("Unsaved edits will be discarded.")
  await dialog.getByRole("button", { name: "Reset all to default" }).click()
  await expect.poll(() => emitted).toEqual([
    [
      EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG,
      { config: expect.objectContaining({ streak_3: { enabled: true, threshold: 3 } }) },
    ],
  ])
  await expect(threshold).toHaveValue("7")
  await expect(name).toHaveValue("Draft streak")
  await expect(page.getByTestId("achievements-reset-btn")).toBeDisabled()
  const success = page.getByRole("status").filter({ hasText: "Reset to defaults" })
  await expect(success).not.toBeVisible()

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("socket-ack", { detail: false }))
  })
  await expect(page.getByText("Could not save the settings.", { exact: true })).toBeVisible()
  await expect(threshold).toHaveValue("7")
  await expect(name).toHaveValue("Draft streak")
  await expect(page.getByTestId("achievements-reset-btn")).toBeEnabled()
  await expect(success).not.toBeVisible()
})
