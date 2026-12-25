//! Starts the real server binary: REQUIRE_DATABASE=1 must stop a start without a
//! usable DATABASE_URL, and file mode must stay available without it.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// Stops the process even when an assertion fails.
struct Server(Child);

impl Drop for Server {
    fn drop(&mut self) {
        self.0.kill().ok();
        self.0.wait().ok();
    }
}

impl Server {
    fn stderr(&mut self) -> String {
        self.0.kill().ok();
        let mut stderr = String::new();
        let mut pipe = self.0.stderr.take().unwrap();
        pipe.read_to_string(&mut stderr).unwrap();
        stderr
    }
}

fn start(config: &std::path::Path, env: &[(&str, &str)]) -> Server {
    Server(
        Command::new(env!("CARGO_BIN_EXE_razzoozle-server"))
            .env_clear()
            .env("PORT", "0")
            .env("CONFIG_PATH", config)
            .envs(env.iter().copied())
            .current_dir(config)
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap(),
    )
}

fn readyz(port: u16) -> std::io::Result<String> {
    let mut stream = TcpStream::connect(("127.0.0.1", port))?;
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.write_all(b"GET /readyz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")?;
    let mut response = String::new();
    stream.read_to_string(&mut response)?;
    Ok(response)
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
            if let Some(status) = server.0.try_wait().unwrap() {
                break status;
            }
            assert!(
                Instant::now() < deadline,
                "server kept running with {env:?}"
            );
            std::thread::sleep(Duration::from_millis(50));
        };
        let stderr = server.stderr();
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
    let free = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = free.local_addr().unwrap().port();
    drop(free);
    let mut server = start(config.path(), &[("PORT", &port.to_string())]);
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let response = readyz(port);
        if let Some(status) = server.0.try_wait().unwrap() {
            panic!("server stopped with {status}: {}", server.stderr());
        }
        if matches!(&response, Ok(text) if text.starts_with("HTTP/1.1 200")) {
            break;
        }
        if Instant::now() > deadline {
            panic!("not ready: {response:?}: {}", server.stderr());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}
