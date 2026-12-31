// Tests for scripts/readme-screenshots.mjs without a running Razzoozle instance.
// Run: node --test scripts/__tests__/readme-screenshots.test.mjs

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { deflateSync } from "node:zlib"
import { chromium } from "@playwright/test"
import { Socket } from "socket.io-client"

import {
  captureDeepSeaRace,
  detectCwebpBinary,
  FICTIONAL_KIDS,
  SCREENSHOT_TARGETS,
  SWISS_QUIZ_QUESTIONS,
  encodePngToWebp,
  loadE2eHelpers,
  publishScreenshotSet,
  readConfigFromEnv,
  readWebpDimensions,
  validateSwissQuizAndKids,
  waitForAvatarPickerReady,
} from "../readme-screenshots.mjs"
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  playerNameScalarLength,
  storedNameIssues,
} from "../../packages/common/src/validators/storedName.ts"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, "../..")
const SCRIPT_PATH = path.resolve(__dirname, "../readme-screenshots.mjs")
const offlineEnv = {
  ...process.env,
  E2E_BASE_URL: "http://127.0.0.1:1",
  E2E_USER: "demo-host",
  E2E_PW: "demo-password",
}

function crc32(buf) {
  let crc = 0xffffffff
  for (const byte of buf) {
    crc ^= byte
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(data.length, 0)
  header.write(type, 4, 4, "ascii")
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0)
  return Buffer.concat([header, data, crcBuf])
}

// Build a minimal valid RGBA PNG in pure Node for WebP round-trip testing.
function makeTestPng(width, height) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = 1 + width * 4
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    const row = y * stride
    raw[row] = 0
    for (let x = 0; x < width; x += 1) {
      const px = row + 1 + x * 4
      raw[px] = 244
      raw[px + 1] = 241
      raw[px + 2] = 234
      raw[px + 3] = 255
    }
  }
  const idat = deflateSync(raw)
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}

test("--help exits 0 without environment variables and lists all screenshot series", () => {
  const { E2E_BASE_URL: _u, E2E_USER: _usr, E2E_PW: _pw, ...cleanEnv } = process.env
  const res = spawnSync(process.execPath, [SCRIPT_PATH, "--help"], {
    env: cleanEnv,
    encoding: "utf8",
  })

  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /E2E_BASE_URL/)
  assert.match(res.stdout, /E2E_USER/)
  assert.match(res.stdout, /E2E_PW/)
  assert.match(res.stdout, /--dry-run/)
  assert.match(res.stdout, /manager\.webp \(1280x800\)/)
  for (const target of SCREENSHOT_TARGETS) {
    assert.match(res.stdout, new RegExp(target.filename.replace(".", "\\.")))
  }
})

test("captures only the fictional quizzes with the first one in the preparation panel", async (t) => {
  const { captureManager } = await import("../readme-screenshots.mjs")
  assert.equal(typeof captureManager, "function")
  const stagingDir = await mkdtemp(path.join(tmpdir(), "readme-manager-test-"))
  t.after(() => rm(stagingDir, { recursive: true, force: true }))
  const server = createServer((_request, response) => {
    response.end('40\x1e42["manager:config",{"quizz":[{"id":"private","subject":"Fremdes Quiz"}]}]')
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ baseURL: `http://127.0.0.1:${server.address().port}` })
  await page.route("**/manager/config/play", (route) => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: `
      <h1>Meine Quiz</h1>
      <div id="quizzes"></div>
      <aside aria-label="Spiel vorbereiten"><h2>Quiz auswählen</h2></aside>
      <script>
        fetch("/_rust/socket.io/?EIO=4&transport=polling").then(r => r.text()).then(body => {
          const [, { quizz }] = JSON.parse(body.split(String.fromCharCode(30))[1].slice(2))
          for (const { id, subject } of quizz) {
            const row = document.createElement("button")
            row.dataset.testid = "quizz-row-" + id
            row.textContent = subject
            row.onclick = () => document.querySelector("aside h2").textContent = subject
            document.querySelector("#quizzes").append(row)
          }
        })
      </script>`,
  }))

  await captureManager(page, stagingDir, browser)

  assert.deepEqual(await page.getByTestId(/^quizz-row-/).allTextContents(), [
    "Schweizer Geografie", "Das Sonnensystem", "Brüche kürzen", "Tiere im Wald", "Wortarten",
  ])
  assert.equal(await page.locator("aside h2").textContent(), "Schweizer Geografie")
  assert.deepEqual(readWebpDimensions(await readFile(path.join(stagingDir, "manager.webp"))), {
    width: 1280, height: 800,
  })
})

