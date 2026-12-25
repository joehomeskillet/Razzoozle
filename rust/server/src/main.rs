mod auth;
mod bot;
mod cli;
mod config;
mod db;
mod game;
mod http;
mod media_ai;
mod migrate;
mod socket;
mod state;
pub use game::*;

use razzoozle_protocol::quizz::QuestionType;
use razzoozle_protocol::status::MatchMode;
use socketioxide::extract::{Data, SocketRef};
use socketioxide::handler::ConnectHandler;
use socketioxide::SocketIo;
use state::{GameRegistry, QuizFixture};
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;
use tracing::info;

pub(crate) fn question_type_wire(question_type: &QuestionType) -> &'static str {
    match question_type {
        QuestionType::Choice => "choice",
        QuestionType::Boolean => "boolean",
        QuestionType::Slider => "slider",
        QuestionType::Poll => "poll",
        QuestionType::MultipleSelect => "multiple-select",
        QuestionType::TypeAnswer => "type-answer",
        QuestionType::SentenceBuilder => "sentence-builder",
        QuestionType::Mathematik => "mathematik",
        QuestionType::Wortarten => "wortarten",
        QuestionType::Sequencing => "sequencing",
        QuestionType::FillBlank => "fill-blank",
        QuestionType::Matching => "matching",
        QuestionType::DropPin => "drop-pin",
        QuestionType::WordCloud => "word-cloud",
        QuestionType::Brainstorm => "brainstorm",
        QuestionType::Confidence => "confidence",
        QuestionType::MicroLesson => "micro-lesson",
    }
}

pub(crate) fn match_mode_from_str(match_mode: &str) -> Option<MatchMode> {
    match match_mode {
        "exact" => Some(MatchMode::Exact),
        "normalized" => Some(MatchMode::Normalized),
        "fuzzy" => Some(MatchMode::Fuzzy),
        _ => None,
    }
}

/// Helper: Check if the caller owns this game.
/// W0-A3 ownership logic with admin bypass and legacy fallback:
/// 1. hostToken check: always authoritative if present and valid
/// 2. admin bypass: authed admin role always owns any game
/// 3. owner_user_id check: if game.owner_user_id is set and matches authenticated user's user_id, owner
/// 4. legacy fallback: if owner_user_id is None, fall back to manager_client_id check
/// 5. default: deny
pub(crate) fn is_game_host(
    game: &state::Game,
    payload: &serde_json::Value,
    client_id: &str,
    user: Option<&db::users::AuthUser>,
) -> bool {
    // hostToken is always authoritative if present and valid
    match payload.get("hostToken") {
        Some(serde_json::Value::Null) | None => {
            // No hostToken; check owner_user_id with admin bypass + legacy fallback

            // Admin bypass: if authenticated as admin, always owner
            if let Some(u) = user {
                if u.role == "admin" {
                    return true;
                }
                // User-id based ownership: match creator's user_id
                if let Some(owner_id) = game.owner_user_id {
                    if owner_id == u.user_id {
                        return true;
                    }
                }
            }

            // Legacy fallback: if owner_user_id is None (pre-A3 game or old snapshot),
            // fall back to manager_client_id check so existing games survive the deploy.
            if game.owner_user_id.is_none() {
                if let Some(owner_client_id) = &game.manager_client_id {
                    return owner_client_id == client_id;
                }
            }

            false
        }
        Some(v) => {
            // hostToken present: must be a string matching the game's token
            v.as_str() == Some(game.host_token.as_str())
        }
    }
}

/// Wait for SIGINT or SIGTERM so axum can drain in-flight requests.
async fn shutdown_signal() {
    let mut sigint = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::interrupt())
        .expect("Failed to install SIGINT handler");
    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .expect("Failed to install SIGTERM handler");

    tokio::select! {
        _ = sigint.recv() => {
            info!("SIGINT received, initiating graceful shutdown");
        }
        _ = sigterm.recv() => {
            info!("SIGTERM received, initiating graceful shutdown");
        }
    }
}

