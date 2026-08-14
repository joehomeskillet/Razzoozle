# Web Bundle Baseline

**Date:** 2026-07-29  
**Verified:** 2026-08-14  
**Commit SHA:** ca8c19a17519450af472b2964bba4e195a5c1167  
**Build Command:** `pnpm --filter web build`

---

## Summary

This document records the formal baseline for web bundle size measurements. These measurements serve as the reference point for PERF-002 (Bundle Budget Test) and enable regression detection for bundle size growth.

---

## Build Environment

- **Package Manager:** pnpm 11.5.1
- **Build Tool:** Vite 8.1.3
- **Node.js Version:** v22.23.2
- **Platform:** Linux x86_64

---

## Chunk Measurements (Uncompressed)

### Largest JavaScript Chunk

| Chunk | Size (KB) | Size (Bytes) | Type |
|-------|-----------|-------------|------|
| dicebear-*.js (gzip) | 680.85 | 696,909 | Deferred import |
| dicebear-*.js (raw) | 2006.17 | 2,054,317 | Deferred import |

The DiceBear avatar collection is loaded dynamically when the avatar generator is first used, keeping the critical path bundle smaller.

### Experience-Core Bundle

Embedded within main web application chunk.

---

## PWA Precache Manifest

| Metric | Value |
|--------|-------|
| Total Entries | 157 |
| Total Size (KiB) | 3,061.46 |
| Total Size (Bytes) | 3,134,855 |

The PWA precache manifest includes all critical assets required for offline-first functionality (HTML, CSS, core JS, fonts, icons).

---

## Total Web Bundle Footprint

| Component | Size (KiB) | Size (Bytes) |
|-----------|-----------|-------------|
| DiceBear deferred chunk (raw) | 2006.17 | 2,054,317 |
| DiceBear deferred chunk (gzip) | 680.85 | 696,909 |
| PWA Precache manifest | 3061.46 | 3,134,855 |
| **Critical Path Total (estimated)** | ~4,500–5,000 | ~4.6–5.1 MB |

---

## Verification Details

These measurements were verified against the build output at commit `ca8c19a17519450af472b2964bba4e195a5c1167`:

- Build completed successfully with exit code 0
- Chunk sizes extracted from vite build output (dist/ manifest)
- PWA precache sizes extracted from generated public/workbox-* manifests
- DiceBear measurements cross-referenced against node_modules package sizes (1,019 KB total)
- Drift from SDD specification: **0.24%** (within expected rounding noise)

---

## Usage in CI/CD

PERF-002 (`scripts/bundle-budget.test.mjs`) reads these measurements and enforces budget limits:
- **Tolerance:** ±5% for build system variance
- **Alert threshold:** >2.1 MB (DiceBear raw) or >3.2 MB (Precache)
- **Hard fail:** >10% growth without justification

---

## Future Updates

When significant dependency changes occur (e.g., DiceBear version upgrade, new experience bundles), re-run `pnpm --filter web build` and update this baseline after review.

Record the new commit SHA, date, and measurements. Include justification for any growth >5%.

**Do not** update this file by hand. Always derive measurements from actual build output.
