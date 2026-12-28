# 🦀 Razzoozle in Rust

The Razzoozle game server: an `axum` + `socketioxide` server that speaks socket.io with
the React frontend in `packages/web` and serves its built files. It is the only backend; the socket.io
handlers live in `server/src/socket/`.

In the container it listens on `3020` (`PORT`). See [Self-Hosting](../docs/operations/self-hosting.md)
for deployment, [configuration](../docs/operations/configuration.md) for the environment and
[migrations](../docs/operations/migrations.md) for the database.

Commands:

```bash
razzoozle-server serve        # default without argument
razzoozle-server migrate      # apply pending migrations (needs DATABASE_URL or DATABASE_URL_FILE)
razzoozle-server healthcheck  # probe /livez, used by the container HEALTHCHECK
```

---

## Crates (Cargo workspace)

| Crate | Purpose |
|---|---|
| [`protocol/`](protocol) | `razzoozle-protocol` — wire types for socket events and payloads, `serde` (camelCase) + `ts-rs`. **Rust is the source of truth**; `cargo test -p razzoozle-protocol` regenerates the bindings in [`protocol/bindings/`](protocol/bindings). The web client uses hand-maintained types in `packages/common`, which must stay aligned. |
| [`engine/`](engine) | `razzoozle-engine` — **pure, IO-free game logic**: chunk generation and shuffle, scoring, answer evaluation, achievements, round recap. |
| [`server/`](server) | `razzoozle-server` — HTTP routes and socket.io handlers, game registry with snapshot/restore, PostgreSQL access, manager and class accounts, rate limits, bots, AI and media. |

The protocol baseline used by the port lives in [`../spikes/golden-frames/`](../spikes/golden-frames).

---

## Build & Test

Run these commands from the `rust/` directory.

### Build

```bash
cd rust
cargo build                    # whole workspace (debug mode)
cargo build --release         # optimized binary (used in Docker)
```

The binary and all dependencies are placed under `target/debug/` or
`target/release/`. Compilation time: ~2-3 minutes (cold) on a modern machine;
much faster on subsequent builds thanks to BuildKit cache mounts in the Dockerfile.

### Test

```bash
cd rust
cargo test --workspace -- --test-threads=1
```

Several test modules hold global state (rate-limiter windows, LRU eviction, invite-code
index) and can flake in parallel, hence `--test-threads=1`. Database tests are marked
`#[ignore]`; run them through `rust/gate.sh`.

### Run locally

```bash
cd rust
PORT=3020 RUST_LOG=info cargo run --bin razzoozle-server
# → GET http://127.0.0.1:3020/health ⇒ 200 OK
```

The server embeds a fixture quiz at compile time via `include_str!`. Without
`DATABASE_URL` it starts in file mode; set `PORT` if `3020` is already in use.
Run `migrate` first when you use a database.

---

## The Gate (rust/gate.sh)

Before committing any Rust changes, run:

```bash
bash rust/gate.sh
```

The gate starts a disposable PostgreSQL instance with Docker. To supply your own
disposable database, set `RUST_GATE_DATABASE_URL` when invoking the gate. The gate
applies migrations and passes that database to the server tests as
`TEST_DATABASE_URL`. When running ignored DB tests directly, set
`TEST_DATABASE_URL` to an already migrated disposable database.

The gate runs:

1. `cargo build -p razzoozle-server` and all workspace tests (`cargo-nextest` if installed,
   otherwise `cargo test --test-threads=1`).
2. The ignored database tests and the Postgres harness self-test. Without a test database
   the gate fails.
3. Feature markers and a source-size floor for `server/src` against accidental reverts.
4. `cargo fmt --all --check` (blocking) and clippy (blocking above the recorded baseline).
5. Locale JSON validity, question-type consistency and the design token gate.

Exit code: **0** = GO, **1** = gate failed.

---

## Design notes & gotchas found during the port

- **socketioxide has no auto-`sid` room.** Node's socket.io auto-joins each socket
  to a room named after its own id; socketioxide does not — `socket.to(<sid>)`
  reaches nobody. Emit to one socket via `io.get_socket(sid)`.
- **Epoch-ms fields must be `i64`.** `Date.now()` (~1.75e12) overflows `i32` and
  fails deserialization of real low-latency payloads.
- **Explicit `null` vs omitted key.** TS `x: T | null` (required) must serialize as
  `null` (plain `Option<T>`), not be dropped — zod rejects a missing key. TS `x?:`
  keeps `skip_serializing_if`.
- **The fixture quiz is embedded** via `include_str!(concat!(env!("CARGO_MANIFEST_DIR"), …))`
  so the binary runs from any working directory.
- **Manager auth uses a server-minted host-token**, not a shared password
  check alone — a client that knows a game PIN can no longer forge control
  commands for a game it doesn't own (the IDOR the v2.0 bughunt found).
- **Unicode-correct text matching** for type-answer questions — naive
  byte/char-index slicing broke on multi-byte input; fuzzy-match now works on
  grapheme clusters.

## Non-goals (kept deliberately)

No frontend port (the React client stays), no Redis (running games live in memory with
snapshot/restore), and `packages/mcp` stays a Node.js tool outside the runtime image.