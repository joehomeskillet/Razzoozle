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
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const baselineJsonPath = path.resolve(projectRoot, 'docs/perf/web-bundle-baseline.json');
const webPackageDir = path.resolve(projectRoot, 'packages/web');
const webDistPath = path.resolve(webPackageDir, 'dist');
const requireFromWeb = createRequire(path.join(webPackageDir, 'package.json'));
const requireFromVite = createRequire(requireFromWeb.resolve('vite/package.json'));
const postcss = requireFromVite('postcss');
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
const joinBudgetKb = 420.83; // 428878 bytes measured + 2 KiB, rounded up
const richTextProbe = process.env.RAZZOOZLE_RICH_TEXT_PROBE === '1';
const startupNamespaces = ['common', 'join', 'submit'];
const precacheNamespaces = [...startupNamespaces, 'experience_hud', 'quizz'];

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
  const { packages, importers, soloStoreFiles } = JSON.parse(fs.readFileSync(path.join(distPath, '.vite/join-vendors.json'), 'utf8'));
  const forbidden = [];
  const files = routeAssets(manifest, joinRoutes, (file, chain) => {
    const names = [...(packages[file] ?? [])];
    if (soloStoreFiles.includes(file)) names.push('Solo game store');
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
  assert.equal(forbidden.length, 0, `Forbidden code in the static join path:\n${forbidden.join('\n')}`);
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

/** Scripts that carry character art of a group that has its own files. */
export function inlinedCharacterArt(distPath = webDistPath) {
  const assets = path.join(distPath, 'assets');
  const embedded = /data:image\/svg\+xml[^`]*?data-rz-character=(?:'|%22|%27)(?:avatar|cover|crest|power|recap|sign|team|trophy|world)\b/u;
  return fs.readdirSync(assets).filter((file) => file.endsWith('.js') && embedded.test(fs.readFileSync(path.join(assets, file), 'utf8')));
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
  const html = fs.readFileSync(path.join(webDistPath, 'index.html'));
  const cacheName = `html-shell-${createHash('sha256').update(html).digest('hex')}`;
  assert(!routes.has('html-shell'), 'A new worker must ignore HTML from older builds');
  const shell = routes.get(cacheName);
  assert(shell, 'The generated worker must use a cache named for its emitted HTML');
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
  const configPage = 'src/pages/manager/config.$tab.tsx?tsr-split=component';
  assert(!entries.has(manifest[configPage].file), `${configPage} must load on demand`);
  for (const { file } of Object.values(manifest)) {
    if (/^assets\/(?:dicebear-|mode-|experience-pixi-|configurations-|QuizzEditorShell-)/u.test(file)) {
      assert(!entries.has(file), `${file} must load on demand`);
    }
  }
  for (const [key, { file }] of Object.entries(manifest)) {
    const namespace = /^src\/locales\/[^/]+\/([^/]+)\.json$/u.exec(key)?.[1];
    if (namespace) {
      assert.equal(entries.has(file), precacheNamespaces.includes(namespace),
        `Unexpected game path locale precache for ${key}`);
      if (namespace === 'errors' || namespace === 'game') {
        assert(routes.get('web-assets').match({ sameOrigin: true, url: new URL(file, 'https://quiz.example/') }),
          `Missing runtime cache for ${key}`);
      }
    }
  }

  const matches = (route, sameOrigin, path) =>
    route.match({ sameOrigin, url: new URL(path, 'https://quiz.example') });

  for (const [name, path] of [['characters', '/assets/rz-avatar-zoo-bee-Ab12_x-9.svg'], ['web-assets', '/assets/quiz.js'], ['web-assets', '/pwa-192.png'], ['experience-items', '/items/bow.png']]) {
    const route = routes.get(name);
    assert(route, `Missing runtime cache ${name}`);
    assert(matches(route, true, path), `${name} must cache ${path} on demand`);
    assert(!matches(route, false, path), `${name} must ignore other origins`);
    assert(!matches(route, true, '/api/state'), `${name} must ignore API responses`);
    assert(route.handler.options.plugins.some(({ options }) => options.maxEntries > 0),
      `${name} must limit cached entries`);
  }
  // The first route that matches answers the request.
  const order = [...routes.keys()];
  assert(order.indexOf('characters') < order.indexOf('web-assets'), 'Character art must not push scripts out of web-assets');
  assert(!matches(routes.get('characters'), true, '/assets/quiz.js'), 'characters must leave scripts to web-assets');
  assert(![...entries].some((url) => url.endsWith('.svg')), 'SVG files must load on demand');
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

function verifyRichTextAssets({ entries }, manifest) {
  const probe = 'rich-text-probe.html';
  const renderer = 'src/components/rich-text-katex.ts';
  const dist = (file) => path.join(webDistPath, file);
  assert.equal(fs.existsSync(dist(probe)), richTextProbe, 'Build the probe only with RAZZOOZLE_RICH_TEXT_PROBE=1');
  const { packages } = JSON.parse(fs.readFileSync(dist('.vite/join-vendors.json'), 'utf8'));
  const vendors = Object.keys(packages).filter((file) => packages[file].includes('katex'));
  const fonts = fs.readdirSync(dist('assets')).filter((name) => name.startsWith('KaTeX_')).map((name) => 'assets/' + name);
  const eager = routeAssets(manifest, [...joinRoutes, ...playRoutes, probe]);
  for (const chunk of Object.values(manifest)) {
    if (eager.has(chunk.file)) chunk.assets?.forEach((file) => eager.add(file));
  }
  const html = fs.readFileSync(dist('index.html'), 'utf8');
  const lazy = [...routeAssets(manifest, [renderer])].filter((file) => !eager.has(file));
  for (const file of new Set([...vendors, ...fonts, ...lazy, ...(manifest[renderer]?.css ?? [])])) {
    assert(!eager.has(file) && !html.includes(file), 'KaTeX on the join, prefetch or play path: ' + file);
    assert(!entries.has(file) && !entries.has('/' + file), 'KaTeX in the service worker precache: ' + file);
  }
  if (!richTextProbe && !manifest[renderer]) {
    assert.equal(vendors.length + fonts.length, 0, 'KaTeX shipped without the lazy renderer');
    return;
  }
  assert(manifest[renderer]?.isDynamicEntry && vendors.length && vendors.every((file) => lazy.includes(file)),
    'KaTeX must load through the dynamic renderer');
  assert.equal(lazy.filter((file) => file.endsWith('.css')).length, 1, 'Expected one lazy KaTeX stylesheet');
  const gzipBytes = lazy.reduce((sum, file) => sum + gzipSync(fs.readFileSync(dist(file))).length, 0);
  assert(gzipBytes <= 90 * 1024, 'KaTeX JS and CSS exceed 90 KiB gzip');
  assert.equal(fonts.length, 20, 'Expected 20 KaTeX fonts');
  assert(fonts.every((file) => /^assets\/KaTeX_\w+-\w+-[\w-]+\.woff2$/u.test(file)), 'Expected only hashed KaTeX WOFF2 files');
  const fontBytes = fonts.reduce((sum, file) => sum + fs.statSync(dist(file)).size, 0);
  assert(fontBytes <= 260000, 'KaTeX fonts exceed 260000 bytes');
  console.log(`✅ Lazy KaTeX JS and CSS: ${gzipBytes} gzip bytes, ${fonts.length} WOFF2: ${fontBytes} bytes`);
}

function verifyPlayAssets({ entries }, manifest) {
  const { presenterFiles, soloStoreFiles, pyramidItemFiles, packages } = JSON.parse(fs.readFileSync(path.join(webDistPath, '.vite/join-vendors.json'), 'utf8'));
  const playerAssets = routeAssets(manifest, [...joinRoutes, 'src/pages/party/$gameId.tsx']);
  const votes = [
    'src/features/game/components/player/FlowerPowerupVote.tsx',
    'src/features/game/components/player/TargetTeamVote.tsx',
    'src/features/game/components/player/PyramidConfidenceSelector.tsx',
  ];
  for (const vote of votes) assert(manifest[vote], `Missing player vote: ${vote}`);
  for (const file of [...playerAssets, ...routeAssets(manifest, votes)]) {
    assert(!packages[file]?.includes('pixi.js') && !/^assets\/(?:experience-pixi-|mode-)/u.test(file),
      `Player route or vote loads the stage renderer: ${file}`);
  }
  assert(pyramidItemFiles.length && pyramidItemFiles.every((file) => playerAssets.has(file)),
    'Pyramid items must load with the player route');
  console.log('✅ Pyramid items available on entry, player votes free of stage renderers');
  assert(presenterFiles.length > 0, 'Missing built presenter views');
  for (const file of presenterFiles) {
    assert(!playerAssets.has(file), `Presenter views must stay off the player path: ${file}`);
  }
  assert(soloStoreFiles.length > 0, 'Missing built solo game store');
  const soloAssets = routeAssets(manifest, ['src/pages/quizz/$id/solo.tsx']);
  for (const file of soloStoreFiles) {
    assert(soloAssets.has(file), `Solo mode must load its store before play: ${file}`);
    assert(!playerAssets.has(file), `Solo game store must stay off the player path: ${file}`);
  }
  console.log('✅ Presenter views are outside the player route');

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

const viewportUnit = /\d[dls]v[whbi]\b/u;
const containerUnit = /\dcq(?:[whib]|min|max)\b/u;
const lineUnit = /\dr?lh\b/u;
const modernColor = /(?:color-mix|oklch|oklab|lab|lch)\(|color\(\s*(?:from|display-p3|srgb)|\bin\s+(?:oklab|oklch)\b/u;
const supportsColor = /color-mix\(|oklch\(|oklab\(|lab\(|lch\(|linear-gradient\([^)]*in oklab/u;

export function verifyOldPhoneCss(css) {
  const root = postcss.parse(css);
  const violations = [];
  const initialValues = new Set();
  const ruleDeclarations = new Map();
  const supports = new Map();
  const condition = (rule, pattern, negative = false) => supports.get(rule).some((params) =>
    params.startsWith('not ') === negative && pattern.test(params));
  // Tailwind groups selectors during minification. Index their declarations separately.
  const selectors = (rule) => rule.selectors.map((value) => value.replace(/,\s*/gu, ','));

  root.walkRules((rule) => {
    const conditions = [];
    for (let ancestor = rule.parent; ancestor.type !== 'root'; ancestor = ancestor.parent) {
      if (ancestor.name === 'supports') conditions.push(ancestor.params);
      if (ancestor.name === 'layer' && ancestor.params === 'properties') {
        rule.each((node) => { if (node.type === 'decl') initialValues.add(node.prop); });
      }
    }
    supports.set(rule, conditions);
    for (const selector of selectors(rule)) {
      const declarations = ruleDeclarations.get(selector) ?? [];
      rule.each((node) => { if (node.type === 'decl') declarations.push(node); });
      ruleDeclarations.set(selector, declarations);
    }
    if (rule.selector.includes(':has(') && !condition(rule, /selector\(.*:has\(/u)) {
      violations.push(`Unconditional :has(): ${rule.selector}`);
    }
    if (rule.parent.type === 'rule') violations.push(`Nested CSS rule: ${rule.selector}`);
  });

  root.walkAtRules((rule) => {
    if (rule.name === 'media' && /[<>]|\b(?:width|height)\s*=/u.test(rule.params)) {
      violations.push(`Media query range: ${rule.params}`);
    }
    // Chrome 104 and Safari 16.4 brought "not" inside a condition. Before them only "not all and" works.
    if (rule.name === 'media' && /\(\s*not\b/u.test(rule.params)) {
      violations.push(`Nested media query not: ${rule.params}`);
    }
    if (rule.name === 'property' && !initialValues.has(rule.params)) {
      violations.push(`Unregistered custom property needs a fallback: ${rule.params}`);
    }
    if (rule.parent.type === 'rule') violations.push(`Nested @${rule.name}: ${rule.parent.selector}`);
  });

  function hasFallback(decl, pattern, guard, fallbackProp = decl.prop) {
    return selectors(decl.parent).every((selector) =>
      ruleDeclarations.get(selector).some((candidate) =>
        candidate !== decl && candidate.prop === fallbackProp && !pattern.test(candidate.value) &&
        (supports.get(candidate.parent).length === 0 || condition(candidate.parent, guard, true))));
  }

  const transforms = /^(?:translate|rotate|scale)$/u;
  const safeAlignment = /\bsafe\s+/u;
  const legacyGeometry = [
    [viewportUnit, /height:\s*\d+(?:dvh|svh)/u],
    [containerUnit, /width:\s*1cqw/u],
    [lineUnit, /height:\s*1lh/u],
    [safeAlignment, /(?:justify|align|place)-\w+:\s*safe\s/u],
    [/\bsubgrid\b/u, /grid-template-(?:rows|columns):\s*subgrid/u],
  ];
  root.walkDecls((decl) => {
    const { parent, prop, value } = decl;
    if (parent.type !== 'rule') return;
    const fail = () => violations.push(`${parent.selector} { ${prop}: ${value} }`);
    // Chrome 100 drops the declaration when the property is registered.
    if (/var\(--[\w-]+,\)/u.test(value)) fail();
    for (const [pattern, guard] of legacyGeometry) {
      if (pattern.test(value) && !condition(parent, guard) && !hasFallback(decl, pattern, guard)) fail();
    }
    if (transforms.test(prop) && !condition(parent, /(?:translate|rotate|scale):/u) &&
        !hasFallback(decl, /^(?:none|initial)$/u, /translate:\s*0/u, 'transform')) fail();
    if (modernColor.test(value) && !condition(parent, supportsColor) &&
        !hasFallback(decl, modernColor, supportsColor)) fail();
    if (prop === 'background-image' && /^url\(.*oklch\(/u.test(value) &&
        !ruleDeclarations.get('select')?.some((candidate) =>
          candidate.prop === 'background-image' && candidate.value === 'none' &&
          condition(candidate.parent, /oklch\(/u, true) && candidate.parent.parent.parent.type === 'root')) fail();
    if ((prop === 'text-wrap' || prop === 'text-wrap-style' || prop === 'animation-timeline') &&
        !condition(parent, new RegExp(prop, 'u'))) fail();
  });

  // Tailwind's opacity utilities can emit the fully opaque token outside the
  // color-mix guard. Retain solid fallbacks only where the fill is still useful.
  const solidFills = new Set([
    '.bg-accent-tint\\/10', '.bg-accent-tint\\/90',
    '.bg-surface\\/40', '.bg-surface\\/90',
  ]);
  for (const [selector, declarations] of ruleDeclarations) {
    if (!selector.includes('\\/') || solidFills.has(selector)) continue;
    if (declarations.some((decl) =>
      decl.prop === 'background-color' && /^var\(--[\w-]+\)$/u.test(decl.value) &&
      !condition(decl.parent, supportsColor)) &&
      declarations.some(({ prop, value }) => prop === 'background-color' && value.includes('color-mix('))) {
      violations.push(`Opaque color-mix fallback: ${selector}`);
    }
  }

  return violations;
}

export function verifyOldPhoneJs(scripts) {
  const unsupported = [
    ['RegExp lookbehind', /\(\?<[=!]/u],
    ['Class static block', /\bstatic\s*\{/u],
    ['New static APIs', /\b(?:Array\.fromAsync|Promise\.withResolvers|Object\.groupBy|Map\.groupBy|URL\.(?:canParse|parse)|AbortSignal\.(?:any|timeout))\b/u],
    ['New Array or String methods', /\.(?:toSorted|toReversed|toSpliced|isWellFormed|toWellFormed)\(/u],
    ['New Set methods', /\.(?:union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/u],
    ['Inline color-mix()', /(?:linear-gradient\([^`]*?color-mix\(|background(?:Color)?:`color-mix\()/u],
  ];
  const violations = [];
  for (const [file, code] of scripts) {
    // Radix's method belongs to its own ordered map, not Array.prototype.
    const builtIns = /^assets\/vendor-radix-/u.test(file) && /toSorted\(\w+\)\{let \w+=\[\.\.\.this\.entries\(\)\]\.sort\(/u.test(code)
      ? code.replace(/\.toSorted\(/gu, '')
      : code;
    for (const [name, pattern] of unsupported) {
      // These two calls combine Zod schemas in Zod's own JSON Schema converter.
      const input = name === 'New Set methods' && /^assets\/zod-/u.test(file)
        ? builtIns.replace(/\.\b(?:union|intersection)\(/gu, '')
        : builtIns;
      if (pattern.test(input)) violations.push(`${file}: ${name}`);
    }

    if (/document\.startViewTransition\(/u.test(code) &&
        !/typeof document\.startViewTransition\s*===?\s*[`'"]function[`'"]/u.test(code)) {
      violations.push(`${file}: unguarded document.startViewTransition`);
    }
    if (/\bnew OffscreenCanvas\(/u.test(code)) {
      // Pixi tests the canvas in try/catch. Confetti tests the constructor,
      // 2D context and worker prerequisites before using offscreen rendering.
      const pixi = /^assets\/experience-pixi-/u.test(file) && /try\{let \w+=new OffscreenCanvas\(/u.test(code);
      const confetti = /^assets\/confetti-/u.test(file) && /if\(!\w+\.OffscreenCanvas\)return!1;try\{/u.test(code);
      if (!pixi && !confetti) violations.push(`${file}: unguarded OffscreenCanvas`);
    }
  }
  return violations;
}

export function verifyOldPhones(distDir = webDistPath) {
  const assetsDir = path.join(distDir, 'assets');
  const read = (extension) => fs.readdirSync(assetsDir)
    .filter((file) => file.endsWith(extension))
    .map((file) => [`assets/${file}`, fs.readFileSync(path.join(assetsDir, file), 'utf8')]);

  const scripts = read('.js');
  for (const extra of ['sw.js', ...fs.readdirSync(distDir).filter((f) => /^workbox-.*\.js$/u.test(f))]) {
    const full = path.join(distDir, extra);
    if (fs.existsSync(full)) scripts.push([extra, fs.readFileSync(full, 'utf8')]);
  }
  const offline = path.join(distDir, 'offline.html');
  if (fs.existsSync(offline)) {
    const html = fs.readFileSync(offline, 'utf8');
    const inlineScript = /<script>([\s\S]*?)<\/script>/u.exec(html)?.[1] ?? '';
    scripts.push(['offline.html', inlineScript]);
  }

  const jsViolations = verifyOldPhoneJs(scripts);
  assert.deepEqual(jsViolations, [], `Old-phone JS incompatibilities:\n${jsViolations.join('\n')}`);

  const css = read('.css').map(([, code]) => code).join('\n');
  assert.match(css, /@supports not \(height:\s*100dvh\)\s*\{/u, 'Missing legacy viewport fallback');
  const cssViolations = verifyOldPhoneCss(css);
  assert.deepEqual(cssViolations, [], `Old-phone CSS incompatibilities:\n${cssViolations.join('\n')}`);
  console.log('✅ Built CSS/JS passed Chrome 100 and iOS 16.0 compatibility checks');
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
  verifyRichTextAssets(worker, manifest);
  const join = measureJoin(manifest);
  const avatarChunks = Object.values(manifest).filter(chunk =>
    chunk.assets?.some(asset => asset.startsWith('assets/rz-avatar-')));
  assert(avatarChunks.length, 'Missing avatar artwork in the build');
  const covers = new Set(Object.values(manifest).flatMap(chunk =>
    chunk.assets?.filter(asset => asset.startsWith('assets/rz-cover-')) ?? []));
  assert.equal(covers.size, 12, 'Quiz covers must stay in separate files');
  for (const { file } of avatarChunks) {
    assert(!join.has(file), `Avatar registry in the static join path: ${file}`);
  }
  assert([...join].some((file) => /^assets\/vendor-socket-/u.test(file)), 'Socket.IO must have its own chunk');
  assert.deepEqual(inlinedCharacterArt(), [], 'Character art must stay in its own files');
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
