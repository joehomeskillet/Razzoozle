import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { measureJoin } from '../bundle-budget.test.mjs';

const projectRoot = path.resolve(import.meta.dirname, '../..');
const webDir = path.join(projectRoot, 'packages/web');
const webRequire = createRequire(path.join(webDir, 'package.json'));

test('names the source of a forbidden import bundled into the join chunk', async (t) => {
  const root = mkdtempSync(path.join(projectRoot, '.bundle-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entry = path.join(root, 'join.js');
  writeFileSync(path.join(root, 'index.html'), '<script type="module" src="/join.js"></script>');
  writeFileSync(entry, "import { string } from 'zod'; console.log(string().parse(location.search));");

  const { build, loadConfigFromFile } = await import(pathToFileURL(webRequire.resolve('vite')).href);
  const { config } = await loadConfigFromFile(
    { command: 'build', mode: 'production' }, path.join(webDir, 'vite.config.ts'), webDir,
  );
  const vendorReport = config.plugins.find(({ name }) => name === 'record-join-vendors');
  assert(vendorReport);
  await build({
    root,
    configFile: false,
    envFile: false,
    logLevel: 'silent',
    plugins: [vendorReport],
    resolve: { alias: { zod: webRequire.resolve('zod') } },
    build: { manifest: true },
  });

  const dist = path.join(root, 'dist');
  const manifest = JSON.parse(readFileSync(path.join(dist, '.vite/manifest.json'), 'utf8'));
  const report = JSON.parse(readFileSync(path.join(dist, '.vite/join-vendors.json'), 'utf8'));
  assert(report.packages[manifest['index.html'].file]?.includes('zod'), 'zod must share the join chunk');
  assert.throws(() => measureJoin(manifest, dist), (error) => {
    assert.match(error.message, /Forbidden code in the static join path/u);
    assert(error.message.includes(`imported by ${path.relative(projectRoot, entry)}`), error.message);
    return true;
  });
});