test("missing env vars fail cleanly even in --dry-run (no hardcoded defaults)", () => {
  const { E2E_BASE_URL: _u, E2E_USER: _usr, E2E_PW: _pw, ...cleanEnv } = process.env
  const res = spawnSync(process.execPath, [SCRIPT_PATH, "--dry-run"], {
    env: cleanEnv,
    encoding: "utf8",
  })

  assert.equal(res.status, 1)
  assert.match(res.stderr, /E2E_BASE_URL/)
  assert.match(res.stderr, /E2E_USER/)
  assert.match(res.stderr, /E2E_PW/)

  assert.throws(
    () => readConfigFromEnv({ E2E_BASE_URL: "ftp://invalid.local", E2E_USER: "a", E2E_PW: "b" }),
    /http/,
  )
})

test("--dry-run succeeds offline, plans all images, and never leaks password", () => {
  const secret = "super-geheimes-testpasswort-xyz"
  const { E2E_BASE_URL: _u, E2E_USER: _usr, E2E_PW: _pw, ...cleanEnv } = process.env
  const res = spawnSync(process.execPath, [SCRIPT_PATH, "--dry-run"], {
    env: {
      ...cleanEnv,
      E2E_BASE_URL: "http://127.0.0.1:1",
      E2E_USER: "demo-host",
      E2E_PW: secret,
    },
    encoding: "utf8",
  })

  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /Trockenlauf/)
  assert.match(res.stdout, /http:\/\/127\.0\.0\.1:1/)
  assert.match(res.stdout, /Schweizer Allgemeinwissen/)
  assert.ok(!res.stdout.includes(secret), "Password must never appear on stdout")
  assert.ok(!res.stderr.includes(secret), "Password must never appear on stderr")
  for (const target of SCREENSHOT_TARGETS) {
    const pxW = target.width * target.deviceScaleFactor
    const pxH = target.height * target.deviceScaleFactor
    assert.match(res.stdout, new RegExp(`${target.filename}: ${pxW}x${pxH}`))
  }
})

test("SCREENSHOT_TARGETS match existing docs/screenshots/*.webp dimensions", (t) => {
  const readmeTargets = SCREENSHOT_TARGETS.filter(({ filename }) => filename.endsWith(".webp"))
  assert.equal(readmeTargets.length, 8)
  for (const target of readmeTargets) {
    const filePath = path.join(REPO_ROOT, "docs/screenshots", target.filename)
    let buf
    try {
      buf = readFileSync(filePath)
    } catch (error) {
      if (target.name !== "manager" || error.code !== "ENOENT") throw error
      t.diagnostic("manager.webp is pending capture. Its dimensions will be checked once present.")
      continue
    }
    const actual = readWebpDimensions(buf)
    assert.equal(
      actual.width,
      target.width * target.deviceScaleFactor,
      `${target.filename} width mismatch`,
    )
    assert.equal(
      actual.height,
      target.height * target.deviceScaleFactor,
      `${target.filename} height mismatch`,
    )
  }
})

test("encodePngToWebp transcodes PNG to valid WebP with preserved dimensions", async (t) => {
  const png = makeTestPng(32, 18)
  const browser = detectCwebpBinary() ? null : await chromium.launch()
  t.after(() => browser?.close())
  const webp = await encodePngToWebp(png, { browser })
  assert.equal(webp.toString("ascii", 0, 4), "RIFF")
  assert.equal(webp.toString("ascii", 8, 12), "WEBP")
  assert.deepEqual(readWebpDimensions(webp), { width: 32, height: 18 })
})

