import tailwindcss from "@tailwindcss/vite"
import { expect, test, type Page } from "@playwright/test"
import { fileURLToPath } from "node:url"
import { build } from "vite"

let script: string
let css: string
test.beforeAll(async () => {
  const entry = "virtual:editor-console-fixture"
  const result = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": entry,
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(new URL("../../../../common/src", import.meta.url)),
      },
    },
    plugins: [{
      name: entry,
      resolveId: (id) => id === entry ? "\0" + entry : undefined,
      load(id) {
        if (id !== "\0" + entry) return
        return `
          import { createElement as el, useEffect, useState } from "react"
          import { createRoot } from "react-dom/client"
          import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
          import { EVENTS } from "@razzoozle/common/constants"
          import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
          import { ActionFooterHostProvider, ActionFooterHostSlot } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
          import ConfigManageQuizz from "@razzoozle/web/features/manager/components/configurations/quizzes/ConfigManageQuizz"
          import ConfigSelectQuizz from "@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz"
          import PrintCredentialsDialog from "@razzoozle/web/features/manager/components/configurations/schueler/PrintCredentialsDialog"
          import i18n from "@razzoozle/web/i18n"
          import "@razzoozle/web/index.css"

          const classroom = { id: 7, name: "Long class name ".repeat(12), active: true }
          const students = ["Ada Example", "Lin Example"].map((displayName, id) =>
            ({ id, displayName, active: true, classes: [classroom] }))
          const quiz = { id: "one", subject: "Geography", questionCount: 2 }
          const second = { ...quiz, id: "two", subject: "History" }
          const base = { quizz: [quiz, second], results: [], submissions: [], klassenEnabled: true }
          const listeners = new Map()
          const reply = (event, data) => {
            for (const callback of listeners.get(event) ?? []) callback(data)
          }
          const socket = {
            connected: true,
            on(event, callback) {
              if (!listeners.has(event)) listeners.set(event, new Set())
              listeners.get(event).add(callback)
            },
            off(event, callback) { listeners.get(event)?.delete(callback) },
            emit(event) {
              setTimeout(() => {
                if (event === EVENTS.CLASS.LIST) reply(EVENTS.CLASS.DATA, [classroom])
                if (event === EVENTS.CLASS.GET_PINS) reply(EVENTS.CLASS.PINS_DATA, {
                  classId: classroom.id,
                  pins: students.map(({ id }) => ({ studentId: id, pin: "🐱🐶🎈🍏", active: true }))
                })
                if (event === EVENTS.QUIZZ.DUPLICATE) {
                  reply(EVENTS.QUIZZ.DUPLICATE_SUCCESS, { sourceId: quiz.id })
                  reply(EVENTS.MANAGER.CONFIG, { ...base, quizz: [quiz, second, { ...quiz, id: "copy", subject: "Geography copy" }] })
                }
                if (event === EVENTS.QUIZZ.SET_ARCHIVED) reply(EVENTS.MANAGER.CONFIG,
                  { ...base, quizz: [{ ...quiz, archived: true }, second] })
                if (event === EVENTS.QUIZZ.DELETE) {
                  reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: quiz.id })
                  reply(EVENTS.MANAGER.CONFIG, { ...base, quizz: [second] })
                }
              }, 20)
            },
          }
          export const useSocket = () => ({ socket, isConnected: true })
          export const getClientId = () => "editor-console-fixture"
          export const useEvent = (event, callback) => useEffect(() => {
            socket.on(event, callback)
            return () => socket.off(event, callback)
          }, [event, callback])

          function App() {
            const [config, setConfig] = useState(base)
            useEvent(EVENTS.MANAGER.CONFIG, setConfig)
            const view = location.pathname === "/print"
              ? el(PrintCredentialsDialog, { open: true, onOpenChange() {}, students, classes: [classroom] })
              : el(location.pathname === "/play" ? ConfigSelectQuizz : ConfigManageQuizz)
            return el(ConfigProvider, { data: config },
              el(ActionFooterHostProvider, { variant: "compact" }, view, el(ActionFooterHostSlot)))
          }
          await i18n.changeLanguage("en")
          const router = createRouter({ routeTree: createRootRoute({ component: App }), history: createMemoryHistory() })
          createRoot(document.getElementById("root")).render(el(RouterProvider, { router }))
        `
      },
    }, tailwindcss()],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in result)) throw new Error("Expected a Vite bundle")
  const bundle = result.output.find((entry) => entry.type === "chunk")
  const styles = result.output.find((entry) => entry.type === "asset" && entry.fileName.endsWith(".css"))
  if (!bundle || styles?.type !== "asset") throw new Error("Missing fixture JavaScript or CSS")
  script = bundle.code
  css = String(styles.source)
})

