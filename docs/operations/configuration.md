# Environment Configuration Reference

This document describes all environment variables supported by the Razzoozle server.

The `.env.example` file in the repository root contains the authoritative list of environment variables with example values. Copy this file to `.env` and fill in appropriate values for your deployment.

Neither `serve` nor `migrate` reads `.env` itself. The values must be in the process environment.

**Standalone**: export the file in the shell that runs the server. First delete or comment out every line you do not fill in, because an empty or placeholder value is exported as set. Put values that contain spaces or shell characters in single quotes.

```bash
set -a
. ./.env
set +a
export CONFIG_PATH=./config WEB_DIST=./packages/web/dist
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Both paths are relative to the repository root. Build the web client first (`pnpm --filter @razzoozle/web run build`).

**Docker Compose** ([docker-compose.yaml](../../docker-compose.yaml)): the two services receive different values.

- `migrate` receives the whole `.env` file through `env_file` (override the path with `RAZZOOZLE_MIGRATE_ENV_FILE`). It needs `DATABASE_URL` there.
- `app` does not receive that file. It gets only the entries under its `environment` key: `PORT`, `CONFIG_PATH`, `BOOTSTRAP_ADMIN_USER` and the `*_FILE` paths for `DATABASE_URL`, `AI_KEY_ENCRYPTION_KEY` and `BOOTSTRAP_ADMIN_PASSWORD`, whose files come from `.secrets/`. Add any other variable to that key, and see [Self-Hosting](self-hosting.md#quick-start) for the bootstrap admin and `REQUIRE_DATABASE`.

## Secret Management Pattern

Many sensitive variables support a `*_FILE` suffix to read values from files instead of directly from the environment:

```bash
# Pattern: VARIABLE_NAME_FILE=/path/to/secret
# Example: instead of DATABASE_URL=postgresql://...
DATABASE_URL_FILE=/run/secrets/database_url
```

When a `*_FILE` variable is set:
1. The file is read, and any trailing newline is automatically removed
2. The value becomes available to the application
3. If both `VARIABLE_NAME` and `VARIABLE_NAME_FILE` are set, an error is returned (fail-safe)

This pattern is implemented by `resolve_secret()` in `rust/server/src/config/config_secret.rs` and is currently used for:
- `DATABASE_URL` / `DATABASE_URL_FILE` (runtime server pool in `db/config.rs`; note caveat below for `migrate`)
- `BOOTSTRAP_ADMIN_PASSWORD` / `BOOTSTRAP_ADMIN_PASSWORD_FILE` (`db/users/mod.rs`)
- `DEV_API_KEY` / `DEV_API_KEY_FILE` (`http/mod.rs`, `socket/manager/config_helper.rs`)

---

## DATABASE

### DATABASE_URL

**Description**: PostgreSQL connection string for database operations and migrations.

**Example**: `postgresql://username:password@localhost:5432/razzoozle`

**Supports**:
- `razzoozle-server serve`: Direct env var or `DATABASE_URL_FILE` (`resolve_secret` in `rust/server/src/db/config.rs`)
- `razzoozle-server migrate`: Direct `DATABASE_URL` env var only (`rust/server/src/migrate.rs` reads `std::env::var("DATABASE_URL")`, not `DATABASE_URL_FILE`)

**Required**: Conditional (optional unless `REQUIRE_DATABASE=1`, which makes database failure fatal at startup)

**Default**: None (server runs in file mode without `DATABASE_URL`)

Used for all database connections, including the embedded SQLx migration runner.

### REQUIRE_DATABASE

**Description**: Stops the server from starting without a database. With `1`, the start fails with a configuration error if `DATABASE_URL` is missing or empty, or if `DATABASE_URL_FILE` cannot be read.

**Example**: `1`

**Supports**: Direct environment variable only

**Required**: No (recommended for production)

**Default**: Unset (without `DATABASE_URL` the server runs in file mode)

**Note**: Only the value `1` activates the check.

---

## SERVER & NETWORK

### PORT

**Description**: HTTP server bind port. Server binds to `0.0.0.0` for Docker port forwarding compatibility.

**Example**: `3020`

**Supports**: Direct environment variable only

**Required**: No

**Default**: `3020`

### CONFIG_PATH

**Description**: Absolute or relative path to the configuration directory (`quizz/`, `templates/`, `state/`, `media/`, etc.).

**Example**: `/etc/razzoozle/config` or `./config`

**Supports**: Direct environment variable only

**Required**: No

**Default**: `{cwd}/../../config` (falling back to `./config` when parent resolution is unavailable; `/config` in `docker-compose.yaml`)

If unset, `http::get_config_path()` / `snapshot::snapshot_dir()` resolve `../../config` relative to `std::env::current_dir()` (matching `cargo run` from `rust/server/`).

