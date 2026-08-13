// Tests for generate-component.mjs manager-tab domain.
//
// The manager-tab domain scaffolds manager configuration tabs with
// ActionFooterCompact footer. Tests verify:
//  1. Generator runs successfully (exit 0)
//  2. Component file exists and contains ActionFooterCompact + actionFooter: "required"
//  3. Test file exists and contains all 3 required mocks (react-i18next, action-footer-host-context, createPortal)
//  4. Temp directory is cleaned up after each test
//
// Run: node --test scripts/__tests__/generate-component.manager-tab.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, "../generate-component.mjs");

test("manager-tab domain generates component with ActionFooterCompact", (t) => {
  const tmpRoot = mkdtempSync(path.join(tmpdir(), "gen-comp-test-"));
  t.after(() => rmSync(tmpRoot, { recursive: true, force: true }));

  const result = spawnSync(process.execPath, [CLI_PATH, "ProbeManagerTab", "--domain", "manager-tab"], {
    cwd: tmpRoot,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, `Generator failed:\n${result.stderr || result.stdout}`);

  const compPath = path.join(tmpRoot, "packages/web/src/features/manager/components/configurations/ProbeManagerTab.tsx");
  const compContent = readFileSync(compPath, "utf-8");

  assert.match(compContent, /ActionFooterCompact/, "Generated component must import ActionFooterCompact");
  assert.match(compContent, /actionFooter:\s*"required"/, "JSDoc must document actionFooter: \"required\" contract");
  assert.match(compContent, /CompactIconBarAction/, "Component must import CompactIconBarAction type");
  assert.match(compContent, /useTranslation/, "Component must use useTranslation hook");
});

test("manager-tab domain generates test file with 3 required mocks", (t) => {
  const tmpRoot = mkdtempSync(path.join(tmpdir(), "gen-comp-test-"));
  t.after(() => rmSync(tmpRoot, { recursive: true, force: true }));

  const result = spawnSync(process.execPath, [CLI_PATH, "ProbeManagerTab", "--domain", "manager-tab"], {
    cwd: tmpRoot,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, `Generator failed:\n${result.stderr || result.stdout}`);

  const testPath = path.join(tmpRoot, "packages/web/src/features/manager/components/configurations/__tests__/ProbeManagerTab.test.tsx");
  const testContent = readFileSync(testPath, "utf-8");

  // Check for all 3 required mocks
  assert.match(testContent, /"react-i18next"/, "Test must mock react-i18next");
  assert.match(testContent, /"@razzoozle\/web\/features\/manager\/contexts\/action-footer-host-context"/, "Test must mock action-footer-host-context");
  assert.match(testContent, /createPortal/, "Test must mock createPortal from react-dom");

  // Check for basic smoke assertion
  assert.match(testContent, /expect\(html\)\.toContain/, "Test must have at least one assertion");
  assert.match(testContent, /renderToStaticMarkup/, "Test must use renderToStaticMarkup");
});

test("generator falls back to console domain when --domain is omitted", (t) => {
  const tmpRoot = mkdtempSync(path.join(tmpdir(), "gen-comp-fallback-"));
  t.after(() => rmSync(tmpRoot, { recursive: true, force: true }));

  const result = spawnSync(process.execPath, [CLI_PATH, "ProbeConsole"], {
    cwd: tmpRoot,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, `Generator failed:\n${result.stderr || result.stdout}`);

  // Without --domain, it should generate in the console dir, not manager-tab dir
  const consoleCompPath = path.join(tmpRoot, "packages/web/src/features/manager/components/console/ProbeConsole.tsx");
  const consoleContent = readFileSync(consoleCompPath, "utf-8");

  assert.match(consoleContent, /StatusBadge/, "Default console domain must be used");
});
