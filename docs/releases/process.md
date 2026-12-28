# Razzoozle Release & Deployment Process

This document describes how a release is tagged and how a new version is deployed. Names in angle brackets are placeholders for your installation. Deployment automation must run the same steps.

---

## Releasing

Tags are not created automatically. See [ADR 005: Version and Tag Schema](../adr/005-version-and-tag-schema.md) for the versioning contract.

1. Update the version in `rust/Cargo.toml` (`[workspace.package]`) and `package.json`, and add the release notes to `CHANGELOG.md`.
2. Merge into `main` through a pull request.
3. Create and push a tag: `git tag -s <tag> -m "Release <tag>"`, then `git push <remote> <tag>`.

Repository roles are described in [ADR 002](../adr/002-github-gitea-roles.md).

---

## Deploying

The server embeds its migrations and records them in the `_sqlx_migrations` table with checksums ([ADR 006](../adr/006-embedded-migration-architecture.md)). Do not apply migration files by hand and do not keep a second ledger: replaying a file can restore deleted data, for example class memberships (migration 014).

With Docker Compose, follow [Updating and Going Back](../operations/migrations.md#updating-and-going-back). With another container setup, keep the same order:

1. Wait until no game is running. Note the identity and revision of the running image and keep it.
2. Build the image from the release with `--build-arg RAZZOOZLE_BUILD_SHA=<commit>`.
3. [Back up](../operations/migrations.md#backup-before-migration) the database the new version will migrate, and the `/config` data. [Check the ledger](../operations/migrations.md#ledger-semantics).
4. Stop the old server. Run `razzoozle-server migrate` from the **new** image. If it fails, do not start the new server, see [Migration Failure](../operations/migrations.md#migration-failure).
5. Start the new image. Check the [permissions of `/config`](../operations/self-hosting.md#ownership-of-mounted-folders) before the start.
6. Release traffic only when `/readyz` answers 200 with `"db":"connected"` and `build_sha` equals `<commit>`. Then play a live game. `/healthz` and `/livez` only show that the process answers.

If the gate fails, do not simply switch the image tag back: first compare the ledger with the previous version and follow [Going back](../operations/migrations.md#going-back).

---

## Related Documentation

- [Database migrations](../operations/migrations.md)
- [Self-hosting](../operations/self-hosting.md)
- [Configuration](../operations/configuration.md)