async function open(page: Page, path: string) {
  await page.route("**/*", (route) =>
    route.request().url() === `https://te7-fixture.invalid${path}`
      ? route.fulfill({ contentType: "text/html", body: '<div id="root" class="console-shell"><div id="decoration">Decoration</div></div>' })
      : route.abort(),
  )
  await page.goto(`https://te7-fixture.invalid${path}`)
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: script })
}

test("long class names stay inside the options dialog at 820 px and in portrait", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await open(page, "/play")
  const searchBox = (await page.locator("#play-quizz-search").boundingBox())!
  const rowBox = (await page.getByTestId("quizz-row-one").boundingBox())!
  expect(Math.abs(rowBox.x - searchBox.x)).toBeLessThanOrEqual(1)
  await page.getByTestId("quizz-row-one").click()
  await page.getByTestId("play-options-btn").click()
  await page.getByTestId("play-klassen-mode").locator("input[value=on]").check()
  const select = page.getByTestId("class-select")
  await select.selectOption("7")
  const panel = page.getByRole("dialog")
  for (const [width, height] of [[820, 1180], [375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    const dialogBox = (await panel.boundingBox())!
    const selectBox = (await select.boundingBox())!
    expect(selectBox.x + selectBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width)
  }
})

for (const action of ["Duplicate", "Archive", "Delete"]) {
  test(`the quiz list has keyboard focus after ${action.toLowerCase()}`, async ({ page }) => {
    await open(page, "/quizzes")
    if (action === "Duplicate") {
      await page.getByRole("button", { name: "Duplicate “Geography”" }).press("Enter")
    } else {
      await page.getByRole("button", { name: "More options" }).first().press("Enter")
      await page.getByRole("menuitem", { name: action === "Delete" ? "Delete quiz" : action, exact: true }).press("Enter")
    }
    let dangerButton = false
    if (action !== "Archive") {
      const confirm = page.getByRole("alertdialog").getByRole("button", { name: action, exact: true })
      dangerButton = (await confirm.getAttribute("class"))?.split(" ").includes("bg-button-danger") ?? false
      await confirm.press("Enter")
    }
    if (action === "Duplicate") await expect(page.getByText("Geography copy", { exact: true })).toBeVisible()
    else await expect(page.getByText("Geography", { exact: true })).toBeHidden()

    await expect(page.getByRole("region", { name: "Quiz", exact: true })).toBeFocused()
    if (action === "Duplicate") expect(dangerButton).toBe(false)
    await page.keyboard.press("Tab")
    await expect(page.getByRole("region", { name: "Quiz", exact: true }).locator(":focus")).toHaveCount(1)
  })
}

for (const format of ["sheets", "summary"]) {
  test(`credentials print as ${format} without the app backdrop or an extra page`, async ({ page }) => {
    await open(page, "/print")
    await page.evaluate(() => {
      window.print = () => { document.documentElement.dataset.printRequested = "true" }
    })
    await page.getByTestId(`print-format-${format}`).check()
    await page.getByRole("button", { name: "Print credentials" }).click()
    await expect(page.locator("html")).toHaveAttribute("data-print-requested", "true")
    await page.emulateMedia({ media: "print" })
    await expect(page.locator("#root")).toBeHidden()
    const printed = page.locator(format === "sheets" ? ".print-sheet" : ".print-summary")
    await expect(printed).toHaveCount(format === "sheets" ? 2 : 1)
    await expect(printed.first()).toBeVisible()
    const pdf = await page.pdf({ preferCSSPageSize: true })
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(format === "sheets" ? 2 : 1)
    await page.evaluate(() => { window.dispatchEvent(new Event("afterprint")) })
    await expect(printed.first()).toBeHidden()
  })
}
