# Database Migrations

How the database is migrated, and the one place for **backup, update and going back**. Other documents link here.

## How It Works

- `razzoozle-server migrate` applies the 32 SQL files in `db/migrations/` (`001`–`032`). They are embedded in the binary at compile time ([ADR 006](../adr/006-embedded-migration-architecture.md)). `serve` never migrates.
- It takes the database from `DATABASE_URL` or `DATABASE_URL_FILE`, like the server. In [docker-compose.yaml](../../docker-compose.yaml) both services read the same secret, `.secrets/database_url`.
- The ledger `_sqlx_migrations` records every applied version with the SHA-384 checksum of its file. Recorded versions are skipped, a changed checksum stops the run. An advisory lock keeps two runs apart.
- Each file runs in its own transaction. Migrations only go **forward**.
- An existing database without a complete ledger needs a [baseline](#pre-sqlx-baseline-initialization-for-existing-databases) before the first `migrate`. The migrator does not detect what was applied without it.

Do not run `scripts/migrate-apply.sh` against an existing database. It replays every migration from 001 and does not record entries in `_sqlx_migrations`. Migration 014 can restore stale class memberships from `students.class_id`. If the script stops after 014 and before 015, the orphan cleanup trigger remains active and can delete a student when their last class membership is removed.

---

## Updating and Going Back

The order is always the same: end the games, stop `app`, back up the database **and** `/config`, check the ledger, and only then migrate. Do not let Watchtower or a similar tool replace the containers.

The commands are for bash in the repository root and an unchanged [docker-compose.yaml](../../docker-compose.yaml) with its own `db` service. For another setup see [Without Compose](#without-compose). Replace the names in `<angle brackets>`. Where a release has no tag, use its commit instead. A block in parentheses stops at the first error. Continue only when its last line appears.

### Preparation

`git status --short --untracked-files=no` must print nothing. `git checkout` refuses to overwrite a changed file, and the update would stop halfway. Put the admin name into `.env` and other changes into [`docker-compose.override.yaml`](self-hosting.md#local-changes). This saves your version of the file as a patch and restores the original:

```bash
git diff docker-compose.yaml > ../compose-changes.patch && git checkout -- docker-compose.yaml
```

**Coming from 9.2 or older:**

- `migrate` no longer reads `.env`. Keep the `DATABASE_URL` line there anyway, the way back to 9.2 and older needs it. `REQUIRE_DATABASE` is now set in `docker-compose.yaml`.
- `AI_KEY_ENCRYPTION_KEY_FILE` now takes effect. If you had set `AI_KEY_ENCRYPTION_KEY` directly, write the same value into `.secrets/ai_key_encryption_key` and remove the variable. Both together are refused, and another value cannot read the stored keys.

Define these helpers once per shell. The last command shows the server, port, database and schema that `app` uses. Check them before you go on.

```bash
# Exported values would override .env. If you choose the project that way, write
# COMPOSE_PROJECT_NAME=<name> into .env first.
unset RAZZOOZLE_IMAGE RAZZOOZLE_BUILD_SHA COMPOSE_PROJECT_NAME

# The secret file that the app container really mounts
url_file=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/run/secrets/database_url"}}{{.Source}}{{end}}{{end}}' "$(docker compose ps -aq app)")

# Runs SQL from standard input on the database of the app, without printing the URL
sql() {
  { cat "$url_file"; echo; cat; } |
    docker compose exec -T db sh -c 'read -r url; psql "${url:?no URL}" -X -At -v ON_ERROR_STOP=1'
}

# Compares version and checksum of every migration with the files of this checkout
check_ledger() {
  diff <(sql <<< "SELECT lpad(version::text, 3, '0'), encode(checksum, 'hex') FROM _sqlx_migrations WHERE success ORDER BY version") \
       <(cd db/migrations && sha384sum *.sql | sed -E 's/^([0-9a-f]+) +([0-9]+)_.*/\2|\1/') &&
    echo "Ledger matches $(git describe --tags --always)"
}

revision() { docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1"; }

# Selects the image for app and migrate in .env
use_image() {
  touch .env
  sed -i -E -e '/^RAZZOOZLE_(IMAGE|BUILD_SHA)=/d' -e '$a\' .env
  printf 'RAZZOOZLE_IMAGE=%s\nRAZZOOZLE_BUILD_SHA=%s\n' "$1" "$2" >> .env
}

# Waits for /readyz and requires the database and the given revision
ready() {
  local answer
  answer=$(curl -sS --fail --max-time 5 --retry 30 --retry-delay 1 --retry-all-errors "http://$(docker compose port app 3020)/readyz") &&
    echo "$answer" &&
    [[ $answer == *'"db":"connected"'* && $answer == *"\"build_sha\":\"$1\""* ]]
}

sql <<< "SELECT inet_server_addr(), inet_server_port(), current_database(), current_schema()"
```

### Backup Before Migration

Wait until no game is running. The checkout must still be the running release. The block stops `app`, writes a new folder next to the repository and keeps the running image under its own tag, so that a later build cannot replace it.

```bash
(
  set -euo pipefail
  umask 077
  stamp=$(date +%Y%m%d_%H%M%S)
  backup=$(cd .. && pwd)/razzoozle-backup-$stamp
  app=$(docker compose ps -aq app)

  docker compose stop -t 30 app
  mkdir "$backup"
  docker compose exec -T db sh -c 'read -r url; pg_dump -Fc --dbname="${url:?no URL}"' < "$url_file" > "$backup/database.dump"
  docker compose exec -T db pg_restore -f /dev/null < "$backup/database.dump"
  docker cp "$app:/config/." - > "$backup/config.tar"
  tar -tf "$backup/config.tar" > /dev/null

  docker tag "$(docker inspect --format '{{.Image}}' "$app")" "razzoozle-app:kept-$stamp"
  echo "razzoozle-app:kept-$stamp $(revision "razzoozle-app:kept-$stamp") $(git describe --tags --always)" | tee "$backup/image.txt"

  check_ledger
  echo "Backup complete, ledger checked: $backup"
)
```

- `pg_restore -f /dev/null` reads the whole dump and fails on a damaged file. It restores nothing.
- If the block stops early, `app` stays stopped. Start the running release again with `docker compose up -d --no-build --no-deps app`.
- If `check_ledger` prints differences, do not migrate. The backup is complete, but the ledger does not match the checkout. Either the checkout is not the running release, or follow the [baseline steps](#pre-sqlx-baseline-initialization-for-existing-databases). Only version 025 may differ, with the [original checksum](#upgrade-from-the-original-migration-025).
- `docker image prune -a` would delete the kept image. Without it, build the old release again from its tag.
- The folder contains accounts and class lists. Store it in a safe place, together with a separate copy of `.secrets/`. Without `ai_key_encryption_key` the stored AI keys of users cannot be read.

### Update

The build takes several minutes. `app` stays stopped until the end.

```bash
(
  set -euo pipefail
  release=<release-tag>

  git fetch --tags
  git checkout "$release"
  sha=$(git rev-parse HEAD)
  use_image "razzoozle-app:$sha" "$sha"
  docker compose build app
  [ "$(revision "razzoozle-app:$sha")" = "$sha" ]
  docker compose config --images

  docker compose up -d --no-build
  ready "$sha"
  check_ledger
  echo "Update to $release complete"
)
```

`app` and `migrate` use the same image, `app` starts only after `migrate` succeeded. Then play a live game. If `migrate` fails, see [Migration Failure](#migration-failure).

### Going Back

The previous server accepts the database only if the **whole** ledger matches its own migrations: every version, successful, with the same checksum. `check_ledger` tests exactly that against the previous release. `image.txt` in the backup folder names the kept image and its release.

```bash
(
  set -euo pipefail
  release=<previous-release-tag>
  image=razzoozle-app:kept-<stamp>

  docker compose stop -t 30 app
  git checkout "$release"
  check_ledger
  use_image "$image" "$(revision "$image")"
  docker compose up -d --no-build --no-deps app
  ready "$(revision "$image")"
  echo "Back on $release"
)
```

- The project keeps its volumes, everything written since the update stays. A game snapshot in a newer format is ignored, so running games are not restored.
- If `check_ledger` prints differences, the new release has changed the ledger. The old image was not started. This is so from 9.3 to every older release. [Undo the migrations](#undoing-migrations) from the checkout of the new release (`git checkout <release-tag>`) and run this block again, or [restore the backup](#restore-from-backup). To stay on the new release instead, run `git checkout <release-tag>` and `docker compose up -d --no-build --no-deps app`.

### Restore from Backup

The restore creates a **new** Compose project with empty volumes and fills it with the database and `/config` from the same backup. The old project is stopped and keeps its volumes, nothing is deleted. Everything written after the backup is missing in the new project.

```bash
(
  set -euo pipefail
  backup=<backup-folder>
  release=<release-tag-of-the-backup>
  image=razzoozle-app:kept-<stamp>
  project=<new-project-name>

  if [ -n "$(docker volume ls -q --filter "label=com.docker.compose.project=$project")" ]; then
    echo "Project $project already has volumes, choose another name"; exit 1
  fi
  docker compose stop -t 30
  git checkout "$release"
  use_image "$image" "$(revision "$image")"
  sed -i '/^COMPOSE_PROJECT_NAME=/d' .env
  echo "COMPOSE_PROJECT_NAME=$project" >> .env

  docker compose up -d --wait db
  docker compose exec -T db pg_restore --single-transaction -U razzoozle -d razzoozle < "$backup/database.dump"
  check_ledger
  docker compose up --no-start --no-build --no-deps app
  docker cp - "$(docker compose ps -aq app):/config" < "$backup/config.tar"
  docker compose up -d --no-build --no-deps app
  ready "$(revision "$image")"
  echo "Restored into project $project"
)
```

The line `COMPOSE_PROJECT_NAME` in `.env` selects the new project from now on. When the old one is no longer needed, delete it as described in [Stopping and Cleanup](self-hosting.md#stopping-and-cleanup). To return to it instead, use the release and image it ran last:

```bash
(
  set -euo pipefail
  release=<release-tag>
  image=<image-of-that-release>

  docker compose stop -t 30
  git checkout "$release"
  sed -i '/^COMPOSE_PROJECT_NAME=/d' .env
  use_image "$image" "$(revision "$image")"
  docker compose up -d --wait db
  check_ledger
  docker compose up -d --no-build --no-deps app
  ready "$(revision "$image")"
  docker compose ps
  echo "Back in the old project on $release"
)
```

### Undoing Migrations

The migrations below have rollback scripts. For every other migration, [restore the backup](#restore-from-backup).

| From | To | `undo` | Deletes |
|------|----|--------|---------|
| 10.5 | 10.4 | `"033"` | The chosen quiz covers. Every quiz shows its suggested picture again |
| 10.5 | 10.3 | `"033 032"` | The covers, and what 032 deletes, see below |
| 10.3.1, 10.4 | 10.3 | `"032"` | Deleted submission records, decision timestamps and catalog destinations |
| 9.3 | 9.2, 9.1 | `"031"` | The notes that recognise a repeated child import. No children. A list whose import was interrupted before can create children twice when it is imported again |
| 9.3 | 8.x | `"031 030"` | The notes and **all assignments** with all attempts and child sign-ins. Free solo results, classes, students and quizzes stay |
| 9.2, 9.1 | 8.x | `"030"` | All assignments, as above |

Before applying 032, finish active games, stop `app` and back up the database
using [Backup Before Migration](#backup-before-migration). Apply 032 through the
migration service during the update. Existing submission rows need no backfill.
Rolling back 032 keeps the quiz destinations and versions, which 10.3 ignores.
It removes the IDs reserved for deleted submissions, so a late retry of the
same submission may recreate it after the rollback.

- **Target:** the database shown by this command, with the last migration, the number of assignments and the number of attempts:

  ```bash
  sql <<< "SELECT current_database(), (SELECT max(version) FROM _sqlx_migrations), (SELECT count(*) FROM assignments), (SELECT count(*) FROM assignment_attempts)"
  ```

- **Save first:** make a [backup](#backup-before-migration). The CSV download in the manager contains only the best attempt of each child.

Run the deletion from the checkout of the running release, with the value of the table. It stops unless the whole ledger matches this checkout. Each script checks again that its migration is the last one.

```bash
(
  set -euo pipefail
  undo="<numbers>"

  docker compose stop -t 30 app
  check_ledger
  for number in $undo; do
    sql < "db/rollback/${number}_down.sql"
  done
  echo "Undone: $undo"
)
```

Then follow [Going Back](#going-back) with the older tag and its kept image. If none was kept, build it from the older checkout as in [Update](#update). To stay on the running release after all, run `docker compose up -d --no-build`: `migrate` applies the migrations again, but what was deleted stays deleted.

The whole sequence was run on a disposable installation, see the [rehearsal for 9.3](../releases/rollback-rehearsal-9.3.md).

### Without Compose

The order and the checks stay the same. Take `check_ledger` from [Preparation](#preparation) and replace `sql`. `DATABASE_URL` and `CONFIG_PATH` must be the values of the running server. The PostgreSQL client tools need the **same major version** as the database server. Newer ones write a dump, but its restore into the older server fails. If the host has another version, run `pg_dump`, `pg_restore` and `createdb` from the `postgres` image of that version.

```bash
sql() { psql "${DATABASE_URL:?DATABASE_URL is not set}" -X -At -v ON_ERROR_STOP=1; }
sql <<< "SELECT inet_server_addr(), inet_server_port(), current_database(), current_schema()"
```

Stop the server, then back up from the checkout of the running release:

```bash
(
  set -euo pipefail
  umask 077
  backup=$(cd .. && pwd)/razzoozle-backup-$(date +%Y%m%d_%H%M%S)
  server=$(sql <<< "SELECT current_setting('server_version_num')::int / 10000")
  [[ $(pg_dump --version) == *") $server."* ]] || { echo "pg_dump $server is required"; exit 1; }
  mkdir "$backup"
  pg_dump -Fc --dbname="$DATABASE_URL" --file="$backup/database.dump"
  pg_restore -f /dev/null "$backup/database.dump"
  tar -C "${CONFIG_PATH:?CONFIG_PATH is not set}" -cf "$backup/config.tar" .
  check_ledger
  echo "Backup complete, ledger checked: $backup"
)
```

- **Update:** run `razzoozle-server migrate` with the new binary, start the new server and require `/readyz` with `"db":"connected"` and the new `build_sha`.
- **Going back:** check out the previous release and run `check_ledger`. Start the previous binary only if it matches.
- **Undoing migrations:** the target, effect and order [above](#undoing-migrations) apply. Stop the server, then run the block without the `docker compose` line.
- **Restore:** into a new database and a new folder. Afterwards set `DATABASE_URL` and `CONFIG_PATH` to both, run `check_ledger` on the release of the backup and start its binary.

```bash
(
  set -euo pipefail
  backup=<backup-folder>
  new_url='postgresql://<user>:<password>@<host>:5432/razzoozle_restored'
  new_config=<new-config-folder>

  createdb --maintenance-db="$DATABASE_URL" razzoozle_restored
  pg_restore --single-transaction --dbname="$new_url" "$backup/database.dump"
  mkdir "$new_config"
  tar -C "$new_config" -xpf "$backup/config.tar"
  echo "Restored into razzoozle_restored and $new_config"
)
```

The server needs [write access](self-hosting.md#ownership-of-mounted-folders) to the new folder. A second try after an error needs another database name and folder.

---

## Migration Failure

`docker compose up` reports that `migrate` did not complete, and `app` stays stopped. Read the reason:

```bash
docker compose logs --no-log-prefix migrate
```

- `already exists` or `duplicate key value`: something was applied that the ledger does not name. See the [baseline](#pre-sqlx-baseline-initialization-for-existing-databases).
- `was previously applied but has been modified` or `is missing in the resolved migrations`: the database belongs to another release than the image.
- `permission denied`: the database user may not create tables or extensions.

The failed file was rolled back, files before it in the same run stay applied and recorded. Run `check_ledger` on the new release to see what is missing. Fix the cause and repeat `docker compose up -d --no-build`, or [go back](#going-back).

---

## Ledger and Readiness

### Empty Database vs. Pre-Sqlx

A database without `_sqlx_migrations` is `PreSqlx` only when `has_verified_legacy_baseline` in `rust/server/src/migrate.rs` finds every required object below. `/readyz` does not audit the whole schema. HTTP 503 (`Uninitialized`) means the ledger is missing **and at least one of these objects is absent**:

- tables: `games_config`, `quizzes`, `users`, `sessions`, `classes`, `students`, `class_students`, `solo_sessions`, `assignments`, `organizations`, `organization_memberships`, `class_memberships`, `catalog_add_requests`, `assignment_attempts`, `assignment_access`, `student_create_requests`
- columns from migrations 023–031: `games_config.experience_modes_enabled`, `games_config.flower_battle_target_level`, `games_config.flower_battle_powerups_enabled`, `games_config.flower_battle_acid_rain_enabled`, `games_config.flower_battle_powerup_threshold`, `quizzes.organization_id`, `users.organization_id`, `classes.organization_id`, `quizzes.visibility`, `solo_sessions.id`, `solo_sessions.token_hash`, `solo_sessions.consumed_at`, `assignments.show_solutions`, `student_create_requests.creator_id`, `student_create_requests.request_id`, `student_create_requests.student_id`, `student_create_requests.created_at`
- columns from migration 032: `submissions.catalog_entry_id`, `submissions.decided_at`, `submissions.deleted_at`
- trigger `submission_target_loss_version` on `submissions`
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

## Upgrade from the original migration 025

The original `025_organizations.sql` from `origin/main` attempted to insert `students.id` into a column referencing `users.id`. It could succeed on empty databases or when every student ID involved matched a user ID. Those matches could grant unrelated users a membership or leave a class owner with the student role. On a foreign-key error SQLx rolled back 025, leaving the ledger at 024.

After checking the ledger and backing up the database, run `razzoozle-server migrate` with the new binary:

- **At 024**: The binary applies the corrected 025, preserving the roster in `class_students`, then applies the remaining migrations.
- **At 025, 026 or 027 with the original checksum**: The binary checks migrations 001–024 and proceeds under the SQLx advisory lock. Migration 028 verifies the organization and membership foreign keys and adds the organization foreign keys the original 025 could skip when another schema used the same constraint names. It removes student-role memberships created by the original SQLx transaction and restores the teacher role for matching class owners. SQLx uses the same transaction timestamp for those inserts and the 025 ledger entry. Migration 028 records the corrected 025 checksum in the same transaction as the repair.
- **With an unknown checksum, or if schema verification fails**: Investigate the ledger or schema reported by `migrate` before retrying. A failed 028 rolls back its changes to the memberships, schema and 025 checksum. Migration 027 may already have committed.

The original 025 checksum is `e597226cdd65c8c9798dd133e90171386018534770b5a9c1939d5acbc62b45af81ab6feb9f5ca8710dc34df0f8247292`. Preserve the original SQLx `installed_on` timestamp and checksum until the repair completes. Migration 028 aborts if `_legacy_default` is missing or its `created_at` does not match `installed_on`. This can happen when the Bash script applied 025 and a ledger row was added later. Reconcile that history and the affected memberships before applying a baseline.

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

## Testing Migrations Locally

Use a disposable PostgreSQL. Docker chooses the port.

```bash
docker run -d --name razzoozle-migrate-test -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=razzoozle -p 127.0.0.1::5432 postgres:16.4-alpine
export DATABASE_URL="postgresql://postgres:postgres@$(docker port razzoozle-migrate-test 5432)/razzoozle"
until docker exec razzoozle-migrate-test pg_isready -h 127.0.0.1 -q; do sleep 1; done
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
psql "$DATABASE_URL" -c "SELECT version, description, success FROM _sqlx_migrations ORDER BY version"
```

Remove the container and its data with `docker rm -f -v razzoozle-migrate-test` and run `unset DATABASE_URL`.

---

## References

- [ADR 006](../adr/006-embedded-migration-architecture.md): embedded migrator
- `rust/server/src/migrate.rs`: migrator, ledger check and `/readyz` rules
- [Rehearsal of update, going back and restore for 9.3](../releases/rollback-rehearsal-9.3.md)
- PostgreSQL: [pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html), [pg_restore](https://www.postgresql.org/docs/current/app-pgrestore.html)
