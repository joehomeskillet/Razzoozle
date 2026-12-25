#!/usr/bin/env node
// Regenerate the localized German README/docs UI screenshots against a running
// Razzoozle instance without adding dependencies or leaving test data behind.
//
// Usage:
//   E2E_BASE_URL=https://... E2E_USER=... E2E_PW=... node scripts/readme-screenshots.mjs
//   node scripts/readme-screenshots.mjs --help
//   E2E_BASE_URL=https://... E2E_USER=... E2E_PW=... node scripts/readme-screenshots.mjs --dry-run

import { expect } from "@playwright/test"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, realpathSync } from "node:fs"
import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { registerHooks } from "node:module"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(__dirname, "..")
export const DEFAULT_OUT_DIR = path.join(REPO_ROOT, "docs/screenshots")

export const SCREENSHOT_TARGETS = [
  {
    name: "hero",
    filename: "hero.webp",
    width: 1200,
    height: 630,
    deviceScaleFactor: 1,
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
    description: "Host-Warteraum mit Spiel-PIN, QR-Code und beigetretenen Kindern",
  },
  {
    name: "presenter",
    filename: "presenter.webp",
    width: 1280,
    height: 1200,
    deviceScaleFactor: 1,
    isMobile: false,
    route: "/party/manager/$gameId",
    description: "Präsentator-Ansicht während laufender Frage",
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
    height: 1200,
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
    description: "Avatar-Auswahl eines Kindes im Warteraum",
  },
  {
    name: "admin",
    filename: "admin.webp",
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    route: "/manager/config/design",
    description: "Manager-Design-Cockpit mit Live-Vorschau",
  },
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

let e2eHooksRegistered = false

// e2e/helpers/*.ts uses extensionless relative TS imports for Playwright's loader.
// Register an idempotent Node ESM resolve hook so plain `node` imports them directly.
export function registerE2eHelperHooks() {
  if (e2eHooksRegistered) return
  e2eHooksRegistered = true
  registerHooks({
    resolve(specifier, ctx, next) {
      if (
        ctx.parentURL?.includes("/e2e/") &&
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !specifier.endsWith(".ts") &&
        !specifier.endsWith(".js") &&
        !specifier.endsWith(".mjs") &&
        !specifier.endsWith(".json")
      ) {
        const candidate = new URL(`${specifier}.ts`, ctx.parentURL)
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, shortCircuit: true }
        }
      }
      return next(specifier, ctx)
    },
  })
}

