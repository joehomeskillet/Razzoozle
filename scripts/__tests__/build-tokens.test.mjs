// Tests for scripts/build-tokens.mjs.
//
// Real bug being prevented: the generator emitted --fields-cream, a name no
// stylesheet reads, so a new fields.cream value never reached the app.
//
// Run: node --test scripts/__tests__/build-tokens.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const tokens = JSON.parse(fs.readFileSync(path.join(root, "design.tokens.json"), "utf-8"));

// The generator reads and writes relative to the working directory.
function buildTokens(t, source) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "build-tokens-"));
  t.after(() => fs.rmSync(cwd, { recursive: true }));
  fs.writeFileSync(path.join(cwd, "design.tokens.json"), JSON.stringify(source));
  execFileSync(process.execPath, [path.join(root, "scripts/build-tokens.mjs")], { cwd, stdio: "pipe" });
  return (file) => fs.readFileSync(path.join(cwd, file), "utf-8");
}

test("a changed field token reaches the web stylesheet under its canonical name", (t) => {
  const changed = structuredClone(tokens);
  changed.fields.cream.$value = "#123456";
  const read = buildTokens(t, changed);

  assert.match(read("packages/web/src/tokens.generated.css"), /:root \{[^}]*--color-field-cream: #123456;/);
  assert.match(read("packages/common/src/theme-tokens.generated.ts"), /"--color-field-cream"/);
  assert.match(read("docs/design/LIVING_DESIGN_SYSTEM.md"), /`--color-field-cream` \| `#123456`/);
});

test("the committed web stylesheet matches design.tokens.json", (t) => {
  const file = "packages/web/src/tokens.generated.css";
  assert.equal(fs.readFileSync(path.join(root, file), "utf-8"), buildTokens(t, tokens)(file));
});

test("Raz and Zoo have the same colours in the stylesheet and in design.tokens.json", () => {
  const css = fs.readFileSync(path.join(root, "packages/web/src/index.css"), "utf-8");
  for (const [key, { $value }] of Object.entries(tokens.figure)) {
    const name = ["raz", "zoo"].includes(key) ? `--${key}` : `--figure-${key}`;
    assert.deepEqual([...css.matchAll(new RegExp(`${name}: ([^;]+);`, "g"))].map(([, value]) => value), [$value], name);
  }
});
