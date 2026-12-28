# Database Migrations

This document describes the migration architecture, procedures for applying migrations, and recovery steps.

## Architecture Overview

Razzoozle uses **SQLx embedded database migrations** as the standard migration system (see ADR 006: `docs/adr/006-embedded-migration-architecture.md`).

### How It Works

- Migration SQL files are embedded in the Rust server binary at compile time via SQLx macros
- A migration ledger (`_sqlx_migrations` table) tracks applied migrations
- The migrator skips recorded versions with the embedded SHA-384 checksum. The one supported legacy checksum is handled by the [025 upgrade](#upgrade-from-the-original-migration-025). With no ledger, `razzoozle-server migrate` applies every file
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

The database schema consists of **30 sequential migrations** (`001` through `030`):

| Migration | Description |
|-----------|-------------|
| `001_initial_schema.sql` | Initial database schema (domain types, tables, indexes) |
| `002_node_parity_columns.sql` | Node parity tracking columns |
| `003_theme_id_and_recap.sql` | Theme ID and recap support |
| ... | (21 more migrations) |
| `025_organizations.sql` | Multi-tenant organizations and class/org memberships |
| `026_quiz_visibility.sql` | Quiz visibility enum and column |
| `027_solo_sessions_token_hash.sql` | Hashed solo-session tokens and consumption timestamp |
| `028_repair_legacy_organizations.sql` | Reconciles installations that applied the original 025 |
| `029_catalog_add_requests.sql` | Saved entry for each catalog add request |
| `030_class_assignments.sql` | Class assignments with attempts and child sign-in. Quizzes with assignments can no longer be deleted |

**Verify locally**:
```bash
ls db/migrations/ | wc -l
# Expected output: 30
```

### Apply path for pending migrations

Run `razzoozle-server migrate` against the target `DATABASE_URL` before starting or rolling the server container. On an existing database, first [verify the ledger against every migration already applied](#pre-sqlx-baseline-initialization-for-existing-databases). Complete or repair the baseline if any applied version is missing. Repeat this check before a retry. `migrate` does not detect bash-applied history.

### Upgrade from the original migration 025

The original `025_organizations.sql` from `origin/main` attempted to insert `students.id` into a column referencing `users.id`. It could succeed on empty databases or when every student ID involved matched a user ID. Those matches could grant unrelated users a membership or leave a class owner with the student role. On a foreign-key error SQLx rolled back 025, leaving the ledger at 024.

After checking the ledger and backing up the database, run `razzoozle-server migrate` with the new binary:

- **At 024**: The binary applies the corrected 025, preserving the roster in `class_students`, then applies the remaining migrations.
- **At 025, 026 or 027 with the original checksum**: The binary checks migrations 001–024 and proceeds under the SQLx advisory lock. Migration 028 verifies the organization and membership foreign keys and adds the organization foreign keys the original 025 could skip when another schema used the same constraint names. It removes student-role memberships created by the original SQLx transaction and restores the teacher role for matching class owners. SQLx uses the same transaction timestamp for those inserts and the 025 ledger entry. Migration 028 records the corrected 025 checksum in the same transaction as the repair.
- **With an unknown checksum, or if schema verification fails**: Investigate the ledger or schema reported by `migrate` before retrying. A failed 028 rolls back its changes to the memberships, schema and 025 checksum. Migration 027 may already have committed.

The original 025 checksum is `e597226cdd65c8c9798dd133e90171386018534770b5a9c1939d5acbc62b45af81ab6feb9f5ca8710dc34df0f8247292`. Preserve the original SQLx `installed_on` timestamp and checksum until the repair completes. Migration 028 aborts if `_legacy_default` is missing or its `created_at` does not match `installed_on`. This can happen when the Bash script applied 025 and a ledger row was added later. Reconcile that history and the affected memberships before applying a baseline.

---

## Pre-Sqlx Baseline (Production Databases)

### Scenario

Legacy production databases applied migrations via the **bash script** (`scripts/migrate-apply.sh`) and therefore have **NO `_sqlx_migrations` ledger table**. This is called "pre-sqlx" state.

### Empty Database vs. Pre-Sqlx

A database without `_sqlx_migrations` is `PreSqlx` only when `has_verified_legacy_baseline` in `rust/server/src/migrate.rs` finds every required object below. `/readyz` does not audit the whole schema. HTTP 503 (`Uninitialized`) means the ledger is missing **and at least one of these objects is absent**:

- tables: `games_config`, `quizzes`, `users`, `sessions`, `classes`, `students`, `class_students`, `solo_sessions`, `assignments`, `organizations`, `organization_memberships`, `class_memberships`, `catalog_add_requests`, `assignment_attempts`, `assignment_access`
- columns from migrations 023–030: `games_config.experience_modes_enabled`, `games_config.flower_battle_target_level`, `games_config.flower_battle_powerups_enabled`, `games_config.flower_battle_acid_rain_enabled`, `games_config.flower_battle_powerup_threshold`, `quizzes.organization_id`, `users.organization_id`, `classes.organization_id`, `quizzes.visibility`, `solo_sessions.id`, `solo_sessions.token_hash`, `solo_sessions.consumed_at`, `assignments.show_solutions`
- unique constraint `solo_sessions_token_hash_key` on `solo_sessions`

If every listed object is present, `/readyz` returns HTTP 200 even when some other object is missing. `game_results` is not in the list, so a database without that table still passes this check.

An empty database has none of the listed objects, so `/readyz` returns HTTP 503. Run `razzoozle-server migrate` on an empty database before starting the server. Baseline an existing database without a ledger before using this command. SQLx creates an empty ledger when none exists and applies every unrecorded version. Migration `014_class_students_junction.sql` then backfills `class_students` from `students.class_id` (`WHERE class_id IS NOT NULL`) and can restore a membership that was removed from the junction while the legacy column still holds the old class id.

### Ledger Semantics

The readiness probe compares the ledger with the versions and checksums embedded in the server binary.

1. **`_sqlx_migrations` table does NOT exist AND any listed required object is absent** (`Uninitialized`)
   - Status: ✗ Not acceptable
   - Readiness check (`/readyz`): ✗ RED (HTTP 503)
   - Action: On an empty database, run `razzoozle-server migrate`. On a database that already has schema or rows, baseline the applied versions first (see below), then run `migrate` so only unrecorded versions apply

2. **`_sqlx_migrations` table does NOT exist AND every listed required object is present** (`PreSqlx`)
   - Status: ✓ Acceptable for `/readyz` only. This is not proof that every migration file has already been applied
   - Readiness check (`/readyz`): ✓ GREEN (with warning in logs)
   - Action: Baseline the applied versions with their SQLx checksums, then run `razzoozle-server migrate`. Do not run `migrate` while the ledger is still missing

3. **The ledger contains every embedded version with `success = true` and its expected checksum**
   - Status: ✓ Acceptable
   - Readiness check (`/readyz`): ✓ GREEN (HTTP 200)

4. **The ledger is missing versions or contains a failed row, unexpected version or checksum mismatch**
   - Status: ✗ Not acceptable
   - Readiness check (`/readyz`): ✗ RED (HTTP 503). The server log identifies the ledger problem. The original 025 checksum is reported as requiring repair
   - Action: Verify the ledger and run `razzoozle-server migrate` for pending migrations or the supported 025 repair

**Implementation reference**: `rust/server/src/migrate.rs`

---

## Backup Before Migration

**Always back up the database that `migrate` will change.** A dump of a different database with the same name, for example a local PostgreSQL on `localhost`, also succeeds and leaves the real target without a backup. Use the commands for your deployment. Continue only after they print `Backup verified`.

### Docker Compose

[docker-compose.yaml](../../docker-compose.yaml) publishes no PostgreSQL port. The server and the migrator get their database URL separately: `app` from `.secrets/database_url`, `migrate` from `.env` (or `RAZZOOZLE_MIGRATE_ENV_FILE`). Print the host and database name of both, without the password:

```bash
sed 's#.*@##' .secrets/database_url
grep '^DATABASE_URL=' .env | sed 's#.*@##'
```

Both lines must name the same database. The commands below fit the bundled `db` service. Set `db` to the printed database name (`razzoozle` unless you changed it, for example after a restore). For a database on another server, use the [standalone commands](#standalone) with that URL.

Run the commands from the repository root. Start only `db`: a plain `docker compose up` also runs `migrate`.

```bash
docker compose stop app
docker compose up -d --wait db

db=razzoozle
dump="${db}_$(date +%Y%m%d_%H%M%S).dump"
docker compose exec -T db pg_dump -U razzoozle -d "$db" -Fc > "$dump" \
  && docker compose exec -T db pg_restore -f /dev/null < "$dump" \
  && echo "Backup verified: $dump" \
  || { echo "Backup failed, do not migrate"; false; }
docker compose exec -T db psql -U razzoozle -d "$db" \
  -c "SELECT version, success FROM _sqlx_migrations ORDER BY version;"
```

The last command shows the migration ledger. If it is missing or has gaps on a database with data, follow the [baseline steps](#pre-sqlx-baseline-initialization-for-existing-databases) first.

The `config` volume (files, media, game snapshots) is not part of the dump. Copy it while `app` is stopped:

```bash
docker compose cp app:/config "config_$(date +%Y%m%d_%H%M%S)"
```

### Standalone

Stop the server first. Run the backup in the shell that will run `migrate`, so both use the same `DATABASE_URL`. The PostgreSQL client tools must not be older than the database server.

```bash
dump="razzoozle_$(date +%Y%m%d_%H%M%S).dump"
pg_dump -Fc --dbname="${DATABASE_URL:?DATABASE_URL is not set}" --file="$dump" \
  && pg_restore -f /dev/null "$dump" \
  && echo "Backup verified: $dump" \
  || { echo "Backup failed, do not migrate"; false; }
```

`pg_restore -f /dev/null` reads the whole archive and fails on a damaged or truncated file. It restores nothing.

**Best practices**:
- Store backups in a safe location (replicated storage, offsite)
- Test restore procedures periodically
- Include backup timestamp in filename

---

## Apply Migrations (Standard Procedure)

### Docker Deployment

The Docker image (`rust/Dockerfile`) defaults to serving HTTP/WebSocket traffic (`CMD ["/usr/local/bin/razzoozle-server"]`); `main.rs` separates `serve` and `migrate`, so starting the container without running `migrate` first leaves pending migrations unapplied and causes `/readyz` to fail with HTTP 503. The container `HEALTHCHECK` probes `/livez` and stays green.

Gate release and traffic on `/readyz` returning HTTP 200 with `"db":"connected"`. Without a database pool the endpoint also returns HTTP 200; [`REQUIRE_DATABASE=1`](configuration.md#require_database) on the `app` service stops the server instead.

The Docker command below starts the migrate job on a fresh database. Before migrating any existing database, [back it up](#backup-before-migration) and complete the [baseline and ledger checks](#pre-sqlx-baseline-initialization-for-existing-databases). A missing row for migration 014 can cause the migrator to restore an old class membership even when `_sqlx_migrations` exists.

In [docker-compose.yaml](../../docker-compose.yaml), `app` starts after the `migrate` service completes successfully. The `app` healthcheck runs `razzoozle-server healthcheck`, which probes `/livez`. Check readiness through `/readyz`.
```bash
docker compose up -d
```

### Standalone / Local Testing

The standalone `razzoozle-server migrate` command reads `DATABASE_URL` from its environment. Use an empty database or back up the existing database and verify the ledger first. For a containerized deployment, use [docker-compose.yaml](../../docker-compose.yaml).

### Verification

Require `/readyz` to answer 200 with `"db":"connected"`. With an existing ledger it checks versions, success flags and checksums. A database without a ledger is also ready if it passes the [legacy baseline check](#empty-database-vs-pre-sqlx).

To list the applied migrations (with Compose: `docker compose exec -T db psql -U razzoozle -d razzoozle -c "…"`):

```bash
psql "${DATABASE_URL:?DATABASE_URL is not set}" \
  -c "SELECT installed_on, version, description, success FROM _sqlx_migrations ORDER BY installed_on;"
```

A current database has 30 successful entries. The count alone does not verify the checksums.

### Idempotency

Before each run on an existing database, verify that the ledger records every already-applied migration with `success = true` and the checksum from the target binary's revision. The migrator skips recorded versions with matching checksums. For the original 025 checksum, follow the [025 upgrade procedure](#upgrade-from-the-original-migration-025).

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

With Docker Compose:

```bash
docker compose stop app
docker compose exec -T db createdb -U razzoozle razzoozle_recovery
docker compose exec -T db pg_restore --single-transaction \
  -U razzoozle -d razzoozle_recovery < razzoozle_YYYYMMDD_HHMMSS.dump
```

Standalone, with a role that may create databases:

```bash
createdb --maintenance-db="${DATABASE_URL:?DATABASE_URL is not set}" razzoozle_recovery
RECOVERY_DATABASE_URL='postgresql://<user>:<password>@<host>:5432/razzoozle_recovery'
pg_restore --single-transaction --dbname="$RECOVERY_DATABASE_URL" razzoozle_YYYYMMDD_HHMMSS.dump
```

The `_sqlx_migrations` ledger will also be restored to its backup state. Point `DATABASE_URL` at the recovery database before verifying the restored ledger and retrying. With Docker Compose, change it in both `.secrets/database_url` and `.env`, and check the ledger before `docker compose up`, which runs `migrate`:

```bash
docker compose exec -T db psql -U razzoozle -d razzoozle_recovery \
  -c "SELECT version, success FROM _sqlx_migrations ORDER BY version;"
```

The restore writes into the new database and deletes nothing; everything written after the backup is missing from it. When you go back to the previous release, do not run the steps below: start the previous image as described in [Going back](#going-back).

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

## Updating and Going Back

### Update (Docker Compose)

Do not let Watchtower or a similar tool replace these containers. An update needs a backup and a ledger check first.

1. Wait until no game is running.
2. Keep the running image and note its revision. For an image from a registry, note its manifest digest too.

   ```bash
   old=$(docker inspect --format '{{.Image}}' "$(docker compose ps -q app)")
   docker tag "$old" razzoozle-app:previous
   echo "$old"
   docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$old"
   git rev-parse HEAD
   ```

3. [Back up](#backup-before-migration) the database and the `config` volume, and check the ledger.
4. Remove a `RAZZOOZLE_IMAGE` line from an earlier rollback in `.env`. Check out the new release, build it once and start it. `migrate` and `app` use the same image.

   ```bash
   git fetch --tags
   git checkout <release-tag>
   RAZZOOZLE_BUILD_SHA=$(git rev-parse HEAD) docker compose build app
   docker compose up -d --no-build
   ```

5. Require `/readyz` with `"db":"connected"` and the new revision as `build_sha`, then play a live game.

### Going back

SQLx migrations are **forward-only**. An older server answers `/readyz` with HTTP 503 when the ledger names a migration it does not embed. It also ignores a game snapshot written in a newer format, so running games are not restored.

- **No new migration** (the ledger ends at a version that exists in `db/migrations/` of the old release): start the previous image, as below.
- **New migration**: [restore the backup](#2-restore-from-backup), which loses everything written after it, then start the previous image. Release 9 has a second way back to 8.x, see below.

```bash
git checkout <previous-release-tag>
echo "RAZZOOZLE_IMAGE=razzoozle-app:previous" >> .env
docker compose up -d --no-build --no-deps app
```

The line in `.env` keeps a later `docker compose up` from starting the newer migrator again. `--no-deps` starts only the server, so `db` must already run. Require `/readyz` with `"db":"connected"` and the previous revision, then play a live game.

### From Release 9 Back to 8.x

Release 8.x is not ready while the ledger names migration 030. `db/rollback/030_down.sql` removes it.

- **Target:** the database you name in the command below. Confirm it as in [Backup Before Migration](#backup-before-migration).
- **Effect:** deletes **all assignments** with all attempts and child sign-ins. Free solo results, classes, students and quizzes stay.
- **Save first:** the database backup. The CSV download in the manager contains only the best attempt of each child, so download it before stopping Release 9, and keep the backup for the other attempts.

Stop the server (`docker compose stop app`), then run the script. With Compose:

```bash
db=razzoozle
docker compose exec -T db psql -U razzoozle -d "$db" -v ON_ERROR_STOP=1 < db/rollback/030_down.sql
```

Standalone:

```bash
psql "${DATABASE_URL:?DATABASE_URL is not set}" -v ON_ERROR_STOP=1 -f db/rollback/030_down.sql
```

Take the script from the Release 9 checkout. Then start the 8.x image as described in [Going back](#going-back). Never start the Release 9 `migrate` afterwards: it applies 030 again.

Rehearsed on 26 December 2026 with a copy of the test data: the schema matches the one before migration 030, and Release 8.3 passes its game and editor tests on it.

---

## Testing Migrations Locally

To verify migrations work in your development environment:

### Setup Local PostgreSQL

```bash
# Start a temporary PostgreSQL container (matches docker-compose.yaml / rust/gate.sh)
docker run -d \
  --name razzoozle-db \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=razzoozle \
  -p 127.0.0.1:5432:5432 \
  postgres:16.4-alpine
```

### Run Migrations from Source

```bash
# Set DATABASE_URL to local database
export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/razzoozle

# Run migrations from the repository root
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate

# Verify
psql $DATABASE_URL -c "SELECT COUNT(*) FROM _sqlx_migrations WHERE success = true;"
# Expected: 30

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
- **Migration Source**: `db/migrations/` — All 30 SQL migration files
- **Migration Runner**: `rust/server/src/migrate.rs` — Embedded migrator implementation, pre-sqlx detection, ledger semantics
- **Deprecated Script**: `scripts/migrate-apply.sh` — Legacy bash-based migrator kept for reference
- **PostgreSQL Backup**: [pg_dump documentation](https://www.postgresql.org/docs/current/app-pgdump.html)
- **PostgreSQL Restore**: [pg_restore documentation](https://www.postgresql.org/docs/current/app-pgrestore.html)
