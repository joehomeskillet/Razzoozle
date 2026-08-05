#!/usr/bin/env node
/**
 * Throwaway visual-proof capture for garden rabbits (feat/flb-rabbits).
 *
 * Boots a throwaway Vite server, opens garden-preview.html, waits for a
 * visible `rabbit-*` sprite on `window.__gardenScene.layers.grass`, then
 * screenshots the full #garden canvas plus a tight crop around the rabbit.
 *
 * Usage (from repo root):
 *   node scripts/assets/capture-rabbit-proof.mjs
 *   RABBIT_PROOF_REDUCED_MOTION=1 node scripts/assets/capture-rabbit-proof.mjs
 *
 * With RABBIT_PROOF_REDUCED_MOTION=1:
 *   - emulateMedia({ reducedMotion: 'reduce' }) BEFORE goto
 *   - 4× deviceScaleFactor for fill-vs-stroke judgment on ~60px sprites
 *   - crop via sprite.getBounds() + ~18px logical padding
 *   - writes rabbit-crop-reduced.png (+ rabbit-full-reduced.png)
 *
 * Output: artifacts/flower-battle/rabbit-proof/
 */

import { chromium } from "@playwright/test"
import { spawn } from "node:child_process"
import { createServer } from "node:net"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, "../..")
const WEB_DIR = path.join(REPO_ROOT, "packages/web")
const OUT_DIR = path.join(REPO_ROOT, "artifacts/flower-battle/rabbit-proof")
const VIEWPORT = { width: 1920, height: 1080 }
const READY_TIMEOUT_MS = 45_000
const RABBIT_TIMEOUT_MS = 45_000
const SERVER_BOOT_TIMEOUT_MS = 30_000
const REDUCED_MOTION = process.env.RABBIT_PROOF_REDUCED_MOTION === "1"

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on("error", reject)
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

function startViteServer(port) {
  const child = spawn(
    "pnpm",
    ["exec", "vite", "--port", String(port), "--strictPort", "--host", "127.0.0.1"],
    {
      cwd: WEB_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CI: "true" },
    },
  )
  let stdout = ""
  let stderr = ""
  child.stdout.on("data", (d) => (stdout += d.toString()))
  child.stderr.on("data", (d) => (stderr += d.toString()))
  return { child, getLogs: () => ({ stdout, stderr }) }
}

