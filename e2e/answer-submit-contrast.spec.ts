import { expect, test } from "@playwright/test"
import { fileURLToPath } from "node:url"
import { DEFAULT_THEME } from "../packages/common/src/types/theme"
import { contrastRatio } from "../packages/web/src/features/manager/components/console/contrast"
import { playerViewports } from "./helpers/live-game"

// Serve the production web build through interception so the solo flow needs
// no backend. Build it first with pnpm --filter @razzoozle/web run build.
const dist = new URL("../packages/web/dist/", import.meta.url)
const origin = "https://answer-submit.test"
const soloPath = "/quizz/submit-contrast/solo"
const answerPath = "/api/quizz/submit-contrast/check-answer"
const themes = [
  { name: "default", colorPrimary: DEFAULT_THEME.colorPrimary, fill: "rgb(12, 49, 73)" },
  { name: "orange", colorPrimary: "#ff9900", fill: "rgb(255, 153, 0)" },
  { name: "white", colorPrimary: "#fff", fill: "rgb(255, 255, 255)" },
  { name: "black", colorPrimary: "#000000", fill: "rgb(0, 0, 0)" },
]

test.use({ locale: "en-US", reducedMotion: "reduce", serviceWorkers: "block" })

for (const device of playerViewports) {
  test.describe(`submit at ${device.viewport.width}×${device.viewport.height}`, () => {
    test.use(device)

    for (const { name, colorPrimary, fill } of themes) {
      test(`keeps the answer label readable on ${name}`, async ({ page }) => {
        await page.routeWebSocket("**/*", (socket) => socket.close())
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) return route.abort()
          const { pathname } = url
          if (pathname === soloPath) {
            return route.fulfill({ path: fileURLToPath(new URL("index.html", dist)) })
          }
          if (pathname.startsWith("/assets/")) {
            return route.fulfill({ path: fileURLToPath(new URL(`.${pathname}`, dist)) })
          }
          if (pathname === "/theme/theme.json") {
            return route.fulfill({ json: { colorPrimary } })
          }
          if (pathname === `/api${soloPath}`) {
            return route.fulfill({
              json: {
                subject: "Submit contrast",
                questions: [{ type: "type-answer", question: "Two plus two?", time: 120 }],
              },
            })
          }
          if (pathname === answerPath) {
            return route.fulfill({ json: { correct: true, points: 100 } })
          }
          return route.fulfill({ status: 404, body: "" })
        })

        await page.goto(`${origin}${soloPath}`)
        await page.getByRole("textbox").fill("Alex")
        await page.getByRole("button", { name: "Start Game" }).click()
        // The send button comes up below the pointer and would show its hover colour.
        await page.mouse.move(0, 0)

        const input = page.getByTestId("solo-type-answer-input")
        const submit = page.getByTestId("solo-type-answer-submit")
        await expect(submit).toBeDisabled()
        await input.fill("4")
        await expect(submit).toBeEnabled()
        await expect(submit).toHaveAccessibleName("Submit")
        await expect(submit).toHaveCSS("background-color", fill)
        const { foreground, background } = await submit.evaluate((button) => {
          const { color, backgroundColor } = getComputedStyle(button)
          const context = document.createElement("canvas").getContext("2d")!
          context.fillStyle = color
          const foreground = context.fillStyle
          context.fillStyle = backgroundColor
          return { foreground, background: context.fillStyle }
        })
        expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5)

        await input.press("Tab")
        await expect(submit).toBeFocused()
        await expect(submit).toHaveCSS("outline-style", "solid")
        await expect(submit).toHaveCSS("outline-width", "2px")
        const [request] = await Promise.all([
          page.waitForRequest(`${origin}${answerPath}`),
          page.keyboard.press("Enter"),
        ])
        expect(request.method()).toBe("POST")
        expect(request.postDataJSON()).toEqual({ questionIndex: 0, answerText: "4" })
        // The verdict takes the place of the button.
        await expect(page.getByTestId("solo-note")).toBeVisible()
        await expect(submit).toHaveCount(0)
      })
    }
  })
}
