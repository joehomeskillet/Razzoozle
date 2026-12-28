# Rehearsal: Update, Going Back and Restore for 9.3

On 28 December 2026 the commands from [Updating and Going Back](../operations/migrations.md#updating-and-going-back) and the [quick start](../operations/self-hosting.md#quick-start) were run as written on a disposable installation. Only the placeholders were filled in. Release 9.3 brings migration 031, so going back from it needs `031_down.sql`.

## Environment

- Linux x86-64 with NVMe storage, Docker 29.3, Compose 5.1, `postgres:16.4-alpine`
- `docker-compose.yaml` with its own project, invented passwords and ports chosen by Docker
- Images: 8.3 (built from its commit), 9.1 and 9.2 (release images), 9.3 (built from commit `f94e07c62`). The repository has no tags for these releases, so the rehearsal used local ones
- Test data through the API: admin login over HTTP, quizzes, classes with three children each, an AI key, assignments with an open attempt

The database was tiny (dump about 100 KB). Backup and restore take longer with real data.

## Steps

Rows: users / quizzes / classes / children / AI keys / assignments / attempts / import notes. "–" means that the table does not exist. After every start `/readyz` had to answer 200 with `"db":"connected"` and the expected `build_sha`.

| # | Step | Duration | Ledger | Rows afterwards |
|---|------|----------|--------|-----------------|
| 1 | New installation of 9.3: build without cache | 238 s | – | – |
| 2 | New installation of 9.3: start with 31 migrations | 7.9 s | 31 | 1/0/0/0/0/0/0/0 |
| 3 | Installation of 9.2 with the old compose file, test data | 13.5 s | 30 | 1/1/1/3/0/1/1/– |
| 4 | Backup of 9.2 (stop, dump, `/config`, ledger) | 2.3 s | 30 | same |
| 5 | Update 9.2 → 9.3 with the image already built (applies 031), then more data | 6.3 s | 30 → 31 | 1/2/2/6/1/2/2/3 |
| 6 | Back to 9.2 without undoing 031: **refused** | 1.6 s | 31 | same |
| 7 | Undo 030 before 031: **refused** by the script | 1.4 s | 31 | same |
| 8 | Undo 031 | 1.5 s | 31 → 30 | 1/2/2/6/1/2/2/– |
| 9 | Back to 9.2 | 1.7 s | 30 | same |
| 10 | Back to 9.1 | 1.8 s | 30 | same |
| 11 | Forward again, 9.1 → 9.3 | 5.2 s | 30 → 31 | 1/2/2/6/1/2/2/0 |
| 12 | Undo 031, then stay on 9.3 with `docker compose up -d --no-build` | 1.2 s + 1.5 s | 31 → 30 → 31 | same |
| 13 | Backup of 9.3, undo 031 and 030 | 1.8 s + 1.2 s | 31 → 29 | 1/2/2/6/1/0/–/– |
| 14 | Back to 8.3 | 1.5 s | 29 | same |
| 15 | Backup of 8.3, update 8.3 → 9.3 (applies 030 and 031), then more data | 1.8 s + 4.4 s | 29 → 31 | 1/3/3/9/1/1/1/3 |
| 16 | Back to 8.3 without undoing anything: **refused** | 1.2 s | 31 | same |
| 17 | Restore of the 9.2 backup from step 4 into a new project | 8.6 s | 30 | 1/1/1/3/0/1/1/– |
| 18 | Return to the old project on 9.3 | 7.5 s | 31 | 1/3/3/9/1/1/1/3 |

Step 17 brought back exactly the rows of step 4, and the admin could sign in. `/config` had the same files, owners and modes. Only the game snapshot differed, because the running server writes its time every five seconds. After step 18 a live game over WebSocket passed: host, one player, one accepted answer.

The commands [without Compose](../operations/migrations.md#without-compose) were run with a separate PostgreSQL and the images 9.2 and 9.3: backup, update, refused return, undoing 031, back to 9.2 and restore into a new database and folder. Ledger 30 → 31 → 30, rows unchanged.

## Errors on purpose

These ran earlier on the same day with commit `2758e08d7`, before migration 031 was added. The commands they test have not changed since.

| Error | Result |
|-------|--------|
| Changed `docker-compose.yaml` during the update | `git checkout` stops, nothing was built or migrated |
| Wrong database password during the backup | stops at `pg_dump`, no `Backup complete` |
| Truncated dump | `pg_restore -f /dev/null` fails |
| Restore into a project name with volumes | stops before anything is touched |
| 8.3 `migrate` on a ledger with 030 | `migrate` fails, `app` does not start |
| `database_url` not readable for UID 10001 | `migrate` fails with `Failed to read secret file`, `app` does not start |
| PostgreSQL 18 client with server 16 | the restore failed, the backup now stops with `pg_dump 16 is required` |

## Corrected because of the rehearsal

- The check for a changed compose file now comes before the backup, while `app` still runs.
- PostgreSQL tools without Compose need the same major version as the server, not just a newer one.
- `docker compose start` fails after a restore, because the new project has no `migrate` container. The guide uses `docker compose up -d --no-build`.
- After a refused return the checkout and `.env` name different releases. The guide says how to go on.
- `030_down.sql` did not check the ledger itself. With 031 in the ledger it would have deleted all assignments and left a ledger that no release accepts. Both scripts now refuse.
- On 9.1 and 9.2 storing an AI key fails with `errors:ai.userKeysUnavailable`, because the server ignores `AI_KEY_ENCRYPTION_KEY_FILE`. On 9.3 it works.

## Limits

- Migrations go **forward** only. Only 031 and 030 have a script for the way back, and `030_down.sql` deletes all assignments.
- A restore loses everything written after the backup.
- `app` is down from the backup until the update is complete, with a build without cache for several minutes.
- Not rehearsed: a database without a ledger, the original migration 025, an external database server with several users, games that were running during the backup, large databases, and a game in the browser through a reverse proxy.
