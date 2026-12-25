# Self-Hosting

## Docker (recommended)
```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
DOCKER_BUILDKIT=1 docker build -f rust/Dockerfile -t razzoozle:custom .
docker compose up -d
```
The Rust server serves the bundled web SPA, REST API, and Socket.IO on port `3020` (mapped to `http://127.0.0.1:3099` by `docker-compose.yaml`). Runtime data lives in the `/config` volume, created and seeded on first boot. `/readyz` + Docker `HEALTHCHECK` (`razzoozle-server healthcheck`) verify readiness.

## Reverse proxy (TLS + public hostname)
Put it behind your own proxy. Example with **Caddy**:
```caddy
quiz.example.com {
    encode gzip zstd
    reverse_proxy 127.0.0.1:3099 {
        header_up X-Real-IP {remote}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

## Without Docker
Requires Node 22+, pnpm 11+, and a Rust toolchain (see `rust/README.md`).
```bash
pnpm install
pnpm --filter @razzoozle/web run build
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

## Migrations
Back up PostgreSQL before migrating. Run the embedded SQLx migrator before starting or rolling the server container (see `docs/operations/migrations.md`; `scripts/migrate-apply.sh` is deprecated and must not be run against existing databases):

```bash
export DATABASE_URL='postgresql://user:password@host:5432/razzoozle'
razzoozle-server migrate
```

On existing databases without a `_sqlx_migrations` ledger, reconcile the baseline before running `razzoozle-server migrate` (`docs/operations/migrations.md`).

## Beamer / kiosk
- `/display` renders the host presentation fullscreen for a projector/TV (vh-scaled type), pairable from a manager phone via pairing code or via 6-digit game PIN on `/display/play`.
- `/satellite/<gameId>#pin=<game PIN>` pairs a control-free kiosk view via `display:pinJoin`; `/satellite/<gameId>?satellite=true&token=<token>` (or `VITE_SATELLITE_TOKEN`) authenticates via configured satellite token.

## Useful environment variables
- `COMFYUI_URL` — ComfyUI endpoint for local AI image generation (default `http://127.0.0.1:8188`).
- `CONFIG_PATH` — config volume root (default `./config`, `/config` in Docker).
