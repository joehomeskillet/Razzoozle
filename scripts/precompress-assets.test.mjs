import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

test("precompresses top-level JS, CSS and SVG assets alongside their originals", () => {
  const script = fileURLToPath(new URL("./precompress-assets.mjs", import.meta.url));
  const dist = mkdtempSync(join(dirname(script), ".precompress-test-"));

  try {
    const assets = join(dist, "assets");
    const originals = ["game.js", "game.css", "icon.svg"];
    mkdirSync(join(assets, "nested"), { recursive: true });
    for (const filename of [...originals, "sound.mp3", "nested/other.js"]) {
      writeFileSync(join(assets, filename), filename);
    }

    for (const filename of originals) {
      writeFileSync(join(assets, `${filename}.br`), "stale");
      writeFileSync(join(assets, `${filename}.gz`), "stale");
    }
    execFileSync(process.execPath, [script, dist]);

    for (const filename of originals) {
      const filepath = join(assets, filename);
      const original = readFileSync(filepath);
      assert.equal(original.toString(), filename);
      assert.deepEqual(brotliDecompressSync(readFileSync(`${filepath}.br`)), original);
      assert.deepEqual(gunzipSync(readFileSync(`${filepath}.gz`)), original);
    }
    assert.deepEqual(readdirSync(assets).sort(), [
      ...originals.flatMap((filename) => [filename, `${filename}.br`, `${filename}.gz`]),
      "nested",
      "sound.mp3",
    ].sort());
    assert.deepEqual(readdirSync(join(assets, "nested")), ["other.js"]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