export async function loadE2eHelpers() {
  registerE2eHelperHooks()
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
    "  --out-dir      Zielverzeichnis für die WebP-Dateien (Standard: docs/screenshots)",
    "  -h, --help     Diese Hilfe anzeigen",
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

async function captureWebpTarget(page, target, outDir, browser) {
  await waitForScreenReady(page)
  const pngBuffer = await page.screenshot({ type: "png", fullPage: false })
  const webpBuffer = await encodePngToWebp(pngBuffer, { browser })
  const expectedWidth = target.width * target.deviceScaleFactor
  const expectedHeight = target.height * target.deviceScaleFactor
  const actual = readWebpDimensions(webpBuffer)

  if (actual.width !== expectedWidth || actual.height !== expectedHeight) {
    throw new Error(
      `Unerwartete Bildmasse für ${target.filename}: erwartet ${expectedWidth}x${expectedHeight}, erhalten ${actual.width}x${actual.height}`,
    )
  }

  const targetPath = path.join(outDir, target.filename)
  const tmpPath = path.join(outDir, `.${target.filename}.${process.pid}.tmp`)
  await writeFile(tmpPath, webpBuffer)
  try {
    await rename(tmpPath, targetPath)
  } catch (error) {
    await rm(tmpPath, { force: true })
    throw error
  }
  console.log(`✔ ${path.relative(REPO_ROOT, targetPath)} (${actual.width}x${actual.height})`)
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
  console.log("Trockenlauf (keine Serververbindung):")
  console.log(`  Ziel-URL: ${config.baseURL}`)
  console.log(`  Benutzer: ${config.username}`)
  console.log("  Passwort: [gesetzt]")
  console.log(`  Ausgabeordner: ${outDir}`)
  console.log(
    `  WebP-Encoder: ${cwebpVersion ? `cwebp (${cwebpVersion})` : "Playwright Chromium Canvas (Fallback)"}`,
  )
  console.log(`  Beispielquiz: ${SWISS_QUIZ_QUESTIONS.length} Schweizer Allgemeinwissen-Fragen (de)`)
  console.log(`  Erfundene Kinder (${FICTIONAL_KIDS.length}): ${FICTIONAL_KIDS.join(", ")}`)
  console.log("  Ablauf: Anmelden -> Beispielquiz anlegen -> Spiel starten -> Kinder beitreten -> 7 Screenshots -> Spiel & Quiz löschen")
  for (const target of SCREENSHOT_TARGETS) {
    const pxW = target.width * target.deviceScaleFactor
    const pxH = target.height * target.deviceScaleFactor
    console.log(`    - ${target.filename}: ${pxW}x${pxH} (${target.route})`)
  }
}

async function runLiveCapture(config, outDir) {
  validateSwissQuizAndKids()
  await mkdir(outDir, { recursive: true })

  const { chromium } = await import("@playwright/test")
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
      hostContext = await browser.newContext({
        baseURL: config.baseURL,
        locale: "de-CH",
        viewport: { width: startTarget.width, height: startTarget.height },
        deviceScaleFactor: startTarget.deviceScaleFactor,
      })
      const hostPage = await hostContext.newPage()
      game = await liveGame.openLiveGame(hostPage, {
        questions: SWISS_QUIZ_QUESTIONS,
        endScreen: "full",
        experienceMode: "classic",
      })

      // 2. Hero-Screenshot (Startseite auf Deutsch)
      const heroTarget = byName.get("hero")
      heroContext = await browser.newContext({
        baseURL: config.baseURL,
        locale: "de-CH",
        viewport: { width: heroTarget.width, height: heroTarget.height },
        deviceScaleFactor: heroTarget.deviceScaleFactor,
      })
      const heroPage = await heroContext.newPage()
      await heroPage.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
      await heroPage.goto("/")
      await expect(heroPage.getByTestId("pin-input-digit-0")).toBeVisible({ timeout: 20_000 })
      await expect(editor.button(heroPage, "Absenden")).toBeVisible({ timeout: 10_000 })
      await captureWebpTarget(heroPage, heroTarget, outDir, browser)
      await heroContext.close()
      heroContext = null

      // 3. Vier erfundene Kinder beitreten lassen (erst Avatar-Auswahl aufnehmen)
      const avatarTarget = byName.get("avatar")
      const avatarContext = await browser.newContext({
        baseURL: config.baseURL,
        locale: "de-CH",
        viewport: { width: avatarTarget.width, height: avatarTarget.height },
        deviceScaleFactor: avatarTarget.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      })
      game.playerContexts.push(avatarContext)
      const avatarPage = await avatarContext.newPage()
      await liveGame.openPlayerJoin(avatarPage, game.pin)
      await liveGame.submitPlayerName(avatarPage, FICTIONAL_KIDS[0])
      const waitingRoom = avatarPage.getByTestId("waiting-room")
      await expect(waitingRoom).toBeVisible({ timeout: 20_000 })
      await expect(avatarPage.getByText("Dein Avatar", { exact: true })).toBeVisible()
      await editor.button(avatarPage, "Roboter").click()
      await waitForAvatarImageLoaded(waitingRoom.locator(`img[alt="${FICTIONAL_KIDS[0]}"]`))
      await captureWebpTarget(avatarPage, avatarTarget, outDir, browser)
      await editor.button(avatarPage, "Fertig").click()
      await expect(game.host.getByText(FICTIONAL_KIDS[0], { exact: true })).toBeVisible({
        timeout: 15_000,
      })

      // Kind 2: Handy-Spieleransicht
      const phoneTarget = byName.get("phone")
      const phoneContext = await browser.newContext({
        baseURL: config.baseURL,
        locale: "de-CH",
        viewport: { width: phoneTarget.width, height: phoneTarget.height },
        deviceScaleFactor: phoneTarget.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      })
      game.playerContexts.push(phoneContext)
      const phonePage = await phoneContext.newPage()
      await liveGame.openPlayerJoin(phonePage, game.pin)
      await liveGame.submitPlayerName(phonePage, FICTIONAL_KIDS[1])
      await expect(phonePage.getByTestId("waiting-room")).toBeVisible({ timeout: 20_000 })
      const phoneDone = editor.button(phonePage, "Fertig")
      if (await phoneDone.isVisible()) await phoneDone.click()
      await expect(game.host.getByText(FICTIONAL_KIDS[1], { exact: true })).toBeVisible({
        timeout: 15_000,
      })

      // Kind 3: Desktop-Spieleransicht
      const desktopTarget = byName.get("desktop")
      const desktopContext = await browser.newContext({
        baseURL: config.baseURL,
        locale: "de-CH",
        viewport: { width: desktopTarget.width, height: desktopTarget.height },
        deviceScaleFactor: desktopTarget.deviceScaleFactor,
        isMobile: false,
        hasTouch: false,
      })
      game.playerContexts.push(desktopContext)
      const desktopPage = await desktopContext.newPage()
      await liveGame.openPlayerJoin(desktopPage, game.pin)
      await liveGame.submitPlayerName(desktopPage, FICTIONAL_KIDS[2])
      await expect(desktopPage.getByTestId("waiting-room")).toBeVisible({ timeout: 20_000 })
      const desktopDone = editor.button(desktopPage, "Fertig")
      if (await desktopDone.isVisible()) await desktopDone.click()
      await expect(game.host.getByText(FICTIONAL_KIDS[2], { exact: true })).toBeVisible({
        timeout: 15_000,
      })

      // Kind 4: weiteres Kind über den Standard-Helper
      const extraPlayerPage = await liveGame.joinLivePlayer(browser, game, {
        name: FICTIONAL_KIDS[3],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
      })

      // 4. Host-Startbildschirm mit allen 4 Kindern aufnehmen
      await expect(
        game.host.getByText(`Verbundene Spieler: ${FICTIONAL_KIDS.length}`),
      ).toBeVisible({
        timeout: 15_000,
      })
      for (const kid of FICTIONAL_KIDS) {
        await waitForAvatarImageLoaded(game.host.locator(`img[alt="${kid}"]`))
      }
      await captureWebpTarget(game.host, startTarget, outDir, browser)

      // 5. Spiel starten -> Frage 1 aktiv -> Präsentator, Handy & Desktop aufnehmen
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
      await expect(
        game.host.getByTestId("next-btn").filter({ hasText: "Auflösen" }),
      ).toBeVisible({ timeout: 30_000 })

      await liveGame.answerLiveQuestion(extraPlayerPage, SWISS_QUIZ_QUESTIONS[0].answers[1])
      await expect(game.host.getByText(`1/${FICTIONAL_KIDS.length}`)).toBeVisible({
        timeout: 10_000,
      })
      await expect(phonePage.getByText(`1/${FICTIONAL_KIDS.length}`)).toBeVisible({
        timeout: 10_000,
      })
      await expect(desktopPage.getByText(`1/${FICTIONAL_KIDS.length}`)).toBeVisible({
        timeout: 10_000,
      })

      await captureWebpTarget(game.host, presenterTarget, outDir, browser)
      await captureWebpTarget(phonePage, phoneTarget, outDir, browser)
      await captureWebpTarget(desktopPage, desktopTarget, outDir, browser)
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
    adminContext = await browser.newContext({
      baseURL: config.baseURL,
      locale: "de-CH",
      viewport: { width: adminTarget.width, height: adminTarget.height },
      deviceScaleFactor: adminTarget.deviceScaleFactor,
    })
    const adminPage = await adminContext.newPage()
    await editor.login(adminPage)
    await adminPage.goto("/manager/config/design")
    await expect(adminPage.getByRole("heading", { name: "Design", exact: true })).toBeVisible({
      timeout: 20_000,
    })
    await expect(adminPage.getByRole("heading", { name: "Vorschau", exact: true })).toBeVisible({
      timeout: 20_000,
    })
    await captureWebpTarget(adminPage, adminTarget, outDir, browser)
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

  await runLiveCapture(config, outDir)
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
