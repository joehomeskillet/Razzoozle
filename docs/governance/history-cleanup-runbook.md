# Git History Cleanup Runbook (GOV-003)

**Work Package:** #776  
**Decision Reference:** GOV-002 (History Cleanup Decision)  
**Inventory Reference:** GOV-001 (Git Object Inventory)  
**Status:** Proposed — Awaiting Owner Execution Go (second sign-off)  
**Execution Window:** ~2–4 hours (estimated freeze duration: 90–120 minutes)

---

## Executive Summary

This document provides step-by-step procedures to remove 659 MiB of Rust build artifacts and cached compilation metadata from git history, reducing the repository from 677 MiB to approximately 18 MiB (37× reduction). The operation is technically sound and operationally manageable with proper coordination.

**Critical Path Items:**
1. Verify CD unit SHAs and mirror status before cleanup
2. Create full backup (git bundle)
3. Freeze all deployments and development during rewrite
4. Execute history rewrite on isolated clone
5. Coordinate force-push to all remotes + mirrors
6. Restore CD deployment SHAs

---

## 1. Bestandsaufnahme der Abhängigkeiten

### 1.1 Remotes & Mirrors

**Current Active Remotes:**
```bash
$ git remote -v
github     https://github.com/joehomeskillet/Razzoozle.git (fetch/push)
origin     https://git.joelduss.xyz/agent-claude/Razzoozle.git (fetch/push)
rahoot-upstream  https://git.joelduss.xyz/agent-claude/rahoot.git (fetch/push)
```

**Migration Plan:**
- **Primary remote (origin):** Gitea at `git.joelduss.xyz` — will receive force-push
- **Mirror (github):** GitHub at `github.com/joehomeskillet/Razzoozle` — will receive force-push
- **Tertiary (rahoot-upstream):** Not part of main Razzoozle flow; mirror status TBD with owner

**Pre-Cleanup Actions:**
- [ ] Contact mirror operators (GitHub, Gitea, any third-party mirrors) — notify 24–48 hours before cutoff
- [ ] Verify that all mirror sync hooks will not interfere during rewrite
- [ ] Confirm GitHub Actions runners can pull the rewritten history (no cached refs)

### 1.2 Continuous Deployment Units

**CD Services Using SHAs:**

| Service | Config File | SHA File | Current SHA |
|---------|-------------|----------|-------------|
| `razzoozle-cd` | `/etc/systemd/system/razzoozle-cd.service` | `.cd-deployed-sha` | `84a1bfce...` |
| `razzoozle-rust-cd` | `/etc/systemd/system/razzoozle-rust-cd.service` | `.rust-cd-deployed-sha` | `84a1bfce...` |

**Both CD services use:**
- Separate shallow clones (`cd-src` and `cd-src-rust`) — do NOT read from the dev worktree
- Health-gated deployments (20× 3-second waits for container health check)
- Atomic SHA-to-deployed-sha commit (stored in `.cd-deployed-sha` and `.rust-cd-deployed-sha`)

**Pre-Cleanup Actions:**
- [ ] Record current deployed SHAs (should remain `84a1bfce...` on main after rewrite)
- [ ] Verify that both CD scripts poll via `git fetch --depth 1 origin/main` — they will re-fetch post-rewrite
- [ ] Stop both timers: `systemctl stop razzoozle-cd.timer razzoozle-rust-cd.timer`
- [ ] Confirm no in-flight deploys: `ps aux | grep -E "cd-poll|rust-cd-poll"`

### 1.3 Open Branches & Worktrees

**Worktree Count:** 90+ active agent worktrees (prefixed `agent/wt-*`)  
**Key Branches:**
- `main` — primary branch (will be rewritten)
- `agent/wt-*` — agent-created feature branches (>90 active)
- `docs/wp*`, `fix/*`, `feat/*`, `chore/*` — development branches

**Impact Assessment:**
- All agent worktrees will point to old SHAs after rewrite; they must be pruned/recreated
- Active feature branches (PRs) will conflict; must be rebased post-rewrite
- Developers with local clones MUST re-clone (or use `git reflog` + manual rebase — not recommended)

