#!/usr/bin/env node
/**
 * Copies the drawings of Raz and Zoo that the app uses out of the character
 * package and cleans them. Run it again when the package changes:
 *
 *   node scripts/prepare-character-art.mjs <package> packages/web/src/assets/rz
 *   node scripts/prepare-character-art.mjs <package> packages/web/src/assets/rz --trophies
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GROUPS = ["raz", "zoo", "duo", "full", "story", "avatar", "team", "crest", "trophy", "recap", "power", "world"];
// There is no such achievement any more.
const RETIRED = "trophy/perfect_round";

// Four-pointed stars mark AI functions in our interface. The package draws them
// with these three paths only. Five-pointed stars, rays and confetti stay.
const STARS = [
  "M0 -22C3 -5 5 -3 22 0C5 3 3 5 0 22C-3 5 -5 3 -22 0C-5 -3 -3 -5 0 -22Z",
  "M0 -1Q0.13 -0.13 1 0Q.13 .13 0 1Q-.13 .13 -1 0Q-.13 -.13 0 -1Z",
  "M0 -1Q.12 -.12 1 0Q.12 .12 0 1Q-.12 .12 -1 0Q-.12 -.12 0 -1Z",
];
const CREAM = "#FFF3D5";
const INK = "#0D3046";
const FOAM = "#CBE0E9"; // --schaum, the light line on dark grounds
const TROPHY_BODY = /<(?:path|rect)\b(?=[^>]* (?:fill|stroke)="(?:#2AB6B1|#FF9A49|#A3B3BC)")[^>]*\/>/gu;
const TROPHY_FIELD = /<g data-rz-part="tier"><rect [^>]*\/><\/g>/u;
const TROPHY_TIERS = ["bronze", "silver", "gold", "diamant"];

const removeAll = (svg, pattern) => {
  const rest = svg.replace(pattern, "");
  return rest === svg ? svg : removeAll(rest, pattern);
};
const removeEmptyGroups = (svg) => removeAll(svg, /<g(?: [^>]*)?>\s*<\/g>\s*/gu);

/** Changes the element that draws `d` (a whole path or its start) and stops if the package no longer has it. */
function changePath(svg, d, change) {
  let found = false;
  const changed = svg.replace(/<path d="([^"]*)"[^>]*\/>/gu, (tag, own) => {
    if (!own.startsWith(d)) return tag;
    found = true;
    return change(tag);
  });
  if (!found) throw new Error(`The path ${d} is missing`);
  return changed;
}

