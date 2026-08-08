// Canonical screenshot-series helper (also referenced as .ds-sync/shot-series.mjs
// in older docs — copy if you must, but edit HERE). Captures flank-triggered
// moments: the winner crowning fires on a phase edge ~400 ms after load and is
// over in about a second, so a single "after load" shot reliably misses it and
// reads as "nothing happened".
//
// Pre-paint guard (P1-FIX-SHOT-M1): a 300 ms first frame is empty teal on
// PixiJS scenes — the WebGL canvas clears before the first draw call. Default
// first delay is now ≥800 ms AND we wait for the first non-uniform canvas
// paint (when a WebGL canvas is present). Explicit ms lists are passed
// through unchanged so callers stay API-compatible.
//   node scripts/shot-series.mjs <url> <out-prefix> [ms,ms,ms]
import { chromium } from "playwright"

const [, , url, prefix, msList] = process.argv
if (!url || !prefix) {
  console.error("usage: node scripts/shot-series.mjs <url> <out-prefix> [ms,ms]")
  process.exit(2)
}

const stamps = (msList ?? "800,1100,1400,1900,2700")
  .split(",")
  .map((s) => Number(s.trim()))
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on("console", (m) => m.type() === "error" && errors.push(m.text()))

await page.goto(url)

// Bounded wait for the first non-uniform WebGL canvas paint. Skips silently
// when no canvas or no WebGL context is present (e.g. plain HTML pages).
async function waitForCanvasPaint(maxMs = 5000) {
  const start = Date.now()
  while (Date.now() - start < maxMs) {
    const ready = await page.evaluate(() => {
      const c = document.querySelector("canvas")
      if (!c || !c.width || !c.height) return false
      let gl
      try {
        gl = c.getContext("webgl2") || c.getContext("webgl")
      } catch {
        return false
      }
      if (!gl) return false
      const w = Math.min(c.width, 32)
      const h = Math.min(c.height, 32)
      let buf
      try {
        buf = new Uint8Array(w * h * 4)
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      } catch {
        return false
      }
      if (buf.length < 4) return false
      const r0 = buf[0],
        g0 = buf[1],
        b0 = buf[2]
      for (let i = 4; i < buf.length; i += 4) {
        if (buf[i] !== r0 || buf[i + 1] !== g0 || buf[i + 2] !== b0) return true
      }
      return false
    })
    if (ready) return
    await page.waitForTimeout(100)
  }
}

await waitForCanvasPaint()

let waited = 0
for (const at of stamps) {
  await page.waitForTimeout(Math.max(0, at - waited))
  waited = at
  await page.screenshot({ path: `${prefix}-${at}ms.png` })
  console.log(`shot ${at}ms`)
}
await browser.close()
console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "console clean")
