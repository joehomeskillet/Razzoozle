#!/usr/bin/env node

/**
 * Bundle Budget Test - PERF-002
 *
 * Validates web bundle size against baseline measurements.
 * Reads baseline from docs/perf/web-bundle-baseline.json
 * Optionally runs pnpm build in packages/web (or skips with --no-build)
 * Measures the join page, DiceBear chunks and the generated service worker's precache
 * Compares against baseline + tolerance, exits 1 if over budget
 * Checks the built assets for syntax that old phones cannot read
 *
 * Usage:
 *   node scripts/bundle-budget.test.mjs            # Build, then test
 *   node scripts/bundle-budget.test.mjs --no-build # Skip build, test existing dist/
 */

import fs from 'fs';
import path from 'path';
import assert from 'node:assert/strict';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { runInNewContext } from 'node:vm';
import { gzipSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const baselineJsonPath = path.resolve(projectRoot, 'docs/perf/web-bundle-baseline.json');
const webPackageDir = path.resolve(projectRoot, 'packages/web');
const webDistPath = path.resolve(webPackageDir, 'dist');
const joinRoutes = ['src/pages/(auth)/layout.tsx', 'src/pages/(auth)/index.tsx'];
const playRoutes = [
  'src/pages/party/$gameId.tsx',
  'src/pages/party/manager/$gameId.tsx',
  'src/pages/display/play.tsx',
  'src/pages/satellite/$gameId.tsx',
  'src/pages/quizz/$id/solo.tsx',
  'src/pages/quizz/$id/practice.tsx',
  'src/pages/quizz/$id/assignment.$assignmentId.tsx'
];
const joinBudgetKb = 454.90; // 433.23 KiB measured + 5%, rounded up
const startupNamespaces = ['common', 'errors', 'experience_hud', 'game', 'submit'];

const args = process.argv.slice(2);
const noBuild = args.includes('--no-build');

function exitWithError(code, message) {
  console.error(`❌ ${message}`);
  process.exit(code);
}

function readBaseline() {
  if (!fs.existsSync(baselineJsonPath)) {
    exitWithError(1, `Baseline not found at ${baselineJsonPath}`);
  }

  try {
    const content = fs.readFileSync(baselineJsonPath, 'utf8');
    return JSON.parse(content);
  } catch (error) {
    exitWithError(1, `Failed to parse baseline JSON: ${error.message}`);
  }
}

function buildWebPackage() {
  console.log('Building web package...');

  try {
    // Build from within packages/web using the local pnpm build script
    execSync('pnpm build', {
      cwd: webPackageDir,
      stdio: 'inherit'
    });

    console.log('Build completed successfully');
  } catch (error) {
    exitWithError(1, `Build failed: ${error.message}`);
  }
}

function extractChunkSizes() {
  if (!fs.existsSync(webDistPath)) {
    exitWithError(1, `dist directory not found at ${webDistPath}`);
  }

  try {
    const assetsDir = path.join(webDistPath, 'assets');
    const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.startsWith('dicebear-') && f.endsWith('.js'));

    if (jsFiles.length === 0) {
      exitWithError(1, 'No DiceBear chunks found in dist/assets/.');
    }

    const sizeBytes = jsFiles.reduce((sum, file) => sum + fs.statSync(path.join(assetsDir, file)).size, 0);
    console.log(`Found ${jsFiles.length} DiceBear chunk(s), ${sizeBytes} bytes total`);
    return { dicebearKb: sizeBytes / 1024 };
  } catch (error) {
    exitWithError(1, `Failed to extract chunk sizes: ${error.message}`);
  }
}

function readBuildManifest() {
  return JSON.parse(fs.readFileSync(path.join(webDistPath, '.vite/manifest.json'), 'utf8'));
}

function routeAssets(manifest, routes, inspect) {
  const files = new Set();
  function visit(key, importPath) {
    const chunk = manifest[key];
    assert(chunk, `Missing built chunk ${key}`);
    if (files.has(chunk.file)) return;
    files.add(chunk.file);
    const chain = inspect ? [...importPath, chunk.file] : undefined;
    inspect?.(chunk.file, chain);
    chunk.css?.forEach((file) => files.add(file));
    chunk.imports?.forEach((dependency) => visit(dependency, chain));
  }

  visit('index.html', ['index.html']);
  for (const route of routes) {
    const keys = Object.keys(manifest).filter((key) => key.split('?')[0] === route);
    // A route without a separate manifest entry is bundled into index.html.
    keys.forEach((key) => visit(key, [route]));
  }
  return files;
}

