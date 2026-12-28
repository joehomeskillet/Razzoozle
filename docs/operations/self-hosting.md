# Self-Hosting Razzoozle

This guide walks through deploying a complete Razzoozle instance using Docker Compose. The stack includes the application server, PostgreSQL database, and all required configuration.

> **Note:** This is a tested quick-start for development and self-hosted deployments. Production typically runs the single container built from [`rust/Dockerfile`](../../rust/Dockerfile) behind a reverse proxy (Caddy or Nginx).

## Architecture

The Docker Compose stack (hardened per WP DCK-09) includes:

- **app** (razzoozle-app): Rust backend + React frontend SPA, listening internally on port `3020` and bound on the host to an ephemeral `127.0.0.1` port (discover with `docker compose port app 3020`, or configure a fixed port in `docker-compose.yaml`)
- **db** (postgres:16.4-alpine): Isolated PostgreSQL database on internal network only
- **dck09_net**: Internal bridge network (no public database exposure)
- **dck09_pgdata**: PostgreSQL data volume
- **dck09_config**: Razzoozle configuration directory (quiz `.json` files, media, plugins, and crash-recovery state)

## Prerequisites

- Docker 29.3+
- Docker Compose v2.29+
- ~2GB free disk space for images and data

## Quick Start

### 1. Prepare Secrets

Clone the example secrets and edit them:

```bash
# From the repo root
mkdir -p .secrets

cp secrets.example/database_url.example .secrets/database_url
cp secrets.example/postgres_password.example .secrets/postgres_password
cp secrets.example/ai_key_encryption_key.example .secrets/ai_key_encryption_key
cp secrets.example/bootstrap_admin_password.example .secrets/bootstrap_admin_password
```

**Edit `.secrets/database_url`** with a strong password (same as `.secrets/postgres_password`):

```
postgresql://razzoozle:YOUR_STRONG_PASSWORD_HERE@db:5432/razzoozle
```

**Edit `.secrets/postgres_password`**:

```
YOUR_STRONG_PASSWORD_HERE
```

**Edit `.secrets/ai_key_encryption_key`** (optional for user-supplied external AI keys):

```
your-encryption-key-min-20-chars
```

> **Note:** `razzoozle-server` currently reads `AI_KEY_ENCRYPTION_KEY` from the direct environment (`rust/server/src/db/user_ai.rs`), not `AI_KEY_ENCRYPTION_KEY_FILE`. If users store personal external AI keys, also set `AI_KEY_ENCRYPTION_KEY` directly in the `app` environment (or override it alongside the secret).

**Edit `.secrets/bootstrap_admin_password`** (admin login):

```
your-admin-password-here
```

All files in `.secrets/` are gitignored and will never be committed.

### 2. Create Environment File

Create `.env` in the repo root with the DATABASE_URL variable needed by the migration job:

```bash
echo "DATABASE_URL=postgresql://razzoozle:YOUR_STRONG_PASSWORD_HERE@db:5432/razzoozle" > .env
```

The value must match what you set in `.secrets/database_url`.

### 3. Build and Start

