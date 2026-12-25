# Self-Hosting

## Docker (recommended)
```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
mkdir -p .secrets
# Copy secrets.example/*.example -> .secrets/* (strip .example) and fill values;
# also add DATABASE_URL (matching .secrets/database_url) to .env for the migrate service.
docker compose up -d --build
```
`docker-compose.yaml` builds `razzoozle-app:dck09-hardened`, runs the one-shot `migrate` service first (`razzoozle-server migrate`), and then starts `app` on port `3020` (mapped to `http://127.0.0.1:3099`). Runtime data lives in the `/config` volume, created and seeded on first boot. `/readyz` + Docker `HEALTHCHECK` (`razzoozle-server healthcheck`) verify readiness.

## Reverse proxy (TLS + public hostname)
Put it behind your own proxy. The web client connects to Socket.IO at `/_rust/socket.io/` (`packages/web/src/features/game/contexts/socket-context.tsx`), whereas `razzoozle-server` serves Socket.IO at `/socket.io/` (`rust/server/src/main.rs`). Strip the `/_rust` prefix on proxy forwarding. Example with **Caddy**:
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
Requires Node 22+, pnpm 11+, and a Rust toolchain (see `rust/README.md`). When running from the repository root, set `WEB_DIST=./packages/web/dist` so the server finds the built frontend (`get_web_dist_path()` in `rust/server/src/http/static_files.rs` falls back to `../../packages/web/dist` relative to `cwd`, which expects `rust/server/`). On a fresh PostgreSQL database, run `migrate` before `serve`:
```bash
pnpm install
pnpm --filter @razzoozle/web run build
export DATABASE_URL='postgresql://user:password@host:5432/razzoozle'
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
WEB_DIST=./packages/web/dist cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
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
