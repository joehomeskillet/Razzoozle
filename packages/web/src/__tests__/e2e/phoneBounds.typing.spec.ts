import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { contrastRatio } from "../../features/manager/components/console/contrast"
import { readPoints } from "./fixtures/kontrast"

const root = fileURLToPath(new URL("../../../", import.meta.url))
const entry = "h005-typing-preview"
let script: string
let stylesheet: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const bundle = await build({
    root, configFile: false, envDir: false, logLevel: "error",
    resolve: { alias: { "@razzoozle/web": `${root}src`, "@razzoozle/common": `${root}../common/src` } },
    oxc: { jsx: { runtime: "automatic" } },
    plugins: [tailwindcss(), {
      name: entry,
      resolveId: id => id === entry ? "\0" + id : undefined,
      load: id => id === "\0" + entry ? `
        import "@fontsource-variable/rubik/wght.css"
        import "/src/index.css"
        import { createElement } from "react"
        import { flushSync } from "react-dom"
        import { createRoot } from "react-dom/client"
        import { boards } from "/src/__tests__/e2e/phone/typing.fixture.tsx"
        const root = createRoot(document.getElementById("phone-fixture"))
        window.renderBoard = name => flushSync(() => root.render(createElement(boards[name], { key: name })))
      ` : undefined,
    }],
    build: {
      write: false, target: ["chrome100", "safari16"], assetsInlineLimit: () => true, cssCodeSplit: false,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a typing fixture bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk" && file.isEntry) script = file.code
    if (file.type === "asset" && file.fileName.endsWith(".css")) stylesheet = String(file.source)
  }
})

test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1 })

async function open(page: Page, lang: "de" | "fr", run = "default") {
  await page.setContent(`<!doctype html><html lang="${lang}" data-phone-run="${run}"><meta name="viewport" content="width=device-width, initial-scale=1"><body class="font-display"><main id="phone-fixture"></main></body></html>`)
  await page.addStyleTag({ content: stylesheet })
  if (run === "long") await page.addStyleTag({ content: "html { font-size: 32px }" })
  await page.addScriptTag({ type: "module", content: script })
  await page.waitForFunction(() => "renderBoard" in window)
}

async function show(page: Page, name: string) {
  await page.evaluate(board => (window as unknown as { renderBoard(name: string): void }).renderBoard(board), name)
  await expect(page.locator("[data-phone-board]")).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

async function keyboard(page: Page, height: number) {
  await page.evaluate(value => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value })
    window.visualViewport!.dispatchEvent(new Event("resize"))
  }, height)
}

const viewports = [[390, 844, 544], [360, 640, 410], [375, 667, 407], [440, 956, 656], [844, 390, 270]]

