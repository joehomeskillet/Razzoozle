// Tests for scripts/lint-color-classes.mjs.
//
// Real bug being prevented: `text-ink`, `bg-surface-2` and `bg-color-field-cream`
// were used all over the app while Tailwind generated no CSS for them.
//
// Run: node --test scripts/__tests__/lint-color-classes.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { extractLiterals, findDeadClasses, findDeadClassesInCss } from "../lint-color-classes.mjs";

const indexCss = fs.readFileSync(
  new URL("../../packages/web/src/index.css", import.meta.url),
  "utf-8",
);

test("the mapped token classes generate CSS from the real index.css", async () => {
  const dead = await findDeadClasses(indexCss, new Set([
    "bg-field-cream", "text-field-ink", "bg-brand-primary", "hover:bg-brand-primary/90",
    "text-brand-accent", "text-ink", "text-ink-muted", "text-ink-medium", "text-ink-subtle",
    "text-ink-faint", "bg-surface", "bg-surface-1", "bg-surface-2", "bg-surface-3",
    "bg-surface-4", "bg-surface-5", "border-line", "divide-line", "border-hairline",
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

test("a token that refers to itself leaves its class without effect", async () => {
  const cyclic = indexCss.replace(
    '@import "./tokens.generated.css";',
    ":root { --color-field-cream: var(--color-field-cream); --color-field-ink: currentColor; }",
  );
  assert.notEqual(cyclic, indexCss);
  // apply.ts names the property too, but only sets it for themes that define it.
  const dead = await findDeadClasses(cyclic, new Set(["bg-field-cream", "text-field-ink"]), new Set(["--color-field-cream"]));
  assert.deepEqual([...dead], [["bg-field-cream", "--color-field-cream refers to itself"]]);
});

test("undeclared references are found in shorthand classes and behind tokens", async () => {
  const names = new Set(["bg-(--audit-unknown)", "bg-(--surface)", "hover:ring-(--audit-unknown)/50", "text-ink"]);
  const css = indexCss.replace("--color-ink: var(--ink);", "--color-ink: var(--audit-typo);");
  assert.deepEqual([...(await findDeadClasses(css, names))], [
    ["bg-(--audit-unknown)", "--audit-unknown is not declared"],
    ["hover:ring-(--audit-unknown)/50", "--audit-unknown is not declared"],
    ["text-ink", "--audit-typo is not declared"],
  ]);
});

test("minified build CSS is checked as it is, without recompiling", () => {
  const css =
    ":root{--ink:#111;--loop:var(--loop)}.text-ink,.hover\\:text-ink:hover{color:var(--ink)}" +
    "@media (min-width:96rem){.\\32 xl\\:text-ink{color:var(--ink)}}.bg-loop{background:var(--loop)}";
  const names = new Set(["text-ink", "hover:text-ink", "2xl:text-ink", "bg-loop", "bg-surface-2"]);
  assert.deepEqual([...findDeadClassesInCss(css, names)], [
    ["bg-loop", "--loop refers to itself"],
    ["bg-surface-2", "no CSS generated"],
  ]);
});

test("a class that a selector only excludes or tests for has no effect of its own", () => {
  const css =
    ".tile:not(.bg-typo){background:blue}.card:has(.bg-probe){background:blue}" +
    ".tile:not(.x):is(.bg-tile,.bg-card){background:blue}:where(.divide-line>:not(:last-child)){border-color:red}" +
    "@keyframes fade{12.5%{color:red}}";
  const names = new Set(["bg-typo", "bg-probe", "bg-tile", "bg-card", "divide-line"]);
  assert.deepEqual([...findDeadClassesInCss(css, names)], [
    ["bg-typo", "no CSS generated"],
    ["bg-probe", "no CSS generated"],
  ]);
});

test("classes are read from string literals, not from comments or incomplete fragments", () => {
  const code = [
    "// text-comment",
    'const a = <p className="flex hover:bg-surface-3 text-ink" />',
    `const b = \`border-line bg-answer-\${n} text-ink-muted\``,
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
