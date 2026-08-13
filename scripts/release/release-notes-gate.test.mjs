// Tests for scripts/release/release-notes-gate.mjs
//
// This gate enforces that CHANGELOG.md includes required sections
// (Migration and/or Rollback) when database migrations are present.
//
// Motivation: Database schema changes must be documented for deployment,
// rollback procedures, and migration guidance. A CHANGELOG entry with
// unaccounted database changes creates operational risk.
//
// BASELINE (as of 2026-08-13):
// - CHANGELOG.md [3.0.0] section documents 24 database migrations
// - Required sections verified to exist
//
// GOAL: All releases with database migrations document migration/rollback steps.
//
// Run: node --test scripts/release/release-notes-gate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const CHANGELOG_PATH = path.resolve(REPO_ROOT, "CHANGELOG.md");
const MIGRATIONS_DIR = path.resolve(REPO_ROOT, "db/migrations");

/**
 * Extract the first (current version) section from CHANGELOG.md
 * Returns { version, content } or null if no version found
 */
function extractCurrentVersionSection() {
  const content = fs.readFileSync(CHANGELOG_PATH, "utf8");

  // Match ## [version] pattern (first occurrence after intro)
  const match = content.match(/## \[([^\]]+)\][^\n]*\n([\s\S]*?)(?=\n## \[|$)/);

  if (!match) {
    return null;
  }

  return {
    version: match[1],
    content: match[2],
  };
}

/**
 * Check if section content has Migration or Rollback subsections
 * Looks for ### Migration or ### Rollback
 */
function hasMigrationOrRollbackSections(content) {
  return /###\s+(Migration|Rollback)/i.test(content);
}

/**
 * Count SQL migration files in db/migrations/
 */
function countMigrationFiles() {
  try {
    const files = fs.readdirSync(MIGRATIONS_DIR).filter(
      (f) => f.endsWith(".sql")
    );
    return files.length;
  } catch {
    return 0;
  }
}

test("CHANGELOG must exist", () => {
  assert.ok(
    fs.existsSync(CHANGELOG_PATH),
    `CHANGELOG.md not found at ${CHANGELOG_PATH}`
  );
});

test("current version section must be extractable", () => {
  const section = extractCurrentVersionSection();
  assert.ok(section, "Could not extract current version section from CHANGELOG");
  assert.ok(section.version, "Version number could not be parsed");
});

test("migration sections required when db/migrations/ exists with files", () => {
  const migrationCount = countMigrationFiles();
  assert.ok(
    migrationCount > 0,
    "No migration files found (gate assumes migrations exist)"
  );

  const section = extractCurrentVersionSection();
  assert.ok(
    section,
    "CHANGELOG current version section not found"
  );

  const hasSections = hasMigrationOrRollbackSections(section.content);

  if (!hasSections) {
    assert.fail(
      `CHANGELOG [${section.version}] must include ### Migration and/or ### Rollback sections ` +
      `because ${migrationCount} migration file(s) exist in db/migrations/. ` +
      `These sections document deployment requirements and rollback procedures.`
    );
  }

  assert.ok(true, "Migration/Rollback sections present in CHANGELOG");
});

test("migration sections content should be non-empty", () => {
  const migrationCount = countMigrationFiles();

  if (migrationCount === 0) {
    assert.ok(true, "No migrations, skipping section content check");
    return;
  }

  const section = extractCurrentVersionSection();
  if (!hasMigrationOrRollbackSections(section.content)) {
    assert.ok(true, "Sections missing (covered by previous test)");
    return;
  }

  // Extract Migration and Rollback sections
  const migrationMatch = section.content.match(
    /###\s+Migration\s*\n([\s\S]*?)(?=###\s+\w+|$)/i
  );
  const rollbackMatch = section.content.match(
    /###\s+Rollback\s*\n([\s\S]*?)(?=###\s+\w+|$)/i
  );

  const migrationContent = migrationMatch?.[1]?.trim() || "";
  const rollbackContent = rollbackMatch?.[1]?.trim() || "";

  assert.ok(
    migrationContent || rollbackContent,
    "Migration and/or Rollback sections must have descriptive content, not be empty"
  );
});

test("progress: document current migration/rollback status", () => {
  const section = extractCurrentVersionSection();
  const migrationCount = countMigrationFiles();
  const hasSections = hasMigrationOrRollbackSections(section.content);

  const status = hasSections
    ? `✓ [${section.version}] documents migrations (${migrationCount} files present)`
    : `✗ [${section.version}] missing migration docs (${migrationCount} files present)`;

  console.log(`\n=== Migration Documentation Status ===\n${status}\n`);
  assert.ok(true, status);
});