The command below is for a fresh database. Before starting [docker-compose.yaml](../../docker-compose.yaml) with an existing database, back it up and [verify the migration ledger](migrations.md#pre-sqlx-baseline-initialization-for-existing-databases). Set `BOOTSTRAP_ADMIN_USER` in the `app` service environment before starting a fresh instance. Compose supplies `BOOTSTRAP_ADMIN_PASSWORD_FILE` to `app`.

Set `REQUIRE_DATABASE: "1"` in the same `app` environment. Without it, an `app` process that cannot read its `database_url` secret file starts without a database: `/readyz` returns HTTP 200 while the admin login fails. With it, the start fails instead. Compose mounts secret files with their host permissions, so they must be readable by UID `10001` or GID `999`.

```bash
docker compose up --build
```

This will:
1. Build the Razzoozle application image (Rust + React, ~2 min)
2. Create isolated network, volumes, and containers
3. Start PostgreSQL and wait for readiness
4. Run schema migrations
5. Start the application server

Check that `docker compose ps` reports `app` and `db` as `healthy`.

### 4. Verify Deployment

Find the bound loopback port:

```bash
docker compose port app 3020
# e.g. 127.0.0.1:49154
```

Open the app through a [reverse proxy](../Self-Hosting.md#reverse-proxy-tls--public-hostname) that rewrites `/_rust/socket.io/` to `/socket.io/`. The direct loopback port can serve the page and readiness probe. Game joins and live controls require the rewrite.

To verify via API, the server exposes a readiness endpoint. Require HTTP 200 **and** `"db":"connected"` in the body:

```bash
HOST_PORT=$(docker compose port app 3020)
curl "http://${HOST_PORT}/readyz"
# {"status":"ready","timestamp":"2026-07-29T16:28:29.527Z","db":"connected","build_sha":"..."}
```

The built-in healthcheck subcommand only confirms that the server process answers (`/livez`). It does not check the database:

```bash
docker compose exec app /usr/local/bin/razzoozle-server healthcheck
# healthcheck: server is alive
```

The `app` runtime image (`gcr.io/distroless/cc-debian13`) contains no shell or coreutils (`sh`, `test`, `ls`, `curl`). Use `docker compose logs app` for logs and `docker cp` to inspect files inside `/config`.

### 5. Admin Login

Navigate to `/manager` through the proxy and log in with:

- **Username:** the value of `BOOTSTRAP_ADMIN_USER` in the `app` service environment
- **Password:** *(value from `.secrets/bootstrap_admin_password`)*

The server creates the admin on startup only when the users table is empty and both the username and password are available.

## Configuration

### Game Data & Crash Recovery

Back up PostgreSQL to preserve quizzes created in the manager. At startup, the server reads `/config/quizz/*.json` only if its database read returns no quizzes, including when the database is empty or unavailable to the quiz loader. Keep a separate backup of the `dck09_config` volume for file assets and recovery state.

The server attempts to write recovery checkpoints every 5 seconds and on graceful shutdown (`SIGINT`/`SIGTERM`) to `/config/state/registry-rust.json` (`SNAPSHOT_VERSION = 18`). `/config/state/solo-wire-key` preserves stable solo sequencing item IDs. After a hard stop, changes since the last successful checkpoint may be lost. If the snapshot is missing, unreadable, corrupt, or incompatible, no games are restored from it.

### Theme and Styling

Customize appearance in the manager Design tab (persisted in PostgreSQL `games_config`); optional file/sound overrides live under `/config/theme/` and `/config/media/sounds/`.

### Media Assets

Store custom images, videos, and audio in `/config/media/`.

> **Important:** Use a separate `config` volume for development and testing. A production volume can contain fallback quiz files, snapshots, and media assets.

## Stopping and Cleanup

To stop the stack without removing data:

```bash
docker compose stop
```

To remove everything (containers, networks, **and data volumes**):

```bash
docker compose down -v
```

> **Warning:** `docker compose down -v` deletes the `dck09_config` and `dck09_pgdata` volumes. Only use this when resetting the instance.

To remove only containers (keeping volumes):

```bash
docker compose down
```

## Troubleshooting

### Migration Fails with "DATABASE_URL not set"

The migrate job reads `DATABASE_URL` from the environment file. Ensure `.env` exists in the repo root and contains:

```
DATABASE_URL=postgresql://razzoozle:password@db:5432/razzoozle
```

The compose file uses `env_file: - .env` for the migrate service.

### Server Starts but Won't Respond

Check the dynamically assigned port (since `docker-compose.yaml` binds `host_ip: 127.0.0.1` and `target: 3020` without a fixed host port):

```bash
docker compose port app 3020
```

If you need a fixed host port (for example `3099`), set `published` in `docker-compose.yaml` (check first that the port is free with `ss -tulpen`):

```yaml
ports:
  - target: 3020
    published: 3099
    host_ip: 127.0.0.1
```

Then restart:

```bash
docker compose up -d
```

### Database Connection Refused

Verify the database password in `.secrets/database_url` matches `.secrets/postgres_password`. If they differ, the app cannot connect.

Check database logs:

```bash
docker compose logs db | tail -20
```

### Application Crashes After Startup

Review application logs:

```bash
docker compose logs app | tail -50
```

Common issues:
- Missing config directory (will be created; if files are needed, add them to `dck09_config/`)
- Invalid secrets (too short, missing characters)

## Port Reference

| Service | Port | Host Binding | Network |
|---------|------|--------------|---------|
| App (HTTP/WS) | 3020 (internal) | `127.0.0.1:<ephemeral>` (`docker compose port app 3020`) | dck09_net |
| Database | 5432 (internal) | None (isolated) | dck09_net |

The database is **never** exposed to the host network.

## Volume Reference

| Volume | Mount Point (Container) | Purpose |
|--------|-------------------------|---------|
| dck09_pgdata | /var/lib/postgresql/data | Database tables and indices |
| dck09_config | /config | Quiz files, themes, media (writable) |

### Ownership of mounted folders

The server writes to `/config` as UID `10001`, GID `999`. A new named volume takes this ownership from the image. A host folder mounted at `/config` (bind mount or `docker run -v`) keeps its own ownership, so make it writable for that user before the start, for example with `sudo chown -R 10001:999 /path/to/config`. Files restored into the volume need the same owner.

## Liveness and readiness

| Endpoint | Answers | HTTP 503 when | Use for |
|----------|---------|---------------|---------|
| `/livez` | the process serves HTTP | never for database problems | container `HEALTHCHECK` and restarts |
| `/readyz` | database reachable and migration ledger valid | database down, migrations pending, or the ledger names a version this server does not embed | releasing a new version and routing traffic |

Without a configured database `/readyz` also returns HTTP 200, therefore require `"db":"connected"` as well.

## Updating and going back

1. Wait until no game is running.
2. Keep the current image under its own tag, for example `docker tag razzoozle-app:dck09-hardened razzoozle-app:previous`.
3. [Back up the database](migrations.md#backup-before-migration) and the `config` volume.
4. Build and start the new version, then require `/readyz` as above.

To go back, set `RAZZOOZLE_IMAGE` to the previous tag and run `docker compose up -d --no-build`. That only works while the new version added no migration: an older server answers `/readyz` with HTTP 503 as soon as the ledger names a migration it does not embed. In that case restore the [backup](migrations.md#2-restore-from-backup), or follow the documented [way back from Release 9 to 8.x](migrations.md#from-release-9-back-to-8x). An older server also ignores a recovery snapshot written in a newer format, so running games are not restored by it.

## Security Notes

- `app` and `migrate` run as `uid 10001`, `gid 999`; PostgreSQL drops to its own `postgres` user after initialization
- Runtime stage uses `gcr.io/distroless/cc-debian13` pinned by immutable OCI digest (no shell, no package manager, includes `glibc`, `libgcc_s`, `ca-certificates`, `tzdata`)
- Root filesystem is read-only; only `/tmp` and writable volumes are writable
- All capabilities are dropped; postgres retains only `CHOWN`, `DAC_OVERRIDE`, `SETUID`, `SETGID`
- Database listens only on internal network (`no ports:` directive)
- Secrets are passed via Docker Compose secrets, except `DATABASE_URL` for the `migrate` job (read from `.env`)
- Each deployment uses isolated network and volume names

### Updating the Distroless Base Image Digest

`rust/Dockerfile` pins `gcr.io/distroless/cc-debian13@sha256:...` to a multi-arch OCI index digest for reproducible builds and security patching. Refresh the digest periodically (for example when Debian 13 `trixie` security updates ship):

1. Query the current multi-arch OCI index digest from `gcr.io`:

   ```bash
   docker buildx imagetools inspect gcr.io/distroless/cc-debian13
   # or with crane:
   crane digest gcr.io/distroless/cc-debian13
   ```

2. Replace the `@sha256:...` digest on the `FROM gcr.io/distroless/cc-debian13@sha256:... AS runtime` line in `rust/Dockerfile` with the returned `Digest: sha256:...` value (the index digest covers `linux/amd64`, `linux/arm64`, etc.; do not pin an architecture-specific manifest digest).
3. Rebuild and run the container gate + vulnerability scan before merging:

   ```bash
   bash scripts/container-gate.sh
   trivy image razzoozle-app:<run-tag>
   ```

## Development vs. Production

This Compose setup is ideal for:
- Local development
- Testing configuration changes
- Running CI/CD test environments
- Personal self-hosted instances

For production, consider:
- Running the container directly via `docker run` (simpler, less overhead)
- Placing it behind a reverse proxy (Caddy, Nginx) for HTTPS and load balancing
- Using a managed database service instead of containerized PostgreSQL
- Configuring persistent secret management (HashiCorp Vault, etc.)
- Setting up automated backups and monitoring

## Next Steps

- **Customize Quiz Data:** Add `.json` quiz files to `quizz/` in the `/config` volume (or author via `/manager`)
- **Branding:** Customize themes in the manager Design tab (or overrides in `/config/theme/`)
- **Persistent Deployment:** Move to a Kubernetes cluster or hosted container platform
- **Monitoring:** Integrate probes using `/livez` (process) and `/readyz` (DB + build SHA)

## Support

For issues or questions about self-hosting:

1. Check the [Configuration Guide](./configuration.md) for runtime options
2. Review [Migration Guide](./migrations.md) for schema updates
3. Inspect logs: `docker compose logs [service-name]`
4. Verify secrets are correctly formatted and non-empty