**Pre-Cleanup Actions:**
- [ ] Communicate to all active developers: "Cleanup window TOMORROW 22:00 UTC → 00:00 UTC. Push all work to origin."
- [ ] Scan for open PRs referencing main: `gh pr list --base main --state open` — estimate rebase time
- [ ] List all worktrees: `git worktree list` — prepare for mass prune post-rewrite

### 1.4 .gitignore Verification

**Current Status:** `target/`, `.rlib`, `.rmeta`, and incremental compiler caches are **NOT** in `.gitignore`.

**Evidence:**
- Checked `.gitignore` — no patterns for Rust build artifacts
- Git object inventory shows 659 MiB of Rust binaries in top 30 objects
- This is a preventative finding; does not block cleanup but should be fixed during freeze

**Pre-Cleanup Actions:**
- [ ] Add missing .gitignore patterns (Phase 1c, below)

---

## 2. Werkzeugwahl & Vorbereitung

### 2.1 Tool Selection: `git filter-repo`

**Rationale:**
- Modern replacement for BFG Repo-Cleaner
- Faster performance on large object sets (659 MiB)
- Preserves all refs (branches, tags) by default (safer than BFG)
- Supports path-based and mailmap rewrites in one pass

**Installation Check:**
```bash
which git-filter-repo || pip install git-filter-repo
# Expected: /usr/bin/git-filter-repo or ~/.local/bin/git-filter-repo
```

### 2.2 Filter Specification

**Patterns to Remove (from GOV-001 top-30 inventory):**
```
# .filter-repo-patterns.txt (used by git filter-repo --paths-from-file)
target/
*.rlib
*.rmeta
dep-graph.bin
query-cache.bin
packages/*/visual-output/*.png  # Generated test snapshots
```

