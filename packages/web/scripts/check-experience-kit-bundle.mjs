#!/usr/bin/env node
/**
 * Check Experience Kit bundle size constraints after build.
 * No npm deps — pure Node.js fs + zlib for gzip estimation.
 *
 * Validates:
 *   - Total JS chunks size < 2MB (gzip approximation via zlib)
 *   - Individual chunk size < 800 KB (uncompressed)
 *
 * Exit codes:
 *   0 = all chunks pass limits
 *   1 = one or more chunks exceed limits
 *
 * Usage:
 *   node packages/web/scripts/check-experience-kit-bundle.mjs
 *   node packages/web/scripts/check-experience-kit-bundle.mjs --json
 *
 * Output:
 *   Human: table with chunk names and sizes
 *   JSON (--json): { chunks: [{name, bytes}], total, gzipEstimate, status }
 */

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { createGzip } from "node:zlib"
import { promisify } from "node:util"

const __dirname = dirname(fileURLToPath(import.meta.url))
const DIST_PATH = resolve(__dirname, "../dist")

// Size limits (in bytes)
const TOTAL_LIMIT_GZIP = 2 * 1024 * 1024 // 2 MB gzip
const SINGLE_CHUNK_LIMIT = 800 * 1024 // 800 KB uncompressed

function parseArgs(argv) {
  let json = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") {
      json = true
    }
  }
  return { json }
}

function findJsChunks(distDir) {
  const chunks = []
  try {
    const files = readdirSync(distDir)
    for (const file of files) {
      if (file.endsWith(".js")) {
        const filePath = join(distDir, file)
        const stats = statSync(filePath)
        chunks.push({
          name: file,
          bytes: stats.size,
          path: filePath,
        })
      }
    }
  } catch (err) {
    throw new Error(`Failed to read dist directory: ${err.message}`)
  }
  return chunks.sort((a, b) => b.bytes - a.bytes)
}

async function estimateGzipSize(filePath) {
  const gzip = createGzip()
  const data = readFileSync(filePath)

  return new Promise((resolve, reject) => {
    const chunks = []
    gzip.on("data", (chunk) => chunks.push(chunk))
    gzip.on("end", () => resolve(Buffer.concat(chunks).length))
    gzip.on("error", reject)
    gzip.write(data)
    gzip.end()
  })
}

async function checkChunks() {
  // Verify dist directory exists
  try {
    statSync(DIST_PATH)
  } catch {
    throw new Error(`dist directory not found at ${DIST_PATH}. Run 'pnpm build' first.`)
  }

  const chunks = findJsChunks(DIST_PATH)

  if (chunks.length === 0) {
    throw new Error("No .js files found in dist directory")
  }

  // Calculate gzip size for all chunks combined
  let totalGzipSize = 0
  for (const chunk of chunks) {
    const gzipSize = await estimateGzipSize(chunk.path)
    chunk.gzipBytes = gzipSize
    totalGzipSize += gzipSize
  }

  const totalUncompressed = chunks.reduce((sum, c) => sum + c.bytes, 0)

  // Check violations
  const violations = []

  // Check individual chunk limits
  for (const chunk of chunks) {
    if (chunk.bytes > SINGLE_CHUNK_LIMIT) {
      violations.push({
        type: "CHUNK_OVERSIZED",
        chunk: chunk.name,
        limit: SINGLE_CHUNK_LIMIT,
        actual: chunk.bytes,
      })
    }
  }

  // Check total gzip limit
  if (totalGzipSize > TOTAL_LIMIT_GZIP) {
    violations.push({
      type: "TOTAL_GZIP_OVERSIZED",
      limit: TOTAL_LIMIT_GZIP,
      actual: totalGzipSize,
    })
  }

  return {
    chunks,
    totalUncompressed,
    totalGzipSize,
    violations,
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)}KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)}MB`
}

function printHumanTable(data) {
  const { chunks, totalUncompressed, totalGzipSize, violations } = data

  console.log("\n📦 Experience Kit Bundle Size Report\n")

  // Header
  console.log("Chunk Name                          | Size        | Gzip        | Status")
  console.log("─".repeat(80))

  // Rows
  for (const chunk of chunks) {
    const status = chunk.bytes > SINGLE_CHUNK_LIMIT ? "❌ OVER" : "✓"
    console.log(
      `${chunk.name.padEnd(33)} | ${formatBytes(chunk.bytes).padEnd(11)} | ${formatBytes(chunk.gzipBytes).padEnd(11)} | ${status}`
    )
  }

  console.log("─".repeat(80))
  console.log(
    `${"TOTAL".padEnd(33)} | ${formatBytes(totalUncompressed).padEnd(11)} | ${formatBytes(totalGzipSize).padEnd(11)} | ${totalGzipSize > TOTAL_LIMIT_GZIP ? "❌ OVER" : "✓"}`
  )
  console.log()

  // Summary with limits
  console.log("Limits:")
  console.log(`  Single chunk:  ${formatBytes(SINGLE_CHUNK_LIMIT)}`)
  console.log(`  Total (gzip):  ${formatBytes(TOTAL_LIMIT_GZIP)}`)
  console.log()

  // Violations
  if (violations.length > 0) {
    console.log(`⚠️  ${violations.length} violation(s) detected:\n`)
    for (const v of violations) {
      if (v.type === "CHUNK_OVERSIZED") {
        console.log(
          `  • ${v.chunk}: ${formatBytes(v.actual)} (limit: ${formatBytes(v.limit)})`
        )
      } else if (v.type === "TOTAL_GZIP_OVERSIZED") {
        console.log(
          `  • Total gzip: ${formatBytes(v.actual)} (limit: ${formatBytes(v.limit)})`
        )
      }
    }
    console.log()
  } else {
    console.log("✓ All bundles within limits")
    console.log()
  }
}

function printJsonOutput(data) {
  const { chunks, totalUncompressed, totalGzipSize, violations } = data
  const output = {
    chunks: chunks.map((c) => ({
      name: c.name,
      bytes: c.bytes,
      gzipBytes: c.gzipBytes,
    })),
    total: {
      uncompressed: totalUncompressed,
      gzip: totalGzipSize,
    },
    limits: {
      singleChunk: SINGLE_CHUNK_LIMIT,
      totalGzip: TOTAL_LIMIT_GZIP,
    },
    violations: violations.length,
    status: violations.length === 0 ? "PASS" : "FAIL",
  }
  console.log(JSON.stringify(output, null, 2))
}

async function main() {
  try {
    const { json } = parseArgs(process.argv.slice(2))
    const data = await checkChunks()

    if (json) {
      printJsonOutput(data)
    } else {
      printHumanTable(data)
    }

    // Exit with appropriate code
    if (data.violations.length > 0) {
      process.exit(1)
    }
    process.exit(0)
  } catch (err) {
    if (process.argv.includes("--json")) {
      console.error(JSON.stringify({ error: err.message }, null, 2))
    } else {
      console.error(`❌ Error: ${err.message}`)
    }
    process.exit(1)
  }
}

main()
