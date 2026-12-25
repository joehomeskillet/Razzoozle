//! Starts the real server binary: REQUIRE_DATABASE=1 must stop a start without a
//! usable DATABASE_URL, and file mode must stay available without it.

use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

fn start(config: &std::path::Path, env: &[(&str, &str)]) -> Child {
    Command::new(env!("CARGO_BIN_EXE_razzoozle-server"))
        .env_clear()
        .env("PORT", "0")
        .env("CONFIG_PATH", config)
        .envs(env.iter().copied())
        .current_dir(config)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap()
}

#[test]
fn required_database_stops_the_start_without_a_usable_url() {
    let config = tempfile::tempdir().unwrap();
    for (env, reason) in [
        (vec![], "missing or empty"),
        (vec![("DATABASE_URL", "")], "missing or empty"),
        (vec![("DATABASE_URL", "  ")], "missing or empty"),
        (
            vec![("DATABASE_URL_FILE", "/nonexistent/database_url")],
            "cannot be resolved",
        ),
    ] {
        let mut env = env;
        env.push(("REQUIRE_DATABASE", "1"));
        let mut server = start(config.path(), &env);
        let deadline = Instant::now() + Duration::from_secs(20);
        let status = loop {
            if let Some(status) = server.try_wait().unwrap() {
                break status;
            }
            if Instant::now() > deadline {
                server.kill().unwrap();
                server.wait().unwrap();
                panic!("server kept running with {env:?}");
            }
            std::thread::sleep(Duration::from_millis(50));
        };
        let mut stderr = String::new();
        server
            .stderr
            .take()
            .unwrap()
            .read_to_string(&mut stderr)
            .unwrap();
        assert!(!status.success(), "{env:?}: {stderr}");
        assert!(
            stderr.contains("REQUIRE_DATABASE=1") && stderr.contains(reason),
            "{env:?}: {stderr}"
        );
    }
}

#[test]
fn file_mode_still_starts_without_require_database() {
    let config = tempfile::tempdir().unwrap();
    let mut server = start(config.path(), &[]);
    // Ends at the marker or when the process exits and closes its output.
    let started = BufReader::new(server.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
        .any(|line| line.contains("Snapshot task started"));
    server.kill().unwrap();
    server.wait().unwrap();
    assert!(started, "server must start in file mode");
}