for (const [width, height, visible] of viewports) {
  test(`keyboard_keeps_field_and_button_visible ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, "fr", "keyboard")
    for (const [name, inputId, submitId] of [["text", "type-answer-input", "type-answer-submit"], ["number", "mathematik-input", "mathematik-submit"]]) {
      await show(page, name)
      const field = page.getByTestId(inputId)
      const submit = page.getByTestId(submitId)
      await field.evaluate((input: HTMLInputElement) => input.focus({ preventScroll: true }))
      const scroller = page.locator(".phone-board-fields")
      expect(await scroller.evaluate(element => element.scrollTop)).toBe(0)
      await keyboard(page, visible)
      const bar = page.locator("[data-phone-bar]")
      await expect.poll(() => bar.evaluate(element => element.getBoundingClientRect().bottom)).toBeCloseTo(visible, 0)
      expect(await scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)

      const fieldBox = (await field.boundingBox())!
      const barBox = (await bar.boundingBox())!
      const heading = await page.getByTestId("question-text").evaluate(element => {
        const range = document.createRange()
        range.selectNodeContents(element.firstElementChild!)
        const lines = [...range.getClientRects()].filter(line => line.width > 0)
        const first = lines[0]!
        const last = lines.at(-1)!
        return { firstTop: first.top, lastTop: last.top, lastBottom: last.bottom }
      })
      const edge = await page.locator(".phone-board-above").evaluate(element => element.getBoundingClientRect().bottom)
      expect(edge).toBeCloseTo(barBox.y, 0)
      expect(heading.firstTop).toBeLessThan(56)
      expect(heading.lastTop).toBeGreaterThanOrEqual(56)
      expect(heading.lastBottom).toBeLessThanOrEqual(fieldBox.y)
      const prompt = page.getByTestId("question-text").locator("strong")
      await expect(prompt).toBeInViewport({ ratio: 1 })
      const promptBox = (await prompt.boundingBox())!
      expect(promptBox.y).toBeGreaterThanOrEqual(56)
      expect(promptBox.y + promptBox.height).toBeLessThanOrEqual(fieldBox.y)
      expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(barBox.y + 1)
      await expect(field).toHaveCSS("font-size", height >= 700 ? "40px" : "33px")
      expect(await field.evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44)
      await expect(submit).toBeInViewport({ ratio: 1 })
      const submitBox = (await submit.boundingBox())!
      expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(visible)

      await page.locator("html").evaluate(element => element.removeAttribute("data-answer"))
      if (name === "number") {
        const unit = (await page.getByText("km", { exact: true }).boundingBox())!
        expect(unit.x).toBeGreaterThanOrEqual(fieldBox.x + fieldBox.width)
        await page.getByRole("button", { name: "Changer le signe" }).tap()
        await expect(field).toBeFocused()
        await expect(field).toHaveValue("-290")
        await field.fill("-2,5")
        await field.press("Enter")
        await expect(page.locator("html")).toHaveAttribute("data-answer", '{"answerKey":-1,"answerText":"-2.5"}')
      } else {
        await submit.tap()
        await expect(page.locator("html")).toHaveAttribute("data-answer", '{"answerKey":-1,"answerText":"Lac des Quatre"}')
      }
      await expect(field).not.toBeFocused()
      await keyboard(page, height)
    }
  })

  test(`pictured_question_and_submit_stay_visible ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, "fr")
    await show(page, "picturedText")
    const question = page.getByTestId("question-text")
    const image = page.getByRole("img", { name: "De quelle couleur est le masque ?" })
    const field = page.getByRole("textbox")
    const submit = page.getByRole("button", { name: "Envoyer" })
    const bar = page.locator("[data-phone-bar]")
    const board = page.locator("[data-phone-board]")
    const band = page.locator(".phone-board-band")
    await expect(band).toContainText("Équipe")
    await expect(image).toHaveJSProperty("complete", true)
    expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
    for (const bottom of [height, visible, height]) {
      const open = bottom === visible
      if (open) await field.evaluate(input => input.focus({ preventScroll: true }))
      else await field.blur()
      await keyboard(page, bottom)
      await expect.poll(() => board.getAttribute("data-keyboard")).toBe(open ? "true" : null)
      await expect.poll(async () => {
        const rect = (await bar.boundingBox())!
        return rect.y + rect.height
      }).toBeCloseTo(bottom, 0)
      const bandBox = (await band.boundingBox())!
      const fieldBox = (await field.boundingBox())!
      const barBox = (await bar.boundingBox())!
      for (const [name, content] of [["question", question], ["image", image]] as const) {
        const rect = (await content.boundingBox())!
        expect(rect.y, `${name} below team band at viewport height ${bottom}`).toBeGreaterThanOrEqual(bandBox.y + bandBox.height - 1)
        expect(rect.y + rect.height, `${name} above field at viewport height ${bottom}`).toBeLessThanOrEqual(fieldBox.y + 1)
        await expect(content).toBeInViewport({ ratio: 1 })
      }
      const track = page.getByTestId("time-bar-track")
      await expect(track).toBeInViewport({ ratio: 1 })
      const timeBar = (await track.boundingBox())!
      expect(timeBar.y + timeBar.height).toBeLessThanOrEqual(bandBox.y + 1)
      expect(fieldBox.height).toBeGreaterThanOrEqual(44)
      expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(barBox.y + 1)
      await expect(submit).toBeInViewport({ ratio: 1 })
      const submitBox = (await submit.boundingBox())!
      expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(bottom)
      if (open) await expect(field).toBeFocused()
    }
  })
}