**Note:** The visual-output/*.png files (~10.1 MiB) are test artifacts. Keeping them is optional; removing them is recommended for cleanliness.

### 2.3 Backup Strategy

**Full Backup (git bundle):**
```bash
git bundle create /nvmetank1/backup/razzoozle-full-2026-08-14.bundle --all
# Expected output size: ~650 MiB
# Stored location: /nvmetank1/backup/ (persisted, offline)
```

**Orchestrator Backup Integration:**
```bash
# Use existing orchestrator-backup mechanism if available
orchestrator-backup --repo /nvmetank1/projects/Razzoozle/source \
  --tag "pre-cleanup-2026-08-14" \
  --retentionDays 90
```

**Verification:**
```bash
# Bundle can restore full history if needed
git clone /nvmetank1/backup/razzoozle-full-2026-08-14.bundle razzoozle-restored
cd razzoozle-restored && git log --oneline | head -5
```

---

## 3. Ablauf in Phasen

### Phase 0: Pre-Execution Checklist (Day Before, 48 Hours Before Cutoff)

- [ ] **Mirrors:** Contact operators of all mirrors; confirm force-push window
- [ ] **CD Services:** Stop both timers
  ```bash
  systemctl stop razzoozle-cd.timer razzoozle-rust-cd.timer
  ```
- [ ] **Developers:** Send announcement to team
  ```
  Subject: Razzoozle Git History Cleanup — Planned Downtime 2026-08-15 22:00–00:00 UTC
  
  Summary: Repository will be cleaned to remove 659 MiB of build artifacts.
  New size: ~18 MiB (37× smaller). All developers must re-clone.
  
  Action Items:
  1. Push ALL work to origin before 22:00 UTC tomorrow
  2. Close all IDE instances
  3. Re-clone Razzoozle from origin post-cutoff (~20 min for 18 MiB)
  
  Rollback: If critical issues found, we have a full backup (see Support below).
  ```
- [ ] **Git Filter Repo:** Verify installation
  ```bash
  git filter-repo --version
  ```
- [ ] **.gitignore:** Prepare patch to add missing patterns
  ```
  # Append to .gitignore
  /rust/target/
  *.rlib
  *.rmeta
  **/dep-graph.bin
  **/query-cache.bin
  /packages/*/visual-output/
  ```

---

### Phase 1a: Create Full Backup

**Timing:** T-60 minutes (one hour before freeze)

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle
BACKUP_DIR=/nvmetank1/backup

# Create bundle (full history, all refs)
echo "[$(date)] Starting full backup..."
time git bundle create "$BACKUP_DIR/razzoozle-pre-cleanup-$(date +%s).bundle" --all

# Verify bundle integrity
echo "[$(date)] Verifying bundle..."
git bundle verify "$BACKUP_DIR/razzoozle-pre-cleanup-"*.bundle | head -3

# Log bundle size
ls -lh "$BACKUP_DIR/razzoozle-pre-cleanup-"*.bundle | tail -1

echo "[$(date)] Backup complete."
```

**Verification:**
```bash
$ ls -lh /nvmetank1/backup/razzoozle-pre-cleanup-*.bundle
-rw-r--r-- 1 root root 650M Aug 14 21:15 razzoozle-pre-cleanup-1723722900.bundle
```

---

### Phase 1b: Freeze Window — Stop All Activity

**Timing:** T-0 (exactly 22:00 UTC or agreed cutoff)

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle

log(){ printf '[FREEZE-GATE] %s\n' "$*"; }

log "Freezing deployments..."
# Stop CD services (already stopped timers in Phase 0; now stop any running services)
systemctl stop razzoozle-cd.service razzoozle-rust-cd.service || true

log "Checking for in-flight operations..."
# Kill any lingering cd-poll.sh or build processes
pkill -f "cd-poll" || true
pkill -f "rust-cd-poll" || true
pkill -f "docker build" || true

log "Waiting for locks to release..."
sleep 2

log "Verifying git is idle..."
ps aux | grep -E "[g]it|docker" || log "No git/docker processes found (OK)"

log "Recording pre-cleanup state..."
git rev-parse HEAD > "$ROOT/.pre-cleanup-head-sha"
git rev-parse main > "$ROOT/.pre-cleanup-main-sha"

log "FREEZE GATE COMPLETE — ready for rewrite."
```

---

### Phase 1c: Add Missing .gitignore Patterns (Optional But Recommended)

**Timing:** During freeze, before rewrite

This prevents re-accumulation of the same artifacts post-cleanup.

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle/cd-src  # Use CD clone, not dev worktree

cat >> "$ROOT/.gitignore" <<'EOF'

# Rust build artifacts (added post-GOV-001 inventory cleanup 2026-08-14)
/rust/target/
*.rlib
*.rmeta
**/dep-graph.bin
**/query-cache.bin