export function measureJoin(manifest, distPath = webDistPath) {
  const { packages, importers } = JSON.parse(fs.readFileSync(path.join(distPath, '.vite/join-vendors.json'), 'utf8'));
  const forbidden = [];
  const files = routeAssets(manifest, joinRoutes, (file, chain) => {
    const names = [...(packages[file] ?? [])];
    if (/^assets\/(?:experience-pixi-|mode-|zod-|configurations-|QuizzEditorShell-|vendor-markdown-)/u.test(file)) names.push(file);
    if (names.length === 0) return;
    // Name the source modules behind each step, so that the import to change is known.
    const trail = chain.map((step, index) => {
      // A package can also share the last chunk with the module that imports it.
      const targets = index + 1 < chain.length ? [chain[index + 1]] : names;
      const modules = targets.flatMap((target) => importers[step]?.[target] ?? []);
      const sources = modules.filter((id) => !id.startsWith('node_modules/'));
      return [step, ...(sources.length ? sources : modules).map((id) => `    imported by ${id}`)].join('\n');
    }).join('\n  -> ');
    forbidden.push(`${names.join(', ')}:\n  ${trail}`);
  });
  assert.equal(forbidden.length, 0, `Forbidden code in the static join path (stage, validation, console or Markdown):\n${forbidden.join('\n')}`);
  files.add('index.html');
  const gzipBytes = (file) => gzipSync(fs.readFileSync(path.join(distPath, file))).length;
  const staticBytes = [...files].reduce((sum, file) => sum + gzipBytes(file), 0);
  console.log(`Join HTML, JS and CSS: ${files.size} files, ${staticBytes} gzip bytes (${(staticBytes / 1024).toFixed(2)} KiB)`);

  const localeBytes = (language) => startupNamespaces.reduce((sum, ns) =>
    sum + gzipBytes(manifest[`src/locales/${language}/${ns}.json`].file), 0);
  const fallbackBytes = localeBytes('en');
  const largestLocale = Math.max(...['de', 'es', 'fr', 'it', 'zh'].map(localeBytes));
  const shellAssets = ['icon.svg', 'favicon-64.png', 'apple-touch-icon.png',
    ...(manifest['index.html'].assets ?? []).filter((file) => /\/rubik-latin-wght-/u.test(file))];
  const totalBytes = staticBytes + fallbackBytes + largestLocale +
    shellAssets.reduce((sum, file) => sum + gzipBytes(file), 0);
  console.log(`Join with startup locale, English fallback, Latin font and icons: ${totalBytes} gzip bytes (${(totalBytes / 1024).toFixed(2)} KiB)`);
  assert(totalBytes <= joinBudgetKb * 1024, `Join route exceeds ${joinBudgetKb} KiB gzip budget`);
  return files;
}

function NetworkFirst(options) { this.options = options; }
function PrecacheFallbackPlugin(options) { this.fallbackURL = options.fallbackURL; }

function measurePrecache() {
  // Execute the built worker and inspect the routes it actually registers with Workbox.
  const entries = new Set();
  const routes = new Map();
  let navigationPreload = false;
  function noop() {}
  function strategy(options) { this.options = options; }
  const define = (_dependencies, register) => register({
    precacheAndRoute: (manifest) => {
      for (const entry of manifest) entries.add(entry.url);
    },
    cleanupOutdatedCaches: noop,
    clientsClaim: noop,
    enable: () => { navigationPreload = true; },
    registerRoute: (match, handler) => routes.set(handler.options.cacheName, { match, handler }),
    NetworkFirst,
    CacheFirst: strategy,
    StaleWhileRevalidate: strategy,
    CacheableResponsePlugin: strategy,
    ExpirationPlugin: strategy,
    PrecacheFallbackPlugin
  });
  const worker = fs.readFileSync(path.join(webDistPath, 'sw.js'), 'utf8');
  runInNewContext(worker, { define, self: { define, skipWaiting: noop } }, { timeout: 1000 });
  if (entries.size === 0) exitWithError(1, 'Generated worker has an empty precache.');

  const sizeBytes = [...entries].reduce((sum, url) => sum + fs.statSync(path.join(webDistPath, url)).size, 0);
  console.log(`Found ${entries.size} precache entries, ${sizeBytes} bytes total`);
  return { precacheKb: sizeBytes / 1024, entries, routes, navigationPreload };
}

