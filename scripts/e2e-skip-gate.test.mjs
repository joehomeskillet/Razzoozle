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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const E2E_DIR = path.resolve(REPO_ROOT, "e2e");

const DEEP_SEA_FILE = "e2e/deep-sea-endgame.spec.ts";
const DEEP_SEA_NAME = "GameFailed phase triggered when avg_points < leader_points/10";
const DEEP_SEA_REASON =
  "GameFailed trigger disabled per owner decision 2026-08-13; re-enable when owner sets DEEP_SEA_GAME_FAILED_ENABLED=true";

// Approved exceptions. `file` plus `name` or `reason` is the identity.
const ALLOWLIST = [
  {
    file: DEEP_SEA_FILE,
    name: DEEP_SEA_NAME,
    reason: DEEP_SEA_REASON,
  },
];

// Longest call names first. ponytail: the keyword and "(" stay on one line;
// a split `test.skip\\n(` is ignored until a spec writes one.
const DIRECTIVES = [
  ["test.describe.skip", "skip"],
  ["test.describe.fixme", "fixme"],
  ["describe.skip", "skip"],
  ["describe.fixme", "fixme"],
  ["test.skip", "skip"],
  ["test.fixme", "fixme"],
  ["it.skip", "skip"],
  ["it.fixme", "fixme"],
];

const OPENERS = [["test.describe"], ["describe"], ["test"], ["it"]];

const SOURCE_EXT = /\.(?:[cm]?[jt]s|tsx)$/;

function isIdentChar(char) {
  return (
    (char >= "A" && char <= "Z") ||
    (char >= "a" && char <= "z") ||
    char === "_" ||
    char === "$" ||
    (char >= "0" && char <= "9")
  );
}

function readString(source, index) {
  const quote = source[index];
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  let value = "";
  let i = index + 1;
  while (i < source.length) {
    const char = source[i];
    if (char === "\\") {
      value += source[i + 1] ?? "";
      i += 2;
      continue;
    }
    if (char === quote) return { value, end: i + 1 };
    if (char === "\n" && quote !== "`") return null;
    value += char;
    i++;
  }
  return null;
}

function skipWs(source, index) {
  let i = index;
  while (i < source.length) {
    const char = source[i];
    if (char !== " " && char !== "\t" && char !== "\n" && char !== "\r") break;
    i++;
  }
  return i;
}

function readCall(source, paren) {
  const first = skipWs(source, paren + 1);
  const title = readString(source, first);
  if (title) {
    let j = skipWs(source, title.end);
    let reason = null;
    if (source[j] === ",") {
      const second = readString(source, skipWs(source, j + 1));
      if (second) reason = second.value;
    }
    return { form: "declaration", name: title.value, reason };
  }

  const isTrue = source.startsWith("true", first);
  const isFalse = source.startsWith("false", first);
  const wordLength = isTrue ? 4 : 5;
  if ((isTrue || isFalse) && !isIdentChar(source[first + wordLength] ?? "")) {
    let j = skipWs(source, first + wordLength);
    let reason = null;
    if (source[j] === ",") {
      const second = readString(source, skipWs(source, j + 1));
      if (second) reason = second.value;
    }
    return { form: "conditional", name: null, reason };
  }

  return { form: "conditional", name: null, reason: null };
}

function matchCall(source, index, table) {
  if (index > 0 && isIdentChar(source[index - 1])) return null;
  for (const [word, kind] of table) {
    if (!source.startsWith(word, index)) continue;
    const end = index + word.length;
    if (isIdentChar(source[end] ?? "")) continue;
    let paren = end;
    while (source[paren] === " " || source[paren] === "\t") paren++;
    if (source[paren] !== "(") continue;
    return { kind, paren };
  }
  return null;
}

function findDirectives(file, source) {
  const findings = [];
  const stack = [];
  let depth = 0;
  let pending = null;
  let quote = null;
  let line = 1;
  let i = 0;

  const currentName = () => (stack.length > 0 ? stack[stack.length - 1].name : null);

  while (i < source.length) {
    const char = source[i];

    if (char === "\n") {
      line++;
      i++;
      continue;
    }

    if (quote) {
      if (char === "\\") {
        i += 2;
        continue;
      }
      if (char === quote) quote = null;
      i++;
      continue;
    }

    if (char === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }

    if (char === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") line++;
        i++;
      }
      if (i < source.length) i += 2;
      continue;
    }

    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      i++;
      continue;
    }

    if (char === "{") {
      depth++;
      if (pending?.seenArrow) {
        stack.push({ name: pending.name, bodyDepth: depth });
        pending = null;
      }
      i++;
      continue;
    }

    if (char === "}") {
      depth--;
      while (stack.length > 0 && stack[stack.length - 1].bodyDepth > depth) stack.pop();
      i++;
      continue;
    }

    if (char === "=" && source[i + 1] === ">") {
      if (pending) pending.seenArrow = true;
      i += 2;
      continue;
    }

    if (
      source.startsWith("function", i) &&
      (i === 0 || !isIdentChar(source[i - 1])) &&
      !isIdentChar(source[i + 8] ?? "")
    ) {
      if (pending) pending.seenArrow = true;
      i += 8;
      continue;
    }

    if (isIdentChar(char) && (i === 0 || !isIdentChar(source[i - 1]))) {
      const directive = matchCall(source, i, DIRECTIVES);
      if (directive) {
        const call = readCall(source, directive.paren);
        findings.push({
          file,
          line,
          kind: directive.kind,
          name: call.form === "declaration" ? call.name : currentName(),
          reason: call.reason,
        });
        if (call.form === "declaration" && call.name) {
          pending = { name: call.name, seenArrow: false };
        }
        i = directive.paren + 1;
        continue;
      }

      const opener = matchCall(source, i, OPENERS);
      if (opener) {
        const title = readString(source, skipWs(source, opener.paren + 1));
        if (title) {
          pending = { name: title.value, seenArrow: false };
          while (i < title.end) {
            if (source[i] === "\n") line++;
            i++;
          }
          continue;
        }
        i = opener.paren + 1;
        continue;
      }
    }

    i++;
  }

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

