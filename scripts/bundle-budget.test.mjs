#!/usr/bin/env node

/**
 * Bundle Budget Test - PERF-002
 *
 * Validates web bundle size against baseline measurements.
 * Reads baseline from docs/perf/web-bundle-baseline.json
 * Runs pnpm --filter web build and extracts actual chunk sizes
 * Compares against baseline + tolerance, exits 1 if over budget
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const baselineJsonPath = path.resolve(projectRoot, 'docs/perf/web-bundle-baseline.json');
const webDistPath = path.resolve(projectRoot, 'packages/web/dist');
const webManifestPath = path.resolve(webDistPath, 'manifest.json');

function readBaseline() {
  if (!fs.existsSync(baselineJsonPath)) {
    console.error(`Error: Baseline not found at ${baselineJsonPath}`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(baselineJsonPath, 'utf8'));
}

function buildWebPackage() {
  console.log('Building web package...');
  try {
    const output = execSync('pnpm --filter web build', {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    });
    console.log('Build completed successfully');
    return output;
  } catch (error) {
    console.error('Build failed:', error.message);
    process.exit(1);
  }
}

function extractChunkSizes() {
  if (!fs.existsSync(webDistPath)) {
    console.error(`Error: dist directory not found at ${webDistPath}`);
    process.exit(1);
  }

  // Read all .js files in dist and calculate sizes
  const distFiles = fs.readdirSync(webDistPath);
  const jsFiles = distFiles.filter((f) => f.endsWith('.js') && f.startsWith('dicebear'));

  if (jsFiles.length === 0) {
    console.error('Error: No DiceBear chunk found in dist/');
    process.exit(1);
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

  // Load baseline
  const baseline = readBaseline();
  console.log(`Loaded baseline from ${baselineJsonPath}`);
  console.log(`Baseline commit: ${baseline.commit}`);
  console.log(`Tolerance: ±${baseline.budgetTolerancePercent}%\n`);

  // Run build
  buildWebPackage();
  console.log('');

  // Extract chunk sizes
  const actual = extractChunkSizes();
  console.log('');

  // Validate against budget
  const { results, budgetExceeded } = validateBudget(baseline, actual);

  // Format and display results
  formatResults(results);

  // Exit with appropriate code
  if (budgetExceeded) {
    console.log('❌ Bundle size budget exceeded!');
    process.exit(1);
  } else {
    console.log('✅ All bundles within budget');
    process.exit(0);
  }
}

main();