test("keyboard_keeps_focused_field_above_bar_when_both_viewports_shrink", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await open(page, "fr", "keyboard")
  for (const name of ["text", "number"]) {
    await show(page, name)
    const field = page.getByRole("textbox")
    await field.evaluate((input: HTMLInputElement) => input.focus({ preventScroll: true }))
    await page.setViewportSize({ width: 360, height: 410 })
    await expect.poll(() => page.evaluate(() => [window.innerHeight, window.visualViewport!.height])).toEqual([410, 410])
    const bar = page.locator("[data-phone-bar]")
    await expect.poll(() => bar.evaluate(element => element.getBoundingClientRect().bottom)).toBeCloseTo(410, 0)
    await expect.poll(async () => {
      const fieldBox = (await field.boundingBox())!
      return fieldBox.y + fieldBox.height - (await bar.boundingBox())!.y
    }).toBeLessThanOrEqual(1)
    await expect(field).toBeFocused()
    await page.setViewportSize({ width: 360, height: 640 })
    await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(640)
  }
})

test("typing_limit_alert_stays_above_bar_with_keyboard_open", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await open(page, "fr", "keyboard")
  await show(page, "text")
  const field = page.getByRole("textbox")
  await field.evaluate((input: HTMLInputElement) => input.focus({ preventScroll: true }))
  await keyboard(page, 410)
  await expect(page.locator("[data-keyboard]")).toHaveAttribute("data-keyboard", "true")
  await field.fill("a".repeat(201))
  const alert = page.getByRole("alert")
  const bar = page.locator("[data-phone-bar]")
  await expect(page.getByTestId("type-answer-submit")).toBeDisabled()
  await expect(alert).toBeInViewport({ ratio: 1 })
  await expect.poll(async () => {
    const alertBox = (await alert.boundingBox())!
    return alertBox.y + alertBox.height - (await bar.boundingBox())!.y
  }).toBeLessThanOrEqual(1)
})

test("locked_typing_fields_use_opaque_muted_tokens", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "de")
  await page.addStyleTag({ content: "@layer base { input:disabled { opacity: 0.4; } }" })
  for (const name of ["lockedText", "lockedNumber"]) {
    await show(page, name)
    const field = page.getByRole("textbox")
    await expect(field).toBeDisabled()
    await expect(field).toHaveCSS("opacity", "1", { timeout: 3000 })
    expect(await field.evaluate(element => {
      const label = element.closest("[data-field]")!
      const probe = document.createElement("span")
      probe.style.backgroundColor = "var(--surface-3)"
      probe.style.color = "var(--ink-muted)"
      label.append(probe)
      const expected = getComputedStyle(probe)
      const matches = getComputedStyle(label).backgroundColor === expected.backgroundColor &&
        getComputedStyle(label).color === expected.color && getComputedStyle(element).color === expected.color
      probe.remove()
      return matches
    })).toBe(true)
  }
})

test("slider_arrow_right_marks_the_draft_as_touched", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "de")
  await show(page, "sliderUntouched")
  const slider = page.getByTestId("slider-input")
  const submit = page.getByTestId("slider-submit")
  await expect(page.getByText("Schieb den Regler")).toBeVisible()
  await expect(page.locator("[data-place=empty]")).toBeVisible()
  await expect(page.getByText("Noch nichts gewählt")).toBeVisible()
  await expect(submit).toBeDisabled()
  await slider.press("ArrowRight")
  await expect(submit).toBeEnabled()
  await expect(slider).toHaveValue("2600")
  const png = (await slider.screenshot({ scale: "css" })).toString("base64")
  const points = await slider.evaluate(({ clientWidth, clientHeight }) =>
    [0.25, 0.75].map(fraction => ({ x: clientWidth * fraction, y: clientHeight / 2 })))
  const [chosen, rest] = await page.evaluate(readPoints, { png, points })
  expect(contrastRatio(chosen!, rest!), `Spur: ${chosen} auf ${rest}`).toBeGreaterThanOrEqual(3)
  await slider.press("End")
  for (let i = 0; i < 4; i++) await slider.press("ArrowLeft")
  await expect(page.getByTestId("slider-value-display")).toHaveText("4600 m", { useInnerText: true })
  await submit.tap()
  await expect(page.locator("html")).toHaveAttribute("data-answer", '{"answerKey":4600}')
})

