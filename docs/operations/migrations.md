# Database Migrations

This document describes the migration architecture, procedures for applying migrations, and recovery steps.

## Architecture Overview

Razzoozle uses **SQLx embedded database migrations** as the standard migration system (see ADR 006: `docs/adr/006-embedded-migration-architecture.md`).

### How It Works

- Migration SQL files are embedded in the Rust server binary at compile time via SQLx macros
- A migration ledger (`_sqlx_migrations` table) tracks applied migrations
- The migrator skips a version only when `_sqlx_migrations` already stores that version with the same SHA-384 checksum as the embedded SQL. A missing ledger is not that record: `razzoozle-server migrate` then applies every file
- **Parallel-safe** — SQLx uses PostgreSQL advisory locks to prevent concurrent conflicts
- **Deterministic** — all migrations run in order, no skipping or manual intervention needed

### Standard vs. Deprecated

| Component | Status | Used When |
|-----------|--------|-----------|
| **Rust Embedded Migrator** | Standard | Deployment migration job |
| **Bash Script** (`scripts/migrate-apply.sh`) | Deprecated | Legacy reference only |

Do not run `scripts/migrate-apply.sh` against an existing database. It replays every migration from 001 and does not record entries in `_sqlx_migrations`. Migration 014 can restore stale class memberships from `students.class_id`. If the script stops after 014 and before 015, the orphan cleanup trigger remains active and can delete a student when their last class membership is removed.

---

## Migration Count

The database schema consists of **29 sequential migrations** (`001` through `029`):

| Migration | Description |
|-----------|-------------|
| `001_initial_schema.sql` | Initial database schema (domain types, tables, indexes) |
| `002_node_parity_columns.sql` | Node parity tracking columns |
| `003_theme_id_and_recap.sql` | Theme ID and recap support |
| ... | (21 more migrations) |
| `025_organizations.sql` | Multi-tenant organizations and class/org memberships |
| `026_quiz_visibility.sql` | Quiz visibility enum and column |
| `027_solo_sessions_token_hash.sql` | Hashed solo-session tokens and consumption timestamp |
| `029_catalog_add_requests.sql` | Saved entry for each catalog add request |

**Verify locally**:
```bash
ls db/migrations/ | wc -l
# Expected output: 29
```

### Apply path for pending migrations