/// Register the "/" namespace with every socket handler.
///
/// The handlers are registered in a connect middleware, not in the connect
/// handler: socketioxide sends the CONNECT acknowledgement between the two and
/// drops an event that has no handler yet. A client that sends right after the
/// acknowledgement (login, reconnect) would lose that message.
fn register_namespace(
    io: &SocketIo,
    registry: &Arc<RwLock<GameRegistry>>,
    db_pool: &Option<sqlx::PgPool>,
) {
    let registry = Arc::clone(registry);
    let db_pool = db_pool.clone();
    let io_handle = io.clone();
    let register_handlers =
        move |socket: SocketRef, Data(auth): Data<serde_json::Value>| -> Result<(), Infallible> {
            let registry = Arc::clone(&registry);
            let io_handle = io_handle.clone();

            // Extract clientId and sessionToken from auth
            let client_id = auth
                .get("clientId")
                .and_then(|v| v.as_str())
                // Ours are UUIDs. The id is a key in several tables, so its size is bounded.
                .filter(|id| id.len() <= 128)
                .unwrap_or("unknown")
                .to_string();

            let session_token = auth
                .get("sessionToken")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            let satellite_token = auth
                .get("satelliteToken")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            log_client_connected(&client_id);

            // Modular handlers (one file each under src/socket/). Migrating incrementally;
            // handlers not yet moved stay inline below.
            let ctx = socket::HandlerCtx {
                registry: Arc::clone(&registry),
                io: io_handle.clone(),
                client_id: client_id.clone(),
                db_pool: db_pool.clone(),
                session_token,
                satellite_token,
                user_cache: std::sync::Arc::new(tokio::sync::RwLock::new(None)),
            };
            socket::register_all(&socket, &ctx);

            // clock:ping + metrics handlers now live in src/socket/{clock_ping,metrics}.rs
            // (registered above via socket::register_all).

            // Register AI/media handlers
            media_ai::register(
                &socket,
                Arc::clone(&registry),
                client_id.clone(),
                db_pool.clone(),
            );
            Ok(())
        };
    io.ns("/", (|_: SocketRef| {}).with(register_handlers));
}

fn log_client_connected(client_id: &str) {
    info!(
        "Client connected: client_id={}",
        http::logs::log_device_ref(client_id)
    );
}

