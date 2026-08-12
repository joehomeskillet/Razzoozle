#!/usr/bin/env node
/**
 * Generate Flower Battle power-up SFX (WAV → MP3 via ffmpeg).
 * No npm deps — pure Node.js PCM + system ffmpeg.
 *
 * Usage:
 *   node packages/web/scripts/generate-flower-sfx.mjs
 *   node packages/web/scripts/generate-flower-sfx.mjs --out packages/web/public/sounds
 *
 * Outputs:
 *   flowerFertilizer.mp3  quiet whoosh/puff  ~1.0s
 *   flowerSunbeam.mp3     bright chime       ~1.0s
 *   flowerAcidRain.mp3    rain/fizz          ~1.2s
 */

import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, unlinkSync, existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_OUT = resolve(__dirname, "../public/sounds")

const SAMPLE_RATE = 44100
const CHANNELS = 2

function parseArgs(argv) {
  let out = DEFAULT_OUT
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out" && argv[i + 1]) {
      out = resolve(argv[++i])
    }
  }
  return { out }
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n))
}

function writeWav(path, samplesL, samplesR) {
  const n = samplesL.length
  const dataSize = n * CHANNELS * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write("RIFF", 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write("WAVE", 8)
  buf.write("fmt ", 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(CHANNELS, 22)
  buf.writeUInt32LE(SAMPLE_RATE, 24)
  buf.writeUInt32LE(SAMPLE_RATE * CHANNELS * 2, 28)
  buf.writeUInt16LE(CHANNELS * 2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write("data", 36)
  buf.writeUInt32LE(dataSize, 40)
  let o = 44
  for (let i = 0; i < n; i++) {
    const l = clamp(Math.round(samplesL[i] * 32767), -32768, 32767)
    const r = clamp(Math.round(samplesR[i] * 32767), -32768, 32767)
    buf.writeInt16LE(l, o)
    buf.writeInt16LE(r, o + 2)
    o += 4
  }
  writeFileSync(path, buf)
}

function env(t, attack, decay) {
  if (t < attack) return t / attack
  if (t < attack + decay) return 1 - (t - attack) / decay
  return 0
}

/** Quiet whoosh/puff ~1s — filtered noise burst with soft pitch drop. */
function genFertilizer(durationSec = 1.0) {
  const n = Math.floor(SAMPLE_RATE * durationSec)
  const L = new Float64Array(n)
  const R = new Float64Array(n)
  let lp = 0
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE
    const amp = env(t, 0.02, 0.85) * 0.28
    const noise = Math.random() * 2 - 1
    // mild low-pass + slow sine for "puff"
    lp = lp * 0.92 + noise * 0.08
    const whoosh = Math.sin(2 * Math.PI * (180 - t * 80) * t) * 0.35
    const s = (lp * 0.7 + whoosh * 0.3) * amp
    L[i] = s
    R[i] = s * 0.92 + lp * amp * 0.05
  }
  return [L, R]
}

/** Bright chime ~1s — two partials with short attack. */
function genSunbeam(durationSec = 1.0) {
  const n = Math.floor(SAMPLE_RATE * durationSec)
  const L = new Float64Array(n)
  const R = new Float64Array(n)
  const f1 = 880
  const f2 = 1318.5 // E6-ish fifth above
  const f3 = 1760
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE
    const a1 = Math.exp(-t * 3.2) * 0.35
    const a2 = Math.exp(-t * 4.0) * 0.22
    const a3 = Math.exp(-t * 5.5) * 0.12
    const attack = Math.min(1, t / 0.008)
    const s =
      (Math.sin(2 * Math.PI * f1 * t) * a1 +
        Math.sin(2 * Math.PI * f2 * t) * a2 +
        Math.sin(2 * Math.PI * f3 * t) * a3) *
      attack
    L[i] = s
    R[i] = s * 0.96
  }
  return [L, R]
}

/** Rain/fizz ~1.15s — sparse noise ticks + soft high hiss (keeps MP3 ≤5KB @ 32k). */
function genAcidRain(durationSec = 1.15) {
  const n = Math.floor(SAMPLE_RATE * durationSec)
  const L = new Float64Array(n)
  const R = new Float64Array(n)
  let hp = 0
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE
    const body = env(t, 0.05, 1.1) * 0.22
    const noise = Math.random() * 2 - 1
    // high-pass-ish for fizz
    const diff = noise - hp
    hp = hp * 0.6 + noise * 0.4
    // occasional droplet clicks
    const click =
      Math.random() < 0.004 ? (Math.random() * 2 - 1) * Math.exp(-((t % 0.08) / 0.01)) * 0.5 : 0
    const s = (diff * 0.55 + click) * body
    L[i] = s
    R[i] = (diff * 0.5 + click * 0.9) * body
  }
  return [L, R]
}

function wavToMp3(wavPath, mp3Path) {
  const r = spawnSync(
    "ffmpeg",
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      wavPath,
      "-codec:a",
      "libmp3lame",
      "-b:a",
      "32k",
      "-ar",
      String(SAMPLE_RATE),
      "-ac",
      "2",
      mp3Path,
    ],
    { encoding: "utf8" },
  )
  if (r.status !== 0) {
    throw new Error(`ffmpeg failed for ${mp3Path}: ${r.stderr || r.stdout || r.error}`)
  }
}

function main() {
  const { out } = parseArgs(process.argv.slice(2))
  mkdirSync(out, { recursive: true })

  const specs = [
    { name: "flowerFertilizer", gen: genFertilizer },
    { name: "flowerSunbeam", gen: genSunbeam },
    { name: "flowerAcidRain", gen: genAcidRain },
  ]

  for (const { name, gen } of specs) {
    const [L, R] = gen()
    const wavPath = join(out, `${name}.wav`)
    const mp3Path = join(out, `${name}.mp3`)
    writeWav(wavPath, L, R)
    wavToMp3(wavPath, mp3Path)
    if (existsSync(wavPath)) unlinkSync(wavPath)
    console.log(`wrote ${mp3Path}`)
  }
}

main()
