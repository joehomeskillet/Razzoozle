# syntax=docker/dockerfile:1
# Razzoozle Rust game server — with bundled web SPA + static assets
# Built with: DOCKER_BUILDKIT=1 docker buildx build -f rust/Dockerfile -t razzoozle:latest .
# Build context: repo root

# ---- BASE IMAGE TAGS ----
ARG NODE_VERSION=25-alpine
ARG RUST_VERSION=1-bookworm
ARG DEBIAN_VERSION=bookworm-slim

# ---- WEB BUILDER (builds SPA dist) ----
FROM node:${NODE_VERSION} AS webbuilder
RUN npm install -g pnpm@11.5.1
WORKDIR /build

# Copy workspace + package files
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/common/package.json ./packages/common/
COPY packages/web/package.json ./packages/web/

# BuildKit cache mount for pnpm global store across builds
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store

# Keep Rust and other repository files out of the web build cache key.
COPY tsconfig.json design.tokens.json ./
COPY packages/common/src/ ./packages/common/src/
COPY packages/web/index.html packages/web/tsconfig*.json packages/web/vite.config.ts ./packages/web/
COPY packages/web/public/ ./packages/web/public/
COPY packages/web/src/ ./packages/web/src/
COPY scripts/precompress-assets.mjs ./scripts/

ENV VITE_DEFAULT_BACKEND=rust
RUN cd packages/web && pnpm build
RUN node scripts/precompress-assets.mjs

# ---- RUST BUILDER ----
FROM rust:${RUST_VERSION} AS builder
# mold linker is required by rust/.cargo/config.toml (-fuse-ld=mold) for faster linking
RUN apt-get update && apt-get install -y --no-install-recommends \
    mold \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build
# fixture-quiz.json is include_str!'d at compile time, must be present during build
COPY rust/ ./rust/
# rust/server/src/migrate.rs embeds migrations at compile time via
# sqlx::migrate!("../../db/migrations/"), resolved relative to the
# razzoozle-server crate (rust/server) — i.e. /build/db/migrations. Without
# this, the build fails with "error canonicalizing migration directory"
# (pre-existing gap, unrelated to WP DCK-09; needed here so the compose
# build in DCK-09 — and every other fresh build — succeeds).
COPY db/ ./db/
WORKDIR /build/rust

# BuildKit cache mounts persist cargo registry/git + compiled target/ across builds
# so dependencies are not recompiled every time. target/ is a cache mount (not part
# of the final image layer), so the built binary is copied OUT to a real path for
# the runtime stage to COPY.
# Cargo compares timestamps: a build of another branch can leave newer artifacts in
# the shared target/, and its code or migrations would end up in this binary. Touch
# our own sources first, and lock the cache so no other build runs in between.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,id=razzoozle-rust-target,target=/build/rust/target,sharing=locked \
    find . -path ./target -prune -o -name '*.rs' -exec touch {} + \
    && cargo build --locked --release -p razzoozle-server \
    && cp target/release/razzoozle-server /razzoozle-server

# ---- RUNTIME ----
FROM debian:${DEBIAN_VERSION} AS runtime

# Keep the runtime and Compose volume ownership in sync.
RUN groupadd -r -g 999 appuser && useradd -r -u 10001 -g appuser -m appuser

# Copy compiled Rust binary from builder stage
COPY --from=builder /razzoozle-server /usr/local/bin/razzoozle-server

# Copy web SPA distribution from webbuilder stage
COPY --from=webbuilder /build/packages/web/dist /app/web

# Create config directories owned by appuser
# These are persisted to a volume or Postgres at runtime (not bundled in image)
RUN mkdir -p /config/quizz /config/solo-results /config/media /config/theme && \
    chown -R appuser:appuser /config

# Run as non-root user
USER 10001:999

# Deploy identity (FLB-T7, #962 blocker 5): the git SHA this image was built
# from, so /readyz can expose it for deploy-identity verification. The CD
# build passes this as a build-arg with the repo SHA; if omitted it stays
# empty and the server falls back to "unknown" (fail-closed signal).
ARG RAZZOOZLE_BUILD_SHA=""
ARG IMAGE_SOURCE="https://git.joelduss.xyz/agent-claude/Razzoozle"

# OCI revision and /readyz use the same build input.
LABEL org.opencontainers.image.title="razzoozle-server" \
      org.opencontainers.image.description="Razzoozle Rust game server with bundled web SPA" \
      org.opencontainers.image.vendor="Razzoozle" \
      org.opencontainers.image.revision="${RAZZOOZLE_BUILD_SHA}" \
      org.opencontainers.image.source="${IMAGE_SOURCE}"

# Environment configuration
ENV PORT=3020 \
    CONFIG_PATH=/config \
    WEB_DIST=/app/web \
    RAZZOOZLE_BUILD_SHA=${RAZZOOZLE_BUILD_SHA}

# Expose listening port
EXPOSE 3020

# Health check: Use built-in healthcheck subcommand (liveness probe).
# Retry up to 3 times with 30s intervals, 5s timeout, 10s start grace.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD razzoozle-server healthcheck

# Start server
CMD ["razzoozle-server"]
