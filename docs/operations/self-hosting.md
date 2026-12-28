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

**Edit `.secrets/ai_key_encryption_key`**. It encrypts the AI keys that users store in their profile. Do not change it later, the stored keys cannot be read with another value:

```
your-encryption-key-min-20-chars
```

**Edit `.secrets/bootstrap_admin_password`** (admin login):

```
your-admin-password-here
```

All files in `.secrets/` are gitignored and will never be committed. Compose mounts them with their host permissions, and the server reads them as UID `10001`, GID `999`. Keep the files readable and close the folder for other host users:

```bash
chmod 644 .secrets/*
chmod 700 .secrets
```

### 2. Create Environment File

Compose fills the placeholders in `docker-compose.yaml` from `.env` in the repo root. Choose the name of the first administrator. The image is named after the commit, so a later build never replaces it. The command does nothing if `.env` already exists:

```bash
test ! -e .env && cat > .env <<EOF
BOOTSTRAP_ADMIN_USER=admin
RAZZOOZLE_IMAGE=razzoozle-app:$(git rev-parse HEAD)
RAZZOOZLE_BUILD_SHA=$(git rev-parse HEAD)
EOF
```

### 3. Build and Start

These commands are for a **new** installation. For an existing database follow [Updating and Going Back](migrations.md#updating-and-going-back).

```bash
docker compose build app
docker compose up -d --no-build
docker compose ps
```

Compose creates the network, the volumes and the containers, starts PostgreSQL, runs `migrate` and starts `app` only if it succeeded. `docker compose ps` must report `app` and `db` as `healthy` after a few seconds. If the server cannot read `database_url`, it stops with an error (`REQUIRE_DATABASE`).

### Local changes

Do not edit `docker-compose.yaml`, an update could not check out the next release. Compose also reads `docker-compose.override.yaml` from the same folder. This example sets a fixed host port and one more variable:

```yaml
services:
  app:
    ports: !override
      - target: 3020
        published: 3099
        host_ip: 127.0.0.1
    environment:
      COMFYUI_URL: http://comfyui.internal:8188
```

`docker compose config` shows the result, including secret file paths but no secret values.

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

- **Username:** the value of `BOOTSTRAP_ADMIN_USER` in `.env`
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

To stop the stack without removing data, and to start it again:

```bash
docker compose stop
docker compose up -d --no-build
```

To remove only the containers and the network (keeping the volumes):

```bash
docker compose down
```

To delete the installation, first show which project and volumes the containers really use:

```bash
docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}:{{range .Mounts}}{{if eq .Type "volume"}} {{.Name}}{{end}}{{end}}' $(docker compose ps -aq app db)
```

- **Target:** the project before the colon with its two volumes, the database and `/config`.
- **Effect:** deletes all quizzes, accounts, classes, assignments, results and media **for good**. The host folder `./docker`, `.secrets/`, `.env` and the images stay.
- **Save first:** [back up](migrations.md#backup-before-migration) and copy the backup to another place.

```bash
docker compose -p <project-name> down -v
```

## Troubleshooting

### `migrate` Fails

`docker compose logs --no-log-prefix migrate` shows the reason. `Failed to read secret file` means that UID `10001` or GID `999` cannot read `.secrets/database_url`, see [Prepare Secrets](#1-prepare-secrets). For other messages see [Migration Failure](migrations.md#migration-failure).

### Server Starts but Won't Respond

Check the dynamically assigned port (since `docker-compose.yaml` binds `host_ip: 127.0.0.1` and `target: 3020` without a fixed host port):

```bash
docker compose port app 3020
```

The port can change with every restart. For a fixed host port use the example under [Local changes](#local-changes), after checking with `ss -tulpen` that it is free. Then restart:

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

The server runs as UID `10001`, GID `999` and needs to read `/config` and to write files and create folders in it. A new named volume takes this ownership from the image. A host folder (bind mount or `docker run -v`) keeps its own permissions, so check them before the start. To change the owner, name only the dedicated data folder, for example `sudo chown -R 10001:999 /path/to/razzoozle-config`. With user namespace remapping use the mapped host IDs. PostgreSQL manages its own volume.

## Liveness and readiness

| Endpoint | Answers | HTTP 503 when | Use for |
|----------|---------|---------------|---------|
| `/livez` | the process serves HTTP | never for database problems | container `HEALTHCHECK` |
| `/readyz` | database reachable and migrations accepted | database down, or the [ledger check](migrations.md#ledger-semantics) fails | releasing a new version and routing traffic |

Without a configured database `/readyz` also returns HTTP 200, therefore require `"db":"connected"` as well. A failing `HEALTHCHECK` marks the container as `unhealthy`, but Docker does not restart it for that. `restart: unless-stopped` only acts when the process ends.

## Updating and going back

Follow [Updating and Going Back](migrations.md#updating-and-going-back): record the running image, back up, update, and the way back if something fails.

## Security Notes

- `app` and `migrate` run as `uid 10001`, `gid 999`; PostgreSQL drops to its own `postgres` user after initialization
- Runtime stage uses `gcr.io/distroless/cc-debian13` pinned by immutable OCI digest (no shell, no package manager, includes `glibc`, `libgcc_s`, `ca-certificates`, `tzdata`)
- Root filesystem is read-only; only `/tmp` and writable volumes are writable
- All capabilities are dropped; postgres retains only `CHOWN`, `DAC_OVERRIDE`, `SETUID`, `SETGID`
- Database listens only on internal network (`no ports:` directive)
- All secrets are passed as Docker Compose secrets. `.env` holds only the admin name and the image selection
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

The same tool writes an SBOM of an image: `trivy image --format cyclonedx --output sbom.json <image>`.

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
