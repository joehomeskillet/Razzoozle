#!/usr/bin/env node
/**
 * scripts/release/release-notes-gate.mjs — Release Notes Validator
 *
 * Enforces that CHANGELOG.md includes Migration and/or Rollback sections
 * when database schema changes are present.
 *
 * Exit Code:
 *   0 = CHANGELOG is valid (has required sections if migrations exist)
 *   1 = CHANGELOG is invalid (missing required sections despite migrations)
 *
 * Usage:
 *   node scripts/release/release-notes-gate.mjs         # human-readable output
 *   node scripts/release/release-notes-gate.mjs --json   # JSON output
 *
 * Integrated into:
 *   - `.gitea/workflows/release.yml` (CI gating before publication)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const CHANGELOG_PATH = path.resolve(REPO_ROOT, "CHANGELOG.md");
const MIGRATIONS_DIR = path.resolve(REPO_ROOT, "db/migrations");

const isJsonFlag = process.argv.includes("--json");

/**
 * Extract the first (current version) section from CHANGELOG.md
 * Returns { version, content } or null
 */
function extractCurrentVersionSection() {
  try {
    const content = fs.readFileSync(CHANGELOG_PATH, "utf8");
    const match = content.match(/## \[([^\]]+)\][^\n]*\n([\s\S]*?)(?=\n## \[|$)/);

    if (!match) {
      return null;
    }

    return {
      version: match[1],
      content: match[2],
    };
  } catch (err) {
    return null;
  }
}

/**
 * Check if section content has Migration or Rollback subsections
 */
function hasMigrationOrRollbackSections(content) {
  return /###\s+(Migration|Rollback)/i.test(content);
}

/**
 * Count SQL migration files in db/migrations/
 */
function countMigrationFiles() {
  try {
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) =>
      f.endsWith(".sql")
    );
    return files.length;
  } catch {
    return 0;
  }
}

/**
 * Main validation logic
 */
function validate() {
  const errors = [];
  const warnings = [];

  // Check CHANGELOG exists
  if (!fs.existsSync(CHANGELOG_PATH)) {
    errors.push("CHANGELOG.md not found");
    return { valid: false, errors, warnings };
  }

  // Extract current version
  const section = extractCurrentVersionSection();
  if (!section) {
    errors.push("Could not extract current version section from CHANGELOG");
    return { valid: false, errors, warnings };
  }

  // Count migrations
  const migrationCount = countMigrationFiles();

  // Validate migration documentation
  if (migrationCount > 0) {
    const hasSections = hasMigrationOrRollbackSections(section.content);

    if (!hasSections) {
      errors.push(
        `CHANGELOG [${section.version}] must include ### Migration and/or ### Rollback sections ` +
          `because ${migrationCount} migration file(s) exist in db/migrations/. ` +
          `These sections document deployment requirements and rollback procedures.`
      );
    } else {
      // Check section content is non-empty
      const migrationMatch = section.content.match(
        /###\s+Migration\s*\n([\s\S]*?)(?=###\s+\w+|$)/i
      );
      const rollbackMatch = section.content.match(
        /###\s+Rollback\s*\n([\s\S]*?)(?=###\s+\w+|$)/i
      );

      const migrationContent = migrationMatch?.[1]?.trim() || "";
      const rollbackContent = rollbackMatch?.[1]?.trim() || "";

      if (!migrationContent && !rollbackContent) {
        errors.push(
          `Migration and/or Rollback sections in [${section.version}] are empty. ` +
            `Please add deployment/rollback instructions.`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    version: section.version,
    migrationCount,
    errors,
    warnings,
  };
}

// Run validation
const result = validate();

// Output
if (isJsonFlag) {
  console.log(JSON.stringify(result, null, 2));
} else {
  if (result.valid) {
    console.log(`\n✓ Release Notes Gate PASSED`);
    console.log(`  Version: [${result.version}]`);
    console.log(`  Migrations: ${result.migrationCount} file(s)`);
    console.log(`  Status: Documentation verified\n`);
  } else {
    console.log(`\n✘ Release Notes Gate FAILED\n`);
    result.errors.forEach((err) => {
      console.log(`  ✘ ${err}`);
    });
    if (result.warnings.length > 0) {
      console.log(`\n  Warnings:`);
      result.warnings.forEach((warn) => {
        console.log(`  ⚠ ${warn}`);
      });
    }
    console.log();
  }
}

process.exit(result.valid ? 0 : 1);
