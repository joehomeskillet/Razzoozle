#!/usr/bin/env node
/**
 * Generate Flower Battle power-up SFX (WAV → MP3 via ffmpeg).
 * No npm deps — pure Node.js PCM + system ffmpeg.
 *
 * Enhanced with:
 *   - flowerFertilizer: deep bass pluck + upward arpeggio
 *   - flowerSunbeam: ascending glissando + harmonics + chorus
 *   - flowerAcidRain: filtered noise + timed droplet plops
 *   - finaleFanfare: ascending major chord fanfare + harmonic shimmer
 *
 * Usage:
 *   node packages/web/scripts/generate-flower-sfx.mjs
 *   node packages/web/scripts/generate-flower-sfx.mjs --out packages/web/public/sounds
 *
 * Outputs:
 *   flowerFertilizer.mp3  warm earthy pluck + growth arpeggio  ~1.2s
 *   flowerSunbeam.mp3     shimmering ascent + chorus            ~1.2s
 *   flowerAcidRain.mp3    rain hiss + droplet plops            ~1.3s
 *   finaleFanfare.mp3     ascending major chords + shimmer      ~2.2s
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

/**
 * Warm earthy pluck ~1.2s:
 *   - Deep bass thump (80-120Hz with pitch drop)
 *   - Upward growth arpeggio (120Hz → 180Hz → 240Hz steps)
 *   - Rich attack, soft release
 */
function genFertilizer(durationSec = 1.2) {
  const n = Math.floor(SAMPLE_RATE * durationSec)
  const L = new Float64Array(n)
  const R = new Float64Array(n)
  let lpBass = 0

  // Define arpeggio notes (growth upward)
  const arpeggioNotes = [
    { start: 0.0, freq: 100, duration: 0.15 },   // Deep fundamental
    { start: 0.12, freq: 150, duration: 0.15 },  // Up a third
    { start: 0.25, freq: 200, duration: 0.2 },   // Up another third
    { start: 0.42, freq: 240, duration: 0.25 },  // Up more
  ]

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE

    // Main envelope: fast attack (~30ms), slow decay
    const mainEnv = env(t, 0.03, 1.1) * 0.32

    // Bass pluck: deep sine with pitch drop
    const basePitch = 100 - t * 30 // drop from 100Hz to 70Hz
    const bass = Math.sin(2 * Math.PI * basePitch * t) * 0.4

    // Low-pass for warmth
    lpBass = lpBass * 0.90 + Math.random() * 2 - 1
    const warmth = lpBass * 0.08

    // Arpeggio layer: add harmonic notes that start at staggered times
    let arpeggio = 0
    for (const note of arpeggioNotes) {
      if (t >= note.start && t < note.start + note.duration) {
        const noteT = t - note.start
        const noteEnv = Math.max(0, 1 - (noteT / note.duration) * 1.2)
        const pitch = note.freq + noteT * 15 // slight pitch glide up
        arpeggio += Math.sin(2 * Math.PI * pitch * noteT) * noteEnv * 0.15
      }
    }

    // Noise texture for "organic" feel
    const noise = (Math.random() * 2 - 1) * Math.exp(-t * 2) * 0.1

    const s = (bass * 0.55 + arpeggio * 0.25 + warmth * 0.15 + noise) * mainEnv
    L[i] = s
    R[i] = s * 0.94 + arpeggio * 0.06 // Subtle stereo width
  }
  return [L, R]
}

/**
 * Shimmering ascent ~1.2s:
 *   - Ascending glissando (600Hz → 1200Hz)
 *   - 3 harmonics with slight detune (chorus effect)
 *   - Gentle exponential fade
 */
