// Tests for scripts/e2e-skip-gate.test.mjs.
//
// This gate enforces an allowlist of test.skip() calls in e2e/ tests.
// Motivation: test.skip() blocks execution and should be rare + tracked.
// The allowlist documents known skips with their reasons; tests not in the
// allowlist cause the gate to fail, requiring explicit authorization.
//
// BASELINE (as of 2026-08-13):
// Current skip count: 1
//   - e2e/deep-sea-endgame.spec.ts:38 — "Waiting for server-side GameFailed trigger implementation"
//
// GOAL: Empty allowlist (all e2e tests active, no skips).
//
// Run: node --test scripts/e2e-skip-gate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const E2E_DIR = path.resolve(REPO_ROOT, "e2e");

// ALLOWLIST: A map of file:line to skip reasons.
// This documents known, approved test.skip() calls.
// GOAL: Once all blocked tests are fixed, this list should be empty.
const ALLOWLIST = {
  "e2e/deep-sea-endgame.spec.ts:38": "Waiting for server-side GameFailed trigger implementation",
};

/**
 * Grep e2e/ for test.skip( calls and return an array of {file, line, key}.
 * Returns empty array if no skips found.
 */
function findSkips() {
  try {
    const output = execSync(`grep -rn 'test\\.skip(' "${E2E_DIR}"`, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"], // ignore stderr
    });

    if (!output.trim()) {
      return [];
    }

    const lines = output.trim().split("\n").filter(Boolean);

    return lines.map((line) => {
      const match = line.match(/^([^:]+):(\d+):/);
      if (!match) {
        throw new Error(`Failed to parse grep line: ${line}`);
      }

      const fullPath = match[1];
      const lineNum = match[2];
      const relPath = path.relative(REPO_ROOT, fullPath);

      return {
        file: relPath,
        line: lineNum,
        key: `${relPath}:${lineNum}`,
      };
    });
  } catch (err) {
    // grep exits 1 if no matches found
    if (err.status === 1) {
      return [];
    }
    throw err;
  }
}

test("e2e skips must be in the allowlist (fail if unapproved skips found)", () => {
  const skips = findSkips();

  const violations = skips.filter((skip) => !ALLOWLIST[skip.key]);

  if (violations.length > 0) {
    const msg =
      `GATE FAIL: Found ${violations.length} unapproved test.skip() call(s):\n` +
      violations
        .map(
          (v) =>
            `  ${v.key}\n` +
            `    Add to ALLOWLIST with reason, or remove the skip to pass the gate.`,
        )
        .join("\n");

    assert.fail(msg);
  }

  assert.ok(true, "All test.skip() calls are in the allowlist");
});

test("all allowlisted skips must still exist in the codebase", () => {
  const skips = findSkips();
  const foundKeys = new Set(skips.map((s) => s.key));

  const missing = Object.keys(ALLOWLIST).filter((key) => !foundKeys.has(key));

  if (missing.length > 0) {
    const msg =
      `Stale ALLOWLIST: ${missing.length} allowlisted skip(s) no longer found in codebase:\n` +
      `${missing.map((key) => `  ${key}`).join("\n")}\n` +
      `Remove these stale entries from the ALLOWLIST.`;

    assert.fail(msg);
  }

  assert.ok(true, "All allowlisted skips still exist");
});

test("progress: document current skip count vs. goal (0)", () => {
  const skipCount = Object.keys(ALLOWLIST).length;
  const msg =
    skipCount > 0
      ? `GOAL: ${skipCount} remaining → 0 skipped tests\nApproved skips:\n${Object.keys(ALLOWLIST)
          .map((key) => `  - ${key}: ${ALLOWLIST[key]}`)
          .join("\n")}`
      : "ACHIEVED: No skipped tests in e2e/";

  console.log(`\n=== Skip Progress ===\n${msg}\n`);
  assert.ok(true, msg);
});