### WEB_DIST

**Description**: Path to compiled web SPA assets (frontend build output).

**Example**: `/app/web` or `./packages/web/dist`

**Supports**: Direct environment variable only

**Required**: No (has built-in fallback paths)

**Default**: Automatic detection (`rust/server/src/http/static_files.rs`)
- 1. `WEB_DIST` if set
- 2. `/app/web` if that directory exists
- 3. `{cwd}/../../packages/web/dist` if that directory exists
- 4. Otherwise `/app/web`

If unset, the server attempts to locate web assets in standard locations.

---

## SECURITY & AUTHENTICATION

### AI_KEY_ENCRYPTION_KEY

**Description**: Encryption passphrase for user AI provider keys (OpenAI, Claude, etc.) stored encrypted in the database using PostgreSQL's `pgp_sym_encrypt` function (`rust/server/src/db/user_ai.rs`).

**Example**: A strong key, minimum 20 characters (actual value not shown for security)

**Supports**: Direct environment variable only (`std::env::var("AI_KEY_ENCRYPTION_KEY")` — does **not** yet read `AI_KEY_ENCRYPTION_KEY_FILE`, even though `.env.example` / `docker-compose.yaml` reference `_FILE`)

**Required**: Yes, if users are allowed to store external AI provider keys (returns `errors:ai.userKeysUnavailable` when unset or whitespace)

**Default**: None

Users can configure their own external AI provider keys in the application; these are encrypted at rest using this passphrase.

### SATELLITE_TOKEN

**Description**: Optional authentication token allowing headless/kiosk displays to emit presenter control events without password login (`rust/server/src/socket/auth.rs`).

**Example**: Not shown (secret value)

**Supports**: Direct environment variable only (`std::env::var("SATELLITE_TOKEN")` — does **not** read `SATELLITE_TOKEN_FILE`)

**Required**: No

**Default**: Unset (satellite authentication fail-closed / disabled)

