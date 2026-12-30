import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import { build } from "vite"

// Browser behaviour that the DOM shims of the unit tests cannot show: native
// form validation on Enter, and focus and hover on the same button.

const REASON = "Bitte wähle ein Quiz aus"
let script: string

test.beforeAll(async () => {
  const entry = "native-input-fixture"
  const bundle = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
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
          import { IconBarDock } from "@razzoozle/web/components/ui/ActionFooter.primitives"
          import NameScreen from "@razzoozle/web/features/game/components/solo/SoloNameScreen"
          import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

          await i18n.changeLanguage("de")
          await loadRouteTranslations("/quizz/fixture/solo")
          const start = {
            key: "play-start",
            iconName: "Play",
            label: "Zum Warteraum",
            disabled: true,
            disabledReason: ${JSON.stringify(REASON)},
            onClick() {},
          }
          createRoot(document.getElementById("root")).render([
            createElement(NameScreen, {
              key: "name",
              subject: "Mathe",
              onStart: (name) => { document.title = name },
            }),
            createElement(IconBarDock, { key: "dock", actions: [start] }),
          ])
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
    throw new Error("Expected a JavaScript bundle for the input fixture")
  }
  script = bundle.output[0].code
})

test.beforeEach(async ({ page }) => {
  // The fixture has no Tailwind build. The hint only needs this one utility.
  await page.setContent(
    '<style>.invisible { visibility: hidden }</style><div id="root"></div>',
  )
  await page.addScriptTag({ type: "module", content: script })
})

test("shows the translated field error when Enter submits a short solo name", async ({
  page,
}) => {
  const name = page.getByRole("textbox")
  await name.click()
  await page.keyboard.type("M")
  await page.keyboard.press("Enter")
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription(
    "Der Benutzername muss mindestens 2 Zeichen haben",
  )
  await expect(page).toHaveTitle("")

  await page.keyboard.type("i")
  await page.keyboard.press("Enter")
  await expect(page).toHaveTitle("Mi")
})

test("leaving an untouched solo name field does not show an error", async ({ page }) => {
  const name = page.getByRole("textbox")
  await expect(name).toHaveAccessibleName("Dein Name")
  await name.focus()
  await page.keyboard.press("Tab")
  await expect(name).toHaveAttribute("aria-invalid", "false")
  await expect(name).not.toHaveAttribute("aria-describedby")
})

test("keeps the hint of a focused button when the mouse leaves it", async ({
  page,
}) => {
  const start = page.locator('button[data-action-key="play-start"]')
  const hint = start.locator('> span[aria-hidden="true"]')
  await expect(hint).toBeHidden()

  await page.getByRole("button", { name: "Spiel starten" }).focus()
  await page.keyboard.press("Tab")
  await expect(start).toBeFocused()
  await expect(hint).toBeVisible()

  await start.hover({ force: true })
  await page.mouse.move(0, 0)
  await expect(start).toBeFocused()
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText(REASON)

  await page.keyboard.press("Shift+Tab")
  await expect(hint).toBeHidden()
})
