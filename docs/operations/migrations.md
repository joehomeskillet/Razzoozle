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
| **Rust Embedded Migrator** | Standard | All new deployments, server startup |
| **Bash Script** (`scripts/migrate-apply.sh`) | Deprecated | Fallback/emergency only, not automated |

The bash-based migration script is kept in the repository for emergency/offline scenarios but is not part of standard operations.

---

## Migration Count

The database schema consists of **27 sequential migrations** (`001` through `027`):

| Migration | Description |
|-----------|-------------|
| `001_initial_schema.sql` | Initial database schema (domain types, tables, indexes) |
| `002_node_parity_columns.sql` | Node parity tracking columns |
| `003_theme_id_and_recap.sql` | Theme ID and recap support |
| ... | (21 more migrations) |
| `025_organizations.sql` | Multi-tenant organizations and class/org memberships |
| `026_quiz_visibility.sql` | Quiz visibility enum and column |
| `027_solo_sessions_token_hash.sql` | Hashed solo-session tokens and consumption timestamp |

**Verify locally**:
```bash
ls db/migrations/ | wc -l
# Expected output: 27
```

### Apply path for pending migrations

1. **Standard (embedded SQLx migrator):** run `razzoozle-server migrate` against the target `DATABASE_URL` before starting or rolling the server container. This is safe when the database is empty, or when `_sqlx_migrations` already exists. An existing database with no ledger must be baselined first (see below). `migrate` does not detect bash-applied history.
2. **Emergency (deprecated bash):** `scripts/migrate-apply.sh` against the target `DATABASE_URL`.

---

## Pre-Sqlx Baseline (Production Databases)

### Scenario

Legacy production databases applied migrations via the **bash script** (`scripts/migrate-apply.sh`) and therefore have **NO `_sqlx_migrations` ledger table**. This is called "pre-sqlx" state.

### Empty Database vs. Pre-Sqlx

A database without `_sqlx_migrations` is `PreSqlx` only when `has_verified_legacy_baseline` in `rust/server/src/migrate.rs` finds every required object below. `/readyz` does not audit the whole schema. HTTP 503 (`Uninitialized`) means the ledger is missing **and at least one of these objects is absent**:

- tables: `games_config`, `quizzes`, `users`, `sessions`, `classes`, `students`, `class_students`, `solo_sessions`, `assignments`, `organizations`, `organization_memberships`, `class_memberships`
- columns from migrations 023–027: `games_config.experience_modes_enabled`, `games_config.flower_battle_target_level`, `games_config.flower_battle_powerups_enabled`, `games_config.flower_battle_acid_rain_enabled`, `games_config.flower_battle_powerup_threshold`, `quizzes.organization_id`, `users.organization_id`, `classes.organization_id`, `quizzes.visibility`, `solo_sessions.id`, `solo_sessions.token_hash`, `solo_sessions.consumed_at`
- unique constraint `solo_sessions_token_hash_key` on `solo_sessions`

If every listed object is present, `/readyz` returns HTTP 200 even when some other object is missing. `game_results` is not in the list, so a database without that table still passes this check.

An empty database has none of the listed objects, so `/readyz` returns HTTP 503. Run `razzoozle-server migrate` on an empty database before starting the server. Do not use that command to catch up a database that already has schema or rows and has no ledger. `execute_migrate` calls `sqlx::migrate!().run()`, which creates an empty ledger and applies every file whose version is not recorded. Migration `014_class_students_junction.sql` then backfills `class_students` from `students.class_id` (`WHERE class_id IS NOT NULL`) and can restore a membership that was removed from the junction while the legacy column still holds the old class id.

### Ledger Semantics

The readiness probe recognizes four database states:

1. **`_sqlx_migrations` table does NOT exist AND any listed required object is absent** (`Uninitialized`)
   - Status: ✗ Not acceptable
   - Readiness check (`/readyz`): ✗ RED (HTTP 503)
   - Action: On an empty database, run `razzoozle-server migrate`. On a database that already has schema or rows, baseline the applied versions first (see below), then run `migrate` so only unrecorded versions apply

2. **`_sqlx_migrations` table does NOT exist AND every listed required object is present** (`PreSqlx`)
   - Status: ✓ Acceptable for `/readyz` only. This is not proof that every migration file has already been applied
   - Readiness check (`/readyz`): ✓ GREEN (with warning in logs)
   - Action: Baseline the applied versions with their SQLx checksums, then run `razzoozle-server migrate`. Do not run `migrate` while the ledger is still missing

3. **`_sqlx_migrations` table EXISTS and is COMPLETE** (27 entries)
   - Status: ✓ Acceptable
   - Readiness check (`/readyz`): ✓ GREEN
   - Action: Migrator is a no-op (idempotent)

4. **`_sqlx_migrations` table EXISTS but is INCOMPLETE** (<27 entries)
   - Status: ✗ Not acceptable
   - Readiness check (`/readyz`): ✗ RED (HTTP 503)
   - Action: Run `razzoozle-server migrate` until ledger is complete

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

Both Docker examples below start the migrate job. For an existing database with no `_sqlx_migrations` ledger, finish **Pre-Sqlx Baseline Initialization** first. That includes a database already at migration 026. Do not start either example until the ledger records the applied versions. Without that baseline, `razzoozle-server migrate` creates an empty ledger and replays every unrecorded file. Migration `014_class_students_junction.sql` inserts `class_students` from `students.class_id` (`WHERE class_id IS NOT NULL`) and can restore a membership that was removed from the junction while the legacy column still points at the old class. An empty database, or a database that already has the ledger, does not need that baseline.

