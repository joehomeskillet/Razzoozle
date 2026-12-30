import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"

test("calm fades opacity without animating transform; off stops both", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.setContent(`
    <style>
      @keyframes spin { to { transform: rotate(360deg) } }
      #probe, .animate-spin, .animate-loader { animation: spin 10s linear infinite }
      #probe { transition: opacity 2s, transform 2s; opacity: 0; transform: translateX(0px) }
      #probe.visible { opacity: 1; transform: translateX(30px) }
    </style>
    <div id="probe"></div><div class="animate-spin"></div><svg class="animate-loader"></svg>
  `)
  await page.addStyleTag({ path: fileURLToPath(new URL("../../features/theme/motion.css", import.meta.url)) })

  const probe = page.locator("#probe")
  const spin = page.locator(".animate-spin")
  const loader = page.locator(".animate-loader")
  await page.evaluate(() => Object.assign(document.documentElement.dataset, { motion: "calm", surface: "phone" }))
  await expect(probe).toHaveCSS("animation-name", "none")
  await expect(spin).toHaveCSS("animation-name", "spin")
  await expect(loader).toHaveCSS("animation-name", "spin")
  const transitions = await probe.evaluate((element) => {
    getComputedStyle(element).opacity
    element.classList.add("visible")
    return element.getAnimations().map((animation) => ({
      property: (animation as CSSTransition).transitionProperty,
      duration: animation.effect?.getComputedTiming().duration,
    }))
  })
  expect(transitions).toEqual([{ property: "opacity", duration: 200 }])
  await expect(probe).toHaveCSS("transform", "matrix(1, 0, 0, 1, 30, 0)")

  await page.evaluate(() => { document.documentElement.dataset.motion = "off" })
  await expect(probe).toHaveCSS("transition-property", "none")
  await expect(probe).toHaveCSS("animation-name", "none")
  await expect(spin).toHaveCSS("animation-name", "spin")
  await expect(loader).toHaveCSS("animation-name", "spin")
  await page.evaluate(() => { document.documentElement.dataset.surface = "console" })
  await expect(probe).toHaveCSS("animation-name", "spin")
})
