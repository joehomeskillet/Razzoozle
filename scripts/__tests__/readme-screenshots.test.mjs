// Tests for scripts/readme-screenshots.mjs without needing a running server.
// Run: node --test scripts/__tests__/readme-screenshots.test.mjs

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { deflateSync } from "node:zlib"

import {
  FICTIONAL_KIDS,
  SCREENSHOT_TARGETS,
  SWISS_QUIZ_QUESTIONS,
  encodePngToWebp,
  loadE2eHelpers,
  readConfigFromEnv,
  readWebpDimensions,
  validateSwissQuizAndKids,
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

test("--help exits 0 without environment variables and lists all 7 screenshots", () => {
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
  for (const target of SCREENSHOT_TARGETS) {
    assert.match(res.stdout, new RegExp(target.filename.replace(".", "\\.")))
  }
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

test("--dry-run succeeds offline, plans all 7 images, and never leaks password", () => {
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

test("SCREENSHOT_TARGETS match existing docs/screenshots/*.webp dimensions", () => {
  assert.equal(SCREENSHOT_TARGETS.length, 7)
  for (const target of SCREENSHOT_TARGETS) {
    const filePath = path.join(REPO_ROOT, "docs/screenshots", target.filename)
    const buf = readFileSync(filePath)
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

test("encodePngToWebp transcodes PNG to valid WebP with preserved dimensions", async () => {
  const png = makeTestPng(32, 18)
  const webp = await encodePngToWebp(png)
  assert.equal(webp.toString("ascii", 0, 4), "RIFF")
  assert.equal(webp.toString("ascii", 8, 12), "WEBP")
  assert.deepEqual(readWebpDimensions(webp), { width: 32, height: 18 })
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
