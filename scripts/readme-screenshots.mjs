#!/usr/bin/env node
// Regenerate the localized German README/docs UI screenshots against a running
// Razzoozle instance without adding dependencies or leaving test data behind.
//
// Usage:
//   E2E_BASE_URL=https://... E2E_USER=... E2E_PW=... node scripts/readme-screenshots.mjs
//   node scripts/readme-screenshots.mjs --help
//   E2E_BASE_URL=https://... E2E_USER=... E2E_PW=... node scripts/readme-screenshots.mjs --dry-run

import { chromium, expect } from "@playwright/test"
import { spawn, spawnSync } from "node:child_process"
import { realpathSync } from "node:fs"
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { createRequire, register } from "node:module"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(__dirname, "..")
export const DEFAULT_OUT_DIR = path.join(REPO_ROOT, "docs/screenshots")
const DEEP_SEA_RACE_ROUTE = "/deep-sea-preview.html?players=4&race=1"
const DEEP_SEA_RACE_VIEWPORT = { width: 1600, height: 900 }

const DEEP_SEA_RACE_TARGETS = [
  { filename: "race-900ms.png", at: 900, description: "Tiefsee-Rennen am Anfang (6%)" },
  { filename: "race-crop-early.png", at: 900, description: "Tiefsee, früher Ausschnitt (2×)",
    clip: { x: 50, y: 200, width: 400, height: 300 } },
  { filename: "race-5000ms.png", at: 5000, description: "Tiefsee-Rennen bei einem Drittel (33%)" },
  { filename: "race-crop-late.png", at: 7900, description: "Tiefsee, später Ausschnitt (2×)",
    clip: { x: 700, y: 200, width: 400, height: 300 } },
  { filename: "race-10000ms.png", at: 10000, description: "Tiefsee-Rennen bei zwei Dritteln (67%)" },
  { filename: "race-15000ms.png", at: 15000, description: "Tiefsee-Rennen abgeschlossen (100%)" },
].map((target) => ({
  ...target,
  filename: `deep-sea-race/${target.filename}`,
  route: DEEP_SEA_RACE_ROUTE,
  width: target.clip?.width ?? DEEP_SEA_RACE_VIEWPORT.width,
  height: target.clip?.height ?? DEEP_SEA_RACE_VIEWPORT.height,
  deviceScaleFactor: target.clip ? 2 : 1,
}))

export const SCREENSHOT_TARGETS = [
  {
    name: "hero",
    filename: "hero.webp",
    // Preserve the 1200 × 630 output with the wider entry layout.
    width: 1440,
    height: 756,
    deviceScaleFactor: 5 / 6,
    isMobile: false,
    route: "/",
    description: "Startseite mit PIN-Eingabe (Deutsch)",
  },
  {
    name: "start",
    filename: "start.webp",
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    route: "/party/manager/$gameId",
    description: "Beamer-Warteraum mit Beitrittsfeld in der Mitte und Spielern auf beiden Seiten",
  },
  {
    name: "presenter",
    filename: "presenter.webp",
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    route: "/party/manager/$gameId",
    description: "Beamerbühne mit Frage, Antwortkacheln und Zeitbalken",
  },
  {
    name: "phone",
    filename: "phone.webp",
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    isMobile: true,
    route: "/party/$gameId",
    description: "Mobile Spieler-Ansicht während laufender Frage",
  },
  {
    name: "desktop",
    filename: "desktop.webp",
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    route: "/party/$gameId",
    description: "Desktop Spieler-Ansicht während laufender Frage",
  },
  {
    name: "avatar",
    filename: "avatar.webp",
    width: 390,
    height: 900,
    deviceScaleFactor: 2,
    isMobile: true,
    route: "/party/$gameId",
    description: "Avatar-Auswahl im Warteraum mit acht Gesichtern und Vorschau",
  },
  {
    name: "manager",
    filename: "manager.webp",
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    route: "/manager/config/play",
    description: "Meine Quiz mit fünf Beispielquiz und der Vorbereitung für das nächste Spiel",
  },
  {
    name: "admin",
    filename: "admin.webp",
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    route: "/manager/config/design",
    description: "Design-Einstellungen mit Figurenwahl und Vorschau für Beamer und Handy",
  },
  ...DEEP_SEA_RACE_TARGETS,
]

export const FICTIONAL_KIDS = [
  "Alpenfuchs",
  "Murmeli",
  "Steinbock",
  "Schneeeule",
]

