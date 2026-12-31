import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { inlinedCharacterArt, measureJoin } from '../bundle-budget.test.mjs';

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

test('keeps the large groups of character art out of the scripts', async (t) => {
  const root = mkdtempSync(path.join(projectRoot, '.bundle-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const art = path.join(webDir, 'src/assets/rz');
  const groups = ['avatar', 'crest', 'power', 'recap', 'team', 'trophy', 'world'];
  const drawings = [...groups, 'full'].map((group) => {
    // The smallest drawing would be the first one that Vite embeds.
    const [file] = readdirSync(path.join(art, group)).sort((a, b) =>
      statSync(path.join(art, group, a)).size - statSync(path.join(art, group, b)).size);
    return path.join(art, group, file);
  });
  writeFileSync(path.join(root, 'index.html'), '<script type="module" src="/main.js"></script>');
  writeFileSync(path.join(root, 'main.js'),
    `${drawings.map((file, i) => `import a${i} from ${JSON.stringify(file)};`).join('\n')}\nconsole.log(${drawings.map((_, i) => `a${i}`)});`);

  const { build, loadConfigFromFile } = await import(pathToFileURL(webRequire.resolve('vite')).href);
  const { config } = await loadConfigFromFile(
    { command: 'build', mode: 'production' }, path.join(webDir, 'vite.config.ts'), webDir,
  );
  const bundle = (assetsInlineLimit) => build({
    root, configFile: false, envFile: false, logLevel: 'silent', build: { assetsInlineLimit },
  });
  const assets = path.join(root, 'dist/assets');

  await bundle(config.build.assetsInlineLimit);
  assert.deepEqual(readdirSync(assets).filter((name) => name.endsWith('.svg')).map((name) => name.split('-')[1]).sort(), groups);
  assert.deepEqual(inlinedCharacterArt(path.join(root, 'dist')), []);

  // Without the rule, the check of the real build must notice the embedded files.
  await bundle(undefined);
  assert.notDeepEqual(inlinedCharacterArt(path.join(root, 'dist')), []);
});