Validated in constant time via `subtle::ConstantTimeEq` against the Socket.IO handshake payload `satelliteToken`. Leave it unset when you only need [PIN-paired displays](../Self-Hosting.md#beamer--kiosk).

### Game Manager Password (`games_config.manager_password`)

Note: `razzoozle-server` does **not** read `MANAGER_PASSWORD` or `MANAGER_PASSWORD_FILE` from environment variables (despite older templates in `.env.example`). The manager display password is stored in PostgreSQL table `games_config` (`manager_password`, defaulting to the sentinel `"PASSWORD"`).

### BOOTSTRAP_ADMIN_USER

**Description**: Username for creating the initial admin account on first run with an empty database.

**Example**: `admin`

**Supports**: Direct environment variable only

**Required**: No (but `BOOTSTRAP_ADMIN_PASSWORD` must also be set)

**Default**: Unset (no bootstrap)

**Note**: Bootstrap only occurs if:
- Both `BOOTSTRAP_ADMIN_USER` and `BOOTSTRAP_ADMIN_PASSWORD` are set
- The database has zero users (empty state)
- Is idempotent — subsequent starts do nothing if users already exist

### BOOTSTRAP_ADMIN_PASSWORD

**Description**: Password for the bootstrap admin account (pairs with `BOOTSTRAP_ADMIN_USER`).

**Example**: Not shown (secret value)

**Supports**: `BOOTSTRAP_ADMIN_PASSWORD_FILE` (recommended for production)

**Required**: No (but `BOOTSTRAP_ADMIN_USER` must also be set)

**Default**: Unset

Must be set together with `BOOTSTRAP_ADMIN_USER` to enable admin account creation.

### DEV_API_KEY

**Description**: Authentication key for protected metrics, observability, and log-download HTTP endpoints (`http/mod.rs`, `http/observability.rs`, `http/logs.rs`).

**Example**: Not shown (secret value)

**Supports**: `DEV_API_KEY_FILE`

**Required**: Yes for `GET /metrics` and `GET /api/v1/observability/{events,schema,logs/server,logs/client}`

**Default**: Unset

Auth behavior by route:
- `GET /metrics`: Always requires a non-empty `DEV_API_KEY` (via `Authorization: Bearer` or `X-Manager-Token`), even when `RAZZOOLE_DEV` is unset; fails closed (`401`) if unset.
- `GET /api/v1/observability/logs/server` and `/client`: Require `RAZZOOLE_DEV=1` (`404` otherwise) **and** non-empty `DEV_API_KEY` (`401` otherwise). Accepts `Bearer`, `X-Manager-Token`, or `?token=`.
- `GET /api/v1/observability/events` and `/schema`: Require `RAZZOOLE_DEV=1` (`404` otherwise) and a non-empty `DEV_API_KEY` (`401` otherwise). Accepts `Bearer`, `X-Manager-Token`, or `?token=`.

---

## DEVELOPMENT & DEBUGGING

### RAZZOOLE_DEV

**Description**: Enable development mode (`rust/server/src/http/mod.rs`, `socket/manager/config_helper.rs`). Enables the `dev` manager tab and `/api/v1/observability/*` routes.

**Example**: `1`

**Supports**: Direct environment variable only

**Required**: No

**Default**: Unset (production mode)

**Note**: Only the exact string `"1"` activates dev mode (`std::env::var("RAZZOOLE_DEV").ok() == Some("1")`).

### RAHOOT_SIM_MODE

**Description**: Enable simulation mode for adding bot players (`rust/server/src/socket/manager/players.rs`).

**Example**: `1`

**Supports**: Direct environment variable only

**Required**: No

**Default**: Unset (disabled)

Only the exact value `"1"` enables the `manager:addBots` Socket.IO event (`errors:manager.simModeDisabled` otherwise).

### RAZZOOZLE_BUILD_SHA

**Description**: Build git SHA returned by `GET /readyz` (`rust/server/src/http/mod.rs`, set via Docker build arg or runtime env).

**Example**: `a1b2c3d4`

**Supports**: Direct environment variable only

**Required**: No

**Default**: `"unknown"`

---

## FRONTEND BUILD VARIABLES (VITE)

- `VITE_DEFAULT_BACKEND`: Optional client backend selector (defaults to `"rust"` in `packages/web/src/features/game/contexts/socket-context.tsx`).

### Restricted kiosk builds

Use `VITE_SATELLITE_TOKEN` only in a separate build served exclusively to authorized kiosks. Vite embeds the value in the browser bundle, so anyone who can download that bundle can read it. The matching `SATELLITE_TOKEN` permits presenter controls such as timer adjustment without a host login. Leave `VITE_SATELLITE_TOKEN` unset for all publicly served builds and keep the kiosk assets out of public distribution.

---

## EXTERNAL SERVICES: ComfyUI

These variables configure integration with ComfyUI for AI-powered image generation (text-to-image and sketch-to-image workflows).

### COMFYUI_URL

**Description**: HTTP endpoint URL for the ComfyUI image generation service.

**Example**: `http://127.0.0.1:8188` (local), `https://comfyui.example.com` (remote)

**Supports**: Direct environment variable only

**Required**: No (uses default if unset)

**Default**: `http://127.0.0.1:8188`

### COMFYUI_WORKFLOW

**Description**: Path to ComfyUI txt2img (text-to-image) workflow JSON file.

**Example**: `./workflows/txt2img-zimage-turbo.json`

**Supports**: Direct environment variable only

**Required**: No (uses default if unset)

**Default**: `./workflows/txt2img-zimage-turbo.json`

**Note**: Path is relative to the server working directory.

### COMFYUI_IMG2IMG_WORKFLOW

**Description**: Path to ComfyUI img2img (image-to-image / sketch-to-image) workflow JSON file.

**Example**: `./workflows/sketch2img-zimage-turbo.json`

**Supports**: Direct environment variable only

**Required**: No (uses default if unset)

**Default**: `./workflows/sketch2img-zimage-turbo.json`

**Note**: Path is relative to the server working directory.

---

## Usage Examples

### Local Development

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/razzoozle
PORT=3020
RAZZOOLE_DEV=1
DEV_API_KEY=my-dev-key-for-testing
```

### Docker Deployment (using Docker secrets)

```bash
DATABASE_URL_FILE=/run/secrets/db_url
AI_KEY_ENCRYPTION_KEY=<your-strong-encryption-key-min-20-chars>
BOOTSTRAP_ADMIN_USER=admin
BOOTSTRAP_ADMIN_PASSWORD_FILE=/run/secrets/admin_password
```

### Production (Kubernetes with mounted secrets)

```bash
DATABASE_URL_FILE=/etc/secrets/database-url
AI_KEY_ENCRYPTION_KEY=<your-strong-encryption-key-min-20-chars>
BOOTSTRAP_ADMIN_PASSWORD_FILE=/etc/secrets/admin-password
DEV_API_KEY_FILE=/etc/secrets/dev-api-key
COMFYUI_URL=https://comfyui.internal.example.com
```

---

The repository ships `docker/comfy-workflow.json` and `docker/comfy-img2img-workflow.json`, which [docker-compose.yaml](../../docker-compose.yaml) mounts at `/workflows`. Their names differ from the two defaults above, so `COMFYUI_WORKFLOW` and `COMFYUI_IMG2IMG_WORKFLOW` must name the files you want to use.

---

## See Also

- `.env.example` — Template with all variables and example values
- `docs/development/README.md` — Local setup and development gates
- `docs/operations/migrations.md` — Database migration procedures