export const SWISS_QUIZ_QUESTIONS = [
  {
    type: "choice",
    question: "Wie heisst die Bundesstadt der Schweiz?",
    answers: ["Zürich", "Bern", "Genf", "Basel"],
    solutions: [1],
    time: 45,
    cooldown: 5,
  },
  {
    type: "choice",
    question: "Welcher Fluss fliesst durch den Vierwaldstättersee?",
    answers: ["Rhein", "Reuss", "Aare", "Rhone"],
    solutions: [1],
    time: 30,
    cooldown: 5,
  },
  {
    type: "boolean",
    question: "Die Schweiz hat vier offizielle Landessprachen.",
    answers: ["Wahr", "Falsch"],
    solutions: [0],
    time: 20,
    cooldown: 5,
  },
  {
    type: "choice",
    question: "In welchem Kanton liegt das Matterhorn?",
    answers: ["Graubünden", "Wallis", "Tessin", "Uri"],
    solutions: [1],
    time: 30,
    cooldown: 5,
  },
  {
    type: "choice",
    question: "Wie viele Sterne trägt die Flagge des Kantons Wallis?",
    answers: ["9", "11", "13", "15"],
    solutions: [2],
    time: 30,
    cooldown: 5,
  },
]

const MANAGER_QUIZZES = [
  ["Schweizer Geografie", "rz:history", SWISS_QUIZ_QUESTIONS.length],
  ["Das Sonnensystem", "rz:space", 8],
  ["Brüche kürzen", "rz:geometry", 10],
  ["Tiere im Wald", "rz:animals", 7],
  ["Wortarten", "rz:books", 6],
].map(([subject, cover, questionCount], index) => ({
  id: `readme-quiz-${index + 1}`,
  subject,
  cover,
  questionCount,
  updatedAt: new Date(Date.UTC(2026, 11, 31 - index)).toISOString(),
}))

let e2eHooksRegistered = false

export async function loadE2eHelpers() {
  if (!e2eHooksRegistered) {
    // Node 22 supports module.register even when native TypeScript stripping is unavailable.
    const helpers = new URL("../e2e/helpers/", import.meta.url).href
    const hook = `
      import { readFile } from "node:fs/promises"
      import path from "node:path"
      import ts from ${JSON.stringify(import.meta.resolve("typescript"))}

      const helpers = ${JSON.stringify(helpers)}

      export function resolve(specifier, context, next) {
        if (specifier === "@playwright/test" && context.parentURL?.startsWith(helpers)) {
          return next(specifier, { ...context, parentURL: ${JSON.stringify(import.meta.url)} })
        }
        if (context.parentURL?.startsWith(helpers) &&
            (specifier.startsWith("./") || specifier.startsWith("../")) &&
            !path.extname(specifier)) {
          return next(specifier + ".ts", context)
        }
        return next(specifier, context)
      }

      export async function load(url, context, next) {
        if (!url.startsWith(helpers) || !url.endsWith(".ts")) return next(url, context)
        const source = await readFile(new URL(url), "utf8")
        const { outputText } = ts.transpileModule(source, {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        })
        return { format: "module", source: outputText, shortCircuit: true }
      }
    `
    register(`data:text/javascript,${encodeURIComponent(hook)}`, import.meta.url)
    e2eHooksRegistered = true
  }
  const [liveGame, editor] = await Promise.all([
    import(new URL("../e2e/helpers/live-game.ts", import.meta.url).href),
    import(new URL("../e2e/helpers/editor.ts", import.meta.url).href),
  ])
  return { liveGame, editor }
}

export function formatUsage() {
  const targetLines = SCREENSHOT_TARGETS.map((target) => {
    const pxW = target.width * target.deviceScaleFactor
    const pxH = target.height * target.deviceScaleFactor
    return `  - docs/screenshots/${target.filename} (${pxW}x${pxH}): ${target.description}`
  }).join("\n")

  return [
    "Verwendung:",
    "  node scripts/readme-screenshots.mjs [--dry-run] [--out-dir <pfad>] [--help]",
    "",
    "Erforderliche Umgebungsvariablen (ohne Standardwerte):",
    "  E2E_BASE_URL   Basis-URL der laufenden Testinstanz (z. B. https://example.invalid)",
    "  E2E_USER       Benutzername für den Manager-Login",
    "  E2E_PW         Passwort für den Manager-Login",
    "",
    "Optionen:",
    "  --dry-run      Prüft Konfiguration, Quiz-Daten, Helfer und WebP-Werkzeug ohne Server",
    "  --out-dir      Zielverzeichnis für die Bilder (Standard: docs/screenshots)",
    "  -h, --help     Diese Hilfe anzeigen",
    "",
    "Für das Tiefsee-Rennen startet das Skript eine lokale Vite-Vorschau.",
    "Historische Belegbilder, insbesondere docs/assets/deep-sea-race-baseline/, bleiben erhalten.",
    "",
    "Erzeugte Bilder:",
    targetLines,
  ].join("\n")
}