function clean(svg) {
  let art = svg
    .replace(/<title>[^<]*<\/title>\s*/u, "")
    .replace(/<svg [^>]*>/u, (tag) => tag.replace(/ (?:width|height|role|aria-label)="[^"]*"/gu, ""))
    .replace(/<path d="([^"]*)"[^>]*\/>/gu, (tag, d) => (STARS.includes(d) ? "" : tag));
  art = removeEmptyGroups(art);
  // Each class of a gesture has one line of keyframes and one that plays them.
  return art.replace(/^@(?:keyframes |media [^{]*\{\.)(rz3-[\w-]+)\{.*\n/gmu, (line, name) => (art.includes(`class="${name}"`) ? line : ""));
}

/** The head as one cream shape with a wide line, behind the head itself, so that it stands on every team colour. */
function outline(svg) {
  return svg.replace(/(<svg [^>]*>\s*)([^]*)(<\/svg>)/u, (_, open, head, close) => {
    const eyes = /<g [^>]*data-rz-(?:iris|gaze|eye)=[^>]*>(?:<(?!\/?g\b)[^>]*>|\s)*<\/g>\s*/gu;
    const shape = removeEmptyGroups(removeAll(head, eyes)).replace(/ (?:fill|stroke[a-z-]*|data-rz-[a-z]+)="[^"]*"/gu, "");
    return `${open}<g fill="${CREAM}" stroke="${CREAM}" stroke-width="22" stroke-linejoin="round">${shape.trim()}</g>\n${head}${close}`;
  });
}

const fillWith = (token) => (tag) => tag.replace(/fill="([^"]*)"/u, `fill="var(${token}, $1)"`);

const changes = {
  "crest/": (svg) => [["M-128 -129", "--crest-dark"], ["M-120 -91", "--crest-light"], ["M-119 -42", "--crest"]]
    .reduce((art, [d, token]) => changePath(art, d, fillWith(token)), svg),
  "recap/": (svg) => svg.replace(/viewBox="[^"]*"/u, 'viewBox="30 27 310 310"'), // Only stars stood in the margin.
  "team/": outline,
};

function removeTrophyEyes(svg) {
  const start = svg.indexOf('<g data-rz-part="eyes">');
  if (start === -1) throw new Error("The trophy is missing its eye group");
  let depth = 0;
  for (const tag of svg.slice(start).matchAll(/<\/?g\b[^>]*>/gu)) {
    depth += tag[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return svg.slice(0, start) + svg.slice(start + tag.index + tag[0].length);
  }
  throw new Error("The trophy eye group is not closed");
}

/** The cleaned files of one drawing, by `<group>/<key>`. */
export function prepareArt(id, source) {
  let svg = clean(source);
  for (const [prefix, change] of Object.entries(changes)) {
    if (id.startsWith(prefix)) svg = change(svg);
  }
  if (/<(?:title|script|image|use|foreignObject)\b|\s(?:id|role|on\w+|aria-\w+|(?:xlink:)?href)=|url\(/u.test(svg)) {
    throw new Error(`${id} has content that must not reach the app`);
  }
  const files = { [id]: svg };
  if (id === "story/offline") {
    files["story/offline-light"] = changePath(svg, "M-306 343", (tag) => tag.replace(INK, FOAM));
  }
  if (id.startsWith("trophy/")) {
    const field = svg.match(TROPHY_FIELD)?.[0];
    if (field) {
      const marks = svg.match(/<g data-rz-part="marks">([^<]*(?:<rect [^>]*\/>\s*)+)<\/g>/u)?.[1];
      const tier = marks && TROPHY_TIERS[(marks.match(/<rect\b/gu)?.length ?? 0) - 1];
      if (!tier) throw new Error(`${id} has no valid tier marks`);
      const locked = id.endsWith("-locked");
      // Keep the palette of the approved drawing available separately so the
      // school can colour the field without tinting the figure or the object.
      files[`trophy/field-${locked ? "locked" : tier}`] =
        `${svg.match(/<svg [^>]*>/u)[0]}\n${field}\n</svg>\n`;
      files[id] = svg.replace(field, "");
      files[`${id}-plain`] = removeEmptyGroups(removeTrophyEyes(files[id]).replace(TROPHY_BODY, ""));
    } else if (id === "trophy/speed_demon") {
      // Legacy source packages drew a mouth on Raz.
      files[id] = changePath(svg, "M-13 25Q0 36 14 23", () => "");
    }
  }
  return files;
}

function main([source, target, mode]) {
  if (!source || !target) {
    console.error("Usage: node scripts/prepare-character-art.mjs <package> <target> [--trophies]");
    process.exit(1);
  }
  const list = (dir) => fs.readdirSync(path.join(source, dir)).filter((name) => name.endsWith(".svg"))
    .map((name) => path.join(dir, name));
  const legacy = () => [
    ...GROUPS.flatMap((group) => list(`svg/${group}`).map((file) => [`${group}/${path.basename(file, ".svg")}`, file])),
    ["live/chart", "svg/live/chart.svg"],
    ...list("animation/svg").map((file) => [`gesture/${path.basename(file, ".svg")}`, file]),
  ].filter(([id]) => id !== RETIRED);

  const modern = fs.existsSync(path.join(source, "svg/trophy-neu"));
  const key = (file) => path.basename(file, ".svg");
  const trophies = () => [
    ...list("svg/trophy-neu").map((file) => [`trophy/${key(file)}`, file]),
    ...list("svg/trophy-neu/offen").map((file) => [`trophy/${key(file)}-locked`, file]),
    ...list("svg/zeichen").map((file) => [`zeichen/${key(file)}`, file]),
    ...list("svg/zeichen/form").map((file) => [`zeichen/form-${key(file)}`, file]),
  ];
  const drawings = mode === "--trophies" ? trophies() : modern
    ? [...legacy().filter(([id]) => !id.startsWith("trophy/")), ...trophies()]
    : legacy();

  const files = new Map();
  for (const [id, file] of drawings) {
    for (const [name, svg] of Object.entries(prepareArt(id, fs.readFileSync(path.join(source, file), "utf8")))) {
      if (files.has(name) && files.get(name) !== svg) throw new Error(`Conflicting artwork for ${name}`);
      files.set(name, svg);
    }
  }
  for (const [name, svg] of files) {
    const [group, key] = name.split("/");
    fs.mkdirSync(path.join(target, group), { recursive: true });
    fs.writeFileSync(path.join(target, group, `rz-${group}-${key}.svg`), svg);
  }
  console.log(`${files.size} drawings in ${target}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
