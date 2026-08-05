#!/usr/bin/env node
/**
 * scripts/assets/capture-plant-baseline.mjs — Flower Battle plant "before"
 * baseline (chore/flb-visual-baseline).
 *
 * The team plant is about to be redesigned. This script captures reference
 * screenshots of the CURRENT plant rendering — through the real production
 * PixiJS path (`attachGardenPixiApplication` → `createGardenScene` →
 * `AssetPlantView`) — so the redesign can be judged against real evidence
 * instead of memory.
 *
 * It boots a throwaway Vite dev server (own worktree, own free port; never
 * the running :3011/:3012 instance, which can't have its growth stage
 * pinned), drives `packages/web/garden-preview.html` with Playwright, and
 * for every (teamCount, stage) combination:
 *   1. waits for the scene's own render-ready flag (`window.__gardenPreviewReady`)
 *   2. proves the frame was drawn by AssetPlantView, not the DummyPlantView/
 *      DOM fallback, by walking the real Pixi scene graph via
 *      `scene.getE2EIdentity()` for a `plant-sprite` descendant (AssetPlantView's
 *      texture sprite) and the absence of `plant-stem-graphics` (DummyPlantView's
 *      procedural-draw marker)
 *   3. screenshots the canvas (debug overlay hidden first)
 *
 * Usage:
 *   node scripts/assets/capture-plant-baseline.mjs
 *
 * Output (artifacts/flower-battle/plant-baseline/, checked in — see .gitignore
 * exception):
 *   teams-<n>-stage-<ss>.png   one screenshot per (teamCount, stage) combo
 *   contact-sheet.png          grid overview: rows = stage, columns = teamCount
 *   manifest.json              per-image capture metadata + renderer proof
 *   README.md                  human-readable summary (regenerated every run)
 */

import { chromium } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { spawn } from "node:child_process"
import { createServer } from "node:net"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, "../..")
const WEB_DIR = path.join(REPO_ROOT, "packages/web")

/**
 * Which plant-view class the capture run must confirm rendered every frame.
 * Defaults preserve the original "before" baseline invocation byte-for-byte
 * (`node scripts/assets/capture-plant-baseline.mjs`, no env vars). Set
 * PLANT_CAPTURE_RENDERER=skeleton + PLANT_CAPTURE_OUT_DIR=<dir> to capture
 * the post plant-render-contract "after" set into a separate directory
 * without ever touching the "before" baseline (plant-render-contract
 * Module 3 replaced AssetPlantView's Sprite path with SkeletonPlantView's
 * procedural Graphics, so the old asset-renderer proof no longer applies).
 */
const RENDERER_MODE =
  process.env.PLANT_CAPTURE_RENDERER === "skeleton" ? "skeleton" : "asset"
const OUT_DIR = process.env.PLANT_CAPTURE_OUT_DIR
  ? path.resolve(REPO_ROOT, process.env.PLANT_CAPTURE_OUT_DIR)
  : path.join(REPO_ROOT, "artifacts/flower-battle/plant-baseline")

const TEAM_COUNTS = [2, 4]
const STAGES = [0, 2, 5, 7, 10]
const VIEWPORT = { width: 1920, height: 1080 }
const READY_TIMEOUT_MS = 45_000
const SERVER_BOOT_TIMEOUT_MS = 30_000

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
    { cwd: WEB_DIR, stdio: ["ignore", "pipe", "pipe"] },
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
      // not up yet — keep polling
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  const { stdout, stderr } = getLogs()
  const why = exited ? "vite dev server exited before it became ready" : `vite dev server did not answer within ${timeoutMs}ms`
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

/**
 * Ground-truth renderer proof: walks the real Pixi scene graph (not the
 * asset-loading diagnostics, which only prove textures loaded — not which
 * plant view class consumed them). Mode "asset" proves AssetPlantView's
 * Sprite path (pre plant-render-contract "before" baseline); mode "skeleton"
 * proves SkeletonPlantView's procedural Graphics path (Module 3 "after" set)
 * and that neither the retired Sprite path nor the DummyPlantView fallback
 * rendered instead.
 */
