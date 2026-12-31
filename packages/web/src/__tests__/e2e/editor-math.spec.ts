import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

if (process.env.EDITOR_MATH_WEBKIT) test.use({ browserName: "webkit" })

const fixture = { js: "", css: "" }
const fraction = "\\(\\frac{3}{4}\\)"

// Exercise the field before the editor and its formula help adopt it.
test.beforeAll(async () => {
  test.setTimeout(120_000)
  const entry = "editor-math-fixture"
  const bundle = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: { alias: {
      "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
      "@razzoozle/common": fileURLToPath(new URL("../../../../common/src", import.meta.url)),
    } },
    plugins: [tailwindcss(), {
      name: entry,
      resolveId: id => id === entry ? "\0" + entry : null,
      load(id) {
        if (id !== "\0" + entry) return
        return `
          import "@razzoozle/web/index.css"
          import { createElement as el, useState } from "react"
          import { createRoot } from "react-dom/client"
          import { MathInput } from "@razzoozle/web/features/quizz/components/QuestionEditor/MathInput"
          import { MarkedInput } from "@razzoozle/web/features/quizz/components/QuestionEditor/MarkedInput"
          import { activeField } from "@razzoozle/web/features/quizz/markedField"

          let edit
          function Fixture() {
            const [text, set] = useState("")
            const [disabled, lock] = useState(false)
            const [state, onState] = useState({ value: "der und der", marks: [] })
            return el("main", null,
              el(MathInput, { "aria-label": "Question", disabled, text, onText: value => { set(value); document.title = value } }),
              el("button", { onClick: () => lock(true) }, "Lock"),
              el("button", { onClick: () => set(${JSON.stringify(fraction)}) }, "Next question"),
              el(MarkedInput, { "aria-label": "Sentence", state, onState, multiline: true, preview: state.value }),
              el("button", { onClick: () => { edit = activeField.current.begin() } }, "Begin"),
              el("button", { onClick: () => edit.insertFormula("\\\\frac{3}{4}") }, "Insert"),
              el("button", { onClick: () => edit.insertText("x") }, "Text"),
              el("button", { onClick: () => edit.markGap("first") }, "Gap"),
              el("button", { onClick: () => edit.remove() }, "Remove"),
              el("output", null, JSON.stringify(state.marks)))
          }
          createRoot(document.getElementById("root")).render(el(Fixture))
        `
      },
    }],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single bundle")
  // A parallel worker can run this hook again for a new test group.
  fixture.js = ""
  fixture.css = ""
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

test.beforeEach(async ({ page }) => {
  await page.setContent('<!doctype html><div id="root" class="console-shell"></div>')
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
})

test("editor-math keeps a typeset fraction in the same row", async ({ page, browserName }) => {
  if (process.env.EDITOR_MATH_WEBKIT) expect(browserName).toBe("webkit")
  const field = page.getByLabel("Question")
  await field.pressSequentially("Berechne ")
  await page.getByText("Begin").click()
  await page.getByLabel("Sentence").focus()
  await page.getByText("Insert").click()
  await expect(field).toBeFocused()
  await page.keyboard.type(" genau")
  await expect(field).toHaveValue("Berechne 3/4 genau")
  await expect(page).toHaveTitle("Berechne " + fraction + " genau")
  const row = field.locator("..")
  const bar = row.locator(".mfrac .frac-line")
  await expect(bar).toBeAttached()
  const height = () => row.evaluate(async node => {
    await document.fonts.ready
    return node.getBoundingClientRect().height
  })
  const focused = await height()
  await field.blur()
  await expect(bar).toBeVisible()
  expect(await height()).toBe(focused)
  await expect(row).not.toContainText("\\(")
  await row.locator(".mfrac").dispatchEvent("pointerdown", { pointerType: "touch" })
  await expect(field).not.toBeFocused()
  await row.locator(".mfrac").click()
  await expect(field).toBeFocused()
  await page.keyboard.type("1")
  await expect(page).toHaveTitle("Berechne 31/4 genau")
  await page.keyboard.press("Control+z")
  await expect(page).toHaveTitle("Berechne " + fraction + " genau")
})

test("undo_tells_text_from_formula", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.pressSequentially("3/4")
  await field.selectText()
  await page.getByText("Begin").click()
  await page.getByText("Insert").click()
  await expect(page).toHaveTitle(fraction)
  await page.keyboard.press("Control+z")
  await expect(page).toHaveTitle("3/4")
  await page.keyboard.press("Control+Shift+z")
  await expect(page).toHaveTitle(fraction)
  await field.evaluate((node: HTMLInputElement) => node.setSelectionRange(2, 2))
  await page.keyboard.type("1")
  await expect(page).toHaveTitle("3/14")
  await page.keyboard.press("Control+z")
  await expect(page).toHaveTitle(fraction)
  await expect(field).toHaveValue("3/4")
})

test("paste converts formulas, composition waits for its end", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.focus()
  await page.keyboard.insertText("A " + fraction + " B")
  await expect(field).toHaveValue("A 3/4 B")
  await expect(page).toHaveTitle("A " + fraction + " B")
  await field.evaluate((node: HTMLInputElement) => {
    node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
    node.setRangeText("\\(x^2\\)", node.value.length, node.value.length, "end")
    node.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }))
  })
  await expect(field).toHaveValue("A 3/4 B\\(x^2\\)")
  await field.evaluate(node => node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })))
  await expect(field).toHaveValue("A 3/4 Bx²")
  await expect(page).toHaveTitle("A " + fraction + " B\\(x^2\\)")
})

