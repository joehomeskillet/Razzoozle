// The e2e scripts sign in as admin. Without E2E_BASE_URL they must stop before
// that instead of picking a server themselves.
//
// Run: node --test scripts/__tests__/e2e-base-url.test.mjs

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { registerHooks } from "node:module"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

test("upsert-quiz.mjs names the missing address", () => {
  const script = fileURLToPath(new URL("../../e2e/scripts/upsert-quiz.mjs", import.meta.url))
  const { E2E_BASE_URL: _unset, ...env } = process.env
  // No fixture argument either, so that nothing is ever sent.
  const result = spawnSync(process.execPath, [script], {
    env: { ...env, E2E_PW: "unused" },
    encoding: "utf8",
  })

  assert.equal(result.status, 1)
  assert.match(result.stderr, /E2E_BASE_URL/)
})

test("the Stagehand specs get their address only from E2E_BASE_URL", async () => {
  // The browser packages are installed under e2e/ only.
  registerHooks({
    resolve: (specifier, context, next) =>
      specifier === "zod" || specifier === "@browserbasehq/stagehand"
        ? { url: "data:text/javascript,export const z = {}, Stagehand = {}", shortCircuit: true }
        : next(specifier, context),
  })
  const config = new URL("../../e2e/stagehand/config.ts", import.meta.url).href

  delete process.env.E2E_BASE_URL
  await assert.rejects(import(`${config}?unset`), /E2E_BASE_URL/)

  process.env.E2E_BASE_URL = "http://localhost:3012"
  assert.equal((await import(`${config}?set`)).BASE_URL, "http://localhost:3012")
})