/// Start the server with the given configuration.
async fn start_server() {
    // fmt layer (stdout, unchanged behaviour) + ADDITIVE ring layer: every
    // event is also mirrored (redacted) into the bounded DEV log ring that
    // backs GET /api/v1/observability/logs/server (see http/logs.rs).
    {
        use tracing_subscriber::layer::SubscriberExt;
        use tracing_subscriber::util::SubscriberInitExt;
        tracing_subscriber::registry()
            .with(tracing_subscriber::filter::LevelFilter::INFO)
            .with(tracing_subscriber::fmt::layer())
            .with(http::logs::RingLayer)
            .init();
    }

    http::solo::sequencing_wire_key();

    // Create database pool first (if DATABASE_URL is set)
    let db_pool = crate::db::create_pool().await;

    // E4 media boot-hydrate: if pool is available, restore media from Postgres to disk (idempotent + empty-guard)
    if db_pool.is_some() {
        let config_base = http::get_config_path();
        crate::db::hydrate_media_from_pg(&db_pool, &config_base).await;
        // P2 plugin boot-hydrate: restore plugin files from Postgres to disk (idempotent + empty-guard)
        crate::db::hydrate_plugins_from_pg(&db_pool, &config_base).await;
    }

    // W0-A1 auth: bootstrap admin user if DB is empty and env vars are set
    if let Some(ref pool) = db_pool {
        crate::db::users::bootstrap_admin(pool).await;
    }

    // Load fixture quiz
    let quiz_fixture = QuizFixture::load().expect("Failed to load fixture quiz");

    // Initialize registry with pool (prefers DB quizzes when available, falls back to files)
    let registry = Arc::new(RwLock::new(GameRegistry::new(&db_pool, quiz_fixture).await));

    // W2h — Crash-recovery snapshot: restore any games from the last shutdown, then start the periodic save task.
    // Mirrors Node's boot order: loadSnapshot (if present) → cleanupStaleAvatars → startSnapshotTask.
    // All steps are fully crash-guarded: a missing/corrupt snapshot is a no-op and never blocks boot.
    // Load synchronously so the resume plans are available here; the actual
    // lifecycle resume is spawned once the socket "/" namespace exists (further
    // below), so restored games can emit to reconnecting clients (BLOCKER #12).
    let resume_plans = {
        let mut reg = registry.write().await;
        let plans = reg.load_snapshot().await;
        // Clean up stale avatar directories for games that no longer exist.
        reg.cleanup_stale_avatars();
        plans
    };
    let (stop_snapshots, mut stop_requested) = tokio::sync::oneshot::channel();
    let snapshot_task = {
        // Start the periodic snapshot task (5s interval, matching Node)
        let snapshot_registry = Arc::clone(&registry);
        let finale_snapshot_saved = Arc::clone(&registry.read().await.finale_snapshot_saved);
        let result_pool = db_pool.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(5));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            let mut result_task: Option<tokio::task::JoinHandle<()>> = None;
            loop {
                tokio::select! {
                    biased;
                    _ = &mut stop_requested => break,
                    _ = async { result_task.as_mut().unwrap().await }, if result_task.is_some() => {
                        result_task = None;
                        continue;
                    }
                    _ = finale_snapshot_saved.notified(), if result_pool.is_some() && result_task.is_none() => {}
                    _ = interval.tick() => {}
                }
                let can_persist = result_pool.is_some() && result_task.is_none();
                let pending = match state::snapshot::save_snapshot(&snapshot_registry).await {
                    Ok(pending) => pending,
                    Err(error) => {
                        tracing::warn!("Failed to save snapshot: {}", error);
                        continue;
                    }
                };
                if can_persist && !pending.is_empty() {
                    let registry = Arc::clone(&snapshot_registry);
                    let pool = result_pool.clone();
                    result_task = Some(tokio::spawn(async move {
                        state::snapshot::persist_pending_results(&registry, &pool, pending).await;
                    }));
                }
            }
            result_task
        })
    };
    info!("Snapshot task started");

    // Node parity: WS_MAX_HTTP_BUFFER_BYTES = ceil(8_000_000 * 4 / 3) + 256_000
    // (packages/socket/src/index.ts:48-52) — covers base64-inflated avatar/media
    // uploads (up to 8MB raw) sent over the socket transport.
    const WS_MAX_HTTP_BUFFER_BYTES: u64 = 10_922_667;

    // Create Socket.IO instance
    let (layer, io) = SocketIo::builder()
        .max_payload(WS_MAX_HTTP_BUFFER_BYTES)
        .ping_interval(Duration::from_millis(10000))
        .ping_timeout(Duration::from_millis(8000))
        .build_layer();

    // Configure socket handlers
    register_namespace(&io, &registry, &db_pool);

    // BLOCKER #12 — resume the per-game lifecycle task for every game restored
    // mid-flight, so a restart during a live question (every CD deploy) doesn't
    // brick it: the countdown/reveal timers, dwell aborts and Skip all come back.
    // The socket "/" namespace is registered above, so these tasks can emit to
    // clients as they reconnect.
    for plan in resume_plans {
        let io_resume = io.clone();
        let registry_resume = Arc::clone(&registry);
        tokio::spawn(async move {
            socket::lifecycle::resume_game_lifecycle(io_resume, registry_resume, plan).await;
        });
    }

    // C4 — Game eviction reaper: spawn background task to periodically evict stale games
    // (closes the memory leak from finished/inactive games)
    {
        let registry_clone = Arc::clone(&registry);
        let io_evict = io.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(60));
            loop {
                interval.tick().await;
                let mut reg = registry_clone.write().await;
                // This reaper is a single unsupervised background task —
                // nothing awaits/restarts it — so any panic inside
                // evict_stale_games would otherwise end this loop
                // PERMANENTLY, leaking every future finished/stale game
                // forever. evict_stale_games() itself already recovers from a
                // poisoned Game mutex; this is the second line of defence for
                // any other panic.
                if let Err(e) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    reg.evict_stale_games(&io_evict);
                })) {
                    tracing::error!("game eviction reaper tick panicked (continuing): {:?}", e);
                }
            }
        });
    }

    // Empty-grace reaper: RESET+remove manager-less games after grace window
    {
        let registry_clone = Arc::clone(&registry);
        let io_clone = io.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(60));
            loop {
                interval.tick().await;
                let mut reg = registry_clone.write().await;
                if let Err(e) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    reg.cleanup_empty_games(&io_clone);
                })) {
                    tracing::error!("empty-grace reaper tick panicked (continuing): {:?}", e);
                }
            }
        });
    }

    // W2i + W2j — Display/Pairing hygiene sweep: periodically prune stale pairing codes
    // and remove display records that haven't pinged within the staleness window (30s).
    // Matches Node's registry.startCleanupTask() (packages/socket/src/services/registry/registry.ts:331–339).
    {
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(60));
            loop {
                interval.tick().await;
                socket::display::sweep_pairing_and_displays();
            }
        });
    }

    // Axum router with socketioxide middleware and HTTP routes
    let app = http::router(http::AppState {
        registry: Arc::clone(&registry),
        db_pool: db_pool.clone(),
        io: io.clone(),
    })
    .layer(layer);

    let port = std::env::var("PORT").unwrap_or_else(|_| "3020".into());
    // 0.0.0.0 so the server is reachable through Docker port forwarding
    // (the host only maps it to 127.0.0.1:<hostport>, so it stays loopback-exposed).
    let addr = format!("0.0.0.0:{port}").parse::<SocketAddr>().unwrap();
    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap();

    info!("Server listening on http://{}", addr);

    // Graceful shutdown (DCK-04): use axum's with_graceful_shutdown instead of
    // spawning a separate signal handler with std::process::exit.
    // Drain requests before stopping the periodic writer and taking the final snapshot.
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .expect("Failed to start server");

    let _ = stop_snapshots.send(());
    let result_task = match snapshot_task.await {
        Ok(task) => task,
        Err(error) => {
            tracing::warn!("Snapshot task stopped unexpectedly: {}", error);
            None
        }
    };
    let pending = state::snapshot::save_shutdown_snapshot(&registry, result_task).await;
    if db_pool.is_some() && !pending.is_empty() {
        state::snapshot::persist_pending_results(&registry, &db_pool, pending).await;
        let _ = state::snapshot::save_shutdown_snapshot(&registry, None).await;
    }
    info!("Server shutdown complete");
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();

    match cli::parse_args(args) {
        Ok(cli::CliAction::PrintVersion) => {
            println!("{}", cli::version_string());
            std::process::exit(0);
        }
        Ok(cli::CliAction::PrintHelp) => {
            cli::print_help();
            std::process::exit(0);
        }
        Ok(cli::CliAction::Execute(cmd)) => match cmd {
            cli::Command::Serve => {
                start_server().await;
            }
            cli::Command::Healthcheck => {
                let exit_code = cli::execute_healthcheck().await;
                std::process::exit(exit_code);
            }
            cli::Command::Migrate => {
                let exit_code = migrate::execute_migrate().await;
                std::process::exit(exit_code);
            }
        },
        Err(cli::ParseError::UnknownArgument(arg)) => {
            eprintln!("error: unknown argument '{}'", arg);
            eprintln!("\nRun 'razzoozle-server --help' for usage information.");
            std::process::exit(2);
        }
    }
}