async function verifyRenderer(page, mode) {
  return page.evaluate((rendererMode) => {
    const scene = window.__gardenScene
    if (!scene || typeof scene.getE2EIdentity !== "function") {
      return { rendererConfirmed: false, reason: "no getE2EIdentity on window.__gardenScene" }
    }
    const identity = scene.getE2EIdentity()
    function hasLabel(container, label) {
      if (!container || !Array.isArray(container.children)) return false
      for (const child of container.children) {
        if (child.label === label) return true
        if (hasLabel(child, label)) return true
      }
      return false
    }
    const perPlant = identity.actorPlants.map((root, i) => ({
      teamName: identity.teamNames[i],
      hasAssetPlantSprite: hasLabel(root, "plant-sprite"),
      hasDummyStemGraphics: hasLabel(root, "plant-stem-graphics"),
      hasSkeletonStem: hasLabel(root, "plant-stem"),
      hasSkeletonBlooms: hasLabel(root, "plant-blooms"),
    }))
    const rendererConfirmed =
      perPlant.length > 0 &&
      (rendererMode === "skeleton"
        ? perPlant.every(
            (p) => p.hasSkeletonStem && p.hasSkeletonBlooms && !p.hasAssetPlantSprite,
          )
        : perPlant.every((p) => p.hasAssetPlantSprite && !p.hasDummyStemGraphics))
    return { rendererConfirmed, perPlant }
  }, mode)
}

async function captureCombo(page, baseUrl, teams, stage) {
  const url = `${baseUrl}/garden-preview.html?teams=${teams}&stage=${stage}`
  await page.goto(url, { waitUntil: "load" })
  await page.waitForFunction(() => window.__gardenPreviewReady === true, undefined, {
    timeout: READY_TIMEOUT_MS,
  })
  const diag = await page.evaluate(() => window.__gardenPreviewDiag)
  const renderer = await verifyRenderer(page, RENDERER_MODE)
  if (!renderer.rendererConfirmed) {
    throw new Error(
      `renderer verification failed for teams=${teams} stage=${stage}: ${JSON.stringify(renderer)}`,
    )
  }
  // Debug HUD overlay is dev-only chrome, not part of the scene under review.
  await page.evaluate(() => {
    const el = document.getElementById("status")
    if (el) el.style.display = "none"
  })
  const fileName = `teams-${teams}-stage-${String(stage).padStart(2, "0")}.png`
  await page.locator("#garden").screenshot({ path: path.join(OUT_DIR, fileName) })
  return { teams, stage, url, fileName, diag, renderer }
}

function buildContactSheetHtml(records, thumbs) {
  const thumbW = 480
  const thumbH = 270
  const cells = STAGES.map((stage) => {
    const row = TEAM_COUNTS.map((teams) => {
      const rec = records.find((r) => r.teams === teams && r.stage === stage)
      const src = thumbs.get(rec.fileName)
      return `<div class="cell"><img src="${src}" width="${thumbW}" height="${thumbH}" /></div>`
    }).join("")
    return `<div class="row"><div class="row-label">Stufe ${stage}</div>${row}</div>`
  }).join("")
  const colHeaders = TEAM_COUNTS.map((t) => `<div class="cell col-label">${t} Teams</div>`).join("")
  return `<!doctype html><html><head><style>
    body { margin: 0; font: 14px system-ui, sans-serif; background: #fff; }
    .row { display: flex; align-items: center; }
    .row-label { width: 90px; text-align: right; padding-right: 10px; font-weight: 600; }
    .col-label { text-align: center; font-weight: 600; }
    .cell { width: ${thumbW}px; }
    img { display: block; border: 1px solid #ddd; }
    .header-row { display: flex; }
    .header-row .row-label { visibility: hidden; }
  </style></head><body>
    <div class="header-row"><div class="row-label"></div>${colHeaders}</div>
    ${cells}
  </body></html>`
}