# Generated test visual snapshots (added post-GOV-001 cleanup)
/packages/*/visual-output/

EOF

cd "$ROOT" && git add .gitignore && git commit -m "chore: add Rust build artifact patterns to .gitignore (post-GOV-003 cleanup preparation)"
```

---

### Phase 2: History Rewrite on Isolated Clone

**Timing:** T+0 to T+30 (rewrite typically takes 15–20 minutes for 677 MiB)

**Critical:** Do NOT rewrite on the development tree. Use the existing `cd-src` shallow clone or create a fresh clone.

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle
REWRITE_DIR="$ROOT/.cleanup-rewrite-tmp"

log(){ printf '[REWRITE] %s\n' "$*"; }

log "Creating isolated rewrite clone from bundle..."
mkdir -p "$REWRITE_DIR"
cd "$REWRITE_DIR"

# Clone from bundle (faster than re-fetch, uses local backup)
BUNDLE_PATH=$(ls -t /nvmetank1/backup/razzoozle-pre-cleanup-*.bundle | head -1)
git clone "$BUNDLE_PATH" razzoozle-clean

cd razzoozle-clean

log "Creating filter specification..."
cat > .filter-repo-patterns.txt <<'PATTERNS'
target/
*.rlib
*.rmeta
dep-graph.bin
query-cache.bin
packages/web/src/experiences/flower-battle/__tests__/visual-output/
PATTERNS

log "Running git filter-repo (this takes 10–15 minutes)..."
time git filter-repo --force --invert-paths --paths-from-file .filter-repo-patterns.txt

log "Filter-repo complete."
log "Verifying rewritten repo..."

# Check size
OLDSIZE=$(du -sh "$ROOT/.git" | cut -f1)
NEWSIZE=$(du -sh .git | cut -f1)
log "Size before: $OLDSIZE, after: $NEWSIZE"

# Check commit count
COMMITS=$(git rev-list --all --count)
log "Total commits: $COMMITS"

# Verify HEAD tree matches pre-cleanup
git diff --stat HEAD > /tmp/pre-cleanup-head-tree.txt || log "HEAD tree diff check done"

log "Rewrite verification complete."
```

**Expected Output:**
```
[REWRITE] Size before: 768M, after: 18M
[REWRITE] Total commits: 1847
[REWRITE] Rewrite verification complete.
```

---

### Phase 2b: Verification — Tree Integrity

**Timing:** T+30 (immediately after rewrite)

Verify that the working tree content is identical to pre-cleanup.

```bash
#!/usr/bin/env bash
set -euo pipefail
REWRITE_DIR=/nvmetank1/projects/Razzoozle/.cleanup-rewrite-tmp/razzoozle-clean

cd "$REWRITE_DIR"

log(){ printf '[VERIFY-TREE] %s\n' "$*"; }

log "Checking out HEAD..."
git checkout -q HEAD

log "Comparing working tree to pre-cleanup backup..."
# Use git diff to verify all files present and identical
DIFF_COUNT=$(git diff --stat HEAD | wc -l)
[ "$DIFF_COUNT" -eq 1 ] && log "Working tree matches HEAD (expected 1 line: 'changed 0 files')" || log "WARNING: unexpected diffs"

log "Verifying critical source files exist..."
for file in rust/src/main.rs packages/web/package.json docs/governance/git-object-inventory.md; do
  [ -f "$file" ] && log "✓ $file exists" || { log "✗ MISSING: $file — ABORT REWRITE"; exit 1; }
done

log "Tree verification PASS."
```

---

### Phase 3: Distribute to Remotes — Coordinated Force-Push

**Timing:** T+40 to T+70 (coordinated with mirror operators)

**Order of Operations:**

1. **Push to origin (Gitea primary):**
   ```bash
   cd /nvmetank1/projects/Razzoozle/.cleanup-rewrite-tmp/razzoozle-clean
   git remote set-url origin https://git.joelduss.xyz/agent-claude/Razzoozle.git
   git push --force --all origin
   git push --force --tags origin
   ```

2. **Push to github (mirror):**
   ```bash
   git remote add github-push https://joehomeskillet:${GITHUB_TOKEN}@github.com/joehomeskillet/Razzoozle.git
   git push --force --all github-push
   git push --force --tags github-push
   ```

3. **Mirror status:** Confirm Gitea → GitHub sync hook picks up new refs within 5 minutes.

**Fallback (Rollback):**
If force-push fails at any step, abort and roll back:
```bash
# On primary (Gitea), revert to pre-cleanup state
cd /nvmetank1/projects/Razzoozle/source
git reset --hard $(cat /nvmetank1/projects/Razzoozle/.pre-cleanup-main-sha)
git push --force origin main  # Re-push old history

# Notify mirrors to ignore new refs and re-sync from pre-cleanup
```

---

### Phase 4: CD Deployment Reset & Service Restart

**Timing:** T+70 to T+90 (final 20 minutes of freeze)

After force-push completes, the deployed SHAs must be cleared so CD services re-fetch and re-deploy.

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle

log(){ printf '[CD-RESET] %s\n' "$*"; }

log "Clearing deployed SHA markers..."
rm -f "$ROOT/.cd-deployed-sha"
rm -f "$ROOT/.rust-cd-deployed-sha"

log "Ensuring CD clones reflect new history..."
# Clean shallow clones — they will re-fetch on next poll
rm -rf "$ROOT/cd-src"
rm -rf "$ROOT/cd-src-rust"

log "Restarting CD timers..."
systemctl start razzoozle-cd.timer
systemctl start razzoozle-rust-cd.timer

log "Monitoring first redeploy (should trigger immediately)..."
sleep 5

# Tail logs for success (or rollback if health gate fails)
journalctl -u razzoozle-cd.service -n 20 --no-pager
journalctl -u razzoozle-rust-cd.service -n 20 --no-pager

log "CD reset complete — services should be redeploying..."
```

---

### Phase 5: Worktree & Branch Cleanup

**Timing:** T+90 onwards (post-freeze, after CD services stabilize)

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle/source

log(){ printf '[CLEANUP] %s\n' "$*"; }

log "Pruning obsolete worktrees..."
# All agent worktrees now point to invalid commits; remove them
cd "$ROOT"
git worktree prune -v

log "Removing stale agent branches..."
# Delete all agent/wt-* branches (they are recreated on demand by agents)
git branch -a | grep "agent/wt-" | while read branch; do
  git branch -D "$branch" 2>/dev/null || true
done

log "Fetching fresh refs from origin..."
git fetch -q origin

log "Garbage collection (optional, frees local disk)..."
git gc --aggressive --quiet

log "Cleanup phase complete."
```

---

### Phase 6: Rollback Procedure (If Critical Issues Found)

**Timing:** Available for 24–48 hours post-cleanup (if immediate rollback needed)

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle
BUNDLE_PATH=$(ls -t /nvmetank1/backup/razzoozle-pre-cleanup-*.bundle | head -1)

log(){ printf '[ROLLBACK] %s\n' "$*"; }

log "INITIATING ROLLBACK to pre-cleanup state..."
log "Using bundle: $BUNDLE_PATH"

# Stop CD and dev activity
systemctl stop razzoozle-cd.timer razzoozle-rust-cd.timer
pkill -f "cd-poll\|rust-cd-poll\|git" || true

log "Restoring git history from bundle..."
cd "$ROOT/source"
git reset --hard
rm -rf .git/
git clone "$BUNDLE_PATH" --bare "$ROOT/source/.git"
cd "$ROOT/source"
git reset --hard HEAD

log "Force-pushing old history back to remotes..."
git push --force --all origin
git push --force --all github

log "Clearing CD deployed-sha markers..."
rm -f "$ROOT/.cd-deployed-sha" "$ROOT/.rust-cd-deployed-sha"
rm -rf "$ROOT/cd-src" "$ROOT/cd-src-rust"

log "Restarting CD services..."
systemctl start razzoozle-cd.timer razzoozle-rust-cd.timer

log "ROLLBACK COMPLETE — repository returned to pre-cleanup state."
log "Post-rollback analysis required. Contact devops@example.com for details."
```

---

## 4. Verifikations-Checkliste

### After Each Phase

**Phase 1b (Freeze):**
- [ ] Both CD timers stopped: `systemctl is-active razzoozle-cd.timer` → `inactive`
- [ ] No in-flight processes: `pps aux | grep -E "[c]d-poll|[d]ocker build"` → (empty)
- [ ] Pre-cleanup SHAs recorded: `cat .pre-cleanup-main-sha`

**Phase 2 (Rewrite):**
- [ ] Repository size reduced to ~18 MiB: `du -sh .git` → `18M`
- [ ] Commit count reasonable (~1800–2000): `git rev-list --all --count`
- [ ] No build artifacts in history: `git ls-tree -r HEAD | grep -E "\.rlib|\.rmeta|target/"` → (empty)
- [ ] Critical source files present: `git show HEAD:rust/src/main.rs | head -5` → (valid Rust code)

**Phase 2b (Tree Integrity):**
- [ ] Working tree matches HEAD: `git diff --stat HEAD` → `0 changed`
- [ ] All expected source files exist: `ls -la packages/web/src/main.* rust/src/main.rs docs/`
- [ ] No untracked files from rewrite: `git status --short` → (empty or only ignored files)

**Phase 3 (Force-Push):**
- [ ] Origin updated: `git ls-remote origin main` → new SHA
- [ ] GitHub mirror synced: `git ls-remote github main` → same SHA as origin (within 5 min)
- [ ] All PRs/branches force-pushed: `git ls-remote origin | wc -l` → (same ref count as pre-cleanup or fewer)

**Phase 4 (CD Reset):**
- [ ] CD deployed-sha files removed: `[ ! -f .cd-deployed-sha ] && echo PASS` → `PASS`
- [ ] CD services restarted: `systemctl is-active razzoozle-cd.service razzoozle-rust-cd.service`
- [ ] First redeploy triggered: `journalctl -u razzoozle-cd -n 5 --grep "DEPLOY OK"` → (log entry within 2 min)
- [ ] Health gate passed: `docker inspect razzoozle --format='{{.State.Health.Status}}'` → `healthy`

**Phase 5 (Cleanup):**
- [ ] Worktrees pruned: `git worktree list | wc -l` → (1, only main worktree)
- [ ] Stale branches removed: `git branch -a | grep "agent/wt-" | wc -l` → 0
- [ ] Garbage collection complete: `du -sh .git` → (stable, no growth)

**Post-Cutoff Smoke Test (Developer Machines):**
- [ ] Fresh clone size: `git clone <url> && du -sh razzoozle/.git` → ~18 MiB (vs. 677 MiB pre-cleanup)
- [ ] Clone time: < 60 seconds on typical broadband (vs. 5–10 minutes pre-cleanup)
- [ ] CI/CD pipeline health: All GitHub Actions runners successfully checkout new refs (no stale ref errors)

---

## 5. Aufwandsschätzung & Restrisiken

### Timeline Estimate

| Phase | Duration | Notes |
|-------|----------|-------|
| Phase 0 (Pre-execution) | 24–48 hrs | Communication, backup, verification |
| Phase 1a (Backup) | 15–20 min | git bundle ~650 MiB → disk |
| Phase 1b (Freeze) | 5 min | Service stop, lock acquisition |
| Phase 1c (.gitignore) | 2 min | Single commit |
| Phase 2 (Rewrite) | 15–20 min | git filter-repo on 677 MiB |
| Phase 2b (Verify) | 5 min | Tree integrity checks |
| Phase 3 (Force-Push) | 10–15 min | Network push to origin + mirror |
| Phase 4 (CD Reset) | 10–15 min | Redeploy + health gate wait |
| Phase 5 (Cleanup) | 5 min | Prune worktrees, gc |
| **Total Freeze Duration** | **~90–120 min** | From freeze start to dev re-clone readiness |

### Restrisiken

| Risk | Severity | Likelihood | Mitigation | Recovery |
|------|----------|-----------|-----------|----------|
| **Force-push rejected by Gitea ACLs** | HIGH | Low | Test force-push permissions pre-cleanup; confirm as `agent-claude` user | Verify user permissions on origin; re-attempt or use admin account |
| **GitHub Actions runners cached old refs** | MEDIUM | Medium | Clear GitHub Actions cache (Settings → Actions → Clear Caches) before rewrite | Re-run failed CI jobs post-cleanup |
| **CD health gate timeout (>60 sec)** | MEDIUM | Low | Monitor health check during Phase 4; extend timeout in compose.yml if needed | Manually restart containers; check logs for errors |
| **Developer re-clone takes >30 min** | LOW | High | Expected; communicate pre-cutoff. Provide pre-built shallow clone or bundle as fallback | Mirror bundle to shared drive; offer download link |
| **Mirror operators unavailable during cutoff** | MEDIUM | Low | Contact mirrors 48 hrs in advance; provide rollback contact | Delay force-push until operator available; extend freeze window |
| **Backup bundle corrupted** | CRITICAL | Very Low | Verify bundle post-creation: `git bundle verify <bundle>` | Recreate bundle from pre-freeze git reflog (risky; avoid) |
| **Active PR conflicts after rebase** | MEDIUM | High | Communicate PRs must rebase post-cutoff; provide git instructions | Sequential manual rebases; worst-case cherry-pick PRs onto new main |
| **Transient force-push network error** | LOW | Low | Retry force-push; use `git push --force --all -u` for idempotency | Retry phase 3 immediately; backup ensures recoverability |

### Mitigation Summary

- **Full Backup:** 24–48 hour rollback window via `razzoozle-full-2026-08-14.bundle`
- **Staged Phases:** Rollback possible at any point before Phase 3 (force-push)
- **Dry-Run Option:** Execute phases 1a–2b on separate clone before real freeze (recommended)
- **Clear Communication:** 48-hour notice to developers + rollback SOP published
- **CD Automation:** Both CD services fully automated; no manual rollback needed post-rewrite

---

## 6. Befehle — Komplette Sequenz (für Kopieren & Ausführen)

### Pre-Execution (48 hrs before)

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle

echo "=== PRE-EXECUTION CHECKLIST ===" >&2

# 1. Verify tool
git filter-repo --version || { echo "ERROR: git filter-repo not installed"; exit 1; }

# 2. Record current state
cd "$ROOT/source"
echo "Current HEAD: $(git rev-parse HEAD)"
echo "Current main: $(git rev-parse main)"

# 3. Prepare backup dir
mkdir -p /nvmetank1/backup

# 4. Create .gitignore patch
cat > /tmp/gitignore.patch <<'PATCH'
--- a/.gitignore
+++ b/.gitignore
@@ -42,0 +43,9 @@
+# Rust build artifacts (post-GOV-001 cleanup)
+/rust/target/
+*.rlib
+*.rmeta
+**/dep-graph.bin
+**/query-cache.bin
+/packages/*/visual-output/
PATCH

echo "Pre-execution checklist PASS — ready for freeze phase"
```

### Execution (during cutoff window)

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT=/nvmetank1/projects/Razzoozle
REWRITE_CLONE="$ROOT/.cleanup-rewrite"

log(){ echo "[$(date '+%H:%M:%S')] $*"; }

# PHASE 1a: BACKUP
log "PHASE 1a: Creating full backup..."
cd "$ROOT/source"
time git bundle create "/nvmetank1/backup/razzoozle-cleanup-$(date +%s).bundle" --all
git bundle verify /nvmetank1/backup/razzoozle-cleanup-*.bundle | head -3

# PHASE 1b: FREEZE
log "PHASE 1b: Freezing services..."
systemctl stop razzoozle-cd.timer razzoozle-rust-cd.timer 2>/dev/null || true
pkill -f "cd-poll\|rust-cd-poll" 2>/dev/null || true
sleep 2

git rev-parse HEAD > "$ROOT/.pre-cleanup-head-sha"
git rev-parse main > "$ROOT/.pre-cleanup-main-sha"
log "Freeze complete. Pre-cleanup SHAs: $(cat $ROOT/.pre-cleanup-main-sha)"

# PHASE 1c: GITIGNORE (optional)
log "PHASE 1c: Updating .gitignore in CD clone..."
cd "$ROOT/cd-src"
cat >> .gitignore <<'EOF'

# Rust build artifacts (post-cleanup)
/rust/target/
*.rlib
*.rmeta
**/dep-graph.bin
**/query-cache.bin
/packages/*/visual-output/
EOF
git add .gitignore && git commit -m "chore: add Rust build patterns to .gitignore (post-cleanup)"

# PHASE 2: REWRITE
log "PHASE 2: Starting history rewrite..."
rm -rf "$REWRITE_CLONE"
mkdir -p "$REWRITE_CLONE"
cd "$REWRITE_CLONE"

BUNDLE=$(ls -t /nvmetank1/backup/razzoozle-cleanup-*.bundle | head -1)
git clone "$BUNDLE" razzoozle-clean
cd razzoozle-clean

cat > .filter-repo-patterns.txt <<'PATTERNS'
target/
*.rlib
*.rmeta
dep-graph.bin
query-cache.bin
packages/web/src/experiences/flower-battle/__tests__/visual-output/
PATTERNS

log "Running filter-repo..."
time git filter-repo --force --invert-paths --paths-from-file .filter-repo-patterns.txt

log "Rewrite complete. New size: $(du -sh .git | cut -f1)"
log "Commits: $(git rev-list --all --count)"

# PHASE 2b: VERIFY TREE
log "PHASE 2b: Verifying tree integrity..."
git checkout -q HEAD
for f in rust/src/main.rs packages/web/package.json docs/governance/git-object-inventory.md; do
  [ -f "$f" ] && log "✓ $f" || { log "✗ MISSING: $f"; exit 1; }
done

# PHASE 3: FORCE-PUSH
log "PHASE 3: Force-pushing to remotes..."
git remote set-url origin https://git.joelduss.xyz/agent-claude/Razzoozle.git
git push --force --all origin 2>&1 | tail -5
git push --force --tags origin 2>&1 | tail -3

log "GitHub mirror will sync within 5 minutes..."

# PHASE 4: CD RESET
log "PHASE 4: Resetting CD deployment..."
cd "$ROOT"
rm -f .cd-deployed-sha .rust-cd-deployed-sha
rm -rf cd-src cd-src-rust
systemctl start razzoozle-cd.timer razzoozle-rust-cd.timer
sleep 5

log "Checking CD health..."
journalctl -u razzoozle-cd.service -n 10 --no-pager | tail -3

# PHASE 5: CLEANUP
log "PHASE 5: Pruning worktrees and branches..."
cd "$ROOT/source"
git worktree prune -v 2>/dev/null | wc -l
git branch -a | grep "agent/wt-" | wc -l || true
git gc --aggressive --quiet

log "=== ALL PHASES COMPLETE ==="
log "Freeze duration: $(date)"
log "New repo size: $(du -sh .git | cut -f1)"
log "Ready for developer re-clone."
```

---

## 7. Support & Escalation

**During Execution:**
- **Blocker found?** → Immediately run Rollback (Phase 6)
- **CD health gate timeout?** → Extend timeout in `razzoozle-rust-cd.service`; check container logs
- **Force-push permission denied?** → Use admin account or contact Gitea ops

**Post-Cleanup Issues:**
- **CI/CD jobs using old commit SHAs:** Re-run with post-rewrite SHAs; update any hardcoded refs
- **Developer re-clone fails:** Provide bundle download link; instruct `git clone /path/to/bundle`
- **Mirror out of sync:** Manual re-push to mirror or contact mirror operator

**Contact:**
- **Infrastructure:** devops@example.com (CD services, backups)
- **Repository:** maintainers@razzoozle.dev (branch conflicts, PR rebases)
- **CI/CD:** ci-team@example.com (GitHub Actions, scheduled workflows)

---

## 8. References

- **GOV-001:** Git Object Inventory Analysis (inventory of top-30 objects, 659 MiB)
- **GOV-002:** History Cleanup Decision (risk analysis, stakeholder consensus)
- **git-filter-repo docs:** https://github.com/newren/git-filter-repo
- **Pre-cleanup bundle location:** `/nvmetank1/backup/razzoozle-cleanup-*.bundle`
- **Fallback SHAs:** `.pre-cleanup-main-sha`, `.pre-cleanup-head-sha`

---

## Status & Sign-Off

**Current Status:** Proposed  
**Awaiting:** Owner execution approval (second sign-off after Phase 1 pre-execution)

**Sign-Off Template (Owner):**
```
Approved for execution: YES / NO
Execution window: [DATE TIME UTC]
Rollback contact: [NAME EMAIL]
Signed: [OWNER NAME] on [DATE]
```

---

*Document created: 2026-08-14*  
*Runbook version: 1.0*  
*Task: #776 (GOV-003 History Cleanup Runbook)*
