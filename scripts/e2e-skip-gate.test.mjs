// Allowlist gate for skipped and fixme'd e2e tests.
//
// Identity is the file plus the stable test name or the reason. The line
// number is only diagnostic, so moving a known skip does not drop its
// approval. An unlisted test.skip, test.fixme, or describe skip/fixme fails.
//
// Run: node --test scripts/e2e-skip-gate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const E2E_DIR = path.resolve(REPO_ROOT, "e2e");

// Approved exceptions. `file` plus `name` or `reason` is the identity.
const ALLOWLIST = [
  {
    file: "e2e/deep-sea-endgame.spec.ts",
    name: "GameFailed phase triggered when avg_points < leader_points/10",
    reason: "GameFailed trigger disabled per owner decision 2026-08-13; re-enable when owner sets DEEP_SEA_GAME_FAILED_ENABLED=true",
  },
  {
    // Needs the built web app of the previous release; run it before each release.
    file: "e2e/w0-legacy-phone.spec.ts",
    reason: "Set E2E_LEGACY_DIST to the prebuilt cand2 dist directory",
  },
];

const DECLARATIONS = new Set(["test", "it", "test.describe", "describe"]);
const RUNTIME_DIRECTIVES = new Set(["testInfo", "test.info()"]);
const SOURCE_EXT = /\.(?:[cm]?[jt]s|tsx)$/;

function expressionName(expression) {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) {
    return `${expressionName(expression.expression)}.${expression.name.text}`;
  }
  if (ts.isCallExpression(expression) && expression.arguments.length === 0) {
    return `${expressionName(expression.expression)}()`;
  }
  return null;
}

function stringValue(node) {
  return node && ts.isStringLiteralLike(node) ? node.text : null;
}

function findDirectives(file, source) {
  // Use the existing TypeScript parser to distinguish regex literals, strings and divisions.
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const findings = [];

  function visit(node, enclosingName) {
    let title = null;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const [first, second] = node.arguments;
      if (DECLARATIONS.has(expressionName(callee))) {
        title = stringValue(first);
      }

      if (ts.isPropertyAccessExpression(callee)) {
        const kind = callee.name.text;
        const owner = expressionName(callee.expression);
        if (
          (kind === "skip" || kind === "fixme") &&
          (DECLARATIONS.has(owner) || RUNTIME_DIRECTIVES.has(owner))
        ) {
          title = DECLARATIONS.has(owner) ? stringValue(first) : null;
          findings.push({
            file,
            line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1,
            kind,
            name: title ?? enclosingName,
            reason: stringValue(second),
          });
        }
      }
    }

    ts.forEachChild(node, (child) => visit(child, title ?? enclosingName));
  }

  visit(ast, null);
  return findings;
}

function sameException(entry, finding) {
  if (entry.file !== finding.file) return false;
  const nameOk = Boolean(entry.name) && entry.name === finding.name;
  const reasonOk = Boolean(entry.reason) && entry.reason === finding.reason;
  return nameOk || reasonOk;
}

function audit(findings, allowlist = ALLOWLIST) {
  return {
    violations: findings.filter((finding) => !allowlist.some((entry) => sameException(entry, finding))),
    stale: allowlist.filter((entry) => !findings.some((finding) => sameException(entry, finding))),
  };
}

function formatFinding(finding) {
  const name = finding.name ? ` name=${finding.name}` : "";
  const reason = finding.reason ? ` reason=${finding.reason}` : "";
  return `  ${finding.file}:${finding.line} ${finding.kind}${name}${reason}`;
}

function repoPath(full) {
  return path.relative(REPO_ROOT, full).split(path.sep).join("/");
}