export function parseCliArgs(argv) {
  let help = false
  let dryRun = false
  let outDir = DEFAULT_OUT_DIR

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === "--help" || arg === "-h") {
      help = true
    } else if (arg === "--dry-run") {
      dryRun = true
    } else if (arg === "--out-dir") {
      const value = argv[i + 1]
      if (!value || value.startsWith("-")) {
        throw new Error("--out-dir benötigt einen Verzeichnispfad")
      }
      outDir = path.resolve(value)
      i += 1
    } else {
      throw new Error(`Unbekannte Option: ${arg}`)
    }
  }

  return { help, dryRun, outDir }
}

export function readConfigFromEnv(env = process.env) {
  const missing = ["E2E_BASE_URL", "E2E_USER", "E2E_PW"].filter(
    (name) => typeof env[name] !== "string" || env[name].trim().length === 0,
  )
  if (missing.length > 0) {
    throw new Error(
      `Fehlende Umgebungsvariable(n): ${missing.join(", ")} (URL, Benutzer und Passwort müssen über Umgebungsvariablen gesetzt werden)`,
    )
  }

  let parsedUrl
  try {
    parsedUrl = new URL(env.E2E_BASE_URL.trim())
  } catch {
    throw new Error("E2E_BASE_URL ist keine gültige URL")
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("E2E_BASE_URL muss http:// oder https:// verwenden")
  }

  return {
    baseURL: parsedUrl.origin + parsedUrl.pathname.replace(/\/+$/, ""),
    username: env.E2E_USER.trim(),
    password: env.E2E_PW,
  }
}

export function validateSwissQuizAndKids(
  questions = SWISS_QUIZ_QUESTIONS,
  kids = FICTIONAL_KIDS,
) {
  if (!Array.isArray(kids) || kids.length < 3 || kids.length > 5) {
    throw new Error("Es müssen zwischen 3 und 5 erfundene Kinder definiert sein")
  }
  const uniqueKids = new Set(kids)
  if (uniqueKids.size !== kids.length) {
    throw new Error("Kindernamen müssen eindeutig sein")
  }
  for (const name of kids) {
    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 20) {
      throw new Error(`Ungültiger Kindername: ${String(name)}`)
    }
  }

  if (!Array.isArray(questions) || questions.length < 1) {
    throw new Error("Beispielquiz braucht mindestens eine Frage")
  }
  for (const [idx, q] of questions.entries()) {
    if (typeof q.question !== "string" || q.question.trim().length === 0) {
      throw new Error(`Frage ${idx + 1} hat keinen Fragetext`)
    }
    if (!Number.isInteger(q.time) || q.time < 5 || q.time > 120) {
      throw new Error(`Frage ${idx + 1} hat ungültige Antwortzeit (${q.time})`)
    }
    if (!Number.isInteger(q.cooldown) || q.cooldown < 3 || q.cooldown > 15) {
      throw new Error(`Frage ${idx + 1} hat ungültige Lesezeit (${q.cooldown})`)
    }
    if (!Array.isArray(q.answers) || q.answers.length < 2 || q.answers.length > 4) {
      throw new Error(`Frage ${idx + 1} braucht 2 bis 4 Antworten`)
    }
    if (!Array.isArray(q.solutions) || q.solutions.length < 1) {
      throw new Error(`Frage ${idx + 1} hat keine Lösung`)
    }
    for (const sol of q.solutions) {
      if (!Number.isInteger(sol) || sol < 0 || sol >= q.answers.length) {
        throw new Error(`Frage ${idx + 1} hat ungültigen Lösungsindex (${sol})`)
      }
    }
  }
}

// Parse RIFF/WEBP container dimensions (supports VP8 lossy, VP8L lossless, VP8X).
export function readWebpDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) {
    throw new Error("Ungültiger WebP-Puffer (zu kurz)")
  }
  if (
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WEBP"
  ) {
    throw new Error("Ungültiger WebP-Header (kein RIFF/WEBP)")
  }

  const chunk = buffer.toString("ascii", 12, 16)
  if (chunk === "VP8 ") {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) {
      throw new Error("Ungültiger VP8-Keyframe-Marker")
    }
    const width = buffer.readUInt16LE(26) & 0x3fff
    const height = buffer.readUInt16LE(28) & 0x3fff
    return { width, height }
  }
  if (chunk === "VP8L") {
    if (buffer[20] !== 0x2f) {
      throw new Error("Ungültiger VP8L-Signaturbyte")
    }
    const bits = buffer.readUInt32LE(21)
    const width = (bits & 0x3fff) + 1
    const height = ((bits >> 14) & 0x3fff) + 1
    return { width, height }
  }
  if (chunk === "VP8X") {
    const width = 1 + buffer.readUIntLE(24, 3)
    const height = 1 + buffer.readUIntLE(27, 3)
    return { width, height }
  }

  throw new Error(`Nicht unterstützter WebP-Chunk: ${chunk}`)
}