#[cfg(test)]
mod host_token_tests {
    use super::*;

    fn test_game() -> state::Game {
        state::Game::new(
            "game-1".to_string(),
            "INVITE1".to_string(),
            "manager-1".to_string(),
            "test-quiz".to_string(),
            razzoozle_protocol::quizz::Quizz {
                subject: "Test".to_string(),
                questions: vec![],
                archived: None,
                theme_id: None,
            },
        )
    }

    fn test_user(user_id: i64, role: &str) -> db::users::AuthUser {
        db::users::AuthUser {
            user_id,
            role: role.to_string(),
        }
    }

    #[test]
    fn is_game_host_accepts_correct_token() {
        let game = test_game();
        let payload = serde_json::json!({ "hostToken": game.host_token.clone() });

        assert!(is_game_host(&game, &payload, "any-client-id", None));
    }

    #[test]
    fn is_game_host_rejects_wrong_token() {
        let game = test_game();
        let payload = serde_json::json!({ "hostToken": "wrong-token" });

        assert!(!is_game_host(&game, &payload, "any-client-id", None));
    }

    #[test]
    fn is_game_host_admin_always_owns() {
        let game = test_game();
        let admin = test_user(999, "admin");
        let payload = serde_json::json!({ "gameId": game.game_id });

        assert!(is_game_host(&game, &payload, "any-client-id", Some(&admin)));
    }