test("e2e skips and fixmes must be in the allowlist", () => {
  const findings = findSkipsInRepo();
  const { violations } = audit(findings);
  failIf(
    `GATE FAIL: Found ${violations.length} unapproved skip/fixme call(s):`,
    violations,
  );
  const approved = findings.filter((finding) =>
    ALLOWLIST.some((entry) => sameException(entry, finding)),
  );
  assert.equal(approved.length, 1);
  assert.equal(approved[0].file, DEEP_SEA_FILE);
  assert.equal(approved[0].kind, "skip");
  assert.equal(approved[0].name, DEEP_SEA_NAME);
  assert.equal(approved[0].reason, DEEP_SEA_REASON);
  assert.equal(typeof approved[0].line, "number");
  assert.ok(approved[0].line > 0);
});

test("all allowlisted skips must still exist in the codebase", () => {
  const { stale } = audit(findSkipsInRepo());
  if (stale.length > 0) {
    const lines = stale.map(
      (entry) => `  ${entry.file} name=${entry.name} reason=${entry.reason}`,
    );
    assert.fail(
      `Stale ALLOWLIST: ${stale.length} allowlisted skip(s) no longer found in codebase:\n${lines.join("\n")}\nRemove these stale entries from the ALLOWLIST.`,
    );
  }
});

test("a moved approved skip stays approved and keeps a diagnostic line", () => {
  const source = `${"\n".repeat(40)}test.describe("Deep-Sea endgame with failure (WP-3)", () => {\n  test(${JSON.stringify(DEEP_SEA_NAME)}, async ({\n    browser,\n  }) => {\n    test.skip(true, ${JSON.stringify(DEEP_SEA_REASON)})\n  })\n})\n`;
  const findings = findDirectives(DEEP_SEA_FILE, source);
  assert.equal(findings.length, 1);
  assert.ok(findings[0].line > 40);
  assert.equal(findings[0].name, DEEP_SEA_NAME);
  assert.equal(findings[0].reason, DEEP_SEA_REASON);
  const { violations, stale } = audit(findings);
  assert.deepEqual(violations, []);
  assert.deepEqual(stale, []);
});

test("approval is the path plus the test name or the reason", () => {
  const byName = findDirectives(
    DEEP_SEA_FILE,
    `test(${JSON.stringify(DEEP_SEA_NAME)}, async () => {\n  test.skip(true, "different reason text")\n})\n`,
  );
  assert.equal(audit(byName).violations.length, 0);
  assert.equal(audit(byName).stale.length, 0);

  const byReason = findDirectives(
    DEEP_SEA_FILE,
    `test("renamed case", async () => {\n  test.skip(true, ${JSON.stringify(DEEP_SEA_REASON)})\n})\n`,
  );
  assert.equal(audit(byReason).violations.length, 0);

  const otherFile = findDirectives(
    "e2e/other.spec.ts",
    `test(${JSON.stringify(DEEP_SEA_NAME)}, async () => {\n  test.skip(true, ${JSON.stringify(DEEP_SEA_REASON)})\n})\n`,
  );
  assert.equal(audit(otherFile).violations.length, 1);
});

test("a new test.fixme is rejected", () => {
  const source = `test.describe("pending layout", () => {\n  test.fixme(true, "wraps at 1280 and is not approved")\n  test("inner toolbar", async ({ page }) => {\n    await page.click("x")\n  })\n})\n`;
  const findings = findDirectives("e2e/host-stage.spec.ts", source);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "fixme");
  assert.equal(findings[0].name, "pending layout");
  assert.equal(findings[0].reason, "wraps at 1280 and is not approved");
  assert.equal(findings[0].line, 2);
  assert.equal(audit(findings).violations.length, 1);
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
  assert.equal(audit(findings).violations.length, findings.length);
});

test("removing the approved skip makes the allowlist stale", () => {
  const { stale, violations } = audit([]);
  assert.equal(violations.length, 0);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].file, DEEP_SEA_FILE);
});

test("progress: document current skip count vs. goal (0)", () => {
  const findings = findSkipsInRepo();
  const msg =
    findings.length > 0
      ? `GOAL: ${findings.length} remaining → 0 skipped or fixme tests\nApproved:\n${findings.map(formatFinding).join("\n")}`
      : "ACHIEVED: No skipped or fixme tests in e2e/";
  console.log(`\n=== Skip Progress ===\n${msg}\n`);
  assert.ok(true, msg);
});
