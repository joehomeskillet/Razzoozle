# Database Setup & Migrations

This directory contains all database schema migrations for Razzoozle's shared Postgres database, managed by an embedded SQLx migrator in the Rust server.

## Overview

**Current Architecture**: Single Postgres database (version 16) serving as single source of truth for all game state, quizzes, results, themes, and user data.

- **DBMS**: PostgreSQL 16 (alpine container)
- **Migrations**: 30 SQL files (`001`–`030`) in `db/migrations/`, applied by explicit `razzoozle-server migrate` command
- **Ledger**: `_sqlx_migrations` table tracks applied migrations (automatically created by SQLx)
- **Connection Pool**: At most 25 per Rust backend. A request waits up to 3 s for a connection, a start up to 30 s for the database
- **Connection String**: Set via `DATABASE_URL` or `DATABASE_URL_FILE`

## Environment Variables

All configuration is provided via environment variables (or `*_FILE` variants for secret mounts).

```bash
# Required: Postgres connection string
# Format: postgresql://username:password@host:port/database
DATABASE_URL=postgresql://razzoozle:<PASSWORD>@localhost:5432/razzoozle

# Optional: first admin account. Created on startup only when the users table
# is empty and both values are set; existing accounts are never changed.
BOOTSTRAP_ADMIN_USER=<ADMIN_USER>
BOOTSTRAP_ADMIN_PASSWORD=<ADMIN_PASSWORD>

# Server runtime configuration
PORT=3020                                    # HTTP server port (default shown)
CONFIG_PATH=/config                         # Path to config/ directory for quizzes, themes
WEB_DIST=/app/web                          # Path to bundled web SPA assets
```

### Secret Resolution

For sensitive values, both direct and file-based resolution are supported:
- If `<VAR>_FILE` is set, the value is read from that file (one trailing newline removed).
- Otherwise, if `<VAR>` is set, its value is used directly.
- Avoid setting both — the server will error if both are present.

## Embedded Migrator

The Rust server embeds all migrations at compile time using the SQLx `sqlx::migrate!()` macro:

```rust
// In rust/server/src/migrate.rs
sqlx::migrate!("../../db/migrations/").run(&pool).await
```

**Behavior**:
- Reads all `.sql` files from `db/migrations/` at build time
- On explicit `razzoozle-server migrate` invocation, applies pending migrations in order
- Records each applied migration in the `_sqlx_migrations` table with timestamp and success status
- Parallel runs are serialized via SQLx's advisory lock to prevent race conditions
- Idempotency: Once a migration is recorded as `success = true`, it is never re-run

## Running Migrations

### Explicit migration execution

To run migrations:
```bash
razzoozle-server migrate
```

This command:
- Reads `DATABASE_URL` or `DATABASE_URL_FILE`
- Applies all pending migrations
- Exits with code 0 on success
- Exits with code 1 on any error (connection failure, SQL error, etc.)

**Note:** Migrations are NOT run automatically during server startup. You must explicitly invoke the `migrate` command or run it as part of your deployment initialization.

## Ledger State: Pre-sqlx Databases