test("the screenshot waits for every avatar choice, including lazily rendered art", async (t) => {
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const portrait = `data:image/png;base64,${makeTestPng(32, 32).toString("base64")}`
  const image = `<img src="${portrait}" alt="">`
  await page.setContent(`
    <div class="phone-board-above"><h1>Dein Avatar</h1>${image}</div>
    <div role="group" aria-label="Avatar wählen">
      ${Array.from({ length: 7 }, () => `<button>${image}</button>`).join("")}
      <button id="last-face">Initialen</button>
    </div>
    <script>
      document.querySelector("button").addEventListener("click", () => {
        setTimeout(() => document.getElementById("last-face").innerHTML = ${JSON.stringify(image)}, 1000)
      })
    </script>
  `)

  await waitForAvatarPickerReady(page)

  assert.equal(await page.locator("#last-face img").evaluateAll(images =>
    images.filter(img => img.complete && img.naturalWidth > 0).length), 1)
})

test("Swiss quiz and fictional kids pass repo name and question rules", () => {
  validateSwissQuizAndKids(SWISS_QUIZ_QUESTIONS, FICTIONAL_KIDS)
  assert.ok(FICTIONAL_KIDS.length >= 3 && FICTIONAL_KIDS.length <= 5)
  for (const kid of FICTIONAL_KIDS) {
    assert.deepEqual(storedNameIssues(kid), [])
    const len = playerNameScalarLength(kid)
    assert.ok(len >= USERNAME_MIN_LENGTH && len <= USERNAME_MAX_LENGTH)
  }
})

test("loadE2eHelpers imports e2e/helpers/live-game.ts and editor.ts cleanly", async () => {
  const { liveGame, editor } = await loadE2eHelpers()
  for (const fn of [
    "openLiveGame",
    "openPlayerJoin",
    "submitPlayerName",
    "joinLivePlayer",
    "startLiveGame",
    "answerLiveQuestion",
  ]) {
    assert.equal(typeof liveGame[fn], "function", `Missing live-game helper: ${fn}`)
  }
  assert.equal(typeof editor.login, "function")
  assert.equal(typeof editor.button, "function")
})

test("the CLI loads the helpers without native TypeScript stripping", () => {
  const res = spawnSync(process.execPath, ["--no-experimental-strip-types", SCRIPT_PATH, "--dry-run"], {
    env: offlineEnv,
    encoding: "utf8",
  })
  assert.equal(res.status, 0, res.stderr)
})

test("--dry-run uses the root Playwright when e2e has its own package", async (t) => {
  const checkout = await mkdtemp(path.join(tmpdir(), "readme-e2e-"))
  t.after(() => rm(checkout, { recursive: true, force: true }))
  const localModules = path.join(checkout, "e2e/node_modules")
  const testPackage = createRequire(import.meta.url).resolve("@playwright/test/package.json")
  const playwrightPackage = createRequire(testPackage).resolve("playwright/package.json")
  const corePackage = createRequire(playwrightPackage).resolve("playwright-core/package.json")
  await cp(path.dirname(testPackage), path.join(localModules, "@playwright/test"), { recursive: true })
  await cp(path.dirname(playwrightPackage), path.join(localModules, "playwright"), { recursive: true })
  await symlink(path.dirname(corePackage), path.join(localModules, "playwright-core"), "junction")
  await symlink(path.join(REPO_ROOT, "node_modules"), path.join(checkout, "node_modules"), "junction")
  // The helpers read the German texts of the console.
  for (const part of ["e2e/helpers", "packages/web/src/locales/de"]) {
    await cp(path.join(REPO_ROOT, part), path.join(checkout, part), { recursive: true })
  }
  await mkdir(path.join(checkout, "scripts"))
  const script = path.join(checkout, "scripts/readme-screenshots.mjs")
  await copyFile(SCRIPT_PATH, script)

  const res = spawnSync(process.execPath, [script, "--dry-run"], { env: offlineEnv, encoding: "utf8" })
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /Trockenlauf \(keine Serververbindung\)/)
})

