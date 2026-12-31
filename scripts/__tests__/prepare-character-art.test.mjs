// Tests for scripts/prepare-character-art.mjs.
//
// Real risk: the package brings German titles, fixed sizes and the four-pointed
// stars that stand for AI functions in our interface.
//
// Run: node --test scripts/__tests__/prepare-character-art.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareArt } from "../prepare-character-art.mjs";

const star = "M0 -22C3 -5 5 -3 22 0C5 3 3 5 0 22C-3 5 -5 3 -22 0C-5 -3 -3 -5 0 -22Z";
const avatarStar = "M0 -1Q0.13 -0.13 1 0Q.13 .13 0 1Q-.13 .13 -1 0Q-.13 -.13 0 -1Z";
const ray = '<path d="M-5 -6L-9 -42H9L5 -6Z" fill="#FFCA3D" />';
const picture = (content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 390" width="360" height="390" role="img" aria-label="Titel" data-rz-character="raz">\n<title>Titel</title>\n${content}\n</svg>\n`;

test("removes title, label, role and size, keeps the viewBox and the size of shapes", () => {
  const { "raz/wink": art } = prepareArt("raz/wink", picture('<rect width="12" height="8"/>'));
  assert.equal(art, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 390" data-rz-character="raz">\n<rect width="12" height="8"/>\n</svg>\n');
});

test("removes four-pointed stars of every size and colour with their empty groups, keeps the rays", () => {
  const { "recap/streak": art } = prepareArt("recap/streak", picture(
    `<g data-rz-part="glints"><g transform="scale(0.7)"><path d="${star}" fill="#91E2D0" /></g>\n<g><path d="${avatarStar}" fill="#FFFEF7" /></g>\n</g>${ray}`));
  assert.equal(art.includes("glints"), false);
  assert.equal(art.includes(star) || art.includes(avatarStar), false);
  assert(art.includes(ray));
});

test("removes the keyframes that only moved a star", () => {
  const rule = (name) => `@keyframes ${name}{0%{opacity:0}}\n@media (prefers-reduced-motion:no-preference){.${name}{animation:${name} 1s 1 both}}\n`;
  const { "gesture/jump": art } = prepareArt("gesture/jump", picture(
    `<style>\n${rule("rz3-jump-star")}${rule("rz3-jump-arm")}</style><g class="rz3-jump-star"><path d="${star}" fill="#FFCA3D" /></g><g class="rz3-jump-arm">${ray}</g>`));
  assert.equal(art.includes("rz3-jump-star"), false);
  assert(art.includes(rule("rz3-jump-arm")));
});

test("puts a cream outline without eyes behind a team head", () => {
  const eyes = '<g data-rz-part="eyes"><g data-rz-eye=""><circle r="35" fill="#FFF3D5"/><g data-rz-gaze=""><g data-rz-iris=""><circle r="21.5" fill="#FFCA3D"/></g></g></g></g>';
  const head = '<path d="M0 -73Z" fill="#FF7945" stroke="#0D3046" stroke-width="6" stroke-linejoin="round"/>';
  const { "team/red": art } = prepareArt("team/red", picture(`<g data-rz-part="animal"><g transform="scale(1.07)">${head}${eyes}</g></g>`));
  const [outline, animal] = art.split('<g data-rz-part="animal">');
  assert.match(outline, /<g fill="#FFF3D5" stroke="#FFF3D5" stroke-width="22" stroke-linejoin="round"><g><g transform="scale\(1\.07\)"><path d="M0 -73Z"\/><\/g><\/g><\/g>/);
  assert.equal(outline.includes("<circle"), false);
  assert(animal.includes(head) && animal.includes(eyes));
});

test("lets the shield of a crest follow the team tokens", () => {
  const shield = (d, colour) => `<path d="${d}" fill="${colour}" />`;
  const { "crest/red": art } = prepareArt("crest/red", picture(
    shield("M-128 -129Q0 -171 128 -129Z", "#B2353D") + shield("M-120 -91L0 -129Z", "#FF714D") + shield("M-119 -42L0 -108Z", "#B2353D")));
  assert.deepEqual(art.match(/fill="[^"]+"/g), [
    'fill="var(--crest-dark, #B2353D)"', 'fill="var(--crest-light, #FF714D)"', 'fill="var(--crest, #B2353D)"',
  ]);
});

test("draws the cable of the broken connection light for dark grounds", () => {
  const cable = '<path d="M-306 343Q-280 249 -118 249H-91M306 343Q280 249 118 249H91" fill="none" stroke="#0D3046"/>';
  const art = prepareArt("story/offline", picture(cable));
  assert(art["story/offline"].includes(cable));
  assert(art["story/offline-light"].includes(cable.replace("#0D3046", "#CBE0E9")));
});

test("closes the margin that the stars of a recap drawing leave behind", () => {
  assert.match(prepareArt("recap/streak", picture(ray))["recap/streak"], /viewBox="30 27 310 310"/);
});

test("takes the mouth off the speed medal", () => {
  const mouth = '<path d="M-13 25Q0 36 14 23" fill="none" stroke="#FFF3D5" stroke-width="5"/>';
  assert.equal(prepareArt("trophy/speed_demon", picture(ray + mouth))["trophy/speed_demon"].includes("M-13 25"), false);
});

test("separates a trophy field and strips figures without touching the object and tier squares", () => {
  const field = '<g data-rz-part="tier"><rect width="256" height="256" fill="#EDAB00"/></g>';
  const eyes = '<g data-rz-part="eyes"><g><circle r="35" fill="#FFF3D5"/></g></g>';
  const body = '<path d="M0 0H30V30H0Z" fill="#FF9A49"/>';
  const object = '<path d="M0 0H10V10H0Z" fill="#0D3046"/>';
  const marks = '<g data-rz-part="marks"><rect x="1"/><rect x="2"/><rect x="3"/></g>';
  const files = prepareArt("trophy/streak_5", picture(`${field}${body}${eyes}${object}${marks}`));
  assert.ok(files["trophy/field-gold"].includes(field));
  assert.ok(files["trophy/streak_5"].includes(`${body}${eyes}${object}${marks}`));
  assert.equal(files["trophy/streak_5-plain"], prepareArt("raz/wink", picture(`${object}${marks}`))["raz/wink"]);
});

test("stops when the package has changed or brings active content", () => {
  assert.throws(() => prepareArt("trophy/speed_demon", picture(ray)), /M-13 25/);
  for (const content of ["<script/>", '<g id="a"/>', '<path fill="url(#a)"/>', '<image href="https://example.org/a.png"/>', '<g onload="x"/>']) {
    assert.throws(() => prepareArt("raz/wink", picture(content)), /raz\/wink/, content);
  }
});