function verifyOfflineNavigation({ entries, routes, navigationPreload }) {
  assert(navigationPreload, 'HTML requests must start while the service worker wakes up');
  assert(entries.has('offline.html'), 'Offline fallback must be precached');
  assert(!entries.has('index.html'), 'HTML updates require NetworkFirst navigation');
  for (const file of ['pwa-192.png', 'pwa-512.png', 'pwa-maskable-512.png']) {
    assert(!entries.has(file), `${file} must load on demand`);
  }
  const shell = routes.get('html-shell');
  assert(shell?.handler instanceof NetworkFirst, 'HTML must prefer the network and then the runtime cache');
  assert(shell.match({ request: { mode: 'navigate' } }), 'Navigation must reach the HTML shell');
  assert(!shell.match({ request: { mode: 'cors' } }), 'Game requests must not reach the HTML shell');
  assert(shell.handler.options.plugins.some((plugin) =>
    plugin instanceof PrecacheFallbackPlugin && plugin.fallbackURL === '/offline.html'),
  'Only an unavailable HTML shell may use the offline fallback');
  console.log('✅ Navigation preload and standalone offline fallback registered');
}

function verifyWorker({ entries, routes }, manifest) {
  for (const file of routeAssets(manifest, [...joinRoutes, 'src/pages/party/$gameId.tsx'])) {
    assert(entries.has(file), `Missing game path precache for ${file}`);
  }
  for (const file of manifest['index.html'].assets ?? []) {
    if (/\.woff2?$/u.test(file)) {
      assert.equal(entries.has(file), /\/rubik-latin-wght-/u.test(file), `Unexpected font precache for ${file}`);
    }
  }
  for (const key of ['src/pages/manager/config.$tab.tsx?tsr-split=component', 'src/pages/theme-preview/index.tsx?tsr-split=component']) {
    assert(!entries.has(manifest[key].file), `${key} must load on demand`);
  }
  for (const { file } of Object.values(manifest)) {
    if (/^assets\/(?:dicebear-|mode-|experience-pixi-|configurations-|QuizzEditorShell-)/u.test(file)) {
      assert(!entries.has(file), `${file} must load on demand`);
    }
  }
  for (const [key, { file }] of Object.entries(manifest)) {
    const namespace = /^src\/locales\/[^/]+\/([^/]+)\.json$/u.exec(key)?.[1];
    if (namespace) {
      assert.equal(entries.has(file), startupNamespaces.includes(namespace) || namespace === 'quizz',
        `Unexpected game path locale precache for ${key}`);
    }
  }

  const matches = (route, sameOrigin, path) =>
    route.match({ sameOrigin, url: new URL(path, 'https://quiz.example') });

  for (const [name, path] of [['web-assets', '/assets/quiz.js'], ['web-assets', '/pwa-192.png'], ['experience-items', '/items/bow.png']]) {
    const route = routes.get(name);
    assert(route, `Missing runtime cache ${name}`);
    assert(matches(route, true, path), `${name} must cache ${path} on demand`);
    assert(!matches(route, false, path), `${name} must ignore other origins`);
    assert(!matches(route, true, '/api/state'), `${name} must ignore API responses`);
    assert(route.handler.options.plugins.some(({ options }) => options.maxEntries > 0),
      `${name} must limit cached entries`);
  }
  console.log('✅ Core routes precached and on-demand caches bounded');
}

function verifyGamePrefetch(manifest) {
  const html = fs.readFileSync(path.join(webDistPath, 'index.html'), 'utf8');
  const listed = JSON.parse(/<script type="application\/json" id="game-files">([^<]*)<\/script>/u.exec(html)?.[1] ?? '[]');
  const join = routeAssets(manifest, joinRoutes);
  const game = [...routeAssets(manifest, [...joinRoutes, 'src/pages/party/$gameId.tsx'])].filter((file) => !join.has(file));
  assert.deepEqual(listed.sort(), game.map((file) => `/${file}`).sort(), 'The name step must fetch the files of the play route');
  console.log(`✅ Name step fetches ${listed.length} files of the play route`);
}