function genSunbeam(durationSec = 1.2) {
  const n = Math.floor(SAMPLE_RATE * durationSec)
  const L = new Float64Array(n)
  const R = new Float64Array(n)

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE

    // Gentle attack, long exponential decay
    const attack = Math.min(1, t / 0.012)
    const decay = Math.exp(-t * 2.8)
    const envelope = attack * decay

    // Ascending glissando: start at 600Hz, rise to 1200Hz
    const glissFreq = 600 + (1200 - 600) * (t / durationSec)

    // Main tone
    const main = Math.sin(2 * Math.PI * glissFreq * t)

    // Harmonic partials with slight detune for chorus
    const harmonic2Freq = glissFreq * 2 * (1 + Math.sin(2 * Math.PI * 1.3 * t) * 0.008)
    const harmonic2 = Math.sin(2 * Math.PI * harmonic2Freq * t) * 0.5

    const harmonic3Freq = glissFreq * 3 * (1 + Math.sin(2 * Math.PI * 1.7 * t) * 0.012)
    const harmonic3 = Math.sin(2 * Math.PI * harmonic3Freq * t) * 0.25

    // Optional: slight breath/noise at start
    const breathNoise = Math.exp(-t * 8) * (Math.random() * 2 - 1) * 0.05

    const s = (main * 0.5 + harmonic2 * 0.25 + harmonic3 * 0.12 + breathNoise) * envelope
    L[i] = s * 0.42
    // Stereo: slight phase shift on right
    R[i] = (main * 0.48 + harmonic2 * 0.26 + harmonic3 * 0.13) * envelope * 0.41
  }
  return [L, R]
}

/**
 * Rain hiss + droplets ~1.3s:
 *   - Filtered noise with descending cutoff envelope (hiss)
 *   - 3-4 droplet plops (sine blips with pitch drop) timed individually
 *   - Soft body envelope
 */
function genAcidRain(durationSec = 1.3) {
  const n = Math.floor(SAMPLE_RATE * durationSec)
  const L = new Float64Array(n)
  const R = new Float64Array(n)
  let hp = 0

  // Droplet times and pitches (scattered)
  const droplets = [
    { t: 0.08, freq: 420, decay: 0.035 },
    { t: 0.22, freq: 380, decay: 0.032 },
    { t: 0.38, freq: 440, decay: 0.038 },
    { t: 0.55, freq: 360, decay: 0.03 },
    { t: 0.72, freq: 400, decay: 0.035 },
  ]

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE

    // Body envelope: soft attack, long decay
    const bodyEnv = env(t, 0.08, 1.2) * 0.26

    // Raw noise
    const noise = Math.random() * 2 - 1

    // High-pass filter for fizz (descending cutoff)
    // Start bright, gradually filter becomes less aggressive
    const hpCutoffEnv = 1 - (t / durationSec) * 0.4 // 1.0 → 0.6 over duration
    const diff = noise - hp
    hp = hp * (0.5 + hpCutoffEnv * 0.2) + noise * (0.5 - hpCutoffEnv * 0.2)

    // Fizz layer with descending filter intensity
    const fizz = diff * (0.6 + hpCutoffEnv * 0.2) * 0.65

    // Droplet layer: sum of timed blips
    let dropletSum = 0
    for (const drop of droplets) {
      const dropT = t - drop.t
      if (dropT >= 0 && dropT < drop.decay) {
        // Pitch drop over decay time
        const pitch = drop.freq - (dropT / drop.decay) * drop.freq * 0.5
        const dropEnv = Math.exp(-((dropT / drop.decay) ** 2) * 6)
        dropletSum += Math.sin(2 * Math.PI * pitch * dropT) * dropEnv * 0.18
      }
    }

    const s = (fizz + dropletSum) * bodyEnv
    L[i] = s
    R[i] = s * 0.92 // Slight stereo imbalance for natural feel
  }
  return [L, R]
}

/**
 * Ascending major chord fanfare ~2.2s:
 *   - Three major chords (C, G, A) stacked ascending
 *   - Each chord ~0.6s with overlap
 *   - Bright harmonics (5th-7th overtones) for shimmer at end
 *   - Fast attack, exponential decay
 */