export function detectCwebpBinary() {
  const probe = spawnSync("cwebp", ["-version"], { encoding: "utf8" })
  if (probe.error || probe.status !== 0) {
    return null
  }
  return (probe.stdout || probe.stderr || "").trim().split("\n")[0] ?? "cwebp"
}

function encodePngWithCwebp(pngBuffer, quality = 85) {
  return new Promise((resolve, reject) => {
    const proc = spawn("cwebp", ["-quiet", "-q", String(quality), "-o", "-", "--", "-"])
    const stdoutChunks = []
    const stderrChunks = []
    proc.stdout.on("data", (chunk) => stdoutChunks.push(chunk))
    proc.stderr.on("data", (chunk) => stderrChunks.push(chunk))
    proc.on("error", reject)
    proc.on("close", (code) => {
      if (code === 0) {
        resolve(Buffer.concat(stdoutChunks))
        return
      }
      const errText = Buffer.concat(stderrChunks).toString("utf8").trim()
      reject(new Error(`cwebp fehlgeschlagen (Exit ${code}): ${errText || "unbekannter Fehler"}`))
    })
    proc.stdin.on("error", () => {})
    proc.stdin.write(pngBuffer)
    proc.stdin.end()
  })
}

async function encodePngWithBrowserCanvas(pngBuffer, browser, quality = 0.88) {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    const dataUrl = `data:image/png;base64,${pngBuffer.toString("base64")}`
    const webpDataUrl = await page.evaluate(
      async ({ src, q }) => {
        const img = new Image()
        img.src = src
        await img.decode()
        const canvas = document.createElement("canvas")
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext("2d")
        if (!ctx) throw new Error("2D-Canvas nicht verfügbar")
        ctx.drawImage(img, 0, 0)
        return canvas.toDataURL("image/webp", q)
      },
      { src: dataUrl, q: quality },
    )
    const match = /^data:image\/webp;base64,(.+)$/.exec(webpDataUrl)
    if (!match) {
      throw new Error("Chromium konnte kein WebP erzeugen")
    }
    return Buffer.from(match[1], "base64")
  } finally {
    await context.close()
  }
}

// Transcode a Playwright PNG screenshot to WebP using repo-available tools:
// cwebp first (same encoder as packages/mcp/src/comfyui.ts), with Chromium
// canvas fallback when cwebp is absent on PATH.
export async function encodePngToWebp(pngBuffer, options = {}) {
  const { browser = null, quality = 85 } = options
  try {
    return await encodePngWithCwebp(pngBuffer, quality)
  } catch (error) {
    if (error && error.code === "ENOENT" && browser) {
      return encodePngWithBrowserCanvas(pngBuffer, browser, quality / 100)
    }
    throw error
  }
}

// Wait for fonts, images, and short entrance animations (without blocking on
// infinite backdrop loops or long question countdown timers).
async function waitForScreenReady(page, settleMs = 900) {
  await page.evaluate(async () => {
    await document.fonts.ready

    const images = Array.from(document.images)
    await Promise.all(
      images.map(async (img) => {
        if (img.complete && img.naturalWidth > 0) return
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 4000)
          const done = () => {
            clearTimeout(timer)
            resolve()
          }
          img.addEventListener("load", done, { once: true })
          img.addEventListener("error", done, { once: true })
        })
      }),
    )

    const shortFiniteAnimations = document.getAnimations().filter((anim) => {
      if (anim.playState !== "running") return false
      const timing = anim.effect?.getComputedTiming?.()
      if (!timing || timing.iterations === Infinity) return false
      const duration = typeof timing.duration === "number" ? timing.duration : 0
      return duration <= 3000
    })

    await Promise.race([
      Promise.allSettled(shortFiniteAnimations.map((anim) => anim.finished)),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ])
  })

  await page.waitForTimeout(settleMs)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
}

