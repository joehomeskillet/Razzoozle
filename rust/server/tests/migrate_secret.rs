//! Starts the real server binary: `migrate` must take its database from the same
//! sources as `serve`, so a deployment needs one secret for both.

use std::process::{Command, Output};

/// Nothing listens on port 1: a resolved URL ends in a connection error.
const URL: &str = "postgresql://razzoozle:not-a-secret@127.0.0.1:1/razzoozle";

fn migrate(env: &[(&str, &str)]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_razzoozle-server"))
        .arg("migrate")
        .env_clear()
        .envs(env.iter().copied())
        .output()
        .unwrap()
}

#[test]
fn migrate_resolves_the_database_url_like_serve() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("database_url");
    std::fs::write(&file, format!("{URL}\n")).unwrap();
    let file = file.to_str().unwrap();

    for (env, reason) in [
        (vec![("DATABASE_URL_FILE", file)], "failed to connect"),
        (vec![("DATABASE_URL", URL)], "failed to connect"),
        (
            vec![("DATABASE_URL", URL), ("DATABASE_URL_FILE", file)],
            "both DATABASE_URL and DATABASE_URL_FILE are set",
        ),
        (
            vec![("DATABASE_URL_FILE", "/nonexistent/database_url")],
            "Secret file not found",
        ),
        (vec![], "DATABASE_URL not set"),
    ] {
        let output = migrate(&env);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(1), "{env:?}: {stderr}");
        assert!(stderr.contains(reason), "{env:?}: {stderr}");
        assert!(!stderr.contains("not-a-secret"), "password in the output");
    }
}
