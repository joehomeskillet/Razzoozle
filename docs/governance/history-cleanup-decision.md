# History Cleanup Decision (GOV-002)

## Executive Summary

**Recommendation: GO — History cleanup is justified. Proceed with caution.**

The repository is severely bloated (677 MiB) due to **659 MiB of Rust build artifacts trapped in git history**. These represent 97% of total repo size and provide zero value to version control. A history rewrite via BFG or git filter-repo would reduce the repository to ~18 MiB, a **37× reduction**.

The cleanup is technically sound and highly beneficial, but introduces **execution risks** due to the distributed nature of your development workflow and mirrors.

---

## Detailed Analysis

### Current State (GOV-001 Data)

- **Total repository size:** 677 MiB
- **Loose objects:** 28 MiB
- **Packed objects:** 649 MiB (6 packfiles)
- **Top 30 objects:** 659 MiB (97% of total)
- **Object composition:** Rust binaries, .rlib/.rmeta files, dep-graph.bin caches, incremental compilation artifacts

### Artifacts in History

All top-30 objects are **build outputs**, not source code:
- `rust/target/debug/deps/razzoozle_server-*.rlib` — compiled Rust binaries
- `rust/target/debug/incremental/*/dep-graph.bin` — incremental compiler caches
- `rust/target/release/deps/*.rmeta` — Rust metadata
- `packages/web/src/experiences/*/visual-output/*.png` — generated test snapshots (10.1 MiB)

**Root cause:** These files were committed to git (likely via `git add .` or missing `.gitignore` patterns for `target/` and test artifacts).

### Cleanup Impact

#### Positive
- **New repo size:** ~18 MiB (28 MiB loose objects with packfile overhead)
- **Clone time:** 37× faster (677 MiB → 18 MiB at same bandwidth)
- **Disk usage:** 95% reduction for all developers
- **CI/CD:** Faster checkout, lower bandwidth costs

#### Negative & Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Mirror force-push** | HIGH | You mention 30 repo mirrors. All must be force-updated or re-cloned. Requires coordination with mirror operators. |
| **CI/CD references** | MEDIUM | If CI jobs reference commits by SHA (e.g., `git checkout abc123`), those commits cease to exist after rewrite. Must audit all CI config. |
| **Active branches** | MEDIUM | Developers with open PRs/branches must rebase onto the rewritten history. Requires communication before cutoff. |
| **Distributed clones** | MEDIUM | Any developer with a full local clone (not shallow) must re-clone. Total downtime ~1 hour during window. |
| **Reflog/backup recovery** | LOW | Git garbage collection after cleanup permanently removes old refs. Backups should be retained for 30 days. |

---

## Recommendation Path

### Phase 1: Pre-Cleanup Audit (Recommended Before Any Action)

1. **Confirm .gitignore is correct:**
   - Verify `rust/target/` is listed
   - Verify `packages/*/visual-output/` or test artifact patterns are listed

2. **Audit mirror configuration:**
   - Enumerate all 30 mirrors
   - Contact operators: notify of planned force-update window
   - Plan mirror regeneration or retention of old refs for fallback

3. **Audit CI/CD configuration:**
   - Search for hardcoded commit SHAs in workflows
   - Identify jobs that depend on commit history being stable
   - Plan re-execution or skip for old commits post-cleanup

4. **Communicate to developers:**
   - Announce planned cleanup 1 week in advance
   - Request all local work be pushed to remote
   - Provide re-clone instructions

### Phase 2: History Rewrite (If Audit Passes)

**Tool choice:** `git filter-repo` (modern, faster than BFG)

```bash
git filter-repo --force \
  --invert-paths \
  --paths-from-file .filter-repo-patterns.txt
```

**OR use BFG (simpler for large blobs):**

```bash
bfg --delete-files "*.rlib" --delete-files "*.rmeta" \
    --delete-folders "target/" repo.git
```

### Phase 3: Verify & Distribute

1. Test on a shallow clone before touching mirrors
2. Verify no regressions in CI (run full test suite post-rewrite)
3. Coordinate mirror force-update (sequential to avoid divergence)
4. Notify developers to re-clone

---

## Decision Criteria

**GO if:**
- [ ] Owner confirms mirrors can be force-updated or regenerated
- [ ] All CI/CD jobs have been audited for commit-SHA dependencies
- [ ] No critical production branches depend on old commit history
- [ ] Downtime window can be scheduled with development team

**HOLD if:**
- Mirrors are external/third-party and cannot be updated
- CI/CD has hardcoded references to old commits
- Recent production release branches exist and cannot be rebased

**NO-GO if:**
- Business requirements mandate full history retention for compliance
- Cleanup would exceed tolerable downtime window
- Insufficient resources to coordinate with 30 mirror operators

---

## Alternative: Partial Cleanup

If full history rewrite is too risky, consider **shallowing history only**:

```bash
git gc --aggressive  # Repack existing objects (saves ~10% with good packing)
```

This doesn't remove the artifacts but optimizes packing. Savings: ~50–100 MiB (15%).

---

## Conclusion

**The data strongly supports cleanup:** 659 MiB of build artifacts provide zero value and create friction for all developers. The operation is technically sound.

**Execution risk is manageable but non-zero:** Coordination with mirrors and CI/CD requires planning. Recommend pre-cleanup audit (Phase 1) regardless of final decision.

**Suggested next step:** Schedule stakeholder meeting (mirrors, CI/CD, dev team) to confirm feasibility before proceeding to Phase 2.

---

## Status

**Proposed** — Awaiting owner decision based on mirror/CI/CD audit results.

*Decision document for governance task #776 (GOV-002 History Cleanup Decision)*