function genFinaleFanfare(durationSec = 2.2) {
  const n = Math.floor(SAMPLE_RATE * durationSec)
  const L = new Float64Array(n)
  const R = new Float64Array(n)

  // Major chord notes (C Major: C, E, G | G Major: G, B, D | A Major: A, C#, E)
  const chords = [
    { start: 0.0, notes: [262, 330, 392], duration: 0.7 },       // C Major (C, E, G)
    { start: 0.5, notes: [392, 494, 587], duration: 0.7 },       // G Major (G, B, D)
    { start: 1.0, notes: [440, 554, 659], duration: 0.8 },       // A Major (A, C#, E)
  ]

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE

    // Main envelope: fast attack, exponential decay
    const attack = Math.min(1, t / 0.06)
    const decay = Math.exp(-t * 1.8)
    const mainEnv = attack * decay * 0.28

    let chordSum = 0

    // Process each chord's notes with staggered note-on times
    for (const chord of chords) {
      if (t >= chord.start && t < chord.start + chord.duration) {
        const chordT = t - chord.start
        // Note envelope: fast attack, medium decay
        const noteEnv = env(chordT, 0.02, chord.duration * 0.8)

        // Sum the triad notes
        for (const freq of chord.notes) {
          chordSum += Math.sin(2 * Math.PI * freq * chordT) * noteEnv * (1 / chord.notes.length)
        }
      }
    }

    // Harmonic shimmer (high-frequency overtones) for bright finish
    const shimmerStart = 1.5
    const shimmerMix = t > shimmerStart ? Math.max(0, 1 - (t - shimmerStart) / (durationSec - shimmerStart)) : 0
    const shimmer = (
      Math.sin(2 * Math.PI * 1046 * t) * 0.15 +  // 2x A (5th harmonic energy)
      Math.sin(2 * Math.PI * 1318 * t) * 0.12    // 3x E (high overtone)
    ) * shimmerMix * 0.6

    const s = (chordSum * 0.7 + shimmer * 0.3) * mainEnv
    L[i] = s
    R[i] = s * 0.96 + shimmer * 0.04 // Subtle stereo width with shimmer on right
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

function normalizeMp3(mp3Path) {
  // First pass: measure loudness
  const measureR = spawnSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      mp3Path,
      "-af",
      "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8" },
  )

  if (measureR.status !== 0) {
    console.warn(`loudnorm measurement failed for ${mp3Path}, skipping normalization`)
    return
  }

  // Extract normalization parameters from JSON output
  let loudnormArgs = "loudnorm=I=-16:TP=-1.5:LRA=11"
  try {
    const jsonMatch = measureR.stderr.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const stats = JSON.parse(jsonMatch[0])
      loudnormArgs = `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${stats.input_i}:measured_LRA=${stats.input_lra}:measured_TP=${stats.input_tp}:measured_thresh=${stats.input_thresh}:offset=${stats.output_offset}`
    }
  } catch (e) {
    // Fall back to simple loudnorm if parsing fails
  }

  // Second pass: apply loudness normalization
  const tmpPath = mp3Path + ".tmp"
  const normalizeR = spawnSync(
    "ffmpeg",
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      mp3Path,
      "-af",
      loudnormArgs,
      "-codec:a",
      "libmp3lame",
      "-b:a",
      "32k",
      "-ar",
      String(SAMPLE_RATE),
      "-ac",
      "2",
      tmpPath,
    ],
    { encoding: "utf8" },
  )

  if (normalizeR.status !== 0) {
    console.warn(`loudnorm application failed for ${mp3Path}, keeping original`)
    return
  }

  // Replace original with normalized version
  unlinkSync(mp3Path)
  spawnSync("mv", [tmpPath, mp3Path])
}

function main() {
  const { out } = parseArgs(process.argv.slice(2))
  mkdirSync(out, { recursive: true })

  const specs = [
    { name: "flowerFertilizer", gen: genFertilizer },
    { name: "flowerSunbeam", gen: genSunbeam },
    { name: "flowerAcidRain", gen: genAcidRain },
    { name: "finaleFanfare", gen: genFinaleFanfare },
  ]

  for (const { name, gen } of specs) {
    const [L, R] = gen()
    const wavPath = join(out, `${name}.wav`)
    const mp3Path = join(out, `${name}.mp3`)
    writeWav(wavPath, L, R)
    wavToMp3(wavPath, mp3Path)
    normalizeMp3(mp3Path)
    if (existsSync(wavPath)) unlinkSync(wavPath)
    console.log(`wrote ${mp3Path}`)
  }
}

main()
