# Self-Hosting

## Docker (recommended)

Use [docker-compose.yaml](../docker-compose.yaml) and follow the [Compose setup](operations/self-hosting.md#quick-start). Before starting with an existing database, back it up and [verify the migration ledger](operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases). The command below is for a fresh database.

Set `BOOTSTRAP_ADMIN_USER` in the `app` service environment before startup. Compose passes `BOOTSTRAP_ADMIN_PASSWORD_FILE` to `app`. The server creates the admin only when the users table is empty and both the username and password are available.

Also set `REQUIRE_DATABASE: "1"` in the `app` service environment. Without it, an `app` process that cannot read its `database_url` secret file starts without a database: `/readyz` returns HTTP 200 while the admin login fails. With it, the start fails instead. Compose mounts secret files with their host permissions, so they must be readable by UID `10001` or GID `999`.

```bash
docker compose up -d --build
```
`docker-compose.yaml` builds `razzoozle-app:dck09-hardened`, runs the one-shot `migrate` service first (`razzoozle-server migrate`), and then starts `app` on internal port `3020` mapped to an ephemeral `127.0.0.1` loopback port on the host (query it with `docker compose port app 3020`). Runtime data lives in the `/config` volume, created and seeded on first boot (including crash-recovery snapshots under `/config/state/registry-rust.json` and solo item wire keys under `/config/state/solo-wire-key`). The deployment is ready only when `/readyz` returns HTTP 200 **and** its body contains `"db":"connected"`. That confirms the database connection and the migration state; HTTP 200 alone does not. The Docker `HEALTHCHECK` (`razzoozle-server healthcheck`) only checks `/livez`, so a database outage does not mark the container unhealthy.

Note on AI key encryption: `razzoozle-server` currently reads `AI_KEY_ENCRYPTION_KEY` directly from the environment (not `AI_KEY_ENCRYPTION_KEY_FILE`), and `razzoozle-server migrate` reads `DATABASE_URL` directly (not `DATABASE_URL_FILE`). See [Configuration](operations/configuration.md).

## Reverse proxy (TLS + public hostname)
For both Docker and standalone installs, expose `razzoozle-server` publicly only through a reverse proxy. Restrict direct access to the server port to the proxy and local administration. Login and Solo rate limits trust `X-Forwarded-For` and `X-Real-IP` from loopback or private IPv4 peers. Configure the proxy to replace client-supplied values with verified client addresses.

The reverse proxy must rewrite `/_rust/socket.io/` to `/socket.io/` for game joins and live controls. This Caddy example proxies to the host loopback port (query with `docker compose port app 3020` for [docker-compose.yaml](../docker-compose.yaml), or use `3020` for standalone installs):
```caddy
quiz.example.com {
    encode gzip zstd
    handle_path /_rust/* {
        reverse_proxy 127.0.0.1:<HOST_PORT> {
            header_up X-Real-IP {remote}
            header_up X-Forwarded-Proto {scheme}
        }
    }
    reverse_proxy 127.0.0.1:<HOST_PORT> {
        header_up X-Real-IP {remote}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

## Without Docker
When running from the repository root with the built frontend, set `WEB_DIST` to `./packages/web/dist`. Set `CONFIG_PATH` to the absolute path of the persistent data directory, with write access for the server. When moving from Compose, use the directory containing the restored contents of the `/config` volume, including `state/`, so the server can load the existing checkpoint.

Set `DATABASE_URL` for the standalone process. Complete the migration checks below before running `migrate`. For an empty users table, set `BOOTSTRAP_ADMIN_USER` and either `BOOTSTRAP_ADMIN_PASSWORD` or `BOOTSTRAP_ADMIN_PASSWORD_FILE` before starting `serve`. Point the [reverse proxy](#reverse-proxy-tls--public-hostname) at the standalone bind port (`3020` by default) and apply the same Socket.IO rewrite. For a copyable deployment, use [docker-compose.yaml](../docker-compose.yaml).

## Migrations
Before running `razzoozle-server migrate` against an existing database, back it up and [verify the applied versions against `_sqlx_migrations`](operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases) even if the ledger already exists. A missing entry for migration 014 can restore a removed class membership. [docker-compose.yaml](../docker-compose.yaml) runs the embedded migrator before starting `app`.

For updates, the way back, mounted folders, `/livez` and `/readyz`, see [Updating and going back](operations/migrations.md#updating-and-going-back) and [ownership and health endpoints](operations/self-hosting.md#ownership-of-mounted-folders).

## Backup and restart recovery

Back up PostgreSQL for manager-created quizzes and other database records. Keep a separate backup of the `CONFIG_PATH` volume for file assets, the recovery snapshot, and the solo item wire key. The server attempts a checkpoint every 5 seconds and on graceful shutdown. A hard stop can lose changes since the last successful checkpoint. If the snapshot is missing, unreadable, corrupt, or incompatible, the server starts without restoring games from it. A usable snapshot can still contain individual game records that the server skips if they cannot be restored. See the [operations runbook](operations/self-hosting.md#game-data--crash-recovery).

## Beamer / kiosk
- `/display` renders the host presentation fullscreen for a projector/TV (vh-scaled type), pairable from a manager phone via pairing code or via 6-digit game PIN on `/display/play`.
- `/satellite/<gameId>#pin=<game PIN>` pairs a control-free kiosk view via `display:pinJoin`. See the [restricted kiosk build configuration](operations/configuration.md#restricted-kiosk-builds) for displays that need presenter controls.

## Useful environment variables
- `COMFYUI_URL` — ComfyUI endpoint for local AI image generation (default `http://127.0.0.1:8188`).
- `CONFIG_PATH` — config volume root (defaults to `{cwd}/../../config` with fallback to `config`, or `/config` in Docker).
- `PORT` — server listen port (default `3020`).
- `RAZZOOZLE_BUILD_SHA` — build SHA surfaced by `/readyz` (`unknown` when unset).
