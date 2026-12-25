#!/usr/bin/env node
/**
 * scripts/module-boundary-policy.mjs
 *
 * Module Boundary Gate (SDD 8.12)
 */

import fs from "fs";
import path from "path";

const REPO_ROOT = process.cwd();
const SCRIPTS_DIR = path.join(REPO_ROOT, "scripts");
const ALLOWLIST_FILE = path.join(SCRIPTS_DIR, ".module-allowlist.json");

const PROD_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".rs", ".toml", ".json"]);

const TEST_MARKERS = new Set([".test.", ".spec.", "__tests__", "/tests/", "/fixtures/", ".e2e.", ".integration.", "/e2e/"]);

const EXCLUDE_DIRS = new Set(["node_modules", ".next", "dist", "build", "target", "coverage", ".git", ".gitea", ".claude"]);

function shouldExclude(filePath) {
  for (const marker of TEST_MARKERS) {
    if (filePath.includes(marker)) return true;
  }
  const parts = filePath.split(path.sep);
  for (const part of parts) {
    if (EXCLUDE_DIRS.has(part)) return true;
  }
  return false;
}

function countLines(filePath) {
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return content.split(/\r?\n/).length;
  } catch {
    return 0;
  }
}

function getProductionFiles() {
  const files = new Map();
  function walk(dir) {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const relPath = path.relative(REPO_ROOT, fullPath);
        if (entry.isDirectory()) {
          if (!EXCLUDE_DIRS.has(entry.name)) {
            walk(fullPath);
          }
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (PROD_EXTENSIONS.has(ext) && !shouldExclude(relPath)) {
            const lines = countLines(fullPath);
            files.set(relPath, lines);
          }
        }
      }
    } catch (err) {
      // skip
    }
  }
  walk(REPO_ROOT);
  return files;
}

function getOrCreateAllowlist(productionFiles) {
  if (fs.existsSync(ALLOWLIST_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(ALLOWLIST_FILE, "utf-8"));
      return data.allowlist || {};
    } catch (err) {
      console.error(`Warning: Could not read allowlist, regenerating`);
    }
  }
  const allowlist = {};
  let count400 = 0;
  let count600 = 0;
  for (const [file, lines] of productionFiles.entries()) {
    if (lines >= 600) {
      allowlist[file] = lines;
      count600++;
    } else if (lines >= 400) {
      allowlist[file] = lines;
      count400++;
    }
  }
  console.log(`Generated baseline allowlist: ${count600} files >600 LOC, ${count400} files >400 LOC`);
  return allowlist;
}

function saveAllowlist(allowlist) {
  const data = {
    generated_at: new Date().toISOString(),
    description: "Module boundary baseline allowlist (SDD 8.12). Protected files may grow, but new files must not exceed 600 LOC.",
    allowlist
  };
  fs.writeFileSync(ALLOWLIST_FILE, JSON.stringify(data, null, 2) + "\n");
}

function checkViolations(productionFiles, allowlist) {
  const violations = [];
  for (const [file, lines] of productionFiles.entries()) {
    const isAllowlisted = file in allowlist;
    if (isAllowlisted) continue;
    if (lines > 600) {
      violations.push({
        file,
        lines,
        reason: `new file exceeds 600 LOC limit (${lines} lines)`,
        severity: "error"
      });
    } else if (lines >= 400) {
      violations.push({
        file,
        lines,
        reason: `new file in 400-600 LOC range (${lines} lines) — requires documented exception`,
        severity: "warning"
      });
    }
  }
  return violations;
}

async function main() {
  console.log("Module Boundary Gate (SDD 8.12) starting...");
  const productionFiles = getProductionFiles();
  console.log(`Found ${productionFiles.size} production source files`);
  const allowlist = getOrCreateAllowlist(productionFiles);
  const violations = checkViolations(productionFiles, allowlist);
  saveAllowlist(allowlist);
  if (violations.length === 0) {
    console.log("✅ Module boundary gate: PASS (no violations)");
    process.exit(0);
  }
  let errorCount = 0;
  for (const v of violations) {
    const prefix = v.severity === "error" ? "❌" : "⚠️";
    console.log(`${prefix} ${v.file} (${v.lines} LOC): ${v.reason}`);
    if (v.severity === "error") errorCount++;
  }
  if (errorCount > 0) {
    console.log(`\nModule boundary gate: FAIL (${errorCount} critical violation(s))`);
    process.exit(1);
  } else {
    console.log(`\nModule boundary gate: PASS with warnings (${violations.length} warning(s))`);
    process.exit(0);
  }
}

main().catch(err => {
  console.error("Fatal error in module boundary gate:", err.message);
  process.exit(2);
});
