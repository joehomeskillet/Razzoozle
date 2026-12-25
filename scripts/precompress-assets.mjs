import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";

// Run after building dist, including for assets mounted outside the image.
const assetsDir = join(process.argv[2] ?? "packages/web/dist", "assets");
const compressedExtensions = new Set([".js", ".css", ".svg"]);
const stagingDir = mkdtempSync(join(assetsDir, ".precompress-"));

try {
  for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !compressedExtensions.has(extname(entry.name))) continue;

    const original = readFileSync(join(assetsDir, entry.name));
    for (const [suffix, compress] of [["br", brotliCompressSync], ["gz", gzipSync]]) {
      const filename = `${entry.name}.${suffix}`;
      const stagedPath = join(stagingDir, filename);
      writeFileSync(stagedPath, compress(original));
      renameSync(stagedPath, join(assetsDir, filename));
    }
  }
} finally {
  rmSync(stagingDir, { recursive: true, force: true });
}
