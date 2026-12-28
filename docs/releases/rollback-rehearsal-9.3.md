# Rehearsal: Update, Going Back and Restore for 9.3

On 28 December 2026 the commands from [Updating and Going Back](../operations/migrations.md#updating-and-going-back) and the [quick start](../operations/self-hosting.md#quick-start) were run as written on a disposable installation. Only the placeholders were filled in.

## Environment

- Linux x86-64 with NVMe storage, Docker 29.3, Compose 5.1, `postgres:16.4-alpine`
- `docker-compose.yaml` with its own project, invented passwords and ports chosen by Docker
- Images: 8.3 (built from its commit), 9.1 and 9.2 (release images), 9.3 (built from commit `2758e08d7`). The repository has no tags for these releases, so the rehearsal used local ones
- Test data through the API: admin login over HTTP, quizzes, classes with three children each, an AI key, assignments with an open attempt, one file that exists only in `/config`

The database was tiny (dump about 100 KB). Backup and restore take longer with real data.

## Steps

Rows: users / quizzes / classes / children / AI keys / assignments / attempts. After every step `/readyz` had to answer 200 with `"db":"connected"` and the expected `build_sha`.

| # | Step | Duration | Ledger | Rows before | Rows after |
|---|------|----------|--------|-------------|------------|
| 1 | New installation of 9.3: build without cache | 229 s | – | – | – |
| 2 | New installation of 9.3: start with 30 migrations | 6.9 s | 30 | – | 1/0/0/0/0/0/0 |
| 3 | Installation of 9.1 with the old compose file and test data | 12.9 s | 30 | – | 1/1/1/3/0/1/1 |
| 4 | Backup of 9.1 (stop, dump, `/config`, ledger) | 1.4 s | 30 | 1/1/1/3/0/1/1 | same |
| 5 | Update 9.1 → 9.3, image already built | 4.6 s | 30 | 1/1/1/3/0/1/1 | same |
| 6 | Back to 9.1, no new migration, after more data | 1.4 s | 30 | 1/2/2/6/1/2/2 | same |
| 7 | Backup, then `030_down.sql` | 1.5 s + 1.0 s | 30 → 29 | 1/2/2/6/1/2/2 | 1/2/2/6/1/0/– |
| 8 | Back to 8.3 | 1.1 s | 29 | 1/2/2/6/1/0/– | same |
| 9 | Backup of 8.3, update 8.3 → 9.3 (applies 030) | 1.5 s + 3.9 s | 29 → 30 | 1/2/2/6/1/0/– | 1/2/2/6/1/0/0 |
| 10 | Back to 8.3 without the way in step 7: **refused** | 0.9 s | 30 | 1/3/3/9/1/1/1 | same |
| 11 | Restore of the 8.3 backup into a new project | 7.9 s | 29 | – | 1/2/2/6/1/0/– |
| 12 | Return to the old project on 9.3 | 7.8 s | 30 | 1/3/3/9/1/1/1 | same |
| 13 | Back to 9.2 | 2.6 s | 30 | 1/3/3/9/1/1/1 | same |
| 14 | Backup of 9.2, update 9.2 → 9.3 on a busy host | 3.8 s + 28.2 s | 30 | 1/3/3/9/1/1/1 | same |

Step 11 brought back the rows of the backup from step 9. `/config` had the same files, owners and modes. Only the time in the game snapshot differed, because the running server writes it every five seconds. A file added after the backup was gone, the stored AI key could be decrypted and the admin could sign in.

After step 14 a live game over WebSocket passed: host, one player, one accepted answer.

The commands [without Compose](../operations/migrations.md#without-compose) were run with a separate PostgreSQL and the images 8.3 and 9.3: backup, update, refused return and restore into a new database and folder. Ledger 29 → 30 → 29, rows unchanged.

## Errors on purpose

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
- After a refused return the checkout and `.env` name different releases. The guide says how to stay on the new release.
- On 9.1 storing an AI key failed with `errors:ai.userKeysUnavailable`, because the server ignored `AI_KEY_ENCRYPTION_KEY_FILE`. On 9.3 it works.

## Limits

- Migrations go **forward** only. `030_down.sql` is the only way back without a restore, and it deletes all assignments.
- A restore loses everything written after the backup.
- `app` is down from the backup until the update is complete, with a build without cache for several minutes.
- Not rehearsed: a database without a ledger, the original migration 025, an external database server with several users, games that were running during the backup, large databases, and a game in the browser through a reverse proxy.
