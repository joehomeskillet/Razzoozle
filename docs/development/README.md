# Local Development Setup

This guide covers setting up Razzoozle for local development and running the verification gates required before committing changes.

## Prerequisites

- **Rust** — the version pinned in `rust/rust-toolchain.toml`
- **pnpm** — Version 11.5.1 (specified in `package.json`)
- **Node.js** — Version 22.13 or later (required by pnpm 11.5.1; the Docker build uses 25)
- **PostgreSQL** — Version 16 (Compose and `rust/gate.sh` use `postgres:16.4-alpine`)
- **mold** — linker required for Rust builds on x86-64 Linux when run inside `rust/`, as `rust/gate.sh` does (`rust/.cargo/config.toml`)
- **Docker** — Optional (for containerized deployment and for the database in `rust/gate.sh`)

## Clone and Install

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
```

The `pnpm-lock.yaml` file ensures reproducible dependency installs across all development environments.

## Database Setup

Create a PostgreSQL database and configure the connection:

```bash
# Create the database (adjust username/password as needed)
createdb razzoozle

# Copy the environment template
cp .env.example .env

# Edit .env and set DATABASE_URL
# Example: postgresql://username:password@localhost:5432/razzoozle
DATABASE_URL=postgresql://change-me:change-me@localhost:5432/razzoozle
```

The server does not run migrations on startup. Apply them with the `migrate` command below.

## Running the Development Server

Run the backend and the frontend in two terminals from the repository root. Neither `serve` nor `migrate` reads `.env` itself, so [export the values](../operations/configuration.md) in the shell first, including `BOOTSTRAP_ADMIN_USER` and `BOOTSTRAP_ADMIN_PASSWORD` for a new database.

```bash
# Terminal 1: Rust server on http://localhost:3020
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve

# Terminal 2: Vite dev server on http://localhost:3000
pnpm --filter @razzoozle/web run dev
```

Vite proxies `/api`, `/socket.io` and `/_rust` to `localhost:3020`. `pnpm dev` does not start the Rust server.

## Environment Configuration

The `.env.example` file in the repository root documents all supported environment variables. For details on each variable, see `docs/operations/configuration.md`.

### Secret Management

Variables documented with a `*_FILE` variant support reading values from files instead of environment variables:

```bash
# Instead of: BOOTSTRAP_ADMIN_PASSWORD=<password>
# Use:
BOOTSTRAP_ADMIN_PASSWORD_FILE=/run/secrets/bootstrap_admin_password
```

The trailing newline of the file (if present) is automatically removed. **If both `VARIABLE` and `VARIABLE_FILE` are set, an error is returned** — this is a fail-safe mechanism. Reference implementation: `rust/server/src/config/config_secret.rs`.

## Verification Gates

All of these commands **MUST pass before committing changes**:

1. **Design System Governance**
   ```bash
   pnpm tokens:gate
   ```
   Validates all UI token usage (colors, spacing, typography) against the design system.

2. **Linting**
   ```bash
   pnpm lint
   ```
   Runs `oxlint` for code quality checks across all packages.

3. **Unit Tests**
   ```bash
   pnpm test
   ```
   Runs `vitest` for TypeScript/JavaScript tests.

4. **Rust Server**
   ```bash
   bash rust/gate.sh
   ```
   Compiles the Rust server, runs server tests, and validates feature markers (deterministic, comprehensive).
   The gate starts a disposable PostgreSQL instance or uses the one supplied via
   `RUST_GATE_DATABASE_URL`. For direct runs of ignored DB tests, set
   `TEST_DATABASE_URL` to a migrated disposable PostgreSQL database.

5. **End-to-End Tests**
   ```bash
   pnpm e2e
   ```
   Runs Playwright browser tests. Required in CI, optional for local development but recommended.

6. **Internationalization (i18n)**
   ```bash
   pnpm i18n:check
   ```
   Validates German localization keys and coverage.

### Run All Gates at Once

```bash
pnpm verify
```

This runs `tokens:gate`, `types` (TypeScript check), `oxlint`, and `test` in sequence. It does **not** include `e2e` or `i18n:check` — run those separately if needed.

## Troubleshooting

### Port Already in Use

If port 3020 (backend) or 3000 (frontend) is already in use, change it. `PORT` sets the backend port; the Vite port and the proxy target are in `packages/web/vite.config.ts`, so change the proxy target together with `PORT`.

### Database Connection Refused

Verify PostgreSQL is running and the `DATABASE_URL` is correct:

```bash
# Test connection
psql $DATABASE_URL -c "SELECT 1;"
```

If PostgreSQL isn't running, start it (or use Docker):
```bash
docker run -d \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=razzoozle \
  -p 5432:5432 \
  postgres:16.4-alpine
```

### pnpm install Fails

Clear the pnpm cache and reinstall:

```bash
pnpm store prune
pnpm install --frozen-lockfile
```

### Rust Build Errors

Clean the Rust build cache and recompile:

```bash
cd rust/
cargo clean
cargo build -p razzoozle-server
cd ../
```

Or use the gate directly:
```bash
bash rust/gate.sh
```

### Migration Errors

If the database migration fails on startup, check `docs/operations/migrations.md` for recovery procedures. Common issues:

- **Missing `_sqlx_migrations` table in pre-sqlx database**: Do not run `migrate` yet. It would apply every file again. Follow the baseline steps in the migration guide first.
- **Incomplete migrations**: Run migrations explicitly:
  ```bash
  cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
  ```

## Additional Resources

- **Configuration Reference**: `docs/operations/configuration.md`
- **Database Migrations**: `docs/operations/migrations.md`
- **Architecture**: `AGENTS.md` (project structure, worker rules, gotchas)
- **ADR 006**: `docs/adr/006-embedded-migration-architecture.md` (migration design rationale)