test("typing_focus_uses_the_focus_colour_of_the_board", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "de")
  await show(page, "text")
  await page.getByRole("textbox").focus()
  const field = page.locator("[data-field]")
  await expect(field).toHaveCSS("outline-width", "3px")
  await expect(field).toHaveCSS("outline-offset", "2px")
  for (const side of ["top", "right", "bottom", "left"]) {
    await expect(field).toHaveCSS(`border-${side}-width`, "2px")
    await expect(field).toHaveCSS(`padding-${side}`, "1px")
  }
  expect(await field.evaluate(element => {
    const probe = document.createElement("span")
    probe.style.color = "var(--field-fg)"
    element.append(probe)
    const css = getComputedStyle(element)
    const matches = css.outlineColor === getComputedStyle(probe).color && css.borderTopColor === css.color
    probe.remove()
    return matches
  })).toBe(true)
})

/** How far the focus outline reaches beyond the frame. */
const outlineOf = (page: Page) => page.locator("[data-field]").evaluate(element => {
  const css = getComputedStyle(element)
  return parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset)
})

for (const [width, height, visible] of viewports) {
  test(`field_keeps_its_frame_label_and_sign_inside_the_board ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const lang of ["de", "fr"] as const) {
      await open(page, lang)
      for (const name of ["textEmpty", "numberEmpty", "numberSign", "cloudEmpty", "ideaEmpty"]) {
        await show(page, name)
        const input = page.getByRole("textbox", { name: lang === "de" ? "Deine Antwort" : "Ta réponse" })
        const submit = page.locator("[data-phone-bar] button")
        await expect(submit).toBeDisabled()
        // The reason stands beside the button.
        const reason = (await page.locator("[data-phone-bar] > span").boundingBox())!
        const button = (await submit.boundingBox())!
        expect(reason.x + reason.width, `${lang} ${name}`).toBeLessThanOrEqual(button.x)
        expect(Math.abs(reason.y + reason.height / 2 - button.y - button.height / 2)).toBeLessThan(2)

        for (const bottom of [height, visible]) {
          if (bottom === visible) await input.evaluate(element => element.focus({ preventScroll: true }))
          await keyboard(page, bottom)
          await expect.poll(() => page.locator("[data-phone-bar]").evaluate(bar => bar.getBoundingClientRect().bottom)).toBeCloseTo(bottom, 0)
          const frame = (await page.locator("[data-field]").boundingBox())!
          expect(frame.x).toBeCloseTo(20, 0)
          expect(frame.x + frame.width).toBeCloseTo(width - 20, 0)
          // With its outline the frame ends above the bar.
          const outline = bottom === visible ? await outlineOf(page) : 0
          expect(frame.y + frame.height + outline).toBeLessThanOrEqual((await page.locator("[data-phone-bar]").boundingBox())!.y)
          for (const part of await page.locator("[data-field] :is(input, button, span:not(button span))").all()) {
            const box = await part.boundingBox()
            if (!box) continue
            expect(box.x).toBeGreaterThanOrEqual(frame.x)
            expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width)
            expect(box.y).toBeGreaterThanOrEqual(frame.y)
            expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height)
          }
          // The placeholder is not cut.
          expect(await input.evaluate((element: HTMLInputElement) => {
            const text = document.createElement("canvas").getContext("2d")!
            const css = getComputedStyle(element, "::placeholder")
            text.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
            return element.value ? 0 : text.measureText(element.placeholder).width - element.clientWidth
          })).toBeLessThanOrEqual(0)
        }
        await input.blur()
        await keyboard(page, height)
      }
    }
  })
}

for (const [width, height, visible] of viewports) {
  test(`pictured_field_keeps_its_outline_beside_the_keyboard ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, "de")
    await show(page, "picturedText")
    await page.getByRole("textbox").focus()
    await keyboard(page, visible)
    await expect.poll(async () => {
      const frame = (await page.locator("[data-field]").boundingBox())!
      return (await page.locator("[data-phone-bar]").boundingBox())!.y - frame.y - frame.height - await outlineOf(page)
    }).toBeGreaterThanOrEqual(0)
  })
}

