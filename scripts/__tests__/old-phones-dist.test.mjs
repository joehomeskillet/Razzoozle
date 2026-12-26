// Verifies built web CSS and JS in packages/web/dist against Chrome 100 and Safari 16.0 compatibility.
//
// Run: node --test scripts/__tests__/old-phones-dist.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { verifyOldPhoneCss, verifyOldPhoneJs, verifyOldPhones } from "../bundle-budget.test.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const distDir = path.join(root, "packages/web/dist");

test("built packages/web/dist CSS and JS have no unbacked Chrome 100 / Safari 16.0 incompatibilities", () => {
  assert(fs.existsSync(path.join(distDir, "assets")), "Missing packages/web/dist; build @razzoozle/web first");
  verifyOldPhones(distDir);
});

test("verifyOldPhoneCss rejects unbacked :has, safe center, lh, cqw, dvh, oklab gradients, standalone rotate/scale, and opaque color-mix fallbacks", () => {
  const baseH = "@supports not (height:100dvh){.h-dvh{height:100vh}}";
  assert.ok(verifyOldPhoneCss(`${baseH}.a:has(.b){color:red}`).length > 0);
  assert.ok(verifyOldPhoneCss(`${baseH}@media (not (min-height:40rem)) and (min-width:30rem){.a{color:red}}`).length > 0);
  assert.equal(verifyOldPhoneCss(`${baseH}@media not all and (min-height:40rem){@media (min-width:30rem){.a{color:red}}}`).length, 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.a{justify-content:safe center}`).length > 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.a{max-height:5lh}`).length > 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.a{font-size:34cqw}`).length > 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.a{max-height:92svh}`).length > 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.bg-gradient-r{--tw-gradient-position:to right in oklab}`).length > 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.a{rotate:-90deg}`).length > 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.ring-2{box-shadow:var(--tw-ring-inset,) 0 0 0 2px red}`).length > 0);
  assert.equal(verifyOldPhoneCss(`${baseH}.ring-2{box-shadow:var(--tw-ring-inset, ) 0 0 0 2px red}`).length, 0);
  assert.ok(verifyOldPhoneCss(`${baseH}.bg-rank-up\\/25{background-color:var(--color-rank-up)}@supports (color:color-mix(in lab,red,red)){.bg-rank-up\\/25{background-color:color-mix(in oklab,var(--color-rank-up) 25%,transparent)}}`).length > 0);
});

test("verifyOldPhoneJs rejects unsupported built-ins and unguarded modern Web APIs", () => {
  assert.ok(verifyOldPhoneJs([["assets/app.js", "x.toSorted()"]]).length > 0);
  assert.ok(verifyOldPhoneJs([["assets/app.js", "Array.fromAsync(x)"]]).length > 0);
  assert.ok(verifyOldPhoneJs([["assets/app.js", "Promise.withResolvers()"]]).length > 0);
  assert.ok(verifyOldPhoneJs([["assets/app.js", "URL.canParse(u)"]]).length > 0);
  assert.ok(verifyOldPhoneJs([["assets/app.js", "document.startViewTransition(fn)"]]).length > 0);
  assert.ok(verifyOldPhoneJs([["assets/app.js", "new OffscreenCanvas(1,1)"]]).length > 0);
});