test("--dry-run verifies the Chromium encoder without cwebp on PATH", () => {
  const hideCwebp = `
    import childProcess from "node:child_process"
    import { syncBuiltinESMExports } from "node:module"
    for (const method of ["spawn", "spawnSync"]) {
      const original = childProcess[method]
      childProcess[method] = (command, args, options) => original(command, args,
        command === "cwebp" ? { ...options, env: { ...process.env, PATH: "" } } : options)
    }
    syncBuiltinESMExports()
  `
  const preload = `data:text/javascript,${encodeURIComponent(hideCwebp)}`
  const res = spawnSync(process.execPath, ["--import", preload, SCRIPT_PATH, "--dry-run"], {
    env: offlineEnv,
    encoding: "utf8",
  })
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /Playwright Chromium Canvas \(Fallback\).*WebP.*32x18/)
})

test("a late capture failure leaves the previous screenshot set intact", async (t) => {
  const outDir = await mkdtemp(path.join(tmpdir(), "readme-shots-test-"))
  t.after(() => rm(outDir, { recursive: true, force: true }))
  const hero = path.join(outDir, "hero.webp")
  await writeFile(hero, "previous hero")

  await assert.rejects(publishScreenshotSet(outDir, async (stagingDir) => {
    await writeFile(path.join(stagingDir, "hero.webp"), "new hero")
    assert.equal(await readFile(hero, "utf8"), "previous hero")
    throw new Error("admin login failed")
  }), /admin login failed/)

  assert.equal(await readFile(hero, "utf8"), "previous hero")
  assert.deepEqual(await readdir(outDir), ["hero.webp"])
})

test("publication checks the kit before replacing existing images", async (t) => {
  const outDir = await mkdtemp(path.join(tmpdir(), "readme-shots-test-"))
  t.after(() => rm(outDir, { recursive: true, force: true }))
  const hero = path.join(outDir, "hero.webp")
  await writeFile(hero, "previous hero")
  const copySet = async (stagingDir, omit) => {
    for (const { filename } of SCREENSHOT_TARGETS) {
      if (filename === omit) continue
      const archived = filename.startsWith("deep-sea-race/")
      const source = archived
        ? path.join(REPO_ROOT, "docs/assets/deep-sea-race-baseline", path.basename(filename))
        : path.join(REPO_ROOT, "docs/screenshots", filename === "manager.webp" ? "admin.webp" : filename)
      const staged = path.join(stagingDir, filename)
      await mkdir(path.dirname(staged), { recursive: true })
      await copyFile(source, staged)
    }
  }

  const last = "deep-sea-race/race-15000ms.png"
  await assert.rejects(publishScreenshotSet(outDir, (dir) => copySet(dir, last)), { code: "ENOENT" })
  await assert.rejects(publishScreenshotSet(outDir, (dir) => copySet(dir, "manager.webp")), { code: "ENOENT" })
  assert.equal(await readFile(hero, "utf8"), "previous hero")
  await publishScreenshotSet(outDir, copySet)
  assert.deepEqual(await readFile(hero), await readFile(path.join(REPO_ROOT, "docs/screenshots/hero.webp")))
  assert.equal((await readdir(path.join(outDir, "deep-sea-race"))).length, 6)
})

test("captures distinct race frames and both crops from the local Pixi preview", async (t) => {
  const stagingDir = await mkdtemp(path.join(tmpdir(), "readme-race-test-"))
  t.after(() => rm(stagingDir, { recursive: true, force: true }))
  const browser = await chromium.launch()
  t.after(() => browser.close())

  await captureDeepSeaRace(browser, stagingDir)

  const frames = []
  const race = path.join(stagingDir, "deep-sea-race")
  for (const at of [900, 5000, 10000, 15000]) {
    const png = await readFile(path.join(race, `race-${at}ms.png`))
    assert.equal(png.readUInt32BE(16), 1600)
    assert.equal(png.readUInt32BE(20), 900)
    assert.ok(frames.every((frame) => !frame.equals(png)), `Repeated race frame at ${at} ms`)
    frames.push(png)
  }
  for (const moment of ["early", "late"]) {
    const png = await readFile(path.join(race, `race-crop-${moment}.png`))
    assert.equal(png.readUInt32BE(16), 800)
    assert.equal(png.readUInt32BE(20), 600)
  }
})

