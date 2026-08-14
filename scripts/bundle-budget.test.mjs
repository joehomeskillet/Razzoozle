#!/usr/bin/env node

/**
 * Bundle Budget Test - PERF-002
 *
 * Validates web bundle size against baseline measurements.
 * Reads baseline from docs/perf/web-bundle-baseline.json
 * Optionally runs pnpm build in packages/web (or skips with --no-build)
 * Extracts actual chunk sizes from dist/
 * Compares against baseline + tolerance, exits 1 if over budget
 *
 * Usage:
 *   node scripts/bundle-budget.test.mjs          # Build if needed, then test
 *   node scripts/bundle-budget.test.mjs --no-build # Skip build, test existing dist/
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const baselineJsonPath = path.resolve(projectRoot, 'docs/perf/web-bundle-baseline.json');
const webPackageDir = path.resolve(projectRoot, 'packages/web');
const webDistPath = path.resolve(webPackageDir, 'dist');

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

  // Check if dist already exists
  if (fs.existsSync(webDistPath)) {
    console.log(`  dist/ already exists at ${webDistPath}`);
    return;
  }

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
    const distFiles = fs.readdirSync(webDistPath);
    const jsFiles = distFiles.filter((f) => f.endsWith('.js') && f.startsWith('dicebear'));

    if (jsFiles.length === 0) {
      exitWithError(1, `No DiceBear chunk found in dist/. Files: ${distFiles.slice(0, 5).join(', ')}`);
    }

    const dicebearFile = jsFiles[0];
    const filePath = path.resolve(webDistPath, dicebearFile);
    const stats = fs.statSync(filePath);
    const sizeBytes = stats.size;
    const sizeKb = sizeBytes / 1024;

    console.log(`Found DiceBear chunk: ${dicebearFile} (${sizeKb.toFixed(2)} KB)`);

    return {
      dicebear: {
        filename: dicebearFile,
        sizeBytes,
        sizeKb
      }
    };
  } catch (error) {
    exitWithError(1, `Failed to extract chunk sizes: ${error.message}`);
  }
}

function validateBudget(baseline, actual) {
  const results = [];
  let budgetExceeded = false;

  // Check DiceBear raw size
  const dicebearBaseline = baseline.measurements.dicebear.raw.sizeKb;
  const dicebearActual = actual.dicebear.sizeKb;
  const dicebearBudget = baseline.budgetLimits.dicebearRawKb;
  const dicebearExceeded = dicebearActual > dicebearBudget;

  results.push({
    name: 'DiceBear Chunk (raw)',
    baseline: dicebearBaseline,
    actual: dicebearActual,
    budget: dicebearBudget,
    exceeded: dicebearExceeded,
    percent: ((dicebearActual / dicebearBaseline - 1) * 100).toFixed(2)
  });

  if (dicebearExceeded) {
    budgetExceeded = true;
  }

  return { results, budgetExceeded };
}

function formatResults(results) {
  console.log('\n=== Bundle Budget Report ===\n');

  for (const result of results) {
    const status = result.exceeded ? '❌ OVER BUDGET' : '✅ OK';
    console.log(`${status} ${result.name}`);
    console.log(`  Baseline: ${result.baseline.toFixed(2)} KB`);
    console.log(`  Actual:   ${result.actual.toFixed(2)} KB (${result.percent > 0 ? '+' : ''}${result.percent}%)`);
    console.log(`  Budget:   ${result.budget.toFixed(2)} KB`);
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
  const actual = extractChunkSizes();
  console.log('');

  // Validate against budget (must complete without error)
  const { results, budgetExceeded } = validateBudget(baseline, actual);

  // Format and display results
  formatResults(results);

  // Exit with appropriate code
  if (budgetExceeded) {
    exitWithError(1, 'Bundle size budget exceeded!');
  } else {
    console.log('✅ All bundles within budget');
    process.exit(0);
  }
}

main();
