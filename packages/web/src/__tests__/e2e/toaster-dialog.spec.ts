import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import { build } from "vite"

const entry = "toaster-dialog-fixture"

// The app's Toaster next to a real Radix dialog: opening it hides the rest of
// the page from assistive technology.
test("announces a toast once while a dialog is open", async ({ page }) => {
  const bundle = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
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
          import { createElement, Fragment, useState } from "react"
          import { createRoot } from "react-dom/client"
          import toast from "react-hot-toast"
          import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
          import Toaster from "@razzoozle/web/components/Toaster"

          const App = () => {
            const [open, setOpen] = useState(false)
            return createElement(Fragment, null,
              createElement("button", { onClick: () => setOpen(true) }, "Open"),
              createElement(DialogPanel, { open, onOpenChange: setOpen, titleId: "title", title: "Dialog" },
                createElement("button", { onClick: () => toast.error("Save failed") }, "Save")),
              createElement(Toaster))
          }
          createRoot(document.getElementById("root")).render(createElement(App))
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
    throw new Error("Expected a JavaScript bundle for the toaster fixture")
  }

  await page.route("https://toaster-fixture.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  )
  await page.goto("https://toaster-fixture.invalid/")
  await page.addScriptTag({ type: "module", content: bundle.output[0].code })
  const open = page.getByText("Open", { exact: true })
  await open.click()
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click()

  const message = page.getByText("Save failed", { exact: true })
  await expect(message).toBeVisible()
  // The page behind the dialog is hidden, the toast is not.
  await expect(open.and(page.locator("[aria-hidden=true] *, [aria-hidden=true]"))).toHaveCount(1)
  expect(
    await message.evaluate((element) => {
      const regions = []
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (node.getAttribute("aria-hidden") === "true") return "hidden"
        if (node.hasAttribute("aria-live") || node.role === "status") {
          regions.push(node.getAttribute("aria-live"))
        }
      }
      return regions
    }),
  ).toEqual(["polite"])
})
