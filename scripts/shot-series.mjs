// Screenshot series for flank-triggered moments. The winner crowning fires on a
// phase edge ~400 ms after load and is over in about a second — a single
// screenshot taken "after load" reliably misses it and reads as "nothing
// happened". Usage:
//   node scripts/shot-series.mjs <url> <out-prefix> [ms,ms,ms]
import { chromium } from "playwright"

const [, , url, prefix, msList = "300,600,900,1400,2200"] = process.argv
if (!url || !prefix) {
  console.error("usage: node scripts/shot-series.mjs <url> <out-prefix> [ms,ms]")
  process.exit(2)
}

const stamps = msList.split(",").map((s) => Number(s.trim()))
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on("console", (m) => m.type() === "error" && errors.push(m.text()))

await page.goto(url)
let waited = 0
for (const at of stamps) {
  await page.waitForTimeout(Math.max(0, at - waited))
  waited = at
  await page.screenshot({ path: `${prefix}-${at}ms.png` })
  console.log(`shot ${at}ms`)
}
await browser.close()
console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "console clean")