**Docker Compose (reference stack in `docker-compose.yaml`)**:
Existing database without a ledger: baseline first, then run this command. `docker compose up -d` starts the `migrate` service (`depends_on: migrate: condition: service_completed_successfully`). The `app` service uses `razzoozle-server healthcheck` (which probes `/readyz`):
```bash
docker compose up -d
```

**Standalone `docker run` deployment**:
Existing database without a ledger: baseline first. Step 1 runs `razzoozle-server migrate` on `DATABASE_URL`.
```bash
# 1. One-shot migration job. Existing database without a ledger: baseline first.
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
# Connect to the database and check migration count
psql $DATABASE_URL -c "SELECT COUNT(*) FROM _sqlx_migrations;"
# Expected output: 27

# View all applied migrations with timestamps
psql $DATABASE_URL -c "SELECT installed_on, version, description, success FROM _sqlx_migrations ORDER BY installed_on;"
```

### Idempotency

If you run the migrator again:
- It checks the `_sqlx_migrations` ledger
- Already-applied migrations are skipped (no-op)
- Only new migrations (if any) are executed
- Server can be started/stopped/restarted safely

---

## Migration Failure

If the migration process fails:

### 1. Check Error Logs

Review the server or migration logs for the specific error:

```bash
# If running in Docker:
docker logs <container-id> | grep -i "migrate"

# If running standalone:
cargo run --bin razzoozle-server -- migrate 2>&1 | grep -i error
```

**Common errors**:
- `duplicate key value violates unique constraint` — constraint already exists
- `column ... already exists` — prior partial migration applied
- `permission denied` — insufficient database user permissions

### 2. Restore from Backup

If an error occurs, restore the pre-migration database from backup:

```bash
# Restore the database
pg_restore \
  -U postgres \
  -h localhost \
  -d razzoozle \
  razzoozle_YYYYMMDD_HHMMSS.dump

# This drops and recreates the schema, returning the database to backup state
```

The `_sqlx_migrations` ledger will also be restored to its backup state. After restore, retry the migrator.

### 3. Investigate Root Cause

Before retrying:
- Check if the database schema has been manually modified outside of migrations
- Verify that no migrations were partially applied by a previous failed run
- Confirm database permissions are correct for the server user
- Check the specific migration SQL in `db/migrations/` to understand what was attempted

### 4. Retry Migrations

Once the root cause is addressed:

```bash
# Restore from backup (if not already done)
pg_restore -U postgres -h localhost -d razzoozle razzoozle_backup.dump

# Run migrations again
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

The only recovery mechanism is to **restore from a pre-migration backup**:

```bash
# 1. Restore the database to the backup point
pg_restore \
  -U postgres \
  -h localhost \
  -d razzoozle \
  razzoozle_YYYYMMDD_HHMMSS.dump

# 2. This restores both the schema AND the migration ledger to the backup state

# 3. After restore, you can re-apply migrations from that point forward
razzoozle-server migrate
```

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
psql $DATABASE_URL -c "SELECT COUNT(*) FROM _sqlx_migrations;"
# Expected: 27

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

On an existing database, verify the applied migrations and baseline the ledger **before** the first `razzoozle-server migrate`:

1. Decide which files in `db/migrations/` are already applied. Confirm the schema and the data effects. Do not infer the version from `/readyz`: that probe only checks the objects listed above.
2. For each applied file, compute the SQLx checksum from the same revision as the binary you will run. SQLx 0.7 hashes the exact file bytes with SHA-384 (`Sha384::digest(sql.as_bytes())` in `sqlx-core`). The version is the numeric filename prefix (`014_class_students_junction.sql` → `14`). The description is the rest of the name without `.sql`, with underscores replaced by spaces (`class students junction`).
3. Create the ledger if needed. SQLx uses this shape:

```sql
CREATE TABLE IF NOT EXISTS _sqlx_migrations (
    version BIGINT PRIMARY KEY,
    description TEXT NOT NULL,
    installed_on TIMESTAMPTZ NOT NULL DEFAULT now(),
    success BOOLEAN NOT NULL,
    checksum BYTEA NOT NULL,
    execution_time BIGINT NOT NULL
);
```

4. Insert one successful row per applied version, with that checksum and `execution_time = 0`. Do not insert a version that is not actually applied, and do not insert a version the binary does not contain (`VersionMissing`).

```bash
# Hex digest of the file. Store those bytes, not the hex text.
sha384sum db/migrations/014_class_students_junction.sql
```

```sql
INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time)
VALUES (
  14,
  'class students junction',
  true,
  decode('<sha384 hex of that file>', 'hex'),
  0
);
```

5. Run `razzoozle-server migrate`. SQLx checks the stored checksums and applies only versions that are missing from the ledger.

A row without the real checksum makes the next `migrate` fail with `VersionMismatch`. Running `migrate` against a missing ledger on a database that already has tables replays every file, including migration 014's backfill from `students.class_id`.

An empty database has no applied migrations. Skip the baseline and run `razzoozle-server migrate` directly.

---

## References

- **ADR 006**: `docs/adr/006-embedded-migration-architecture.md` — Detailed rationale for embedded vs. bash migrations
- **Migration Source**: `db/migrations/` — All 27 SQL migration files
- **Migration Runner**: `rust/server/src/migrate.rs` — Embedded migrator implementation, pre-sqlx detection, ledger semantics
- **Deprecated Script**: `scripts/migrate-apply.sh` — Legacy bash-based migrator (fallback/emergency only)
- **PostgreSQL Backup**: [pg_dump documentation](https://www.postgresql.org/docs/current/app-pgdump.html)
- **PostgreSQL Restore**: [pg_restore documentation](https://www.postgresql.org/docs/current/app-pgrestore.html)
