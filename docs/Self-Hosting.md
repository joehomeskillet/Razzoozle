# Self-Hosting

## Docker (recommended)

Use [docker-compose.yaml](../docker-compose.yaml) and follow the [Compose setup](operations/self-hosting.md#quick-start). Before starting with an existing database, back it up and [verify the migration ledger](operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases). The command below is for a fresh database.

Set `BOOTSTRAP_ADMIN_USER` in the `app` service environment before startup. Compose passes `BOOTSTRAP_ADMIN_PASSWORD_FILE` to `app`. The server creates the admin only when the users table is empty and both the username and password are available.

```bash
docker compose up -d --build
```
`docker-compose.yaml` builds `razzoozle-app:dck09-hardened`, runs the one-shot `migrate` service first (`razzoozle-server migrate`), and then starts `app` on port `3020` (mapped to `http://127.0.0.1:3099`). Runtime data lives in the `/config` volume, created and seeded on first boot. `/readyz` verifies readiness (database and migrations). The Docker `HEALTHCHECK` (`razzoozle-server healthcheck`) only checks `/livez`, so a database outage does not mark the container unhealthy.

## Reverse proxy (TLS + public hostname)
For both Docker and standalone installs, expose `razzoozle-server` publicly only through a reverse proxy. Restrict direct access to the server port to the proxy and local administration. Login and Solo rate limits trust `X-Forwarded-For` and `X-Real-IP` from loopback or private IPv4 peers. Configure the proxy to replace client-supplied values with verified client addresses.

The reverse proxy must rewrite `/_rust/socket.io/` to `/socket.io/` for game joins and live controls. This Caddy example uses the host port in [docker-compose.yaml](../docker-compose.yaml).
```caddy
quiz.example.com {
    encode gzip zstd
    handle_path /_rust/* {
        reverse_proxy 127.0.0.1:3099 {
            header_up X-Real-IP {remote}
            header_up X-Forwarded-Proto {scheme}
        }
    }
    reverse_proxy 127.0.0.1:3099 {
        header_up X-Real-IP {remote}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

## Without Docker
When running from the repository root with the built frontend, set `WEB_DIST` to `./packages/web/dist`. Set `DATABASE_URL` for the standalone process. Complete the migration checks below before running `migrate`, then start `serve`. Point the [reverse proxy](#reverse-proxy-tls--public-hostname) at the standalone bind port (`3020` by default) and apply the same Socket.IO rewrite. For a copyable deployment, use [docker-compose.yaml](../docker-compose.yaml).

## Migrations
Before running `razzoozle-server migrate` against an existing database, back it up and [verify the applied versions against `_sqlx_migrations`](operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases) even if the ledger already exists. A missing entry for migration 014 can restore a removed class membership. [docker-compose.yaml](../docker-compose.yaml) runs the embedded migrator before starting `app`.

## Beamer / kiosk
- `/display` renders the host presentation fullscreen for a projector/TV (vh-scaled type), pairable from a manager phone via pairing code or via 6-digit game PIN on `/display/play`.
- `/satellite/<gameId>#pin=<game PIN>` pairs a control-free kiosk view via `display:pinJoin`; `/satellite/<gameId>?satellite=true&token=<token>` (or `VITE_SATELLITE_TOKEN`) authenticates via configured satellite token.

## Useful environment variables
- `COMFYUI_URL` — ComfyUI endpoint for local AI image generation (default `http://127.0.0.1:8188`).
- `CONFIG_PATH` — config volume root (default `{cwd}/../../config`, `/config` in Docker).
