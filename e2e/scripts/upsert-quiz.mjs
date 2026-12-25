#!/usr/bin/env node
/**
 * e2e/scripts/upsert-quiz.mjs
 *
 * Idempotent quiz author script: connects via HTTP login + socket.io session-token auth,
 * reads a quiz fixture, and saves or updates it via socket.io.
 *
 * ARCHITECTURE (True Upsert via manager:config Quiz Metadata Lookup):
 * - HTTP POST /api/login with {username, password} → {token, role, username}
 * - socket.io-Connect with auth: { sessionToken: <token>, clientId: <uuid> }
 * - Emit manager:getConfig to request full config (triggers manager:config response)
 * - manager:config payload includes quizz metadata array: { id, subject, archived, questionCount }
 * - On first manager:config: search for existing quiz by fixture.subject
 * - If found: quizz:update with existing id (id-preserving) → quizz:updateSuccess
 * - If not found: quizz:save (creates new with normalizeFilename+random id) → quizz:saveSuccess
 * - Idempotent: re-run same fixture updates same id, no duplication
 * - Note: manager:config re-broadcasts after save/update; writeTriggered guard prevents re-trigger
 *
 * USAGE:
 *   E2E_BASE_URL=http://localhost:3000 E2E_USER=admin E2E_PW=password node e2e/scripts/upsert-quiz.mjs e2e/fixtures/all-types-quiz.json
 *
 * Environment:
 *   E2E_BASE_URL - HTTP server base URL (required; no default)
 *   E2E_USER     - username for login (default: "admin")
 *   E2E_PW       - password for login (required; no default)
 *   E2E_PATH     - socket.io path (default: /socket.io/)
 *
 * Events:
 *   manager:getConfig       - send (no payload) to request config and quizz metadata
 *   manager:config          - receive after manager:getConfig; payload.quizz = metadata array
 *   manager:errorMessage    - receive on auth failure or config read error
 *   manager:unauthorized    - receive if withAuth-protected events run before login
 *   quizz:save              - send new quiz (full fixture)
 *   quizz:saveSuccess       - receive confirmation with { id } (CREATE case)
 *   quizz:update            - send quiz update with { id, subject, questions, ... }
 *   quizz:updateSuccess     - receive confirmation with { id } (EXISTING case)
 *   quizz:error             - receive on validation or save/update failure
 */

import { createRequire } from "module"
import { readFileSync, existsSync, writeFileSync } from "fs"
import { resolve } from "path"

// pnpm strict: socket.io-client is only linked under packages/web — resolve from there.
const require = createRequire(
  new URL("../../packages/web/package.json", import.meta.url),
)
const { io } = require("socket.io-client")

const baseUrl = process.env.E2E_BASE_URL
const username = process.env.E2E_USER || "admin"
const password = process.env.E2E_PW
const socketPath = process.env.E2E_PATH || "/socket.io/"
const fixturePath = process.argv[2]

if (!baseUrl) {
  console.error("Error: E2E_BASE_URL environment variable is not set (address of the test server, e.g. http://localhost:3012)")
  process.exit(1)
}

if (!password) {
  console.error("Error: E2E_PW environment variable is not set")
  process.exit(1)
}

if (!fixturePath) {
  console.error("Usage: node upsert-quiz.mjs <fixture-path>")
  console.error("Example: E2E_BASE_URL=http://localhost:3012 E2E_PW=mypassword node upsert-quiz.mjs e2e/fixtures/all-types-quiz.json")
  process.exit(1)
}

const fullFixturePath = resolve(fixturePath)
if (!existsSync(fullFixturePath)) {
  console.error(`Error: Fixture file not found: ${fullFixturePath}`)
  process.exit(1)
}

// Pictures shipped with the app have no /media path, and the validators only take
// that or an absolute URL. Point the default address at the server under test.
const fixture = JSON.parse(
  readFileSync(fullFixturePath, "utf-8").replaceAll(
    "http://localhost:3000/",
    `${baseUrl}/`,
  ),
)

// Generate a unique client ID for this session
const clientId = crypto.randomUUID()

let succeeded = false
let isConnected = false
let isAuthenticated = false
let writeTriggered = false

// Global watchdog: 15 seconds total, never cleared before success
const globalWatchdog = setTimeout(() => {
  console.error("Error: Operation timeout after 15 seconds (not authenticated or save/update failed)")
  process.exit(1)
}, 15000)

/**
 * Phase 1: HTTP login to get session token
 */
async function login() {
  console.log(`Logging in as "${username}" via ${baseUrl}/api/login`)
  try {
    const response = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    })

    if (!response.ok) {
      console.error(`✗ Login failed with status ${response.status}`)
      clearTimeout(globalWatchdog)
      process.exit(1)
    }

    const data = await response.json()
    return data.token
  } catch (error) {
    console.error(`✗ Login error: ${error.message}`)
    clearTimeout(globalWatchdog)
    process.exit(1)
  }
}