async function waitForAvatarImageLoaded(locator) {
  await expect(locator).toBeVisible({ timeout: 20_000 })
  await expect
    .poll(
      () =>
        locator.evaluate(
          (img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0,
        ),
      { timeout: 15_000, message: "Avatar-Bild ist nicht fertig geladen" },
    )
    .toBe(true)
}

export async function waitForAvatarPickerReady(page) {
  await expect(page.getByRole("heading", { name: "Dein Avatar" })).toBeVisible()
  const choices = page.getByRole("group", { name: "Avatar wählen" }).getByRole("button")
  await expect(choices).toHaveCount(8)
  await choices.first().click()
  await Promise.all([
    waitForAvatarImageLoaded(page.locator(".phone-board-above img")),
    ...(await choices.all()).map(choice => waitForAvatarImageLoaded(choice.locator("img"))),
  ])
}

function readPngDimensions(buffer) {
  if (buffer.length < 33 || buffer.readBigUInt64BE(0) !== 0x89504e470d0a1a0an ||
      buffer.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Ungültiger PNG-Header")
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

function verifyDimensions(buffer, target) {
  const expectedWidth = target.width * target.deviceScaleFactor
  const expectedHeight = target.height * target.deviceScaleFactor
  const actual = target.filename.endsWith(".png") ? readPngDimensions(buffer) : readWebpDimensions(buffer)

  if (actual.width !== expectedWidth || actual.height !== expectedHeight) {
    throw new Error(
      `Unerwartete Bildmasse für ${target.filename}: erwartet ${expectedWidth}x${expectedHeight}, erhalten ${actual.width}x${actual.height}`,
    )
  }
}

async function captureScreenshot(page, target, stagingDir, browser, ready) {
  if (ready) {
    await waitForScreenReady(page)
    await ready()
  }
  const png = await page.screenshot({
    type: "png",
    animations: "disabled",
    scale: target.deviceScaleFactor === 1 ? "css" : "device",
    clip: target.clip,
  })
  const image = target.filename.endsWith(".png") ? png : await encodePngToWebp(png, { browser })
  const filename = path.join(stagingDir, target.filename)
  await mkdir(path.dirname(filename), { recursive: true })
  await writeFile(filename, image)
}

export async function publishScreenshotSet(outDir, capture) {
  await mkdir(outDir, { recursive: true })
  const stagingDir = await mkdtemp(path.join(outDir, ".capture-"))
  try {
    await capture(stagingDir)
    for (const target of SCREENSHOT_TARGETS) {
      verifyDimensions(await readFile(path.join(stagingDir, target.filename)), target)
    }
    for (const { filename } of SCREENSHOT_TARGETS) {
      const destination = path.join(outDir, filename)
      const directory = path.dirname(destination)
      await mkdir(directory, { recursive: true })
      if (!(await lstat(directory)).isDirectory()) {
        throw new Error(`Kein echtes Zielverzeichnis: ${directory}`)
      }
      const previous = await lstat(destination).catch((error) => {
        if (error.code !== "ENOENT") throw error
      })
      if (previous && !previous.isFile()) throw new Error(`Keine reguläre Zieldatei: ${destination}`)
    }
    for (const { filename } of SCREENSHOT_TARGETS) {
      const destination = path.join(outDir, filename)
      await rename(path.join(stagingDir, filename), destination)
      console.log(`✔ ${path.relative(REPO_ROOT, destination)}`)
    }
  } finally {
    await rm(stagingDir, { recursive: true, force: true })
  }
}

function captureContext(browser, config, target) {
  return browser.newContext({
    baseURL: config.baseURL,
    locale: "de-CH",
    reducedMotion: "reduce",
    viewport: { width: target.width, height: target.height },
    deviceScaleFactor: target.deviceScaleFactor,
    isMobile: target.isMobile,
    hasTouch: target.isMobile,
  })
}

export async function captureManager(page, stagingDir, browser) {
  const target = SCREENSHOT_TARGETS.find(({ name }) => name === "manager")
  await page.setViewportSize({ width: target.width, height: target.height })

  // Only this page sees the fixtures. There are no extra server-side quizzes to delete.
  const withDemoQuizzes = (packet) => {
    if (!packet.startsWith('42["manager:config",')) return packet
    const [event, config] = JSON.parse(packet.slice(2))
    return `42${JSON.stringify([event, { ...config, quizz: MANAGER_QUIZZES }])}`
  }
  await page.route(/\/(?:socket\.io|ws)\/?\?.*transport=polling/, async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    const response = await route.fetch()
    const body = (await response.text()).split("\x1e").map(withDemoQuizzes).join("\x1e")
    const headers = response.headers()
    delete headers["content-length"]
    delete headers["content-encoding"]
    await route.fulfill({ response, headers, body })
  })
  await page.routeWebSocket(/\/(?:socket\.io|ws)\/?\?.*transport=websocket/, (client) => {
    const server = client.connectToServer()
    server.onMessage((message) => {
      client.send(typeof message === "string" ? withDemoQuizzes(message) : message)
    })
  })

  await page.goto(target.route)
  const rows = page.getByTestId(/^quizz-row-/)
  const detail = page.getByRole("complementary", { name: "Spiel vorbereiten", exact: true })
  const expectedTitles = MANAGER_QUIZZES.map(({ subject }) => subject)
  await expect(rows).toContainText(expectedTitles, { timeout: 20_000 })
  await rows.first().click()
  await captureScreenshot(page, target, stagingDir, browser, async () => {
    await expect(rows).toHaveCount(expectedTitles.length)
    await expect(rows).toContainText(expectedTitles)
    await expect(detail.getByRole("heading", { name: expectedTitles[0], exact: true })).toBeVisible()
  })
}

async function captureDeepSeaFrames(browser, baseURL, stagingDir, deviceScaleFactor) {
  const context = await captureContext(browser, { baseURL }, { ...DEEP_SEA_RACE_VIEWPORT, deviceScaleFactor })
  try {
    const page = await context.newPage()
    // Reduced motion stops the Pixi ticker. The virtual clock controls this preview instead.
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(60_000)
    const response = await page.goto(DEEP_SEA_RACE_ROUTE, { waitUntil: "domcontentloaded" })
    if (!response?.ok()) throw new Error("Die Vite-Vorschau für das Tiefsee-Rennen ist nicht verfügbar")
    const canvas = page.getByTestId("deep-sea-preview-canvas")
    await expect(canvas).toBeVisible({ timeout: 10_000 })
    const status = page.locator("#status")
    await expect.poll(async () => {
      await page.clock.runFor(16)
      return status.textContent()
    }, { timeout: 20_000, message: "Die Tiefsee-Vorschau ist nicht bereit" }).toMatch(/^✔ scene ready \(4 players,/)
    await page.evaluate(async () => { await document.fonts.ready })

    // The status is observed within one virtual frame of the race starting.
    // Render one frame beyond each timestamp so the interval's update is painted.
    let elapsed = 0
    for (const target of DEEP_SEA_RACE_TARGETS) {
      if (target.deviceScaleFactor !== deviceScaleFactor) continue
      if (target.at !== elapsed) await page.clock.runFor(target.at - elapsed + (elapsed === 0 ? 16 : 0))
      elapsed = target.at
      await captureScreenshot(page, target, stagingDir, browser)
    }
  } finally {
    await context.close()
  }
}

export async function captureDeepSeaRace(browser, stagingDir) {
  const root = path.join(REPO_ROOT, "packages/web")
  const requireFromWeb = createRequire(path.join(root, "package.json"))
  const { createServer } = await import(pathToFileURL(requireFromWeb.resolve("vite")).href)
  const preview = await createServer({
    root,
    configLoader: "runner",
    envFile: false,
    cacheDir: path.join(stagingDir, ".vite"),
    logLevel: "error",
    optimizeDeps: { entries: ["deep-sea-preview.html"] },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })
  try {
    await preview.listen()
    const [baseURL] = preview.resolvedUrls.local
    // Capture at native resolution to avoid Chromium rescaling the WebGL surface.
    await captureDeepSeaFrames(browser, baseURL, stagingDir, 1)
    await captureDeepSeaFrames(browser, baseURL, stagingDir, 2)
  } finally {
    await preview.close()
  }
}

export async function runDryRun(config, outDir) {
  validateSwissQuizAndKids()
  const { liveGame, editor } = await loadE2eHelpers()
  const requiredLiveHelpers = [
    "openLiveGame",
    "openPlayerJoin",
    "submitPlayerName",
    "joinLivePlayer",
    "startLiveGame",
    "answerLiveQuestion",
  ]
  for (const name of requiredLiveHelpers) {
    if (typeof liveGame[name] !== "function") {
      throw new Error(`e2e/helpers/live-game.ts exportiert ${name} nicht`)
    }
  }
  if (typeof editor.login !== "function" || typeof editor.button !== "function") {
    throw new Error("e2e/helpers/editor.ts exportiert erwartete Helfer nicht")
  }

  const cwebpVersion = detectCwebpBinary()
  const browser = cwebpVersion ? null : await chromium.launch({ headless: true })
  try {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACAAAAASCAIAAAC1qksFAAAAH0lEQVR4nGP48vEVTRHDqAWjFoxaMGrBqAWjFtDDAgAoZFIbK3HKLAAAAABJRU5ErkJggg==", "base64")
    const webp = await encodePngToWebp(png, { browser })
    verifyDimensions(webp, { filename: "Testbild.webp", width: 32, height: 18, deviceScaleFactor: 1 })
  } finally {
    await browser?.close()
  }
  console.log("Trockenlauf (keine Serververbindung):")
  console.log(`  Ziel-URL: ${config.baseURL}`)
  console.log(`  Benutzer: ${config.username}`)
  console.log("  Passwort: [gesetzt]")
  console.log(`  Ausgabeordner: ${outDir}`)
  console.log(
    `  WebP-Encoder: ${cwebpVersion ? `cwebp (${cwebpVersion})` : "Playwright Chromium Canvas (Fallback)"}, WebP 32x18 geprüft`,
  )
  console.log(`  Beispielquiz: ${SWISS_QUIZ_QUESTIONS.length} Schweizer Allgemeinwissen-Fragen (de)`)
  console.log(`  Meine Quiz: ${MANAGER_QUIZZES.length} Beispielquiz nur im Aufnahmebrowser`)
  console.log(`  Erfundene Kinder (${FICTIONAL_KIDS.length}): ${FICTIONAL_KIDS.join(", ")}`)
  console.log(`  Ablauf: ${SCREENSHOT_TARGETS.length} Bilder aufnehmen, Spiel und Quiz löschen, vollständigen Bildsatz veröffentlichen`)
  for (const target of SCREENSHOT_TARGETS) {
    const pxW = target.width * target.deviceScaleFactor
    const pxH = target.height * target.deviceScaleFactor
    console.log(`    - ${target.filename}: ${pxW}x${pxH} (${target.route}${target.at ? `, ${target.at} ms` : ""})`)
  }
}

async function runLiveCapture(config, stagingDir) {
  validateSwissQuizAndKids()

  const { liveGame, editor } = await loadE2eHelpers()
  const byName = new Map(SCREENSHOT_TARGETS.map((t) => [t.name, t]))

  const browser = await chromium.launch({ headless: true })
  let hostContext = null
  let heroContext = null
  let adminContext = null
  let game = null

  try {
    try {
      // 1. Anmelden, Beispielquiz anlegen und Spiel-Lobby öffnen
      const startTarget = byName.get("start")
      hostContext = await captureContext(browser, config, startTarget)
      const hostPage = await hostContext.newPage()
      // The lobby shows the join address. Never publish the address of the test instance.
      await hostPage.addInitScript(() => { window.__RAZZ_JOIN_BASE = "https://razzoozle.example" })
      game = await liveGame.openLiveGame(hostPage, {
        questions: SWISS_QUIZ_QUESTIONS,
        experienceMode: "classic",
      })

      // 2. Hero-Screenshot (Startseite auf Deutsch)
      const heroTarget = byName.get("hero")
      heroContext = await captureContext(browser, config, heroTarget)
      const heroPage = await heroContext.newPage()
      await heroPage.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
      await heroPage.goto("/")
      await expect(heroPage.getByTestId("pin-input-digit-0")).toBeVisible({ timeout: 20_000 })
      await captureScreenshot(heroPage, heroTarget, stagingDir, browser, () =>
        expect(heroPage.getByTestId("pin-input")).toBeVisible({ timeout: 10_000 }),
      )
      await heroContext.close()
      heroContext = null

      // 3. Vier erfundene Kinder beitreten lassen (erst Avatar-Auswahl aufnehmen)
      const avatarTarget = byName.get("avatar")
      const avatarContext = await captureContext(browser, config, avatarTarget)
      game.playerContexts.push(avatarContext)
      const avatarPage = await avatarContext.newPage()
      await liveGame.openPlayerJoin(avatarPage, game.pin)
      await liveGame.submitPlayerName(avatarPage, FICTIONAL_KIDS[0])
      const waitingRoom = avatarPage.getByTestId("waiting-room")
      await expect(waitingRoom).toBeVisible({ timeout: 20_000 })
      await editor.button(avatarPage, "Avatar ändern").click()
      await waitForAvatarPickerReady(avatarPage)
      await captureScreenshot(avatarPage, avatarTarget, stagingDir, browser, () =>
        expect(editor.button(avatarPage, "Fertig")).toBeVisible(),
      )
      await editor.button(avatarPage, "Fertig").click()
      await expect(game.host.getByText(FICTIONAL_KIDS[0], { exact: true })).toBeVisible({
        timeout: 15_000,
      })

      // Kind 2: Handy-Spieleransicht
      const phoneTarget = byName.get("phone")
      const phoneContext = await captureContext(browser, config, phoneTarget)
      game.playerContexts.push(phoneContext)
      const phonePage = await phoneContext.newPage()
      await liveGame.openPlayerJoin(phonePage, game.pin)
      await liveGame.submitPlayerName(phonePage, FICTIONAL_KIDS[1])
      await expect(phonePage.getByTestId("waiting-room")).toBeVisible({ timeout: 20_000 })
      await expect(game.host.getByText(FICTIONAL_KIDS[1], { exact: true })).toBeVisible({
        timeout: 15_000,
      })

      // Kind 3: Desktop-Spieleransicht
      const desktopTarget = byName.get("desktop")
      const desktopContext = await captureContext(browser, config, desktopTarget)
      game.playerContexts.push(desktopContext)
      const desktopPage = await desktopContext.newPage()
      await liveGame.openPlayerJoin(desktopPage, game.pin)
      await liveGame.submitPlayerName(desktopPage, FICTIONAL_KIDS[2])
      await expect(desktopPage.getByTestId("waiting-room")).toBeVisible({ timeout: 20_000 })
      await expect(game.host.getByText(FICTIONAL_KIDS[2], { exact: true })).toBeVisible({
        timeout: 15_000,
      })

      // Kind 4: weiteres Kind über den Standard-Helper
      const extraPlayerPage = await liveGame.joinLivePlayer(browser, game, {
        name: FICTIONAL_KIDS[3],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
      })

      // 4. Beamer-Warteraum mit Beitrittsfeld und vier Kindern aufnehmen
      const joinField = game.host.getByTestId("join-field")
      await expect(joinField.getByTestId("join-qr")).toBeVisible({ timeout: 15_000 })
      const joinedPlayers = joinField.getByTestId("player-count")
      const playerCount = `Verbundene Spieler: ${FICTIONAL_KIDS.length}`
      await expect(joinedPlayers).toHaveText(playerCount, { timeout: 15_000 })
      for (const kid of FICTIONAL_KIDS) {
        await waitForAvatarImageLoaded(game.host.locator(`[data-testid^="roster-card-"][data-username="${kid}"] img`))
      }
      await captureScreenshot(game.host, startTarget, stagingDir, browser, () =>
        expect(joinedPlayers).toHaveText(playerCount),
      )

      // 5. Die erste aktive Frage auf Beamer, Handy und Desktop aufnehmen
      const presenterTarget = byName.get("presenter")
      await game.host.setViewportSize({
        width: presenterTarget.width,
        height: presenterTarget.height,
      })
      await liveGame.startLiveGame(game)

      for (const page of [phonePage, desktopPage, extraPlayerPage]) {
        const choice = page.getByTestId("answer-btn-0")
        await expect(choice).toBeVisible({ timeout: 30_000 })
        await expect(choice).toBeEnabled({ timeout: 20_000 })
      }
      const resolveQuestion = game.host.getByTestId("next-btn").filter({ hasText: "Auflösen" })
      await expect(resolveQuestion).toBeVisible({ timeout: 30_000 })

      await liveGame.answerLiveQuestion(extraPlayerPage, SWISS_QUIZ_QUESTIONS[0].answers[1])
      await expect(game.host.getByText(`1/${FICTIONAL_KIDS.length}`)).toBeVisible({
        timeout: 10_000,
      })

      await captureScreenshot(game.host, presenterTarget, stagingDir, browser, () =>
        expect(resolveQuestion).toBeVisible(),
      )
      for (const [page, target] of [[phonePage, phoneTarget], [desktopPage, desktopTarget]]) {
        await captureScreenshot(page, target, stagingDir, browser, () =>
          expect(page.getByTestId("answer-btn-0")).toBeEnabled(),
        )
      }
    } finally {
      // 6. Spiel, Ergebnisse und Beispielquiz wieder löschen
      if (game) {
        await game.cleanup()
      }
      if (heroContext) await heroContext.close()
      if (hostContext) await hostContext.close()
    }

    // 7. Admin-Design-Cockpit aufnehmen
    const adminTarget = byName.get("admin")
    adminContext = await captureContext(browser, config, adminTarget)
    const adminPage = await adminContext.newPage()
    await editor.login(adminPage)
    await adminPage.goto("/manager/config/design")
    await expect(adminPage.getByRole("heading", { name: "Design", exact: true })).toBeVisible({
      timeout: 20_000,
    })
    await captureScreenshot(adminPage, adminTarget, stagingDir, browser, () =>
      expect(adminPage.getByRole("region", { name: "Vorschau", exact: true })).toBeVisible({ timeout: 20_000 }),
    )

    await captureManager(adminPage, stagingDir, browser)
    await captureDeepSeaRace(browser, stagingDir)
  } finally {
    if (adminContext) await adminContext.close()
    await browser.close()
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { help, dryRun, outDir } = parseCliArgs(argv)
  if (help) {
    console.log(formatUsage())
    return 0
  }

  const config = readConfigFromEnv(env)
  if (dryRun) {
    await runDryRun(config, outDir)
    return 0
  }

  await publishScreenshotSet(outDir, (stagingDir) => runLiveCapture(config, stagingDir))
  return 0
}

function isCliEntrypoint() {
  if (!process.argv[1]) return false
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return false
  }
}

if (isCliEntrypoint()) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    })
}