test("slider_buttons_and_midpoint_mark_the_draft_as_touched", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "de")
  for (const [name, value] of [["Weniger", "2400"], ["Mehr", "2600"], ["midpoint", "2500"]]) {
    await show(page, "sliderSet")
    await show(page, "sliderUntouched")
    const slider = page.getByTestId("slider-input")
    const submit = page.getByTestId("slider-submit")
    await expect(submit).toBeDisabled()
    if (name === "midpoint") await slider.tap()
    else await page.getByRole("button", { name }).click()
    await expect(slider).toHaveValue(value)
    await expect(submit).toBeEnabled()
  }
})

test("slider_commits_unchanged_midpoint_on_touch_release_without_click", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "de")
  await show(page, "sliderUntouched")
  const slider = page.getByTestId("slider-input")
  const submit = page.getByTestId("slider-submit")
  await slider.dispatchEvent("pointercancel", { pointerType: "touch", isPrimary: true })
  await expect(submit).toBeDisabled()
  await slider.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true })
  await expect(slider).toHaveValue("2500")
  await expect(submit).toBeEnabled({ timeout: 3000 })
})

for (const [width, height, size] of [[360, 640, 46], [390, 844, 60]]) {
  test(`slider_fits_seven_digits_at_200_percent ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, "de", "long")
    await show(page, "sliderSet")
    const value = page.getByTestId("slider-value-display")
    await expect(value).toHaveText("1’234’567 m", { useInnerText: true })
    const fitted = await value.evaluate(element => {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!
      const digits = document.createRange()
      digits.setStart(text, 0)
      digits.setEnd(text, "1’234’567".length)
      const lines = digits.getClientRects()
      const bounds = element.getBoundingClientRect()
      return {
        size: parseFloat(getComputedStyle(text.parentElement!).fontSize),
        fits: lines.length === 1 && lines[0]!.left >= bounds.left && lines[0]!.right <= bounds.right,
      }
    })
    expect(fitted.size).toBeLessThan(size * 2)
    expect(fitted.fits).toBe(true)
  })
}

if (process.env.H005_SCREENSHOTS) {
  for (const [width, height, visible] of viewports) {
    for (const lang of ["de", "fr"] as const) {
      test(`typing_screenshots ${lang} ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await open(page, lang)
        for (const name of ["sliderUntouched", "sliderSet", "text", "number", "picturedText"]) {
          await show(page, name)
          const field = page.getByRole("textbox")
          if (await field.count()) {
            await page.screenshot({ path: `${process.env.H005_SCREENSHOTS}/${lang}-${width}x${height}-${name}-closed.png` })
            await field.focus()
            await keyboard(page, visible)
            await expect(page.locator("[data-phone-board]")).toHaveAttribute("data-keyboard", "true")
            await page.evaluate(top => {
              const cover = document.createElement("div")
              cover.id = "keyboard-cover"
              cover.className = "fixed inset-x-0 bottom-0 border-t border-hairline bg-surface-3"
              cover.style.top = `${top}px`
              document.body.append(cover)
            }, visible)
          }
          await page.screenshot({ path: `${process.env.H005_SCREENSHOTS}/${lang}-${width}x${height}-${name}.png` })
          await page.locator("#keyboard-cover").evaluateAll(covers => covers.forEach(cover => cover.remove()))
          await keyboard(page, height)
        }
      })
    }
  }
}
