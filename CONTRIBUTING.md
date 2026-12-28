# Contributing to Razzoozle

Thanks for your interest. Razzoozle is a fork of [Ralex91/Razzia](https://github.com/Ralex91/Razzia), released under the MIT License.

## Development

```bash
pnpm install
pnpm --filter @razzoozle/web run dev                    # Vite on :3000
```

### First local live game

In a second terminal at the repository root, use a running local PostgreSQL instance with an empty development database and a role that can create tables in the target schema. Migration 008 also creates the `pgcrypto` extension. Grant the role `CREATE` on the development database or have a database administrator install `pgcrypto` in that database first. Set `DATABASE_URL` to the database's connection URL and run the embedded migrations:

```bash
export DATABASE_URL='postgresql://<user>:<password>@127.0.0.1:5432/<database>'
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
```

Replace the placeholders with your local database settings. In the same terminal, set `BOOTSTRAP_ADMIN_USER` and `BOOTSTRAP_ADMIN_PASSWORD` to your chosen admin credentials before starting `serve`. The server creates the first admin during startup when the users table is empty. `BOOTSTRAP_ADMIN_PASSWORD_FILE` can supply the password from a file instead. Use one password source.

```bash
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Vite proxies `/api`, `/socket.io`, and `/_rust` to `http://localhost:3020`. Sign in at `http://localhost:3000/manager`, create or import a quiz, and start a live game.

It's a pnpm monorepo with a Rust workspace:
- `@razzoozle/web` (React 19 + Vite + Tailwind v4, build target `chrome100` / `ios16.0`)
- `@razzoozle/common` (shared Zod types & constants)
- `@razzoozle/mcp` (MCP server, host-only dev tool, excluded from workspace)
- `razzoozle-server` (Rust backend, socket + HTTP handlers)
- `razzoozle-engine` (Rust game logic)
- `razzoozle-protocol` (Rust wire types, `ts-rs` bindings)

## Before opening a PR

Run the full gate and keep it green:

```bash
pnpm verify     # design check + typecheck + linting + tests
```

The gate runs:
1. `pnpm tokens:gate` — design system integrity check
2. TypeScript type-checking across workspace packages (`pnpm -r run types`)
3. oxlint (linter for JS/TS/React)
4. JavaScript/TypeScript test suites (`pnpm -r --if-present run test` for `@razzoozle/common` and `@razzoozle/web`)

Additional verification (required for Rust, i18n, and old-phone bundle compatibility):

```bash
bash rust/gate.sh      # Rust fmt, clippy, workspace tests, and DB integration tests
pnpm i18n:check        # Locale coverage validation (and bash scripts/check-locales.sh)
pnpm bundle:budget     # Old-phone syntax/CSS/chunk budget checks (chrome100 / ios16.0)
pnpm e2e               # End-to-end tests (Playwright)
```

### Code Style

- **TypeScript/React:** Match surrounding code. Prettier + oxlint enforce style. Run `pnpm format:fix` to reformat.
- **Rust:** `cargo fmt` handles style; `cargo clippy` catches idioms. No pre-commit hook, but gate.sh runs both.
- **UI Components:** Use the design system. Never hardcode hex colors or arbitrary class names (`#7c3aed`, `bg-[#xyz]`). Always use mapped Tailwind v4 token utilities (`bg-brand-primary`, `bg-answer-1`, etc.). See `CLAUDE.md` for component scaffold generators.

### Testing

- **Add or update tests for behavior changes.** Unit tests in `packages/*/src` and `rust/*/src`; integration tests in `e2e/`.
- **UI & viewport tests:** Use Vitest for component unit tests and Playwright (`e2e/`) for browser flows. Test player portrait views at `375×667`, `390×844`, and `440×956`. The separate Vite build targets are `chrome100` for a 2018 Android reference phone and `ios16.0` for iPhone 8. Report physical-device runs separately.
- **Rust unit/integration tests:** Run `cargo test --manifest-path rust/Cargo.toml --workspace -- --test-threads=1` (`--test-threads=1` avoids process-wide env-var races across unit tests).
- **Rust DB tests:** Run `bash rust/gate.sh` from the repository root. For direct
  runs of ignored tests, set `TEST_DATABASE_URL` to a migrated disposable database.

### Localization

- **Keep user-facing strings translated across all six locales (9 namespaces each):** `packages/web/src/locales/{de,en,es,fr,it,zh}/{common,display,errors,experience_hud,game,manager,quizz,results,submit}.json`.
- Edit the namespace JSON files across all six locales and validate with `pnpm i18n:check` and `bash scripts/check-locales.sh`.

### Database Migrations

- New schema changes go in `db/migrations/NNN_description.sql` (sequential numbering; currently `001`–`030`).
- `razzoozle-server` uses runtime `sqlx::query*` calls (no offline `.sqlx/` query cache) and embeds migrations at compile time via `sqlx::migrate!("../../db/migrations/")`.
- Test locally against PostgreSQL (`postgres:16.4-alpine`) before committing with `DATABASE_URL=... cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate` (note `migrate` reads plain `DATABASE_URL`, not `DATABASE_URL_FILE`).

## Protocol Types

**Rust is the authoritative source.** New protocol types (socket events, payloads, enums) are defined in `rust/protocol/src/` with `#[derive(TS)]` from the `ts-rs` crate. TypeScript bindings are exported to `rust/protocol/bindings/` and committed.

- **Never manually edit** `rust/protocol/bindings/*.ts`.
- **After editing `rust/protocol/src/`**, run `cargo test --manifest-path rust/Cargo.toml -p razzoozle-protocol` (plus `bash scripts/check-question-types.sh` when touching question types) to regenerate bindings, then commit both Rust source and bindings.
- Handwritten Zod validators and legacy TypeScript types in `packages/common/src/` must stay aligned with `rust/protocol/`.

## Module Boundaries

Razzoozle follows strict layering: see `docs/module-boundaries.md` for import rules, crate purposes, and modularization guidelines.

## Reporting Issues

Use the issue templates. Include steps to reproduce, expected vs actual behavior, and your environment (browser, Docker vs bare-metal, backend version).

## References

- **Architecture:** `docs/architecture/README.md`
- **Configuration:** `docs/Configuration.md`
- **Design system & theming:** `design.md`
- **Module structure:** `docs/module-boundaries.md`
- **Known findings register:** `docs/finding-register.md`