    #[test]
    fn is_game_host_owner_user_id_matches() {
        let mut game = test_game();
        game.owner_user_id = Some(123);
        let owner = test_user(123, "user");
        let payload = serde_json::json!({ "gameId": game.game_id });

        assert!(is_game_host(&game, &payload, "owner-client", Some(&owner)));
    }

    #[test]
    fn is_game_host_owner_user_id_rejects_non_owner() {
        let mut game = test_game();
        game.owner_user_id = Some(123);
        let non_owner = test_user(456, "user");
        let payload = serde_json::json!({ "gameId": game.game_id });

        assert!(!is_game_host(
            &game,
            &payload,
            "non-owner-client",
            Some(&non_owner)
        ));
    }

    #[test]
    fn is_game_host_legacy_fallback_denies_without_user() {
        // Legacy game: owner_user_id is None (pre-A3 snapshot)
        let game = test_game();
        let payload = serde_json::json!({ "gameId": game.game_id });

        // Without authentication, legacy games deny (fail closed)
        assert!(!is_game_host(&game, &payload, "any-client-id", None));
    }

    #[test]
    fn is_game_host_legacy_with_admin() {
        // Legacy game: owner_user_id is None
        let game = test_game();
        let admin = test_user(999, "admin");
        let payload = serde_json::json!({ "gameId": game.game_id });

        // But admin bypass still works for legacy games
        assert!(is_game_host(&game, &payload, "any-client-id", Some(&admin)));
    }
}

#[cfg(test)]
mod namespace_tests {
    use super::*;
    use razzoozle_protocol::constants;

    /// The first message straight after the CONNECT acknowledgement must reach
    /// its handler. The large handshake keeps the server busy between reading
    /// the auth payload and registering the handlers, so an acknowledgement
    /// sent too early loses the message every time instead of rarely.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn first_message_after_connect_reaches_its_handler() {
        let registry = socket::test_support::empty_registry().await;
        let (layer, io) = SocketIo::builder().max_payload(10_000_000).build_layer();
        register_namespace(&io, &registry, &None);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let _server = socket::test_support::AbortOnDrop(tokio::spawn(async move {
            axum::serve(listener, axum::Router::new().layer(layer))
                .await
                .unwrap();
        }));

        let http = reqwest::Client::new();
        let endpoint = format!("http://{address}/socket.io/?EIO=4&transport=polling");
        let get = |url: String| {
            let request = http.get(url).timeout(Duration::from_secs(5));
            async move { request.send().await?.text().await }
        };
        let open = get(endpoint.clone()).await.unwrap();
        let open: serde_json::Value = serde_json::from_str(&open[1..]).unwrap();
        let session = format!("{endpoint}&sid={}", open["sid"].as_str().unwrap());
        let post = |body: String| {
            let request = http.post(&session).body(body);
            async move { assert!(request.send().await.unwrap().status().is_success()) }
        };

        let padding = vec![0; 1_000_000];
        let auth = serde_json::json!({ "clientId": "phone-1", "padding": padding });
        // Poll only after the post: a poll that is already waiting is answered by
        // the worker that runs the connect handler, which hides the lost message.
        post(format!("40{auth}")).await;
        let connected = get(session.clone()).await;
        let connected = connected.unwrap();
        let connected: serde_json::Value =
            serde_json::from_str(connected.strip_prefix("40").expect("CONNECT ack")).unwrap();
        let socket_id = connected["sid"].as_str().unwrap().to_string();

        let ping = serde_json::json!([constants::clock::PING, { "clientSendMonoMs": 7.0 }]);
        post(format!("42{ping}")).await;
        let pong = get(session.clone()).await.expect("first message was lost");
        assert!(pong.contains(constants::clock::PONG), "{pong}");