/**
 * Phase 2: Connect to socket.io with session token
 */
async function connectAndUpsert(sessionToken) {
  const socket = io(baseUrl, {
    path: socketPath,
    auth: {
      sessionToken,
      clientId,
    },
    reconnection: true,
    reconnectionDelay: 100,
    reconnectionDelayMax: 1000,
  })

  socket.on("connect", () => {
    console.log(`Connected to ${baseUrl}${socketPath} (clientId=${clientId})`)
    isConnected = true

    // Request manager config (triggers manager:config event in response)
    console.log("Requesting manager config...")
    socket.emit("manager:getConfig")
  })

  // Success signal: manager:config is emitted after manager:getConfig request
  // Payload includes quizz metadata array, which we use to decide save vs update
  socket.on("manager:config", (payload) => {
    if (!isAuthenticated) {
      console.log("✓ Authenticated (manager:config received)")
      isAuthenticated = true
    }

    // Only trigger save/update once (manager:config re-broadcasts after each write)
    if (writeTriggered) {
      return
    }
    writeTriggered = true

    // Look up existing quiz by subject in the metadata array
    const quizzList = payload?.quizz || []
    const existing = quizzList.find((q) => q.subject === fixture.subject)

    if (existing) {
      // UPDATE existing quiz (preserves id)
      console.log(`Updating existing quiz: id="${existing.id}", subject="${existing.subject}"`)
      socket.emit("quizz:update", { id: existing.id, ...fixture })
    } else {
      // SAVE new quiz (server derives id via normalizeFilename + nanoid)
      console.log(`Saving new quiz: "${fixture.subject}"`)
      socket.emit("quizz:save", fixture)
    }
  })

  function rememberQuizId(id) {
    const idFile = new URL("../.seed-quiz-ids.json", import.meta.url)
    let map = {}
    try {
      map = JSON.parse(readFileSync(idFile, "utf8"))
    } catch {
      map = {}
    }
    map[fixture.subject] = id
    writeFileSync(idFile, `${JSON.stringify(map, null, 2)}\n`)
    console.log(`E2E_QUIZ_ID=${id}`)
  }

  // Success: quiz created (save case)
  socket.on("quizz:saveSuccess", (ack) => {
    console.log(`✓ Quiz created successfully`)
    console.log(`  ID: ${ack.id}`)
    console.log(`  Subject: "${fixture.subject}"`)
    console.log(`  Questions: ${fixture.questions.length}`)
    rememberQuizId(ack.id)

    succeeded = true
    clearTimeout(globalWatchdog)
    socket.disconnect()
  })

  // Success: quiz updated (update case)
  socket.on("quizz:updateSuccess", (ack) => {
    console.log(`✓ Quiz updated successfully`)
    console.log(`  ID: ${ack.id}`)
    console.log(`  Subject: "${fixture.subject}"`)
    console.log(`  Questions: ${fixture.questions.length}`)
    rememberQuizId(ack.id)

    succeeded = true
    clearTimeout(globalWatchdog)
    socket.disconnect()
  })

  // Error: validation or save/update failed
  socket.on("quizz:error", (error) => {
    console.error(`✗ Quiz error: ${error}`)
    clearTimeout(globalWatchdog)
    socket.disconnect()
    process.exit(1)
  })

  // Error: auth failed (invalid password, config read error, etc.)
  socket.on("manager:errorMessage", (error) => {
    if (!isAuthenticated) {
      console.error(`✗ Authentication failed: ${error}`)
    } else {
      // After auth succeeded, errorMessage could be from a quiz operation
      console.error(`✗ Error: ${error}`)
    }
    clearTimeout(globalWatchdog)
    socket.disconnect()
    process.exit(1)
  })

  // Error: unauthorized (tried to use withAuth-protected event before login)
  socket.on("manager:unauthorized", () => {
    console.error("✗ Unauthorized (attempted withAuth-protected event before login)")
    clearTimeout(globalWatchdog)
    socket.disconnect()
    process.exit(1)
  })

  socket.on("disconnect", () => {
    if (!isConnected) {
      console.error("Error: Failed to connect to server")
      clearTimeout(globalWatchdog)
      process.exit(1)
    }
    if (succeeded) {
      console.log("Done. Disconnected.")
      process.exit(0)
    }
    // If we get here without succeeded=true, the watchdog will have already fired
  })

  socket.on("connect_error", (error) => {
    console.error(`Connection error: ${error.message}`)
    clearTimeout(globalWatchdog)
    process.exit(1)
  })
}

// Execute: login → connect → upsert
const sessionToken = await login()
console.log("✓ Login successful, received session token")
await connectAndUpsert(sessionToken)