function verifyPlayAssets({ entries }, manifest) {
  for (const route of playRoutes) {
    const key = `${route}?tsr-split=component`;
    assert(manifest[key], `${route} must load separately from join`);
    assert([...routeAssets(manifest, [route])].some((file) => /^assets\/vendor-markdown-/u.test(file)),
      `${route} must load Markdown before the first question`);
  }
  const qrRenderers = Object.keys(manifest).filter((key) => /\/qr-code-styling\//u.test(key));
  assert(qrRenderers.length > 0, 'The QR renderer must load on demand');
  const stickerExport = manifest['src/features/game/utils/stickerExport.ts'];
  assert(stickerExport, 'The sticker exporter must load on demand');
  const playAssets = routeAssets(manifest, [...joinRoutes, ...playRoutes]);
  for (const file of [...qrRenderers.map((key) => manifest[key].file), stickerExport.file]) {
    assert(!playAssets.has(file), `${file} must load only when used`);
  }
  for (const file of routeAssets(manifest, [...playRoutes, ...qrRenderers])) {
    assert(entries.has(file), `Missing game path precache for ${file}`);
  }
}

function verifyOldPhones() {
  const assetsDir = path.join(webDistPath, 'assets');
  const read = (extension) => fs.readdirSync(assetsDir)
    .filter((file) => file.endsWith(extension))
    .map((file) => [file, fs.readFileSync(path.join(assetsDir, file), 'utf8')]);

  // Either one is a syntax error for the whole chunk in Safari before 16.4.
  const scripts = read('.js');
  for (const [name, syntax] of [
    ['RegExp lookbehind', /\(\?<[=!]/u],
    ['Class static block', /\bstatic\s*\{/u]
  ]) {
    const files = scripts.filter(([, code]) => syntax.test(code)).map(([file]) => file);
    assert.deepEqual(files, [], `${name} breaks iOS 16.0-16.3`);
  }

  // Chrome before 108 ignores dvh. The minifier must keep the vh fallback.
  const css = read('.css').map(([, code]) => code).join('\n');
  assert.match(css, /@supports not \(height:\s*100dvh\)\s*\{[^@]*\.h-dvh\s*\{\s*height:\s*100vh/u,
    'Missing 100vh fallback for h-dvh');
  console.log('✅ No syntax beyond iOS 16.0, vh fallback present');
}

function validateBudget(baseline, actual) {
  const results = [
    ['DiceBear chunks (raw)', baseline.measurements.dicebear.raw.sizeKb, actual.dicebearKb, baseline.budgetLimits.dicebearRawKb],
    ['Service worker precache (raw)', baseline.measurements.pwaCache.sizeKb, actual.precacheKb, baseline.budgetLimits.pwaCacheKb]
  ].map(([name, baseline, actual, budget]) => ({
    name, baseline, actual, budget,
    exceeded: actual > budget,
    percent: ((actual / baseline - 1) * 100).toFixed(2)
  }));
  return { results, budgetExceeded: results.some((result) => result.exceeded) };
}

function formatResults(results) {
  console.log('\n=== Bundle Budget Report ===\n');

  for (const result of results) {
    const status = result.exceeded ? '❌ OVER BUDGET' : '✅ OK';
    console.log(`${status} ${result.name}`);
    console.log(`  Baseline: ${result.baseline.toFixed(2)} KiB`);
    console.log(`  Actual:   ${result.actual.toFixed(2)} KiB (${result.percent > 0 ? '+' : ''}${result.percent}%)`);
    console.log(`  Budget:   ${result.budget.toFixed(2)} KiB`);
    console.log('');
  }
}

function main() {
  console.log('Starting Bundle Budget Test\n');

  // Load baseline (must exist)
  const baseline = readBaseline();
  console.log(`Loaded baseline from ${baselineJsonPath}`);
  console.log(`Baseline commit: ${baseline.commit}`);
  console.log(`Tolerance: ±${baseline.budgetTolerancePercent}%\n`);

  // Build or skip build
  if (noBuild) {
    console.log('Skipping build (--no-build flag set)\n');
  } else {
    buildWebPackage();
    console.log('');
  }

  // Extract chunk sizes (must succeed)
  const manifest = readBuildManifest();
  const worker = measurePrecache();
  verifyOfflineNavigation(worker);
  const join = measureJoin(manifest);
  assert([...join].some((file) => /^assets\/vendor-socket-/u.test(file)), 'Socket.IO must have its own chunk');
  const actual = { ...extractChunkSizes(), precacheKb: worker.precacheKb };
  console.log('');

  // Validate against budget (must complete without error)
  const { results, budgetExceeded } = validateBudget(baseline, actual);

  // Format and display results
  formatResults(results);

  // Exit with appropriate code
  if (budgetExceeded) {
    exitWithError(1, 'Bundle size budget exceeded!');
  } else {
    verifyWorker(worker, manifest);
    verifyGamePrefetch(manifest);
    verifyPlayAssets(worker, manifest);
    verifyOldPhones();
    console.log('✅ All bundles within budget');
    process.exit(0);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