Run `razzoozle-server migrate` against the target `DATABASE_URL` before starting or rolling the server container. On an existing database, first [verify the ledger against every migration already applied](#pre-sqlx-baseline-initialization-for-existing-databases). Complete or repair the baseline if any applied version is missing. Repeat this check before a retry. `migrate` does not detect bash-applied history.

---

## Pre-Sqlx Baseline (Production Databases)

### Scenario

Legacy production databases applied migrations via the **bash script** (`scripts/migrate-apply.sh`) and therefore have **NO `_sqlx_migrations` ledger table**. This is called "pre-sqlx" state.

### Empty Database vs. Pre-Sqlx

A database without `_sqlx_migrations` is `PreSqlx` only when `has_verified_legacy_baseline` in `rust/server/src/migrate.rs` finds every required object below. `/readyz` does not audit the whole schema. HTTP 503 (`Uninitialized`) means the ledger is missing **and at least one of these objects is absent**:

- tables: `games_config`, `quizzes`, `users`, `sessions`, `classes`, `students`, `class_students`, `solo_sessions`, `assignments`, `organizations`, `organization_memberships`, `class_memberships`, `catalog_add_requests`
- columns from migrations 023–027: `games_config.experience_modes_enabled`, `games_config.flower_battle_target_level`, `games_config.flower_battle_powerups_enabled`, `games_config.flower_battle_acid_rain_enabled`, `games_config.flower_battle_powerup_threshold`, `quizzes.organization_id`, `users.organization_id`, `classes.organization_id`, `quizzes.visibility`, `solo_sessions.id`, `solo_sessions.token_hash`, `solo_sessions.consumed_at`
- unique constraint `solo_sessions_token_hash_key` on `solo_sessions`

If every listed object is present, `/readyz` returns HTTP 200 even when some other object is missing. `game_results` is not in the list, so a database without that table still passes this check.

An empty database has none of the listed objects, so `/readyz` returns HTTP 503. Run `razzoozle-server migrate` on an empty database before starting the server. Do not use that command to catch up a database that already has schema or rows and has no ledger. `execute_migrate` calls `sqlx::migrate!().run()`, which creates an empty ledger and applies every file whose version is not recorded. Migration `014_class_students_junction.sql` then backfills `class_students` from `students.class_id` (`WHERE class_id IS NOT NULL`) and can restore a membership that was removed from the junction while the legacy column still holds the old class id.

### Ledger Semantics

The readiness probe recognizes four database states. The expected count comes from the migrations embedded in the server binary (27 in this release).

1. **`_sqlx_migrations` table does NOT exist AND any listed required object is absent** (`Uninitialized`)
   - Status: ✗ Not acceptable
   - Readiness check (`/readyz`): ✗ RED (HTTP 503)
   - Action: On an empty database, run `razzoozle-server migrate`. On a database that already has schema or rows, baseline the applied versions first (see below), then run `migrate` so only unrecorded versions apply

2. **`_sqlx_migrations` table does NOT exist AND every listed required object is present** (`PreSqlx`)
   - Status: ✓ Acceptable for `/readyz` only. This is not proof that every migration file has already been applied
   - Readiness check (`/readyz`): ✓ GREEN (with warning in logs)
   - Action: Baseline the applied versions with their SQLx checksums, then run `razzoozle-server migrate`. Do not run `migrate` while the ledger is still missing

3. **`_sqlx_migrations` table EXISTS and has exactly 27 successful entries** (`success = true`)
   - Status: ✓ Acceptable
   - Readiness check (`/readyz`): ✓ GREEN. The probe checks the count of successful rows
   - Action: Verify versions and checksums before invoking the migrator. With every embedded version recorded successfully and matching its checksum, the migrator has no pending work

4. **`_sqlx_migrations` table EXISTS but the successful entry count differs from 27**
   - Status: ✗ Not acceptable
   - Readiness check (`/readyz`): ✗ RED (HTTP 503). For example, 27 total rows with one failed row count as 26 successful migrations
   - Action: Reconcile the ledger with the applied versions and resolve failed entries before running `razzoozle-server migrate` for genuinely pending migrations

**Implementation reference**: `rust/server/src/migrate.rs`

---

## Backup Before Migration

**Always backup before any production database migration.**

```bash
# Create a full database backup in custom format (allows selective restore)
pg_dump -Fc \
  -U postgres \
  -h localhost \
  razzoozle > razzoozle_$(date +%Y%m%d_%H%M%S).dump

# Verify backup size (should be > 1 MB for a populated database)
ls -lh razzoozle_*.dump
```

**Best practices**:
- Stop the server or drain connections before backup
- Store backups in a safe location (replicated storage, offsite)
- Test restore procedures periodically
- Include backup timestamp in filename

---

## Apply Migrations (Standard Procedure)

### Docker Deployment

The Docker image (`rust/Dockerfile`) defaults to serving HTTP/WebSocket traffic (`CMD ["razzoozle-server"]`); `main.rs` separates `serve` and `migrate`, so starting the container without running `migrate` first leaves pending migrations unapplied and causes `/readyz` (and the container `HEALTHCHECK`) to fail with HTTP 503.

Gate release and traffic on `/readyz` returning HTTP 200.

Both Docker examples below start the migrate job. On any existing database, including one already at migration 026, complete the [baseline and ledger checks](#pre-sqlx-baseline-initialization-for-existing-databases) before starting either example. A missing row for migration 014 can cause the migrator to restore an old class membership even when `_sqlx_migrations` exists.

**Docker Compose (reference stack in `docker-compose.yaml`)**:
On an existing database, verify the ledger first. `docker compose up -d` starts the `migrate` service (`depends_on: migrate: condition: service_completed_successfully`). The `app` service uses `razzoozle-server healthcheck` (which probes `/readyz`):
```bash
docker compose up -d
```

**Standalone `docker run` deployment**:
On an existing database, verify the ledger first. Step 1 runs `razzoozle-server migrate` on `DATABASE_URL`.
```bash
# 1. One-shot migration job. Verify the ledger first on any existing database.
docker run --rm \
  -e DATABASE_URL=postgresql://user:password@host:5432/razzoozle \
  razzoozle-rust:latest \
  razzoozle-server migrate

# 2. Start the server container (CMD ["razzoozle-server"])
docker run -d --name razzoozle-rust \
  -p 127.0.0.1:3012:3020 \
  -e DATABASE_URL=postgresql://user:password@host:5432/razzoozle \
  razzoozle-rust:latest

# 3. Release gate: wait for /readyz == 200
curl -fsS http://127.0.0.1:3012/readyz
```

### Standalone / Local Testing

Use an empty database or verify the ledger against the applied versions before running either command.

```bash
# Set the database connection string
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/razzoozle

# Option A: Run the compiled server binary
razzoozle-server migrate

# Option B: From source (requires Rust toolchain)
cargo run --bin razzoozle-server -- migrate
```

### Verification

After migrations complete, verify the ledger table:

```bash
# Connect to the database and count successful migrations, as /readyz does
psql $DATABASE_URL -c "SELECT COUNT(*) FROM _sqlx_migrations WHERE success = true;"
# Expected output: 29

# View all applied migrations with timestamps
psql $DATABASE_URL -c "SELECT installed_on, version, description, success FROM _sqlx_migrations ORDER BY installed_on;"
```

### Idempotency

Before each run on an existing database, verify that the ledger records every already-applied migration with `success = true` and the checksum from the target binary's revision. The migrator checks the ledger and skips all recorded migrations with matching checksums.

---

## Migration Failure

If the migration process fails:

### 1. Check Error Logs

Inspect the stderr captured from the failed migration job. For a Docker job, use its logs.

```bash
docker logs <container-id> | grep -i "migrate"
```

**Common errors**:
- `duplicate key value violates unique constraint` — constraint already exists
- `column ... already exists` — prior partial migration applied
- `permission denied` — insufficient database user permissions

### 2. Restore from Backup

Restore the pre-migration backup into a newly created, empty recovery database. Use one transaction so an interrupted or failed restore cannot leave a partial state.

```bash
pg_restore \
  --single-transaction \
  -U postgres \
  -h localhost \
  -d razzoozle_recovery \
  razzoozle_YYYYMMDD_HHMMSS.dump
```

The `_sqlx_migrations` ledger will also be restored to its backup state. Point `DATABASE_URL` at the recovery database before verifying the restored ledger and retrying.

### 3. Investigate Root Cause

Before retrying:
- Check if the database schema has been manually modified outside of migrations
- Verify that no migrations were partially applied by a previous failed run
- Verify that every already-applied version has a successful ledger row with the correct checksum. Follow [Pre-Sqlx Baseline Initialization](#pre-sqlx-baseline-initialization-for-existing-databases) if the ledger is missing or partial
- Confirm database permissions are correct for the server user
- Check the specific migration SQL in `db/migrations/` to understand what was attempted

### 4. Retry Migrations

Once the root cause is addressed and the ledger check has passed on the database you will migrate:

```bash
# Run migrations again only after verifying the ledger on the restored database
razzoozle-server migrate
```

If the error persists, **contact the maintainers** with:
- Specific error message from logs
- Database version (`SELECT version();`)
- Steps to reproduce

---

## Rollback (Recovery to Prior State)

SQLx migrations are **forward-only** — there are no "down" migrations to undo individual migration steps.

### To Rollback to a Previous Database State

Follow [Restore from Backup](#2-restore-from-backup) to recover the schema and ledger together. Verify the restored ledger against the already-applied versions before reapplying pending migrations.

**Critical**: Always create backups BEFORE any production migration. This is your only rollback option.

---

## Testing Migrations Locally

To verify migrations work in your development environment:

### Setup Local PostgreSQL

```bash
# Start a temporary PostgreSQL container
docker run -d \
  --name razzoozle-db \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=razzoozle \
  -p 5432:5432 \
  postgres:14-alpine
```

### Run Migrations from Source

```bash
# Set DATABASE_URL to local database
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/razzoozle

# Run migrations from source
cargo run --bin razzoozle-server -- migrate

# Verify
psql $DATABASE_URL -c "SELECT COUNT(*) FROM _sqlx_migrations WHERE success = true;"
# Expected: 29

# View detailed migration history
psql $DATABASE_URL << EOF
SELECT
  installed_on,
  version,
  description,
  success,
  execution_time / 1000000000.0 as execution_time_seconds
FROM _sqlx_migrations
ORDER BY installed_on;
EOF
```

### Cleanup

```bash
# Stop and remove the test container
docker stop razzoozle-db
docker rm razzoozle-db
```

---

## Pre-Sqlx Baseline Initialization (For Existing Databases)

`razzoozle-server migrate` does not detect a bash-applied schema and does not skip files that are already applied. SQLx 0.7 (`Migrator::run`) creates `_sqlx_migrations` when it is missing, then applies every embedded file whose version is absent. A recorded version whose checksum differs from the file aborts with `VersionMismatch` and is not applied again.

On an existing database, verify the applied migrations and reconcile the ledger **before** the first `razzoozle-server migrate` and before any retry. Keep other migration jobs stopped during this procedure.

1. Decide which files in `db/migrations/` are already applied. Confirm the schema and the data effects. Do not infer the version from `/readyz`: that probe only checks the objects listed above.
2. For each applied file, compute the SQLx checksum from the same revision as the binary you will run. SQLx 0.7 hashes the exact file bytes with SHA-384 (`Sha384::digest(sql.as_bytes())` in `sqlx-core`). The version is the numeric filename prefix (`014_class_students_junction.sql` → `14`). The description is the rest of the name without `.sql`, with underscores replaced by spaces (`class students junction`).

```bash
# Hex digest of the file. Store those bytes, not the hex text.
sha384sum db/migrations/014_class_students_junction.sql
```

3. If the ledger is missing or has gaps, open a single `psql` session. Create the table and insert all missing baseline rows in the **same transaction**. Keep that session open through verification and commit.

```sql
\set ON_ERROR_STOP on
BEGIN;

CREATE TABLE IF NOT EXISTS _sqlx_migrations (
    version BIGINT PRIMARY KEY,
    description TEXT NOT NULL,
    installed_on TIMESTAMPTZ NOT NULL DEFAULT now(),
    success BOOLEAN NOT NULL,
    checksum BYTEA NOT NULL,
    execution_time BIGINT NOT NULL
);

-- Example for version 014. Repeat for each verified applied version missing from the ledger.
INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time)
VALUES (
  14,
  'class students junction',
  true,
  decode('<sha384 hex of that file>', 'hex'),
  0
);
```

4. Inspect the ledger in the same session before committing. Compare each version with the verified list from step 1 and each checksum with step 2. For a database at 026, every version 001–026, including 014, must have a row with `success = true` and the matching checksum. Investigate failed rows, unexpected versions and checksum mismatches before proceeding. Only record versions confirmed applied and embedded in the target binary.

```sql
SELECT version, success, encode(checksum, 'hex') AS checksum_hex
FROM _sqlx_migrations
ORDER BY version;
```

5. If you opened a transaction, run `COMMIT;` only after the check passes. On a mismatch or SQL error, run `ROLLBACK;` and resolve the discrepancy before repeating the check. A disconnect before commit rolls back the table creation and inserts together. If interrupted, reconnect and repeat the check against the committed ledger before retrying the baseline or starting `migrate`. A ledger left by an earlier partial baseline must be reconciled first.
6. Run `razzoozle-server migrate` only when the committed ledger accounts for every applied migration. SQLx checks stored checksums and applies only missing versions.

A row without the real checksum makes the next `migrate` fail with `VersionMismatch`. If an already-applied version is missing from the ledger, SQLx can replay it, including migration 014's backfill from `students.class_id`.

An empty database has no applied migrations. Skip the baseline and run `razzoozle-server migrate` directly.

---

## References

- **ADR 006**: `docs/adr/006-embedded-migration-architecture.md` — Detailed rationale for embedded vs. bash migrations
- **Migration Source**: `db/migrations/` — All 29 SQL migration files
- **Migration Runner**: `rust/server/src/migrate.rs` — Embedded migrator implementation, pre-sqlx detection, ledger semantics
- **Deprecated Script**: `scripts/migrate-apply.sh` — Legacy bash-based migrator kept for reference
- **PostgreSQL Backup**: [pg_dump documentation](https://www.postgresql.org/docs/current/app-pgdump.html)
- **PostgreSQL Restore**: [pg_restore documentation](https://www.postgresql.org/docs/current/app-pgrestore.html)