test("a single symbol can be changed, removed and restored", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.focus()
  await page.keyboard.insertText("Ist \\(\\pi\\)?")
  await field.blur()
  await page.locator(".katex").click()
  await page.getByText("Begin").click()
  await page.getByText("Insert").click()
  await expect(page).toHaveTitle("Ist " + fraction + "?")
  await field.blur()
  await page.locator(".katex").click()
  await page.getByText("Begin").click()
  await page.getByText("Remove").click()
  await expect(page).toHaveTitle("Ist ?")
  await page.keyboard.press("Control+z")
  await expect(page).toHaveTitle("Ist " + fraction + "?")
})

test("pasted markup can be undone and redone before continuing", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.pressSequentially("Ist ")
  const canceled = await field.evaluate((node, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData("text/plain", text)
    return !node.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
  }, fraction)
  expect(canceled).toBe(true)
  await expect(page).toHaveTitle("Ist " + fraction)
  await page.keyboard.press("Control+z")
  await expect(page).toHaveTitle("Ist ")
  await page.keyboard.press("Control+Shift+z")
  await expect(page).toHaveTitle("Ist " + fraction)
  await page.getByText("Begin").click()
  await page.getByText("Text").click()
  await expect(page).toHaveTitle("Ist " + fraction + "x")
})

test("beforeinput reads dropped formulas from dataTransfer", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.focus()
  await field.evaluate((node, text) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.setData("text/plain", text)
    const event = new InputEvent("beforeinput", { inputType: "insertFromDrop", dataTransfer, cancelable: true })
    // WebKit ignores dataTransfer in the constructor of a synthetic InputEvent.
    if (!event.dataTransfer) Object.defineProperty(event, "dataTransfer", { value: dataTransfer })
    node.dispatchEvent(event)
  }, fraction)
  expect(await field.inputValue()).toBe("3/4")
  await expect(page).toHaveTitle(fraction)
})

test("undo cannot bring another question back over the same visible text", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.pressSequentially("Alt")
  await field.selectText()
  await page.keyboard.type("3/4")
  await page.getByText("Next question").click()
  await field.focus()
  await page.keyboard.press("Control+z")
  expect(await field.inputValue()).toBe("3/4")
  await field.evaluate((node: HTMLInputElement) => {
    node.value = "Alt"
    node.dispatchEvent(new InputEvent("input", { inputType: "historyUndo" }))
  })
  expect(await field.inputValue()).toBe("3/4")
  await expect(page.locator("[data-formula]")).toHaveCount(1)
})

test("typing a new opener before a fraction keeps the caret and both formulas", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.focus()
  await page.keyboard.insertText(" + " + fraction)
  await field.press("Home")
  await page.keyboard.type("\\(")
  expect(await field.inputValue()).toBe("\\( + 3/4")
  expect(await field.evaluate((node: HTMLInputElement) => node.selectionStart)).toBe(2)
  await page.keyboard.type("x\\)")
  await expect(page).toHaveTitle("\\(x\\) + " + fraction)
  await expect(field).toHaveValue("x + 3/4")
})

