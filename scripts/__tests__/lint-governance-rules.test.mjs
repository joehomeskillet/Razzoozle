// Tests for scripts/lint-governance-rules.mjs.
//
// Three pure-function tests for findContrastViolations(code). The detector
// is element-level, not file-level: two tokens appearing anywhere in the
// same string on DIFFERENT elements must NOT trigger a violation. They
// must be in the same className attribute value (same JSX element).
//
// Real bug being prevented: Powerup vote dialog rendered three blank
// boxes because --game-fg and --surface are both white in the default
// theme (audit discovered 2026-08-04; sweep is a separate task).
//
// Run: node --test scripts/__tests__/lint-governance-rules.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

import { findContrastViolations, isInsidePortalBlock, isReportableContrastScope } from "../lint-governance-rules.mjs";

const SURFACE_BRACKET = "bg-[var(--surface)]";
const FG_BRACKET = "text-[var(--game-fg)]";
const FG_BRACKET_COLOR = "text-[color:var(--game-fg)]";

test("POSITIVE: className combining bg-[var(--surface)] + text-[color:var(--game-fg)] on one element is flagged", () => {
  const code = `
    export function VoteChip({ label }: { label: string }) {
      return (
        <div
          className="flex items-center gap-2 ${SURFACE_BRACKET} px-4 py-2 ${FG_BRACKET_COLOR} shadow-sm"
        >
          {label}
        </div>
      );
    }
  `;
  const violations = findContrastViolations(code);
  assert.equal(violations.length, 1, `expected 1 violation, got ${violations.length}`);
  assert.equal(violations[0].surfaceToken, SURFACE_BRACKET);
  assert.equal(violations[0].gameFgToken, FG_BRACKET_COLOR);
  assert.ok(typeof violations[0].line === "number" && violations[0].line > 0);
});

test("NEGATIVE: same tokens on DIFFERENT elements in the same string are NOT flagged (element-scoping, not file-scoping)", () => {
  const code = `
    export function Layout({ title }: { title: string }) {
      return (
        <div>
          <div className="${SURFACE_BRACKET} px-4 py-2">wrapper surface</div>
          <span className="${FG_BRACKET} text-sm">{title}</span>
        </div>
      );
    }
  `;
  const violations = findContrastViolations(code);
  assert.deepEqual(
    violations,
    [],
    `expected zero violations (tokens live on separate elements), got ${JSON.stringify(violations)}`,
  );
});

test("POSITIVE variant: bg-[var(--surface)] + text-[var(--game-fg)] (non-color: bracket variant) on one element is flagged", () => {
  const code = `
    export function Hud({ count }: { count: number }) {
      return (
        <div className="${SURFACE_BRACKET} px-4 py-2 ${FG_BRACKET}">count={count}</div>
      );
    }
  `;
  const violations = findContrastViolations(code);
  assert.equal(violations.length, 1, `expected 1 violation, got ${violations.length}`);
  assert.equal(violations[0].surfaceToken, SURFACE_BRACKET);
  assert.equal(violations[0].gameFgToken, FG_BRACKET);
});

test("isInsidePortalBlock: true for a line between a Portal open and close tag, false for a line after the close tag", () => {
  // Layout (1-based):
  //   1: <empty due to leading \n>
  //   2: <AlertDialog.Portal>
  //   3:   <div className="bg-[var(--surface)] text-[var(--game-fg)]">inside portal</div>
  //   4: </AlertDialog.Portal>
  //   5: <div className="bg-[var(--surface)] text-[var(--game-fg)]">outside portal</div>
  const code = [
    "",
    "<AlertDialog.Portal>",
    `  <div className="${SURFACE_BRACKET} ${FG_BRACKET}">inside portal</div>`,
    "</AlertDialog.Portal>",
    `<div className="${SURFACE_BRACKET} ${FG_BRACKET}">outside portal</div>`,
  ].join("\n");
  assert.equal(isInsidePortalBlock(code, 3), true, "line 3 sits inside the Portal block");
  assert.equal(isInsidePortalBlock(code, 5), false, "line 5 sits after the Portal close tag");
});

test("isReportableContrastScope: true for a join-prefixed file path regardless of code content", () => {
  const code = `<div className="${SURFACE_BRACKET} ${FG_BRACKET}">anything</div>`;
  assert.equal(
    isReportableContrastScope(
      "packages/web/src/features/game/components/join/PlayerNameSelect.tsx",
      code,
      1,
    ),
    true,
    "any line in a join-prefixed file is reportable — the entire route never inherits the dark-ink override",
  );
});

test("isReportableContrastScope: false for a non-matching file path with no portal wrapping the given line", () => {
  const code = [
    "<section>",
    `  <div className="${SURFACE_BRACKET} ${FG_BRACKET}">no portal here</div>`,
    "</section>",
  ].join("\n");
  assert.equal(
    isReportableContrastScope(
      "packages/web/src/features/game/components/GameWrapper/GameWrapper.tsx",
      code,
      2,
    ),
    false,
    "GameWrapper.tsx renders under its own --game-fg override — no portal wraps line 2",
  );
});

test("isReportableContrastScope: true for a non-matching file path when a portal in the code wraps the given line", () => {
  // Same non-matching path as the previous test — file is rendered under
  // GameWrapper/SoloShell — but line 3 sits inside an AlertDialog.Portal
  // block, which mounts to document.body and escapes the ancestor
  // --game-fg inline override. Must be reportable.
  const code = [
    "<section>",
    "<AlertDialog.Portal>",
    `  <div className="${SURFACE_BRACKET} ${FG_BRACKET}">escapes to body</div>`,
    "</AlertDialog.Portal>",
    "</section>",
  ].join("\n");
  assert.equal(
    isReportableContrastScope(
      "packages/web/src/features/game/components/states/Room.tsx",
      code,
      3,
    ),
    true,
    "even a GameWrapper/SoloShell-mounted file becomes reportable when a Portal wraps the line",
  );
});