async function buildContactSheet(browser, records) {
  const thumbs = new Map()
  for (const rec of records) {
    const buf = await readFile(path.join(OUT_DIR, rec.fileName))
    thumbs.set(rec.fileName, `data:image/png;base64,${buf.toString("base64")}`)
  }
  const width = 90 + TEAM_COUNTS.length * 480
  const height = 36 + STAGES.length * 270
  const page = await browser.newPage({ viewport: { width, height } })
  await page.setContent(buildContactSheetHtml(records, thumbs))
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())))
  await page.screenshot({ path: path.join(OUT_DIR, "contact-sheet.png") })
  await page.close()
}

function gitSha() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT }).toString().trim()
  } catch {
    return "unknown"
  }
}

async function playwrightVersion() {
  const pkg = JSON.parse(
    await readFile(path.join(REPO_ROOT, "node_modules/@playwright/test/package.json"), "utf8"),
  )
  return pkg.version
}

async function writeManifest(records, meta) {
  await writeFile(
    path.join(OUT_DIR, "manifest.json"),
    JSON.stringify({ ...meta, records }, null, 2) + "\n",
  )
}

async function writeReadme(records, meta) {
  const isSkeleton = RENDERER_MODE === "skeleton"
  const rendererLabel = isSkeleton
    ? "SkeletonPlantView (confirmed)"
    : "AssetPlantView (confirmed)"
  const rows = records
    .map((r) => `| ${r.fileName} | ${r.teams} | ${r.stage} | ${r.url} | ${rendererLabel} |`)
    .join("\n")
  const title = isSkeleton
    ? "# Flower Battle — Team Plant Visual \"After\" Set (plant-render-contract Module 3)"
    : "# Flower Battle — Team Plant Visual Baseline"
  const intro = isSkeleton
    ? `Snapshot of the team plant rendering **after** the plant-render-contract
redesign (docs/sdd/flower-battle-plant-render-contract.md), so it can be
judged against the "before" baseline in \`artifacts/flower-battle/plant-baseline/\`.`
    : `Snapshot of the **current** team plant rendering, captured before the plant
redesign, so "after" can be judged against real evidence.`
  const rendererNote = isSkeleton
    ? `- Renderer: **PixiJS \`SkeletonPlantView\`** (procedural Graphics, plant-
  render-contract Module 2/3) — NOT the retired \`AssetPlantView\` Sprite path
  and NOT the \`DummyPlantView\` fallback. Verified per captured frame (not
  assumed) via \`scene.getE2EIdentity()\`: every \`actor-plant-N\` container in
  the live scene graph contains descendants labeled \`plant-stem\` and
  \`plant-blooms\` (SkeletonPlantView's Graphics parts) and none contain
  \`plant-sprite\` (the retired AssetPlantView texture sprite). See
  \`manifest.json\` for the raw per-frame \`renderer\` + asset-diagnostics
  payload.`
    : `- Renderer: **PixiJS \`AssetPlantView\`** (real Fluent plant textures) — NOT
  the \`DummyPlantView\`/DOM fallback. Verified per captured frame (not
  assumed) via \`scene.getE2EIdentity()\`: every \`actor-plant-N\` container in
  the live scene graph contains a descendant labeled \`plant-sprite\`
  (AssetPlantView's texture sprite) and none contain \`plant-stem-graphics\`
  (DummyPlantView's procedural-draw marker). See \`manifest.json\` for the
  raw per-frame \`renderer\` + asset-diagnostics payload.`
  const regenerateCmd = isSkeleton
    ? `PLANT_CAPTURE_RENDERER=skeleton PLANT_CAPTURE_OUT_DIR=${path.relative(REPO_ROOT, OUT_DIR)} \\
  node scripts/assets/capture-plant-baseline.mjs`
    : `node scripts/assets/capture-plant-baseline.mjs`
  const readme = `${title}

${intro}

- Captured: ${meta.capturedAt}
- Commit: \`${meta.commitSha}\`
- Playwright: ${meta.playwrightVersion} (chromium, headless)
- Viewport: ${VIEWPORT.width}x${VIEWPORT.height}
${rendererNote}

## Images

| File | Teams | Stage | URL (captured against) | Renderer |
|---|---|---|---|---|
${rows}

## Contact sheet

\`contact-sheet.png\` — rows = growth stage (${STAGES.join("/")}), columns =
team count (${TEAM_COUNTS.join("/")}).

\`bird-frame.png\` — extra capture (teams=4 stage=8) taken after a bird sprite
is visible in \`skyLifeForeground\`, so atmosphere birds appear in the set.

## Regenerate

\`\`\`
${regenerateCmd}
\`\`\`

Run from the repo root. Spins up its own throwaway Vite dev server on a free
localhost port (never the running :3011/:3012 instance — its growth stage
can't be pinned) and tears it down when done.
`
  await writeFile(path.join(OUT_DIR, "README.md"), readme)
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  console.log(`[capture-plant-baseline] starting vite on ${baseUrl} (cwd=${WEB_DIR})`)
  const { child, getLogs } = startViteServer(port)
  let browser
  try {
    await waitForServerReady(baseUrl, child, getLogs, SERVER_BOOT_TIMEOUT_MS)
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: VIEWPORT })
    const records = []
    for (const stage of STAGES) {
      for (const teams of TEAM_COUNTS) {
        console.log(`[capture-plant-baseline] capturing teams=${teams} stage=${stage}`)
        records.push(await captureCombo(page, baseUrl, teams, stage))
      }
    }

    // Extra bird-visible frame (not part of the STAGES × TEAM_COUNTS grid).
    // Atmosphere spawns its first bird 2.5–6s after bind; poll until one is
    // visible in skyLifeForeground (label bird-N, sprite.visible === true).
    console.log(`[capture-plant-baseline] capturing bird-frame (teams=4 stage=8)`)
    await page.goto(`${baseUrl}/garden-preview.html?teams=4&stage=8`, { waitUntil: "load" })
    await page.waitForFunction(() => window.__gardenPreviewReady === true, undefined, {
      timeout: READY_TIMEOUT_MS,
    })
    await page.waitForFunction(
      () => {
        const scene = window.__gardenScene
        const kids = scene?.layers?.skyLifeForeground?.children
        if (!Array.isArray(kids)) return false
        return kids.some(
          (c) => typeof c.label === "string" && c.label.startsWith("bird-") && c.visible,
        )
      },
      undefined,
      { timeout: 20_000 },
    )
    await page.evaluate(() => {
      const el = document.getElementById("status")
      if (el) el.style.display = "none"
    })
    await page.locator("#garden").screenshot({ path: path.join(OUT_DIR, "bird-frame.png") })
    console.log(`[capture-plant-baseline] bird-frame.png saved`)

    await page.close()
    await buildContactSheet(browser, records)
    const meta = {
      capturedAt: new Date().toISOString(),
      commitSha: gitSha(),
      playwrightVersion: await playwrightVersion(),
      viewport: VIEWPORT,
    }
    await writeManifest(records, meta)
    await writeReadme(records, meta)
    console.log(
      `[capture-plant-baseline] done — ${records.length} screenshots + contact-sheet.png + bird-frame.png in ${path.relative(REPO_ROOT, OUT_DIR)}`,
    )
  } finally {
    if (browser) await browser.close()
    await stopViteServer(child)
  }
}

main().catch((err) => {
  console.error(`[capture-plant-baseline] FAILED: ${err instanceof Error ? err.stack : err}`)
  process.exit(1)
})