test("an unfinished opener stays literal when the formula helper inserts a fraction", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.pressSequentially("a \\(b ")
  await page.getByText("Begin").click()
  await page.getByText("Insert").click()
  await expect(field).toHaveValue("a \\(b 3/4")
  await field.blur()
  const preview = field.locator("..").locator("div[aria-hidden=true]")
  expect(await preview.textContent()).toContain("a \\(b ")
  await expect(preview.locator(".mfrac")).toBeVisible()
  await field.focus()
  await field.press("Control+z")
  await expect(field).toHaveValue("a \\(b ")
})

test("undo and redo restore a gap with its ID after deleting one bracket", async ({ page }) => {
  const sentence = page.getByLabel("Sentence")
  await sentence.focus()
  const select = (start: number, end = start) =>
    sentence.evaluate((node: HTMLTextAreaElement, range) => node.setSelectionRange(range[0], range[1]), [start, end] as const)
  await select(0, 3)
  await page.getByText("Begin").click()
  await page.getByText("Gap").click()
  for (const key of ["Backspace", "Delete"]) {
    await select(key === "Backspace" ? 1 : 4)
    await sentence.press(key)
    await expect(sentence).toHaveValue("der und der")
    await sentence.press("Control+z")
    expect(await sentence.inputValue()).toBe("[der] und der")
    expect(await sentence.evaluate((node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd]))
      .toEqual(key === "Backspace" ? [1, 1] : [4, 4])
    await expect(page.locator("output")).toContainText("first")
    await sentence.press("Control+Shift+z")
    await expect(sentence).toHaveValue("der und der")
    await sentence.press("Control+z")
  }
})

test("composition normalisation preserves undo and redo", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.pressSequentially("Ist ")
  await field.dispatchEvent("compositionstart")
  await page.keyboard.insertText(fraction)
  await field.dispatchEvent("compositionend")
  await expect(field).toHaveValue("Ist 3/4")
  await field.press("Control+z")
  expect(await field.inputValue()).toBe("Ist ")
  await field.press("Control+Shift+z")
  await expect(page).toHaveTitle("Ist " + fraction)
  await expect(field).toHaveValue("Ist 3/4")
})

test("preview reflects validation, disabled state and multiline alignment", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.fill(">= 5")
  await field.blur()
  const preview = field.locator("..").locator("[aria-hidden=true]")
  const border = () => preview.evaluate(node => getComputedStyle(node).borderColor)
  const normal = await border()
  await field.evaluate(node => node.setAttribute("aria-invalid", "true"))
  expect(await border()).not.toBe(normal)
  await page.getByText("Lock").click()
  await expect(field).toBeDisabled()
  await expect(preview).toHaveCSS("opacity", "0.6")
  await expect(preview).toHaveCSS("display", "flex")
  expect(await preview.textContent()).toBe(">= 5")
  const multiline = page.getByLabel("Sentence").locator("..").locator("[aria-hidden=true]")
  await expect(multiline).not.toHaveCSS("align-content", "center")
})

test("a hidden field cannot send a saved edit to another field", async ({ page }) => {
  const field = page.getByLabel("Question")
  await field.focus()
  await page.getByText("Begin").click()
  await field.evaluate(node => node.setAttribute("hidden", ""))
  const sentence = page.getByLabel("Sentence")
  await sentence.focus()
  await page.getByText("Insert").evaluate((button: HTMLButtonElement) => button.click())
  await expect(sentence).toHaveValue("der und der")
})

test("setRangeText fallback preserves gap identity and unwraps the solution", async ({ page }) => {
  await page.evaluate(() => { document.execCommand = () => false })
  const sentence = page.getByLabel("Sentence")
  await sentence.focus()
  await sentence.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(0, 3))
  await page.getByText("Begin").click()
  await page.getByText("Gap").click()
  await expect(sentence).toHaveValue("[der] und der")
  await sentence.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(4, 4))
  await page.keyboard.type("!")
  await expect(page.locator("output")).toContainText("first")
  await page.getByText("Begin").click()
  await page.getByText("Remove").click()
  await expect(sentence).toHaveValue("der! und der")
  await expect(page.locator("output")).toHaveText("[]")
})
