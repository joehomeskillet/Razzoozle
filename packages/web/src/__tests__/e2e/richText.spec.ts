import { expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { preview } from "vite"

test("verifyRichTextAssets with a controlling service worker", async ({ page, context }, testInfo) => {
  const web = new URL("../../../", import.meta.url)
  let outDir = "dist"
  // A normal budget build omits the probe. Keep that release directory untouched.
  if (!existsSync(new URL("dist/rich-text-probe.html", web))) {
    test.setTimeout(180_000)
    outDir = testInfo.outputPath("dist")
    execFileSync("pnpm", ["run", "build", "--outDir", outDir], {
      cwd: web,
      env: { ...process.env, RAZZOOZLE_RICH_TEXT_PROBE: "1" },
    })
  }
  const server = await preview({
    root: fileURLToPath(web),
    build: { outDir },
    appType: "mpa",
    configFile: false,
    envDir: false,
    preview: { host: "127.0.0.1", port: 0 },
  })
  try {
    const base = server.resolvedUrls!.local[0]!
    const requests = new Set<string>()
    context.on("request", request => requests.add(request.url()))
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", event => {
        document.documentElement.dataset.cspViolation = event.violatedDirective
      })
    })
    const assets = () => [...requests].filter(url => /katex/iu.test(url))
    const plain = "Preis $5 und $10, 5$, 10$ \\(\\) \\("
    const response = await page.goto(base + "rich-text-probe.html#" + encodeURIComponent(plain))
    expect(response?.ok()).toBe(true)
    const root = page.locator("#root")
    await expect(root).toHaveText(plain)
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js")
      await navigator.serviceWorker.ready
    })
    const reload = await page.reload()
    expect(reload?.fromServiceWorker()).toBe(true)
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(base + "sw.js")
    await expect(root).toHaveText(plain)
    expect(assets()).toEqual([])

    const csp = reload?.headers()["content-security-policy"]
    console.log("Preview Content-Security-Policy:", csp ?? "(absent)")
    const show = (text: string) => page.evaluate(value => { location.hash = encodeURIComponent(value) }, text)
    await show("A \\(\\frac{1}{2}\\), \\(\\sqrt{9}\\), \\(x^2\\).")
    await expect(root.locator(".katex-html"), "CSP: " + csp).toHaveCount(3)
    await expect(root.locator("math")).toHaveCount(0)
    await expect(root.getByRole("math", { name: "x^2" })).toHaveCount(1)
    await expect(root.locator(".sqrt svg")).toBeVisible()
    const geometry = await root.evaluate(async node => {
      await document.fonts.ready
      const style = (selector: string) => getComputedStyle(node.querySelector(selector)!)
      return {
        fonts: Array.from(document.fonts).filter(face => face.status === "loaded").map(face => face.family),
        bar: parseFloat(style(".mfrac .frac-line").borderBottomWidth),
        superscript: parseFloat(style(".msupsub .vlist > span").top),
      }
    })
    expect(geometry.fonts).toContain("KaTeX_Main")
    expect(geometry.fonts).toContain("KaTeX_Math")
    expect(geometry.bar, "CSP: " + csp).toBeGreaterThan(0)
    expect(geometry.superscript, "CSP: " + csp).toBeLessThan(0)
    expect(assets().some(url => url.endsWith(".js"))).toBe(true)
    expect(assets().filter(url => url.endsWith(".css"))).toHaveLength(1)
    expect(assets().some(url => url.endsWith(".woff2"))).toBe(true)
    expect(assets().every(url => url.startsWith(base + "assets/"))).toBe(true)

    const recursive = "\\(\\def\\loop{\\loop}\\loop\\)"
    await show("<b>Text</b> \\(\\href{https://example.org}{Klick}\\) " + recursive)
    await expect(root).toContainText("<b>Text</b>")
    await expect(root.locator(".katex-html")).toHaveCount(1)
    await expect(root).toContainText(recursive)
    await expect(root.locator("a, b")).toHaveCount(0)
    expect(await page.locator("html").getAttribute("data-csp-violation"), csp).toBeNull()
    expect([...requests].filter(url => !url.startsWith(base))).toEqual([])
  } finally {
    await server.close()
  }
})