function listSources(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === "playwright-report" ||
      entry.name.startsWith("test-results")
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listSources(full, out);
    else if (SOURCE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

function findSkipsInRepo() {
  const findings = [];
  for (const full of listSources(E2E_DIR)) {
    findings.push(...findDirectives(repoPath(full), fs.readFileSync(full, "utf8")));
  }
  return findings;
}

function failIf(title, items) {
  if (items.length === 0) return;
  assert.fail(`${title}\n${items.map(formatFinding).join("\n")}`);
}

function checkAllowlist(findings, allowlist = ALLOWLIST) {
  const { violations, stale } = audit(findings, allowlist);
  failIf(
    `GATE FAIL: Found ${violations.length} unapproved skip/fixme call(s):`,
    violations,
  );
  if (stale.length > 0) {
    const lines = stale.map(
      (entry) => `  ${entry.file} name=${entry.name} reason=${entry.reason}`,
    );
    assert.fail(
      `Stale ALLOWLIST: ${stale.length} allowlisted skip(s) no longer found in codebase:\n${lines.join("\n")}\nRemove these stale entries from the ALLOWLIST.`,
    );
  }
}

test("e2e skips and fixmes must match the allowlist", () => {
  checkAllowlist(findSkipsInRepo());
});

const APPROVED = {
  file: "e2e/approved-fixture.spec.ts",
  name: "approved test",
  reason: "approved reason",
};

test("a moved approved skip stays approved and keeps a diagnostic line", () => {
  const source = `${"\n".repeat(40)}test.describe("Deep-Sea endgame with failure (WP-3)", () => {\n  test(${JSON.stringify(APPROVED.name)}, async ({\n    browser,\n  }) => {\n    test.skip(true, ${JSON.stringify(APPROVED.reason)})\n  })\n})\n`;
  const findings = findDirectives(APPROVED.file, source);
  assert.equal(findings.length, 1);
  assert.ok(findings[0].line > 40);
  assert.equal(findings[0].name, APPROVED.name);
  assert.equal(findings[0].reason, APPROVED.reason);
  const { violations, stale } = audit(findings, [APPROVED]);
  assert.deepEqual(violations, []);
  assert.deepEqual(stale, []);
});

test("approval is the path plus the test name or the reason", () => {
  const byName = findDirectives(
    APPROVED.file,
    `test(${JSON.stringify(APPROVED.name)}, async () => {\n  test.skip(true, "different reason text")\n})\n`,
  );
  assert.equal(audit(byName, [APPROVED]).violations.length, 0);
  assert.equal(audit(byName, [APPROVED]).stale.length, 0);

  const byReason = findDirectives(
    APPROVED.file,
    `test("renamed case", async () => {\n  test.skip(true, ${JSON.stringify(APPROVED.reason)})\n})\n`,
  );
  assert.equal(audit(byReason, [APPROVED]).violations.length, 0);

  const otherFile = findDirectives(
    "e2e/other.spec.ts",
    `test(${JSON.stringify(APPROVED.name)}, async () => {\n  test.skip(true, ${JSON.stringify(APPROVED.reason)})\n})\n`,
  );
  assert.equal(audit(otherFile, [APPROVED]).violations.length, 1);
});

test("a new test.fixme is rejected", () => {
  const source = `test.describe("pending layout", () => {\n  test.fixme(true, "wraps at 1280 and is not approved")\n  test("inner toolbar", async ({ page }) => {\n    await page.click("x")\n  })\n})\n`;
  const findings = findDirectives("e2e/host-stage.spec.ts", source);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "fixme");
  assert.equal(findings[0].name, "pending layout");
  assert.equal(findings[0].reason, "wraps at 1280 and is not approved");
  assert.equal(findings[0].line, 2);
  assert.equal(audit(findings, []).violations.length, 1);
});

test("skip and fixme on test and describe are detected", () => {
  const source = [
    'test.describe.skip("suite skip", () => {})',
    'test.describe.fixme("suite fixme", () => {})',
    'describe.skip("bare describe skip", () => {})',
    'describe.fixme("bare describe fixme", () => {})',
    'test.skip("declared test skip", async () => {})',
    'it.fixme("declared it fixme", async () => {})',
    'test("conditional", async () => { test.skip(true, "inner reason") })',
    "// test.fixme(true, \"commented out\")",
    "/* describe.skip(\"block comment\", () => {}) */",
  ].join("\n");
  const findings = findDirectives("e2e/spellings.spec.ts", source);
  assert.deepEqual(
    findings.map((finding) => `${finding.kind}:${finding.name}:${finding.reason ?? ""}`),
    [
      "skip:suite skip:",
      "fixme:suite fixme:",
      "skip:bare describe skip:",
      "fixme:bare describe fixme:",
      "skip:declared test skip:",
      "fixme:declared it fixme:",
      "skip:conditional:inner reason",
    ],
  );
  assert.equal(audit(findings, []).violations.length, findings.length);
});

test("removing the approved skip makes the allowlist stale", () => {
  const { stale, violations } = audit([], [APPROVED]);
  assert.equal(violations.length, 0);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].file, APPROVED.file);
});

test("regular expressions do not hide or introduce skip directives", () => {
  const source = `test("regex then skip", () => {
    const fake = /test.skip("fake")/;
    const quote = /['{}]/;
    const quotient = 10 / 2;
    test.skip(quotient > 0, "real reason");
  })`;

  assert.deepEqual(findDirectives("e2e/regex.spec.ts", source), [
    { file: "e2e/regex.spec.ts", line: 5, kind: "skip", name: "regex then skip", reason: "real reason" },
  ]);
});

test("detects runtime skips through TestInfo in the enclosing test", () => {
  const source = `test("runtime skips", async ({ page }, testInfo) => {
    testInfo.skip(page.isClosed(), "first reason");
    test.info().skip(true, "second reason");
  })`;

  assert.deepEqual(findDirectives("e2e/runtime.spec.ts", source), [
    { file: "e2e/runtime.spec.ts", line: 2, kind: "skip", name: "runtime skips", reason: "first reason" },
    { file: "e2e/runtime.spec.ts", line: 3, kind: "skip", name: "runtime skips", reason: "second reason" },
  ]);
});

test("zero directives pass once the last allowlist entry is removed", () => {
  assert.doesNotThrow(() =>
    checkAllowlist(findDirectives("e2e/clean.spec.ts", 'test("runs", () => {})'), []),
  );
});

test("progress: document current skip count vs. goal (0)", () => {
  const findings = findSkipsInRepo();
  const msg =
    findings.length > 0
      ? `GOAL: ${findings.length} remaining → 0 skipped or fixme tests\nApproved:\n${findings.map(formatFinding).join("\n")}`
      : "ACHIEVED: No skipped or fixme tests in e2e/";
  console.log(`\n=== Skip Progress ===\n${msg}\n`);
});
