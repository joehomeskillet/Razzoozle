// Tests for scripts/lint-color-classes.mjs.
//
// Real bug being prevented: `text-ink`, `bg-surface-2` and `bg-color-field-cream`
// were used all over the app while Tailwind generated no CSS for them.
//
// Run: node --test scripts/__tests__/lint-color-classes.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { extractLiterals, findDeadClasses } from "../lint-color-classes.mjs";

const indexCss = fs.readFileSync(
  new URL("../../packages/web/src/index.css", import.meta.url),
  "utf-8",
);

test("the mapped token classes generate CSS from the real index.css", async () => {
  const dead = await findDeadClasses(indexCss, new Set([
    "bg-field-cream", "text-field-ink", "bg-brand-primary", "hover:bg-brand-primary/90",
    "text-brand-accent", "text-ink", "text-ink-muted", "text-ink-medium", "text-ink-subtle",
    "text-ink-faint", "bg-surface", "bg-surface-1", "bg-surface-2", "bg-surface-3",
    "bg-surface-4", "bg-surface-5", "border-line", "divide-line",
  ]));
  assert.deepEqual([...dead], []);
});

test("a token outside the --color-* namespace yields a class without CSS", async () => {
  const names = new Set(["text-ink", "hover:text-ink/50", "bg-white"]);
  const dead = await findDeadClasses('@import "tailwindcss"; @theme { --ink: #111827; }', names);
  assert.deepEqual([...dead], [
    ["text-ink", "no CSS generated"],
    ["hover:text-ink/50", "no CSS generated"],
  ]);

  const live = await findDeadClasses('@import "tailwindcss"; @theme { --color-ink: #111827; }', names);
  assert.deepEqual([...live], []);
});

test("an arbitrary class reading an undeclared property is reported", async () => {
  const dead = await findDeadClasses(indexCss, new Set([
    "text-[var(--state-wrong)]",
    "text-[var(--set-from-js)]",
    "text-[var(--with-fallback,red)]",
    "text-[var(--state-error)]",
  ]), new Set(["--set-from-js"]));
  assert.deepEqual([...dead], [["text-[var(--state-error)]", "--state-error is not declared"]]);
});

test("classes are read from string literals, not from comments or incomplete fragments", () => {
  const code = [
    "// text-comment",
    'const a = <p className="flex hover:bg-surface-3 text-ink" />',
    "const b = `border-line bg-answer-${n} text-ink-muted`",
    'const type = "fill-blank"',
    'const style = { "--set-from-js": 1 }',
  ].join("\n");
  const { classes, properties } = extractLiterals(code, "sample.tsx");
  assert.deepEqual(classes, [
    { name: "hover:bg-surface-3", line: 2 },
    { name: "text-ink", line: 2 },
    { name: "border-line", line: 3 },
    { name: "text-ink-muted", line: 3 },
  ]);
  assert.deepEqual(properties, ["--set-from-js"]);
});