        // The single disconnect slot still belongs to the roster cleanup.
        let game = {
            let mut registry = registry.write().await;
            let quiz = QuizFixture::load().unwrap();
            registry.quizzes.insert("quiz".into(), quiz);
            let low_latency = serde_json::json!({ "enabled": false });
            let (game_id, _, _) = registry
                .create_game(
                    "host".into(),
                    Some("quiz".into()),
                    "host-client".into(),
                    None,
                    false,
                    low_latency,
                    None,
                )
                .unwrap();
            registry.get_game_by_id(&game_id).unwrap()
        };
        game.lock()
            .unwrap()
            .add_player(socket_id, "phone-1".into(), "Ada".into(), None)
            .unwrap();
        post("41".into()).await;
        tokio::time::timeout(Duration::from_secs(5), async {
            while game.lock().unwrap().players[0].connected {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("disconnect handler did not run");
    }
}

#[cfg(test)]
mod client_connection_log_tests {
    use super::log_client_connected;
    use crate::socket::test_support::{capture_logs, captured_logs};

    #[test]
    fn connection_log_uses_a_short_stable_device_ref() {
        let raw = "Zebrafink 482913 synthetic-token";
        capture_logs();
        log_client_connected(raw);
        log_client_connected(raw);
        log_client_connected("other-device");
        let logs = captured_logs();
        let refs: Vec<&str> = logs
            .lines()
            .filter_map(|line| line.split("client_id=").nth(1))
            .map(str::trim)
            .collect();
        assert_eq!(refs.len(), 3, "{logs}");
        assert_eq!(refs[0], refs[1]);
        assert_ne!(refs[0], refs[2]);
        assert_ne!(refs[0], raw);
        assert_eq!(refs[0].len(), 12);
        assert!(refs[0].chars().all(|c| c.is_ascii_hexdigit()), "{logs}");
        assert!(!logs.contains("Zebrafink"), "{logs}");
        assert!(!logs.contains("482913"), "{logs}");
        assert!(!logs.contains("synthetic-token"), "{logs}");
    }
}

#[cfg(test)]
mod pyramid_climb_api_test {
    use crate::game::{ClimbResolutionPolicy, ProgressionMatrix, DEFAULT_MAX_STEP};
    use razzoozle_engine::team_vote::ConfidenceLevel;

    #[test]
    fn wiring_parity_confidence_points_deltas() {
        // Verify the wired ClimbResolutionPolicy produces the correct deltas
        // for all 6 confidence/correctness combinations (behavioral parity test).
        // Using the custom confidence matrix as in pyramid_confidence.rs.
        let confidence_matrix = ProgressionMatrix {
            correct_low: 100,
            correct_medium: 300,
            correct_high: 500,
            incorrect_low: 0,
            incorrect_medium: -150,
            incorrect_high: -250,
        };
        let policy = ClimbResolutionPolicy::new(confidence_matrix, 12);

        // Correct predictions
        let (delta_low_correct, _) = policy.delta_for(true, Some(ConfidenceLevel::Low));
        assert_eq!(delta_low_correct, 100, "Low + correct must be 100");

        let (delta_med_correct, _) = policy.delta_for(true, Some(ConfidenceLevel::Medium));
        assert_eq!(delta_med_correct, 300, "Medium + correct must be 300");

        let (delta_high_correct, _) = policy.delta_for(true, Some(ConfidenceLevel::High));
        assert_eq!(delta_high_correct, 500, "High + correct must be 500");

        // Incorrect predictions
        let (delta_low_wrong, _) = policy.delta_for(false, Some(ConfidenceLevel::Low));
        assert_eq!(delta_low_wrong, 0, "Low + incorrect must be 0");

        let (delta_med_wrong, _) = policy.delta_for(false, Some(ConfidenceLevel::Medium));
        assert_eq!(delta_med_wrong, -150, "Medium + incorrect must be -150");

        let (delta_high_wrong, _) = policy.delta_for(false, Some(ConfidenceLevel::High));
        assert_eq!(delta_high_wrong, -250, "High + incorrect must be -250");

        // Verify max_step constraint
        assert_eq!(DEFAULT_MAX_STEP, 12);
    }
}