function stubLiveSocket(t, { dropSaveReply = false } = {}) {
  const originalEnv = process.env
  process.env = { ...offlineEnv }
  t.after(() => { process.env = originalEnv })
  const events = []
  const quizzes = [{ id: "unrelated", subject: "Unrelated quiz" }]
  t.mock.method(globalThis, "fetch", async () => Response.json({ token: "offline-token" }))
  t.mock.method(Socket.prototype, "connect", function connect() {
    events.push("connect")
    this.emitReserved("connect")
    return this
  })
  t.mock.method(Socket.prototype, "disconnect", function disconnect() {
    events.push("disconnect")
    return this
  })
  t.mock.method(Socket.prototype, "emit", function emit(event, payload) {
    events.push(event)
    if (event === "quizz:save") {
      quizzes.push({ id: "owned", subject: payload.subject })
      if (dropSaveReply) queueMicrotask(() => t.mock.timers.tick(10_000))
      else this.emitReserved("quizz:saveSuccess", { id: "owned" })
    } else if (event === "manager:getConfig") {
      this.emitReserved("manager:config", { quizz: [...quizzes], results: [] })
    } else if (event === "quizz:delete") {
      assert.equal(payload, "owned")
      quizzes.pop()
      this.emitReserved("quizz:deleteSuccess", { id: payload })
      this.emitReserved("manager:config", { quizz: [...quizzes], results: [] })
    } else if (event === "manager:listGames") {
      this.emitReserved("manager:gamesData", [])
    } else {
      assert.fail(`Unexpected socket event: ${event}`)
    }
    return this
  })
  return { events, quizzes }
}

test("openLiveGame cleans up its quiz after losing the save reply", async (t) => {
  const { liveGame } = await loadE2eHelpers()
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { events, quizzes } = stubLiveSocket(t, { dropSaveReply: true })
  await assert.rejects(liveGame.openLiveGame({ async addInitScript() {} }, {
    questions: SWISS_QUIZ_QUESTIONS,
  }), /No server reply for quizz:saveSuccess/)
  assert.deepEqual(events, [
    "connect", "quizz:save", "disconnect", "connect", "manager:getConfig", "quizz:delete", "disconnect",
  ])
  assert.deepEqual(quizzes, [{ id: "unrelated", subject: "Unrelated quiz" }])
})

test("openLiveGame accepts a fixed end screen with no radio field", async (t) => {
  const { liveGame } = await loadE2eHelpers()
  const { quizzes } = stubLiveSocket(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const host = await browser.newPage()
  host.setDefaultTimeout(600)
  await host.route(new URL("/manager/config/play", offlineEnv.E2E_BASE_URL).href, (route) => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: `
      <input aria-label="Quiz suchen">
      <button>${quizzes.find(({ id }) => id === "owned").subject}</button>
      <button onclick="document.querySelector('dialog').showModal()">Alle Spieloptionen</button>
      <dialog aria-label="Spieloptionen">
        <select aria-label="Spielwelt" disabled><option value="classic">Classic</option></select>
        <button onclick="this.closest('dialog').close()">Optionen übernehmen</button>
      </dialog>
      <button onclick="document.querySelector('output').hidden = false">Zum Warteraum</button>
      <output data-testid="game-pin" hidden>123456</output>`,
  }))

  const game = await liveGame.openLiveGame(host, { questions: SWISS_QUIZ_QUESTIONS })
  assert.equal(game.pin, "123456")
  await game.cleanup()
  assert.equal(quizzes.length, 1)
})