async function waitForServerReady(baseUrl, child, getLogs, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let exited = false
  child.once("exit", () => (exited = true))
  while (Date.now() < deadline) {
    if (exited) break
    try {
      const res = await fetch(`${baseUrl}/garden-preview.html`)
      if (res.ok) return
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  const { stdout, stderr } = getLogs()
  const why = exited
    ? "vite dev server exited before it became ready"
    : `vite dev server did not answer within ${timeoutMs}ms`
  throw new Error(`${why}\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`)
}

function stopViteServer(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve()
    child.once("exit", () => resolve())
    child.kill("SIGTERM")
    setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL")
    }, 5000).unref()
  })
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const suffix = REDUCED_MOTION ? "-reduced" : ""
  console.log(
    `[capture-rabbit-proof] starting vite on ${baseUrl}` +
      (REDUCED_MOTION ? " (reducedMotion + 4x DPI)" : ""),
  )
  const { child, getLogs } = startViteServer(port)
  let browser
  try {
    await waitForServerReady(baseUrl, child, getLogs, SERVER_BOOT_TIMEOUT_MS)
    browser = await chromium.launch({ headless: true })
    const page = await browser.newPage({
      viewport: VIEWPORT,
      deviceScaleFactor: REDUCED_MOTION ? 4 : 1,
    })
    if (REDUCED_MOTION) {
      // Must be before goto — attachGardenPixiApplication reads matchMedia at boot.
      await page.emulateMedia({ reducedMotion: "reduce" })
    }
    await page.goto(`${baseUrl}/garden-preview.html?teams=4&stage=8`, {
      waitUntil: "load",
    })
    await page.waitForFunction(() => window.__gardenPreviewReady === true, undefined, {
      timeout: READY_TIMEOUT_MS,
    })
    console.log("[capture-rabbit-proof] preview ready; waiting for rabbit sprite…")
    // reducedMotion: sit rabbit is immediate; natural first-sighting is 4–9 s.
    await page.waitForFunction(
      () => {
        const scene = window.__gardenScene
        const kids = scene?.layers?.grass?.children
        if (!Array.isArray(kids) && !(kids && typeof kids.length === "number")) {
          return false
        }
        const list = Array.from(kids)
        return list.some(
          (c) =>
            typeof c.label === "string" &&
            c.label.startsWith("rabbit-") &&
            c.visible,
        )
      },
      undefined,
      { timeout: RABBIT_TIMEOUT_MS },
    )

    const rabbitInfo = await page.evaluate(() => {
      const scene = window.__gardenScene
      const kids = Array.from(scene.layers.grass.children)
      const rabbit = kids.find(
        (c) =>
          typeof c.label === "string" &&
          c.label.startsWith("rabbit-") &&
          c.visible,
      )
      if (!rabbit) return null
      const bounds = typeof rabbit.getBounds === "function" ? rabbit.getBounds() : null
      return {
        label: rabbit.label,
        x: rabbit.x,
        y: rabbit.y,
        width: rabbit.width,
        height: rabbit.height,
        visible: rabbit.visible,
        bounds: bounds
          ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
          : null,
      }
    })
    console.log("[capture-rabbit-proof] rabbit:", rabbitInfo)

    await page.evaluate(() => {
      const el = document.getElementById("status")
      if (el) el.style.display = "none"
    })

    // Isolated bake export (flat fill behind the sprite texture) — judges
    // silhouette without fence/leaf occlusion. Do this before page screenshots
    // so a flaky full-canvas capture can't skip the bake proof.
    if (REDUCED_MOTION) {
      const bakeDataUrl = await page.evaluate(() => {
        const scene = window.__gardenScene
        const kids = Array.from(scene.layers.grass.children)
        const rabbit = kids.find(
          (c) =>
            typeof c.label === "string" &&
            c.label.startsWith("rabbit-") &&
            c.visible,
        )
        if (!rabbit?.texture?.source) return null
        const src = rabbit.texture.source
        const res = src.resource
        const tw = src.width || rabbit.texture.width
        const th = src.height || rabbit.texture.height
        const c = document.createElement("canvas")
        c.width = tw
        c.height = th
        const ctx = c.getContext("2d")
        if (!ctx) return null
        ctx.fillStyle = "#c8d86a"
        ctx.fillRect(0, 0, tw, th)
        if (res instanceof HTMLCanvasElement || res instanceof ImageBitmap) {
          ctx.drawImage(res, 0, 0)
        } else if (typeof ImageData !== "undefined" && res instanceof ImageData) {
          ctx.putImageData(res, 0, 0)
        } else {
          return null
        }
        return c.toDataURL("image/png")
      })
      if (bakeDataUrl) {
        const { writeFile } = await import("node:fs/promises")
        const bakePath = path.join(OUT_DIR, "rabbit-bake-sit.png")
        const b64 = bakeDataUrl.replace(/^data:image\/png;base64,/, "")
        await writeFile(bakePath, Buffer.from(b64, "base64"))
        console.log(`[capture-rabbit-proof] wrote ${bakePath}`)
      } else {
        console.warn("[capture-rabbit-proof] could not export isolated bake")
      }
    }

    const box = await page.locator("#garden").boundingBox()
    if (!box || !rabbitInfo) {
      throw new Error("missing canvas box or rabbit info for crop")
    }
    const fullPath = path.join(OUT_DIR, `rabbit-full${suffix}.png`)
    // page.screenshot(clip) avoids locator "wait for stable" flakes on the
    // animated Pixi canvas.
    await page.screenshot({
      path: fullPath,
      clip: { x: box.x, y: box.y, width: box.width, height: box.height },
    })
    console.log(`[capture-rabbit-proof] wrote ${fullPath}`)
    const scaleX = box.width / 1920
    const scaleY = box.height / 1080
    let clipX
    let clipY
    let clipW
    let clipH
    if (REDUCED_MOTION && rabbitInfo.bounds) {
      const pad = 18
      const b = rabbitInfo.bounds
      clipX = Math.max(0, box.x + b.x * scaleX - pad)
      clipY = Math.max(0, box.y + b.y * scaleY - pad)
      clipW = Math.min(box.width - (clipX - box.x), b.width * scaleX + pad * 2)
      clipH = Math.min(box.height - (clipY - box.y), b.height * scaleY + pad * 2)
    } else {
      const pad = 80
      clipX = Math.max(0, box.x + rabbitInfo.x * scaleX - pad)
      clipY = Math.max(0, box.y + rabbitInfo.y * scaleY - pad)
      clipW = Math.min(
        box.width - (clipX - box.x),
        rabbitInfo.width * scaleX + pad * 2,
      )
      clipH = Math.min(
        box.height - (clipY - box.y),
        rabbitInfo.height * scaleY + pad * 2,
      )
    }
    const cropPath = path.join(OUT_DIR, `rabbit-crop${suffix}.png`)
    await page.screenshot({
      path: cropPath,
      clip: {
        x: clipX,
        y: clipY,
        width: Math.max(40, clipW),
        height: Math.max(40, clipH),
      },
    })
    console.log(`[capture-rabbit-proof] wrote ${cropPath}`)
    await page.close()
  } finally {
    if (browser) await browser.close()
    await stopViteServer(child)
  }
}

main().catch((err) => {
  console.error("[capture-rabbit-proof] FAILED:", err)
  process.exit(1)
})