Databases migrated by the old Bash script have no `_sqlx_migrations` table. The server accepts such a database in `/readyz` with a warning if the [required objects](../docs/operations/migrations.md#empty-database-vs-pre-sqlx) exist, but `migrate` does not detect the history and would apply every file again. Back up the database and follow the [baseline initialization](../docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases) before running `migrate`.

## Schema Overview

### Core Configuration
- **games_config**: Single-row table storing global game settings (manager password, scoring mode, team mode, etc.)
- **themes**: Theme templates and customization
- **theme_revisions**: History of theme changes

### Content Management
- **quizzes**: Quiz catalog with questions (JSONB)
- **catalog_entries**: Question library sourced from uploads, AI, or user submissions
- **achievements_config**: Badge definitions and unlock thresholds

### Game & Results
- **game_results**: Multiplayer game session results
- **solo_results**: Solo quiz play results (tied to quiz via CASCADE)
- **submissions**: User-submitted questions awaiting approval
- **assignments**: Quiz assignments to players/teams

### Users & Access Control
- **users**: Teacher and admin user accounts with roles and authentication
- **sessions**: Active user sessions (with expiry tracking)
- **class_students**: Many-to-many link between classes and students
- **solo_sessions**: Student login sessions for class-based quizzes
- **classes**: Class groups with teacher ownership

### Media & Plugins
- **media_assets**: Images, audio and video: metadata and, for uploads stored in the database, the file bytes (`data`)
- **installed_plugins**: Plugin manifests, configuration and the plugin files (`files`)

## Constraints & Defaults

### Foreign Keys & Cascades
- `solo_results` → `quizzes` (ON DELETE CASCADE): Solo results are deleted with their quiz
- `assignments` → `quizzes` (ON DELETE RESTRICT): A quiz with assignments cannot be deleted
- `theme_revisions` → `themes` (ON DELETE CASCADE): Revisions removed if theme deleted
- `game_results` → `quizzes` (ON DELETE SET NULL): Game results preserved if quiz deleted
- `submissions` → `quizzes` (ON DELETE SET NULL): Submissions preserved if quiz deleted

### Optimistic Locking
All tables include a `version INT` column for optimistic concurrency control.

When updating a row:
```sql
UPDATE quizzes SET ... , version = version + 1 WHERE id = $1 AND version = $2
```

If no rows are affected, a ConflictError is raised (update failed, retry).

### Indexes

**Performance indexes** for common queries:
- `quizzes`: (archived), (created_at DESC)
- `game_results`: (quiz_id, created_at DESC), (date DESC)
- `submissions`: (status, submitted_at DESC)
- `solo_results`: (quiz_id, score DESC)
- `catalog_entries`: (source, added_at DESC)
- `media_assets`: (category, source, uploaded_at DESC)
- `assignments`: (quiz_id, assigned_to), (assigned_at DESC)
- `theme_revisions`: (theme_id, revision_number DESC)
- `users`: (username UNIQUE), (submit_token UNIQUE)
- `classes`: (teacher_id), (active)
- `solo_sessions`: (pin)

### Domain & Check Constraints
- **safe_id DOMAIN**: All IDs validate the pattern `^[A-Za-z0-9_-]+$` (alphanumeric, underscore, hyphen)
- **games_config**: Enforced single row (id = 1)
- **submissions.status**: Must be one of ('pending', 'approved', 'rejected')
- **media_assets.type**: Must be one of ('image', 'audio', 'video')
- **media_assets.source**: Must be one of ('upload', 'ai', 'theme')
- **catalog_entries.source**: Must be one of ('upload', 'ai', 'submission')
- **users.role**: Must be one of ('teacher', 'admin')

## Troubleshooting

### Migrations fail to apply
```bash
# Verify the database connection
psql "$DATABASE_URL" -c "SELECT version();"

# Check migration ledger status (if ledger exists)
psql "$DATABASE_URL" -c "SELECT * FROM _sqlx_migrations;"
```

### Connection refused
Verify the Postgres container is running and accessible:
```bash
# Standalone
psql "$DATABASE_URL" -c "SELECT 1;"
# Docker Compose (the database port is not published)
docker compose exec -T db psql -U razzoozle -d razzoozle -c "SELECT 1;"
```

### "Migration table does not exist" warning
This comes from a pre-sqlx database (see "Ledger State" above). Initialize the baseline before the next `migrate`.

## Development

When adding a new migration:
1. Create a new `.sql` file in `db/migrations/` with the next sequential number (e.g., `031_my_change.sql`)
2. Write pure SQL (no Rust code)
3. Build the Rust server — the SQLx macro will include the new file at compile time
4. Before deploying, run `razzoozle-server migrate` to verify the migration applies cleanly

## Notes

- **Single source of truth**: All game state, quiz definitions, results, and user data centralize in Postgres. The embedded migrator ensures schema consistency across all deployments.
- **Archived quizzes**: Use soft-delete pattern (`archived=true`). Deleting a quiz deletes its solo results. Live results and submissions stay with `quiz_id = NULL`. A quiz with assignments cannot be deleted.
- **Media files**: PostgreSQL can hold media bytes and plugin files. On startup the server restores stored media under `media/` in `CONFIG_PATH`. The volume also holds file-only content and game snapshots, so back up both.
- **No automatic startup migrations**: The server does not run migrations automatically. Explicitly invoke `razzoozle-server migrate` during deployment or initialization.