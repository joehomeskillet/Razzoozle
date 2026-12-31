use super::*;

mod restart;

use crate::bot::BotManager;
use crate::socket::status_emit::tests::PollingSocketClient;
use crate::socket::HandlerCtx;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::{ExperienceMode, TeamAssignment};
use razzoozle_protocol::player::{Player, PyramidConfidenceLevel};
use razzoozle_protocol::quizz::Quizz;
use razzoozle_protocol::status::{
    GameStatus, PausedData, SelectAnswerData, ShowResultData, ShowRoomData,
};
use socketioxide::SocketIo;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

// Test isolation: use Mutex to serialize CONFIG_PATH mutations.
// std::env is not thread-safe (used by tests in parallel async tasks).
// This mutex ensures only one test modifies CONFIG_PATH at a time.
lazy_static::lazy_static! {
    static ref TEST_CONFIG_PATH_LOCK: Mutex<()> = Mutex::new(());
}

/// Guard that isolates snapshot tests by redirecting CONFIG_PATH to a unique temporary directory.
/// Each test invocation gets its own snapshot file, preventing parallel test interference.
/// Acquires a mutex to serialize CONFIG_PATH mutations across all tests.
pub(crate) struct ConfigPathGuard {
    _lock: std::sync::MutexGuard<'static, ()>,
    prev_config_path: Option<String>,
}

impl ConfigPathGuard {
    /// Create a new guard that redirects CONFIG_PATH to a unique test directory.
    /// Serializes with other tests via mutex to prevent CONFIG_PATH races.
    pub(crate) fn acquire() -> std::io::Result<Self> {
        // Acquire lock FIRST, before any env operations
        let _lock = TEST_CONFIG_PATH_LOCK.lock().unwrap();

        // Preserve original CONFIG_PATH (may be unset)
        let prev_config_path = std::env::var("CONFIG_PATH").ok();

        // Create unique test directory: /tmp/razzoozle-test-{uuid}/
        let test_dir =
            std::env::temp_dir().join(format!("razzoozle-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&test_dir)?;

        // Set CONFIG_PATH to our isolated directory
        std::env::set_var("CONFIG_PATH", test_dir.to_string_lossy().as_ref());

        Ok(ConfigPathGuard {
            _lock,
            prev_config_path,
        })
    }
}

impl Drop for ConfigPathGuard {
    fn drop(&mut self) {
        // CONFIG_PATH is still protected by _lock until we return
        match &self.prev_config_path {
            Some(path) => std::env::set_var("CONFIG_PATH", path),
            None => std::env::remove_var("CONFIG_PATH"),
        }
        // Lock is automatically released when _lock is dropped here
    }
}

#[test]
fn test_validate_username() {
    // Valid usernames
    assert!(GameRegistry::validate_username("alice").is_ok());
    assert!(GameRegistry::validate_username("1234").is_ok());
    assert!(GameRegistry::validate_username("verylongusername123").is_ok());
    assert!(GameRegistry::validate_username("ab").is_ok());
    assert!(GameRegistry::validate_username("  ab  ").is_ok());
    assert!(GameRegistry::validate_username("  12345678901234567890  ").is_ok());

    // Too short after trim. One character and three characters used to be
    // rejected when the minimum was 4; two is the minimum now.
    assert!(GameRegistry::validate_username("a").is_err());
    assert!(GameRegistry::validate_username(" a ").is_err());
    assert!(GameRegistry::validate_username("   ").is_err());
    assert!(GameRegistry::validate_username("abc").is_ok());

    // Too long (maximum stays 20)
    assert!(GameRegistry::validate_username("verylongusernamethatexceedsmax").is_err());
    assert!(GameRegistry::validate_username("123456789012345678901").is_err());

    // CJK characters: 1 char — too short
    assert!(
        GameRegistry::validate_username("中").is_err(),
        "1 CJK char should be too short"
    );

    // CJK characters: 2 chars — exactly the minimum
    assert!(
        GameRegistry::validate_username("中文").is_ok(),
        "2 CJK chars should be valid"
    );

    // CJK characters: 3 chars (9 bytes) — valid once the minimum is 2
    assert!(
        GameRegistry::validate_username("中文名").is_ok(),
        "3 CJK chars should be valid"
    );

    // CJK characters: 4 chars (12 bytes) — still valid
    assert!(
        GameRegistry::validate_username("中文名字").is_ok(),
        "4 CJK chars should be valid"
    );

    // CJK characters: 20 chars (60 bytes) — should pass (exactly max)
    assert!(
        GameRegistry::validate_username("中文名字中文名字中文名字中文名字中文名字").is_ok(),
        "20 CJK chars should be valid"
    );

    // CJK characters: 21 chars (63 bytes) — should fail (too long)
    assert!(
        GameRegistry::validate_username("中文名字中文名字中文名字中文名字中文名字中").is_err(),
        "21 CJK chars should be too long"
    );
}

#[test]
fn test_validate_avatar() {
    // Valid avatars
    assert!(GameRegistry::validate_avatar("").is_ok());
    assert!(GameRegistry::validate_avatar("data:image/svg+xml;utf8,<svg></svg>").is_ok());
    assert!(GameRegistry::validate_avatar("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==").is_ok());

    // SVG too large (exceeds 64KB max)
    let large_svg = format!("data:image/svg+xml;{}", "x".repeat(66000));
    assert!(
        GameRegistry::validate_avatar(&large_svg).is_err(),
        "Large SVG should be rejected"
    );

    // Photos go to every player too, so they have the same limit.
    let large_photo = format!("data:image/jpeg;base64,{}", "A".repeat(66000));
    assert_eq!(
        GameRegistry::validate_avatar(&large_photo),
        Err("errors:avatar.tooLarge")
    );
}

#[test]
fn test_safe_asset_id() {
    // Valid IDs
    assert!(safe_asset_id("quiz-abc123").is_ok());
    assert!(safe_asset_id("result_001").is_ok());
    assert!(safe_asset_id("test-123_abc").is_ok());

    // Invalid: path traversal
    assert!(safe_asset_id("../../etc/passwd").is_err());
    assert!(safe_asset_id("../../../secret").is_err());
    assert!(safe_asset_id("test/../etc/shadow").is_err());

    // Invalid: special characters
    assert!(safe_asset_id("test/file").is_err());
    assert!(safe_asset_id("test\\file").is_err());
    assert!(safe_asset_id("test;file").is_err());
    assert!(safe_asset_id("test file").is_err());

    // Reserved keywords
    assert!(safe_asset_id("__proto__").is_err());
    assert!(safe_asset_id("constructor").is_err());
    assert!(safe_asset_id("prototype").is_err());
}

/// Registers `quiz` under `id` (via reload_quizzes) so create_game's
/// quizzId-must-resolve validation has something real to find — the tests
/// below care about cap/eviction/player behavior, not quiz lookup itself.
fn seed_quiz(registry: &mut GameRegistry, id: &str, quiz: Quizz) {
    let mut quizzes = HashMap::new();
    quizzes.insert(id.to_string(), quiz);
    registry.reload_quizzes(quizzes);
}

fn test_quiz() -> Quizz {
    QuizFixture::load().expect("fixture quiz loads")
}

fn make_socket_io() -> SocketIo {
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    io
}

fn test_bot_player(client_id: &str) -> Player {
    Player {
        id: format!("socket-{client_id}"),
        client_id: client_id.to_string(),
        connected: true,
        username: "Bot".to_string(),
        points: 0,
        streak: 0,
        player_token: None,
        is_bot: Some(true),
        avatar: None,
        achievements: None,
        team_id: None,
        identifier_hash: None,
    }
}

#[test]
fn test_active_game_cap() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let rt = tokio::runtime::Runtime::new().unwrap();
    let mut registry = rt.block_on(GameRegistry::new(&None, empty_quiz.clone()));
    seed_quiz(&mut registry, "test-quiz", empty_quiz);

    // Create MAX_ACTIVE_GAMES games
    for i in 0..MAX_ACTIVE_GAMES {
        let result = registry.create_game(
            format!("socket-{}", i),
            Some("test-quiz".to_string()),
            format!("client-{}", i),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        );

        assert!(result.is_ok(), "Game {} creation failed", i);
    }

    // 101st game should fail (cap exceeded)
    let result = registry.create_game(
        "socket-overflow".to_string(),
        Some("test-quiz".to_string()),
        "client-overflow".to_string(),
        None,
        false,
        serde_json::json!({"enabled": false, "clockSync": true}),
        None,
    );

    assert!(result.is_err(), "101st game should fail");
    assert_eq!(result.unwrap_err(), "errors:game.serverBusy");
}

#[test]
fn test_create_game_rejects_missing_or_unknown_quiz_id() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let rt = tokio::runtime::Runtime::new().unwrap();
    let mut registry = rt.block_on(GameRegistry::new(&None, empty_quiz));

    // Missing quizzId
    let result = registry.create_game(
        "socket-1".to_string(),
        None,
        "client-1".to_string(),
        None,
        false,
        serde_json::json!({"enabled": false, "clockSync": true}),
        None,
    );

    assert_eq!(result.unwrap_err(), "errors:quizz.notFound");

    // Empty-string quizzId
    let result = registry.create_game(
        "socket-2".to_string(),
        Some(String::new()),
        "client-2".to_string(),
        None,
        false,
        serde_json::json!({"enabled": false, "clockSync": true}),
        None,
    );

    assert_eq!(result.unwrap_err(), "errors:quizz.notFound");

    // Unknown quizzId (not registered)
    let result = registry.create_game(
        "socket-3".to_string(),
        Some("does-not-exist".to_string()),
        "client-3".to_string(),
        None,
        false,
        serde_json::json!({"enabled": false, "clockSync": true}),
        None,
    );

    assert_eq!(result.unwrap_err(), "errors:quizz.notFound");

    // None of the above should have created a game (parity with Node:
    // an unresolved quizzId creates NO game, never a default fallback).
    assert_eq!(registry.game_count(), 0);
}

#[test]
fn test_add_player_rejects_duplicate_client_id() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let mut game = Game::new(
        "game-1".to_string(),
        "INV1".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );

    assert!(game
        .add_player(
            "socket-1".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None
        )
        .is_ok());

    let result = game.add_player(
        "socket-2".to_string(),
        "client-1".to_string(),
        "AliceAgain".to_string(),
        None,
    );
    assert_eq!(result.unwrap_err(), "errors:game.playerAlreadyConnected");
    assert_eq!(
        game.players.len(),
        1,
        "duplicate join must not create a second player record"
    );
}

#[test]
fn test_evict_stale_games_recovers_poisoned_mutex() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let rt = tokio::runtime::Runtime::new().unwrap();
    let mut registry = rt.block_on(GameRegistry::new(&None, empty_quiz.clone()));
    seed_quiz(&mut registry, "test-quiz", empty_quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-1".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();

    // Poison the mutex the standard way: panic on another thread while
    // holding the lock (mirrors a real handler bug mid-lock).
    let poison_ref = Arc::clone(&game_ref);
    let _ = std::thread::spawn(move || {
        let _guard = poison_ref.lock().unwrap();
        panic!("simulated handler panic while holding the Game lock");
    })
    .join();
    assert!(game_ref.is_poisoned(), "setup: mutex should be poisoned");

    // Mark it stale (via the same poison-recovering access evict_stale_games
    // itself uses) so eviction actually targets it.
    {
        let mut game = GameRegistry::lock_game_recover(&game_ref);
        game.last_activity_ms = 0;
    }

    // Must NOT panic — that's the whole point of the fix.
    registry.evict_stale_games(&make_socket_io());

    assert!(
        registry.get_game_by_id(&game_id).is_none(),
        "poisoned-but-stale game should still be evicted, not leaked forever"
    );
}

#[test]
fn test_evict_stale_games_skips_game_with_connected_player() {
    // #85 — a connected lobby player who never joins/answers/reveals leaves
    // last_activity_ms untouched, so is_stale can go true under a perfectly
    // live game. evict_stale_games must not reap it out from under them.
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let rt = tokio::runtime::Runtime::new().unwrap();
    let mut registry = rt.block_on(GameRegistry::new(&None, empty_quiz.clone()));
    seed_quiz(&mut registry, "test-quiz", empty_quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-1".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "socket-1".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        // add_player always sets connected=true — this player is still there,
        // just idle in the lobby.
        game.last_activity_ms = 0; // force is_stale true
    }

    registry.evict_stale_games(&make_socket_io());

    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "stale game with a connected player must not be evicted"
    );
}

#[test]
fn test_game_eviction_clears_players() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let rt = tokio::runtime::Runtime::new().unwrap();
    let mut registry = rt.block_on(GameRegistry::new(&None, empty_quiz.clone()));
    seed_quiz(&mut registry, "test-quiz", empty_quiz);

    // Create a game
    let (game_id, _, _) = registry
        .create_game(
            "manager-1".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    // Add players to the game, then disconnect them — #85: a stale game
    // with a still-connected player is no longer evicted (see
    // test_evict_stale_games_skips_game_with_connected_player), so this
    // "abandoned" fixture must have nobody connected.
    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "socket-1".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.add_player(
            "socket-2".to_string(),
            "client-2".to_string(),
            "Bob".to_string(),
            None,
        )
        .unwrap();
        for p in game.players.iter_mut() {
            p.connected = false;
        }
    }

    // Verify 2 players are in the game
    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let game = game_ref.lock().unwrap();
        assert_eq!(game.players.len(), 2, "Should have 2 players");
        assert!(
            !game.has_connected_players(),
            "setup: both players must be disconnected"
        );
    }

    // Mark game as stale by setting old activity timestamp
    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.last_activity_ms = 0; // Very old timestamp
    }

    // Evict stale games (should remove the game and its players)
    registry.evict_stale_games(&make_socket_io());

    // Verify game is gone
    assert!(
        registry.get_game_by_id(&game_id).is_none(),
        "Game should be evicted"
    );
    assert_eq!(registry.game_count(), 0, "No games should remain");
}

#[test]
fn test_per_ip_solo_rate_limit() {
    let rate_limiter = RateLimiter::new();

    // IP 1 should be allowed up to SOLO_RATE_MAX_PER_CLIENT calls
    for _ in 0..SOLO_RATE_MAX_PER_CLIENT {
        assert!(
            rate_limiter.check_solo_rate("192.168.1.1"),
            "IP1 should be allowed"
        );
    }
    assert!(
        !rate_limiter.check_solo_rate("192.168.1.1"),
        "IP1 should be throttled"
    );

    // IP 2 should have independent limit
    assert!(
        rate_limiter.check_solo_rate("192.168.1.2"),
        "IP2 should be allowed"
    );
    assert!(
        rate_limiter.check_solo_rate("192.168.1.2"),
        "IP2 should be allowed"
    );
}

#[test]
fn test_per_ip_auth_throttle() {
    let rate_limiter = RateLimiter::new();

    // IP 1: peek allowed while under threshold; the 10th recorded failure
    // reaches the cap (throttle takes effect from the 11th attempt onward).
    assert!(
        !rate_limiter.is_auth_throttled_per_client("192.168.1.1"),
        "Should not be throttled yet"
    );
    for i in 0..AUTH_RATE_MAX_PER_CLIENT {
        rate_limiter.record_auth_failure_per_client("192.168.1.1");
        let should_be_throttled = i + 1 >= AUTH_RATE_MAX_PER_CLIENT;
        assert_eq!(
            rate_limiter.is_auth_throttled_per_client("192.168.1.1"),
            should_be_throttled,
            "after {} failure(s), throttle state mismatch",
            i + 1
        );
    }

    // IP 2 should have an independent limit (per-client, not global).
    assert!(
        !rate_limiter.is_auth_throttled_per_client("192.168.1.2"),
        "IP2 should not be throttled"
    );
}

#[tokio::test]
async fn test_empty_grace_mark_reactivate_cleanup() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
    }

    registry.mark_game_as_empty(game_id.clone());
    assert!(
        registry.empty_games_contains(&game_id),
        "marked game should be in empty_games"
    );

    registry.reactivate_game(game_id.clone());
    assert!(
        !registry.empty_games_contains(&game_id),
        "reactivate_game should remove the game from empty_games"
    );

    registry.mark_game_as_empty(game_id.clone());
    let io = make_socket_io();
    registry.cleanup_empty_games(&io);
    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "cleanup should not remove a freshly marked game"
    );
}

fn expire_empty_mark(registry: &mut GameRegistry, game_id: &str) {
    for entry in &mut registry.empty_games {
        if entry.game_id == game_id {
            entry.marked_at_ms = 0;
        }
    }
}

#[tokio::test]
async fn empty_grace_keeps_running_game_while_players_are_connected() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        assert!(game.has_connected_players());
    }

    registry.mark_game_as_empty(game_id.clone());
    expire_empty_mark(&mut registry, &game_id);

    let io = make_socket_io();
    registry.cleanup_empty_games(&io);

    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "running game with a connected player must survive the idle deadline"
    );
    let marked_at = registry
        .empty_games
        .iter()
        .find(|entry| entry.game_id == game_id)
        .expect("live game stays parked until it is actually idle")
        .marked_at_ms;
    assert!(
        get_now_ms().saturating_sub(marked_at) < 10_000,
        "idle clock restarts while players are connected"
    );
}

#[tokio::test]
async fn empty_grace_keeps_lobby_and_finished_while_humans_are_connected() {
    for is_finished in [false, true] {
        let quiz = test_quiz();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        seed_quiz(&mut registry, "test-quiz", quiz);

        let (game_id, _, _) = registry
            .create_game(
                "manager-socket".to_string(),
                Some("test-quiz".to_string()),
                "manager-client".to_string(),
                None,
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();

        {
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            let mut game = game_ref.lock().unwrap();
            game.add_player(
                "player-socket".to_string(),
                "player-client".to_string(),
                "Alice".to_string(),
                None,
            )
            .unwrap();
            if is_finished {
                game.engine.phase = GamePhase::Finished;
            }
            game.players.push(test_bot_player("bot-client-1"));
        }

        registry.mark_game_as_empty(game_id.clone());
        expire_empty_mark(&mut registry, &game_id);

        let io = make_socket_io();
        registry.cleanup_empty_games(&io);

        assert!(
            registry.get_game_by_id(&game_id).is_some(),
            "phase (finished={is_finished}) with a connected human must survive expired empty mark"
        );
        let marked_at = registry
            .empty_games
            .iter()
            .find(|entry| entry.game_id == game_id)
            .expect("game stays in empty_games until host reconnects or humans leave")
            .marked_at_ms;
        assert!(
            get_now_ms().saturating_sub(marked_at) < 10_000,
            "idle clock must restart while humans are connected (finished={is_finished})"
        );

        // Once the last human disconnects, the grace timer runs from that disconnect.
        expire_empty_mark(&mut registry, &game_id);
        registry.mark_player_disconnected("player-socket", false);
        registry.cleanup_empty_games(&io);
        assert!(
            registry.get_game_by_id(&game_id).is_some(),
            "grace period must start fresh when last human disconnects (finished={is_finished})"
        );

        // Only bots remain connected: verify original grace windows stay intact
        // (60s for lobby ShowRoom, 5 min for Finished podium).
        let two_minutes_ago = get_now_ms().saturating_sub(120_000);
        for entry in &mut registry.empty_games {
            if entry.game_id == game_id {
                entry.marked_at_ms = two_minutes_ago;
            }
        }
        registry.cleanup_empty_games(&io);
        if is_finished {
            assert!(
                registry.get_game_by_id(&game_id).is_some(),
                "Finished must keep 5 min grace window after humans leave"
            );
            expire_empty_mark(&mut registry, &game_id);
            registry.cleanup_empty_games(&io);
        }
        assert!(
            registry.get_game_by_id(&game_id).is_none(),
            "expired grace with only bots connected must remove game (finished={is_finished})"
        );
    }
}

#[tokio::test]
async fn empty_grace_removes_lobby_and_finished_when_only_bots_are_connected() {
    for is_finished in [false, true] {
        let quiz = test_quiz();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        seed_quiz(&mut registry, "test-quiz", quiz);

        let (game_id, _, _) = registry
            .create_game(
                "manager-socket".to_string(),
                Some("test-quiz".to_string()),
                "manager-client".to_string(),
                None,
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();

        {
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            let mut game = game_ref.lock().unwrap();
            if is_finished {
                game.engine.phase = GamePhase::Finished;
            }
            game.players.push(test_bot_player("bot-client-1"));
            assert!(!game.has_connected_humans());
        }

        registry.mark_game_as_empty(game_id.clone());
        expire_empty_mark(&mut registry, &game_id);

        let io = make_socket_io();
        registry.cleanup_empty_games(&io);

        assert!(
            registry.get_game_by_id(&game_id).is_none(),
            "only bots connected must not keep expired game alive (finished={is_finished})"
        );
    }
}

/// The last player leaves between two sweeps, long after the host did and long
/// after the last recorded activity. Both deadlines start at that moment.
#[tokio::test]
async fn idle_deadlines_start_when_the_last_player_disconnects() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);
    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        for name in ["first", "last"] {
            game.add_player(format!("{name}-socket"), name.into(), name.into(), None)
                .unwrap();
        }
        game.engine.start().unwrap();
        game.players.push(test_bot_player("bot-client-1"));
        game.last_activity_ms = 0;
    }
    registry.mark_game_as_empty(game_id.clone());
    expire_empty_mark(&mut registry, &game_id);
    let io = make_socket_io();

    registry.mark_player_disconnected("first-socket", false);
    assert_eq!(
        game_ref.lock().unwrap().last_activity_ms,
        0,
        "somebody is still playing"
    );

    registry.mark_player_disconnected("last-socket", false);
    registry.evict_stale_games(&io);
    registry.cleanup_empty_games(&io);
    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "the last player left only just now"
    );

    // A repeated leave of a gone player must not extend the deadline.
    expire_empty_mark(&mut registry, &game_id);
    registry.mark_player_disconnected("last-socket", false);
    registry.cleanup_empty_games(&io);
    assert!(registry.get_game_by_id(&game_id).is_none());
}

async fn pyramid_round_with_pending_player() -> (GameRegistry, String, Arc<tokio::sync::Notify>) {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);
    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".into(),
            Some("test-quiz".into()),
            "manager-client".into(),
            None,
            false,
            serde_json::json!({"enabled": false}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let abort = {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        for name in ["ada", "ben"] {
            game.add_player(format!("{name}-socket"), name.into(), name.into(), None)
                .unwrap();
        }
        for player in &mut game.players {
            player.team_id = Some("red".into());
        }
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        game.pyramid_confidence_votes
            .insert("ada".into(), (PyramidConfidenceLevel::High, 0));
        game.arm_abort()
    };
    registry.index_player_socket("ben-socket".into(), game_id.clone());
    (registry, game_id, abort)
}

#[tokio::test(start_paused = true)]
async fn pyramid_last_pending_player_leaves_or_disconnects() {
    use std::time::Duration;

    for intentional_leave in [false, true] {
        let (mut registry, _, abort) = pyramid_round_with_pending_player().await;
        assert!(registry
            .mark_player_disconnected("ben-socket", intentional_leave)
            .is_some());
        if !intentional_leave {
            assert!(
                tokio::time::timeout(Duration::from_secs(2), abort.notified())
                    .await
                    .is_err(),
                "transport disconnect must leave time to reconnect"
            );
        }
        let remaining = if intentional_leave {
            Duration::ZERO
        } else {
            Duration::from_secs(2)
        };
        tokio::time::timeout(remaining, abort.notified())
            .await
            .expect("the last pending player leaving should trigger a reveal");
    }
}

#[tokio::test(start_paused = true)]
async fn pyramid_player_can_reconnect_during_transport_grace() {
    use std::time::Duration;

    let (mut registry, game_id, abort) = pyramid_round_with_pending_player().await;
    registry
        .mark_player_disconnected("ben-socket", false)
        .unwrap();
    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.players[1].identifier_hash = Some("7".into());
        game.resume_student_slot(7, "ben", "ben-new-socket")
            .unwrap();
    }
    assert!(
        tokio::time::timeout(Duration::from_secs(4), abort.notified())
            .await
            .is_err()
    );
}

#[tokio::test(start_paused = true)]
async fn pyramid_transport_disconnect_does_not_reveal_a_later_round() {
    use std::time::Duration;

    let (mut registry, game_id, _) = pyramid_round_with_pending_player().await;
    registry
        .mark_player_disconnected("ben-socket", false)
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let next_abort = game_ref.lock().unwrap().arm_abort();
    assert!(
        tokio::time::timeout(Duration::from_secs(4), next_abort.notified())
            .await
            .is_err()
    );
}

/// After a restart every slot is disconnected. A student who signs in from
/// another browser gets their slot back with everything tied to it.
#[test]
fn student_slot_moves_to_the_new_browser_with_all_its_state() {
    let mut game = Game::new(
        "game-resume".into(),
        "RESUME".into(),
        "mgr".into(),
        "quiz".into(),
        test_quiz(),
    );
    for (name, student) in [("anna", "7"), ("ben", "8")] {
        game.add_player(format!("{name}-socket"), name.into(), name.into(), None)
            .unwrap();
        for player in game.players.iter_mut().chain(&mut game.engine.players) {
            if player.client_id == name {
                player.identifier_hash = Some(student.into());
                player.team_id = Some("red".into());
                player.points = 500;
            }
        }
    }
    game.engine.phase = GamePhase::SelectAnswer;
    game.engine
        .record_answer("anna", Some(0), None, None)
        .unwrap();
    game.engine
        .recap_stats
        .insert("anna".into(), Default::default());
    game.player_item_inventories.get_mut("anna").unwrap().skip = 0;

    assert!(
        game.resume_student_slot(7, "tablet", "new-socket")
            .is_none(),
        "a connected student keeps the slot"
    );
    let mut game = snapshot::game_from_snapshot(&snapshot::game_to_snapshot(&game)).unwrap();
    let old_token = game.players[0].player_token.clone();
    assert!(
        game.resume_student_slot(7, "ben", "new-socket").is_none(),
        "this browser already plays as another student"
    );
    assert!(game
        .resume_student_slot(9, "tablet", "new-socket")
        .is_none());

    let (player, old_socket) = game.resume_student_slot(7, "tablet", "new-socket").unwrap();

    assert_eq!(old_socket, "anna-socket");
    assert_eq!(
        (player.points, player.team_id.as_deref()),
        (500, Some("red"))
    );
    assert_eq!(game.players.len(), 2);
    for slot in [&game.players[0], &game.engine.players[0]] {
        assert_eq!(slot.client_id, "tablet");
        assert_eq!(slot.id, "new-socket");
        assert_eq!(slot.points, 500);
        assert!(slot.connected);
        assert_eq!(slot.player_token, player.player_token);
        assert_ne!(slot.player_token, old_token);
    }
    assert!(!game.players[1].connected);
    assert!(game.engine.current_answers.contains_key("tablet"));
    assert!(game
        .window_participants
        .as_ref()
        .unwrap()
        .contains("tablet"));
    assert_eq!(game.engine.answer_order, vec!["tablet"]);
    assert!(game.engine.recap_stats.contains_key("tablet"));
    assert_eq!(game.player_item_inventories["tablet"].skip, 0);
    let state = format!("{game:?}");
    assert!(
        !state.contains("\"anna\": "),
        "nothing stays under the old id"
    );
}

#[tokio::test]
async fn empty_grace_removes_running_game_when_only_bots_are_connected() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.players[0].connected = false;
        // Bots stay `connected` for the whole game.
        game.players.push(test_bot_player("bot-client-1"));
        assert!(game.has_connected_players());
    }

    registry.mark_game_as_empty(game_id.clone());
    expire_empty_mark(&mut registry, &game_id);

    let io = make_socket_io();
    registry.cleanup_empty_games(&io);

    assert!(
        registry.get_game_by_id(&game_id).is_none(),
        "a running game with no connected real player is removed after the deadline"
    );
}

#[test]
fn test_manager_reconnect_records_status_roundtrip() {
    let quiz = test_quiz();
    let mut game = Game::new(
        "game-reconnect".to_string(),
        "INVITE".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    );
    let select = GameStatus::SelectAnswer(SelectAnswerData {
        question: "What?".to_string(),
        time_limit: None,
        bonus: None,
        practice: None,
        answers: Some(vec!["A".to_string(), "B".to_string()]),
        display_order: None,
        media: None,
        time: 10,
        total_player: 2,
        question_type: Some("choice".to_string()),
        min: None,
        max: None,
        step: None,
        unit: None,
        shuffled_chunks: None,
        shuffled_items: None,
        server_seq: None,
        server_now_ms: Some(1_000),
        question_start_at_server_ms: Some(1_000),
        answer_deadline_at_server_ms: Some(11_000),
        submitted_by: None,
        sentence: None,
        tokens: None,
        pos_set: None,
        disabled_tokens: None,
        segments: None,
        slot_options: None,
        match_items: None,
        hotspot_space: None,
    });

    game.record_last_manager_status(&select);
    let (status_name, status_data) = game.manager_reconnect_status();

    assert_eq!(status_name, "SELECT_ANSWER");
    assert_eq!(status_data.get("time").and_then(|v| v.as_i64()), Some(10));
    assert_eq!(
        status_data.get("totalPlayer").and_then(|v| v.as_i64()),
        Some(2)
    );
    assert_ne!(
        status_data,
        serde_json::json!({ "text": "game:waitingForPlayers" }),
        "must replay recorded payload, not WAIT fallback"
    );
}

#[test]
fn test_manager_reconnect_fallback_when_nothing_recorded() {
    for (team_mode, expected_team_mode) in [
        (Some(true), serde_json::json!(true)),
        (Some(false), serde_json::json!(false)),
        (None, serde_json::Value::Null),
    ] {
        let quiz = test_quiz();
        let mut game = Game::new(
            "game-reconnect-fallback".to_string(),
            "INVITE".to_string(),
            "manager-socket".to_string(),
            "test-quiz".to_string(),
            quiz,
        );
        assert!(game.last_manager_status.is_none());
        assert_eq!(game.engine.phase, GamePhase::ShowRoom);
        // phase_wire_name stays WAIT; manager reconnect status name is SHOW_ROOM.
        assert_eq!(Game::phase_wire_name(GamePhase::ShowRoom), "WAIT");

        game.selected_modes.team_mode = team_mode;
        let (status_name, status_data) = game.manager_reconnect_status();

        assert_eq!(status_name, "SHOW_ROOM");
        assert_eq!(
            status_data,
            serde_json::json!({
                "text": "game:waitingForPlayers",
                "inviteCode": "INVITE",
                "teamMode": expected_team_mode,
            })
        );
        // camelCase keys required on the wire payload
        assert!(status_data.get("inviteCode").is_some());
        assert!(status_data.get("teamMode").is_some());
        assert!(status_data.get("invite_code").is_none());
        assert!(status_data.get("team_mode").is_none());
    }
}

#[test]
fn test_player_reconnect_fallback_when_nothing_recorded() {
    let quiz = test_quiz();
    let game = Game::new(
        "game-player-reconnect-fallback".to_string(),
        "INVITE".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    );
    assert!(game.last_manager_status.is_none());
    assert_eq!(game.engine.phase, GamePhase::ShowRoom);

    let (status_name, status_data) = game.player_reconnect_status();

    assert_eq!(status_name, "WAIT");
    assert_eq!(
        status_data,
        serde_json::json!({ "text": "game:waitingForPlayers", "teamMode": false })
    );
}

/// Automatic assignment (classic, Blüten-Battle, Pyramide) must reach the phone.
/// Self-select and old snapshots omit the field, so the picker stays.
#[test]
fn player_lobby_tells_the_phone_when_teams_are_assigned() {
    for mode in [
        ExperienceMode::Classic,
        ExperienceMode::FlowerBattle,
        ExperienceMode::PyramidClimb,
    ] {
        let mut game = Game::new(
            "game-auto-team".into(),
            "INVITE".into(),
            "manager-socket".into(),
            "test-quiz".into(),
            test_quiz(),
        );
        game.engine.phase = GamePhase::ShowRoom;
        game.selected_modes.team_mode = Some(true);
        game.selected_modes.team_assignment = TeamAssignment::Auto;
        game.selected_modes.experience_mode = Some(mode);
        let (name, data) = game.player_reconnect_status();
        assert_eq!(name, "WAIT", "{mode:?}");
        assert_eq!(data["text"], "game:waitingForPlayers");
        assert_eq!(data["teamMode"], true);
        assert_eq!(data["teamAssignment"], "auto", "{mode:?}");
    }

    let mut game = Game::new(
        "game-self-team".into(),
        "INVITE".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        test_quiz(),
    );
    game.engine.phase = GamePhase::ShowRoom;
    game.selected_modes.team_mode = Some(true);
    game.selected_modes.team_assignment = TeamAssignment::SelfAssign;
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    let (_, data) = game.player_reconnect_status();
    assert!(data.get("teamAssignment").is_none());
}

/// Flower Battle and Pyramid give teams even when the host left the team choice
/// off. The phone names the own team then. Cached phones still read `teamMode`.
#[test]
fn teams_given_without_a_team_choice_are_named() {
    for (mode, mates) in [
        (
            ExperienceMode::FlowerBattle,
            serde_json::json!([{ "username": "Ben", "teamId": "red" }]),
        ),
        (
            ExperienceMode::PyramidClimb,
            serde_json::json!([{ "username": "Ben", "teamId": "red" }]),
        ),
        (ExperienceMode::Classic, serde_json::Value::Null),
    ] {
        let mut game = Game::new(
            "game-given-team".into(),
            "INVITE".into(),
            "manager-socket".into(),
            "test-quiz".into(),
            test_quiz(),
        );
        game.selected_modes.team_mode = Some(false);
        game.selected_modes.experience_mode = Some(mode);
        for (name, team) in [("Ada", "red"), ("Ben", "red"), ("Mia", "blue")] {
            game.add_player(format!("socket-{name}"), name.into(), name.into(), None)
                .unwrap();
            game.players.last_mut().unwrap().team_id = Some(team.into());
        }
        let (_, data) = game.player_reconnect_status_for("socket-Ada");
        assert_eq!(data["teamMode"], false, "{mode:?}");
        assert_eq!(data["teamRoster"], mates, "{mode:?}");
    }
}

/// A player has no screen for the host's reveal, recap and leaderboard, and
/// their payloads name every other player.
#[test]
fn player_reconnect_never_replays_a_host_status() {
    use razzoozle_protocol::status::Status;

    let mut game = Game::new(
        "game-player-host-status".into(),
        "INVITE".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        test_quiz(),
    );
    for (phase, recorded) in [
        (GamePhase::ShowResult, Some(Status::ShowResponses)),
        (GamePhase::ShowRoundRecap, Some(Status::ShowRoundRecap)),
        (GamePhase::ShowLeaderboard, Some(Status::ShowLeaderboard)),
        (GamePhase::ShowLeaderboard, None),
        // The finale is settled but not released yet.
        (GamePhase::Finished, Some(Status::ShowLeaderboard)),
        // Restored after a restart: this question is no longer open.
        (GamePhase::ShowLeaderboard, Some(Status::SelectAnswer)),
    ] {
        game.engine.phase = phase;
        game.last_manager_status =
            recorded.map(|status| (status, serde_json::json!({ "leaderboard": ["Ben"] })));
        assert_eq!(
            game.player_reconnect_status(),
            (
                "WAIT".to_string(),
                serde_json::json!({ "text": "game:waitingToContinue" })
            ),
            "{phase:?} {recorded:?}"
        );
    }

    game.engine.phase = GamePhase::ShowRoom;
    game.selected_modes.team_mode = Some(true);
    for recorded in [None, Some(Status::ShowRoom), Some(Status::Wait)] {
        game.last_manager_status =
            recorded.map(|status| (status, serde_json::json!({ "inviteCode": "INVITE" })));
        assert_eq!(
            game.player_reconnect_status(),
            (
                "WAIT".to_string(),
                serde_json::json!({ "text": "game:waitingForPlayers", "teamMode": true })
            ),
            "{recorded:?}"
        );
    }
}

#[test]
fn player_reconnect_replays_the_open_question_on_the_current_server_clock() {
    use razzoozle_protocol::status::Status;

    let mut game = Game::new(
        "game-player-open-question".into(),
        "INVITE".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        test_quiz(),
    );
    game.engine.phase = GamePhase::SelectAnswer;
    game.deadline_instant = Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
    game.last_manager_status = Some((
        Status::SelectAnswer,
        serde_json::json!({
            "question": "Q",
            "serverNowMs": 1_000,
            "answerDeadlineAtServerMs": 21_000
        }),
    ));

    let (name, data) = game.player_reconnect_status();

    assert_eq!(name, "SELECT_ANSWER");
    assert_eq!(data["question"], "Q");
    assert_eq!(data["answerDeadlineAtServerMs"], 21_000);
    assert!(data["serverNowMs"].as_i64().unwrap() > 1_000, "{data}");
}

#[test]
fn host_and_display_replay_the_open_question_on_the_current_server_clock() {
    use razzoozle_protocol::status::Status;

    let mut game = Game::new(
        "game-host-open-question".into(),
        "INVITE".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        test_quiz(),
    );
    game.engine.phase = GamePhase::SelectAnswer;
    let stored = Some((
        Status::SelectAnswer,
        serde_json::json!({
            "question": "Q",
            "time": 20,
            "totalPlayer": 1,
            "serverNowMs": 1_000,
            "answerDeadlineAtServerMs": 21_000
        }),
    ));
    game.last_manager_status = stored.clone();
    game.last_display_status = stored;

    let resent = serde_json::to_value(game.last_manager_game_status().unwrap()).unwrap();
    for (name, data) in [
        game.manager_reconnect_status(),
        game.display_join_status(),
        ("SELECT_ANSWER".to_string(), resent["data"].clone()),
    ] {
        assert_eq!(name, "SELECT_ANSWER");
        assert_eq!(data["answerDeadlineAtServerMs"], 21_000);
        assert!(data["serverNowMs"].as_i64().unwrap() > 1_000, "{data}");
    }
}

#[test]
fn g1_rejoin_during_resolution_sends_personal_show_result() {
    use razzoozle_protocol::status::Status;

    let mut game = Game::new(
        "game-show-result-rejoin".into(),
        "INVITE".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        test_quiz(),
    );
    game.engine.phase = GamePhase::ShowResult;
    game.last_manager_status = Some((
        Status::ShowResponses,
        serde_json::json!({ "leaderboard": ["Ben"] }),
    ));
    game.last_show_result_data.insert(
        "sock-ada".into(),
        ShowResultData {
            correct_indices: None,
            responses: None,
            correct: true,
            message: "game:correct".into(),
            points: 40,
            my_points: 90,
            rank: 2,
            ahead_of_me: Some("Ben".into()),
            streak: None,
            streak_bonus: None,
            bonus: None,
            practice: None,
            first_correct: None,
            first_correct_bonus: None,
            poll: None,
            partial: None,
            achievements: None,
            bonus_points: None,
            player_count: None,
            correct_answer: Some("4".into()),
            correct_chunks: None,
            correct_options: None,
            correct_matches: None,
            correct_match_pairs: None,
            correct_hotspot_index: None,
            drop_pin: None,
            correct_order: None,
            items: None,
            correct_token_pos: None,
            scoring_mode: None,
            auto_advance_ms: None,
            round_recap: None,
            text_responses: None,
        },
    );

    let (name, data) = game.player_reconnect_status_for("sock-ada");
    assert_eq!(name, "SHOW_RESULT");
    assert_eq!(data["message"], "game:correct");
    assert_eq!(data["points"], 40);
    assert_eq!(data["myPoints"], 90);
    assert_eq!(data["correctAnswer"], "4");
    assert!(data.get("leaderboard").is_none(), "{data}");

    let (name, data) = game.player_reconnect_status_for("sock-ben");
    assert_eq!(name, "WAIT");
    assert_eq!(data["text"], "game:waitingToContinue");

    game.engine.phase = GamePhase::ShowLeaderboard;
    let (name, data) = game.player_reconnect_status_for("sock-ada");
    assert_eq!(name, "WAIT", "{data}");
    assert_eq!(data["text"], "game:waitingToContinue");
}

#[test]
fn test_player_reconnect_recorded_status_priority_over_phase_fallback() {
    let quiz = test_quiz();
    let mut game = Game::new(
        "game-player-reconnect-priority".to_string(),
        "INVITE".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    );
    let paused = GameStatus::Paused(PausedData {
        reason: Some("recorded-player-status".to_string()),
    });
    game.record_last_manager_status(&paused);

    let (status_name, status_data) = game.player_reconnect_status();

    assert_eq!(status_name, "PAUSED");
    assert_eq!(
        status_data.get("reason").and_then(|value| value.as_str()),
        Some("recorded-player-status")
    );
}

#[test]
fn test_manager_reconnect_recorded_status_priority_over_show_room_fallback() {
    let quiz = test_quiz();
    let mut game = Game::new(
        "game-reconnect-priority".to_string(),
        "INVITE".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    );
    assert_eq!(game.engine.phase, GamePhase::ShowRoom);
    game.selected_modes.team_mode = Some(false);

    let show_room = GameStatus::ShowRoom(ShowRoomData {
        text: "game:waitingForPlayers".to_string(),
        invite_code: Some("RECORDED".to_string()),
        team_mode: Some(false),
        team_count: None,
    });
    game.record_last_manager_status(&show_room);

    let (status_name, status_data) = game.manager_reconnect_status();
    assert_eq!(status_name, "SHOW_ROOM");
    assert_eq!(
        status_data.get("inviteCode").and_then(|v| v.as_str()),
        Some("RECORDED"),
        "recorded last_manager_status must win over ShowRoom fallback"
    );
    assert_ne!(
        status_data.get("inviteCode").and_then(|v| v.as_str()),
        Some("INVITE"),
        "must not rebuild fallback when a recorded status exists"
    );
}

#[test]
fn test_manager_reconnect_paused_status() {
    let quiz = test_quiz();
    let mut game = Game::new(
        "game-reconnect-paused".to_string(),
        "INVITE".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    );
    let paused = GameStatus::Paused(PausedData {
        reason: Some("paused".to_string()),
    });

    game.record_last_manager_status(&paused);
    let (status_name, status_data) = game.manager_reconnect_status();

    assert_eq!(status_name, "PAUSED");
    assert_eq!(
        status_data.get("reason").and_then(|v| v.as_str()),
        Some("paused")
    );
}

#[tokio::test]
async fn test_bot_manager_schedule_answers() {
    let quiz = test_quiz();
    let question = quiz.questions[0].clone();
    let game_ref = Arc::new(Mutex::new(Game::new(
        "game-bot".to_string(),
        "BOTS".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    )));
    {
        let mut game = game_ref.lock().unwrap();
        game.engine.phase = GamePhase::SelectAnswer;
    }

    let io = make_socket_io();
    let bot_manager = BotManager::new();
    let bot_client_id = "bot-client-1";
    bot_manager.add_bot_speed(bot_client_id.to_string());

    let bot = test_bot_player(bot_client_id);
    bot_manager
        .schedule_answers("game-bot".to_string(), vec![bot], question, game_ref, io)
        .await;

    bot_manager.cancel_pending(Some(bot_client_id)).await;
}

#[test]
fn g1_restore_recreates_bot_manager() {
    let mut game = Game::new(
        "game-bots".into(),
        "BOTPIN".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        test_quiz(),
    );
    game.players.push(test_bot_player("bot-1"));
    game.bot_manager = Some(Arc::new(BotManager::new()));
    let restored = snapshot::game_from_snapshot(&snapshot::game_to_snapshot(&game))
        .expect("snapshot restores");
    assert!(
        restored.bot_manager.is_some(),
        "restart dropped BotManager, so bot questions run until the clock ends"
    );
    assert!(restored
        .players
        .iter()
        .any(|player| player.is_bot == Some(true)));
}

#[tokio::test]
async fn test_load_snapshot_restores_games_by_invite_code() {
    let _guard = ConfigPathGuard::acquire().expect("Failed to create test config directory");

    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, invite_code, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
    }

    assert!(registry.get_game_by_code(&invite_code).is_some());
    assert!(registry.get_game_by_id(&game_id).is_some());

    let registry = tokio::sync::RwLock::new(registry);
    snapshot::save_snapshot(&registry).await.unwrap();

    let mut fresh_registry = GameRegistry::new(&None, test_quiz()).await;
    fresh_registry.load_snapshot().await;

    assert!(
        fresh_registry.get_game_by_code(&invite_code).is_some(),
        "Restored game should be findable by invite_code"
    );
    assert!(
        fresh_registry.get_game_by_id(&game_id).is_some(),
        "Restored game should be findable by game_id"
    );

    assert!(registry.write().await.remove_game(&game_id));
    snapshot::save_snapshot(&registry).await.unwrap();
    let mut restarted = GameRegistry::new(&None, test_quiz()).await;
    assert!(restarted.load_snapshot().await.is_empty());
    assert!(restarted.get_game_by_id(&game_id).is_none());
    assert!(restarted.get_game_by_code(&invite_code).is_none());
}

#[tokio::test]
async fn colliding_invite_codes_never_replace_another_game() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz.clone());
    let older = Arc::new(Mutex::new(Game::new(
        "older".into(),
        "123456".into(),
        "older-manager".into(),
        "test-quiz".into(),
        quiz.clone(),
    )));
    registry
        .games_by_id
        .insert("older".into(), Arc::clone(&older));
    registry.games_by_code.insert("123456".into(), older);

    let mut draws = [123_456, 654_321].into_iter();
    assert_eq!(
        registry.generate_invite_code(|| draws.next().unwrap()),
        "654321"
    );

    // An older snapshot can have two games with the same PIN.
    let newer = Arc::new(Mutex::new(Game::new(
        "newer".into(),
        "123456".into(),
        "newer-manager".into(),
        "test-quiz".into(),
        quiz,
    )));
    registry
        .games_by_id
        .insert("newer".into(), Arc::clone(&newer));
    registry
        .games_by_code
        .insert("123456".into(), Arc::clone(&newer));
    assert!(registry.remove_game("older"));
    assert!(Arc::ptr_eq(
        &registry.get_game_by_code("123456").unwrap(),
        &newer
    ));
    assert!(registry.remove_game("newer"));
    assert!(registry.get_game_by_code("123456").is_none());
}

#[tokio::test]
async fn g1_duplicate_invite_code_does_not_overwrite_game() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);
    let (id_first, code, _) = registry
        .create_game(
            "manager-a".into(),
            Some("test-quiz".into()),
            "host-a".into(),
            None,
            false,
            serde_json::json!({"enabled": false}),
            None,
        )
        .unwrap();
    let (id_second, _other, _) = registry
        .create_game(
            "manager-b".into(),
            Some("test-quiz".into()),
            "host-b".into(),
            None,
            false,
            serde_json::json!({"enabled": false}),
            None,
        )
        .unwrap();
    {
        let game = registry.get_game_by_id(&id_first).unwrap();
        game.lock()
            .unwrap()
            .add_player("s-a".into(), "c-a".into(), "Anna".into(), None)
            .unwrap();
    }
    {
        let game = registry.get_game_by_id(&id_second).unwrap();
        let mut game = game.lock().unwrap();
        game.invite_code = code.clone();
        game.add_player("s-b".into(), "c-b".into(), "Bert".into(), None)
            .unwrap();
    }
    let registry = tokio::sync::RwLock::new(registry);
    snapshot::save_snapshot(&registry).await.unwrap();

    let mut fresh = GameRegistry::new(&None, test_quiz()).await;
    crate::socket::test_support::capture_logs();
    fresh.load_snapshot().await;
    let logs = crate::socket::test_support::captured_logs();
    assert!(fresh.get_game_by_id(&id_first).is_some());
    assert!(fresh.get_game_by_id(&id_second).is_some());
    let kept = fresh.get_game_by_code(&code).unwrap();
    let kept_id = kept.lock().unwrap().game_id.clone();
    let other_id = if kept_id == id_first {
        id_second.clone()
    } else {
        id_first.clone()
    };
    let other_code = fresh
        .get_game_by_id(&other_id)
        .unwrap()
        .lock()
        .unwrap()
        .invite_code
        .clone();
    assert_ne!(
        other_code, code,
        "the later snapshot game kept the code and replaced the earlier one"
    );
    let expected = format!(
        "snapshot invite code already used by game {kept_id}; game {other_id} receives a new one"
    );
    assert!(logs.lines().any(|line| line.ends_with(&expected)), "{logs}");
    assert_eq!(
        fresh
            .get_game_by_code(&code)
            .unwrap()
            .lock()
            .unwrap()
            .game_id,
        kept_id
    );
    assert_eq!(
        fresh
            .get_game_by_code(&other_code)
            .unwrap()
            .lock()
            .unwrap()
            .game_id,
        other_id
    );
}

#[tokio::test]
async fn r94a_finale_and_result_survive_a_crash_right_after_the_last_reveal() {
    use razzoozle_protocol::game::ExperienceMode;
    let _guard = ConfigPathGuard::acquire().unwrap();
    let quiz = test_quiz();
    let last_question = quiz.questions.len() - 1;
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz.clone());
    let (game_id, invite_code, _) = registry
        .create_game(
            "manager".into(),
            Some("test-quiz".into()),
            "host".into(),
            None,
            false,
            serde_json::Value::Null,
            None,
        )
        .unwrap();
    let game = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game.add_player("socket".into(), "player".into(), "Alice".into(), None)
            .unwrap();
        game.add_player("socket-2".into(), "player-2".into(), "Bob".into(), None)
            .unwrap();
        game.players[0].team_id = Some("blue".into());
        game.players[1].team_id = Some("red".into());
        game.engine.players = game.players.clone();
        game.flower_battle_effects.set_stage("blue", 8);
        game.flower_battle_effects.set_stage("red", 5);
        game.engine.start().unwrap();
        game.engine.show_question(last_question).unwrap();
        game.engine.open_answers().unwrap();
    }

    // The last periodic snapshot caught the open question. None follows it.
    let registry = tokio::sync::RwLock::new(registry);
    snapshot::save_snapshot(&registry).await.unwrap();
    {
        let mut game = game.lock().unwrap();
        game.engine.players[0].points = 700;
        game.engine.players[1].points = 900;
    }
    let io = make_socket_io();
    crate::socket::lifecycle::flower_battle_tick::apply_reveal_tick(
        &io,
        &mut game.lock().unwrap(),
        &game_id,
    );
    crate::socket::lifecycle::finish_and_broadcast(&io, &game, &game_id, Some(&registry)).await;
    let (shown_status_revision, shown_results) = {
        let game = game.lock().unwrap();
        assert!(game.finish_broadcast_done);
        let projection = game.final_results_projection.clone().unwrap();
        let mut legacy = snapshot::game_to_snapshot(&game);
        legacy["flowerBattleWinnerTeamIds"] = serde_json::Value::Null;
        legacy["activeEffects"]["victoryResolved"] = false.into();
        legacy["finalResultsProjection"]["teamStandings"] = serde_json::json!([
            {"teamId": "red", "points": 900, "playerCount": 1},
            {"teamId": "blue", "points": 700, "playerCount": 1},
        ]);
        legacy["finalResultsProjection"]["winnerTeamIds"] = serde_json::Value::Null;
        let recovered = snapshot::game_from_snapshot(&legacy).unwrap();
        assert_eq!(
            recovered.flower_battle_winner_team_ids,
            projection.winner_team_ids
        );
        assert_eq!(
            recovered.final_results_projection.as_ref(),
            Some(&projection)
        );
        (game.flower_battle_player_status_revision, projection)
    };
    assert_eq!(
        shown_results.winner_team_ids.as_deref(),
        Some(&["blue".into()][..])
    );

    let mut restarted = GameRegistry::new(&None, quiz).await;
    let mut plans = restarted.load_snapshot().await;
    let pending = restarted
        .result_outbox
        .get(&game_id)
        .and_then(Option::as_ref)
        .expect("the shown result must be on disk before the finale");
    let saved = serde_json::to_value(pending.as_ref()).unwrap();
    assert_eq!(
        saved["recap"]["flowerBattleStandings"],
        serde_json::json!([
            {"teamId": "blue", "points": 700, "playerCount": 1, "growthStage": 8, "rank": 1},
            {"teamId": "red", "points": 900, "playerCount": 1, "growthStage": 5, "rank": 2},
        ])
    );
    assert_eq!(
        saved["players"],
        serde_json::json!([
            {"username": "Bob", "points": 900, "rank": 1},
            {"username": "Alice", "points": 700, "rank": 2},
        ])
    );
    assert!(
        restarted
            .get_game_by_id(&game_id)
            .unwrap()
            .lock()
            .unwrap()
            .flower_battle_player_status_revision
            < shown_status_revision,
        "the only write comes before the winner events"
    );

    // The restart repeats the finale and does not reopen the last question.
    let plan = plans.pop().expect("the finale must be repeated");
    assert!(plan.finish_now);
    let restarted = Arc::new(tokio::sync::RwLock::new(restarted));
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    sockets[0].join(game_id.clone()).unwrap();
    sockets[0].join(format!("display:{game_id}")).unwrap();
    crate::socket::lifecycle::resume_game_lifecycle(io.clone(), Arc::clone(&restarted), plan).await;
    let expected = serde_json::json!({ "gameId": game_id, "winnerTeamIds": ["blue"] });
    let events = socket_events_until(&clients[0], constants::experience::TRANSITION).await;
    assert_eq!(
        event_payload(&events, constants::flower_battle::GAME_COMPLETED),
        Some(&expected)
    );
    assert_eq!(
        event_payload(&events, constants::experience::TRANSITION).unwrap()["phase"],
        "game_complete"
    );

    let ctx = finale_test_context(&restarted, &io, "beamer");
    crate::socket::display::register(&sockets[1], ctx.clone());
    crate::socket::manager::auth::register(&sockets[1], ctx);
    clients[1]
        .emit(
            constants::display::PIN_JOIN,
            serde_json::json!({ "pin": invite_code, "gameId": game_id }),
        )
        .await;
    let paired = socket_events_until(&clients[1], constants::display::PAIR_SUCCESS).await;
    assert_eq!(
        event_payload(&paired, constants::flower_battle::GAME_COMPLETED),
        Some(&expected)
    );
    // The results name the winner themselves: Blue won with fewer points than Red.
    assert_eq!(
        event_payload(&paired, constants::experience::TRANSITION).unwrap()["resultsProjection"]
            ["winnerTeamIds"],
        expected["winnerTeamIds"]
    );
    clients[1]
        .emit(
            constants::manager::RECONNECT,
            serde_json::json!({ "gameId": game_id }),
        )
        .await;
    let replay = socket_events_until(&clients[1], constants::flower_battle::GAME_COMPLETED).await;
    assert_eq!(
        event_payload(&replay, constants::flower_battle::GAME_COMPLETED),
        Some(&expected)
    );
    socket_role::release(&sockets[1].id.to_string());
    server.abort();
    let game = restarted.read().await.get_game_by_id(&game_id).unwrap();
    let game = game.lock().unwrap();
    assert_eq!(game.engine.phase, GamePhase::Finished);
    assert!(game.finish_broadcast_done);
    assert_eq!(game.final_results_projection, Some(shown_results.clone()));
    assert_eq!(
        serde_json::to_value(&shown_results).unwrap()["displayResults"],
        serde_json::json!([
            {"username": "Bob", "points": 900, "rank": 1},
            {"username": "Alice", "points": 700, "rank": 2},
        ])
    );
}

fn finale_test_context(
    registry: &Arc<tokio::sync::RwLock<GameRegistry>>,
    io: &SocketIo,
    client_id: &str,
) -> HandlerCtx {
    HandlerCtx {
        registry: registry.clone(),
        io: io.clone(),
        client_id: client_id.into(),
        db_pool: None,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(tokio::sync::RwLock::new(None)),
    }
}

async fn socket_events_until(
    client: &PollingSocketClient,
    name: &str,
) -> Vec<(String, serde_json::Value)> {
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        let mut events = Vec::new();
        loop {
            let batch = client.poll_events().await;
            let found = batch.iter().any(|(event, _)| event == name);
            events.extend(batch);
            if found {
                return events;
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("socket event {name} did not arrive"))
}

fn event_payload<'a>(
    events: &'a [(String, serde_json::Value)],
    name: &str,
) -> Option<&'a serde_json::Value> {
    events
        .iter()
        .find(|(event, _)| event == name)
        .map(|(_, data)| data)
}

fn pause_finale_rename() -> (
    tokio::sync::oneshot::Receiver<()>,
    std::sync::mpsc::Sender<()>,
) {
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    assert!(snapshot::BEFORE_FINALE_RENAME
        .lock()
        .unwrap()
        .replace((ready_tx, release_rx))
        .is_none());
    (ready_rx, release_tx)
}

/// A registry with one Classic game on its last question, already finished.
async fn registry_with_finished_game() -> (tokio::sync::RwLock<GameRegistry>, String) {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz.clone());
    let (game_id, _, _) = registry
        .create_game(
            "manager".into(),
            Some("test-quiz".into()),
            "host".into(),
            None,
            false,
            serde_json::Value::Null,
            None,
        )
        .unwrap();
    {
        let game = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game.lock().unwrap();
        game.add_player("socket".into(), "player".into(), "Alice".into(), None)
            .unwrap();
        game.engine.players[0].points = 700;
        game.engine.current_question_index = quiz.questions.len() - 1;
        game.engine.phase = GamePhase::Finished;
    }
    (tokio::sync::RwLock::new(registry), game_id)
}

#[tokio::test]
async fn manager_config_can_wait_for_the_ended_games_result_write() {
    use std::time::Duration;

    let (registry, game_id) = registry_with_finished_game().await;
    {
        let mut reg = registry.write().await;
        let game_ref = reg.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.owner_user_id = Some(7);
            // A host ends the game after answers have already been scored.
            game.engine.phase = GamePhase::ShowLeaderboard;
        }
        assert!(reg.remove_game_with_reason(&game_id, "hostEnded"));
    }

    let waiting = GameRegistry::wait_for_result_writes(&registry, Some(7));
    tokio::pin!(waiting);
    tokio::select! {
        biased;
        _ = &mut waiting => panic!("read would race the pending result write"),
        _ = std::future::ready(()) => {}
    }

    tokio::time::timeout(
        Duration::from_secs(1),
        GameRegistry::wait_for_result_writes(&registry, Some(8)),
    )
    .await
    .expect("other teachers do not wait for this write");

    registry.write().await.acknowledge_result(&game_id);
    tokio::time::timeout(Duration::from_secs(1), waiting)
        .await
        .expect("persisting the result wakes the waiting config read");
}

#[test]
fn t4_snapshot_restores_scoring_and_answer_randomization() {
    use razzoozle_protocol::status::ScoringMode;

    let mut game = Game::new(
        "game".into(),
        "123456".into(),
        "manager".into(),
        "quiz".into(),
        test_quiz(),
    );
    game.selected_modes.scoring_mode = Some("accuracy".into());
    game.engine.set_scoring_mode(ScoringMode::Accuracy);
    game.engine.set_randomize_answers(true);
    game.add_player("socket".into(), "alice".into(), "Alice".into(), None)
        .unwrap();
    game.engine.start().unwrap();
    game.engine.show_question(0).unwrap();
    game.engine.open_answers().unwrap();
    game.deadline_instant = Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));

    let mut saved = snapshot::game_to_snapshot(&game);
    let mut restored = snapshot::game_from_snapshot(&saved).unwrap();
    assert_eq!(restored.engine.scoring_mode, ScoringMode::Accuracy);
    restored.engine.show_question(1).unwrap();
    assert!(restored
        .engine
        .current_show_question_data()
        .display_order
        .is_some());
    restored.engine.open_answers().unwrap();
    restored.engine.set_clock_ms(5_000);
    restored
        .engine
        .record_answer("alice", Some(2), None, None)
        .unwrap();
    let result = restored
        .engine
        .reveal(restored.engine.scoring_mode)
        .unwrap();
    assert_eq!(result[0].points, 1_100);

    saved.as_object_mut().unwrap().remove("randomizeAnswers");
    let legacy = snapshot::game_from_snapshot(&saved).unwrap();
    assert!(!legacy.engine.randomize_answers);
    assert_eq!(legacy.engine.scoring_mode, ScoringMode::Accuracy);
    saved.as_object_mut().unwrap().remove("selectedModes");
    assert_eq!(
        snapshot::game_from_snapshot(&saved)
            .unwrap()
            .engine
            .scoring_mode,
        ScoringMode::Speed
    );
}

#[tokio::test]
async fn t4_roster_updates_find_engine_player_after_sorting() {
    let (registry, game_id) = registry_with_finished_game().await;
    let registry = registry.read().await;
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player("other".into(), "bob".into(), "Bob".into(), None)
            .unwrap();
        game.engine.players.swap(0, 1);
        game.engine.phase = GamePhase::ShowRoom;
        game.set_player_team("socket", "red".into()).unwrap();
    }
    registry
        .set_player_avatar("socket", "avatar".into())
        .unwrap()
        .unwrap();
    let too_large = format!("data:image/jpeg;base64,{}", "A".repeat(AVATAR_MAX_CHARS));
    assert_eq!(
        registry.set_player_avatar("socket", too_large).err(),
        Some("errors:avatar.tooLarge")
    );
    let game = game_ref.lock().unwrap();
    assert_eq!(game.engine.players[1].id, "socket");
    assert_eq!(game.engine.players[1].team_id.as_deref(), Some("red"));
    assert_eq!(game.engine.players[1].avatar.as_deref(), Some("avatar"));
    assert!(game.engine.players[0].team_id.is_none());
    assert!(game.engine.players[0].avatar.is_none());
}

#[tokio::test]
async fn t4_team_selection_is_rejected_once_the_game_starts() {
    let (registry, game_id) = registry_with_finished_game().await;
    let registry = registry.read().await;
    let game = registry.get_game_by_id(&game_id).unwrap();
    let mut game = game.lock().unwrap();
    game.engine.phase = GamePhase::ShowRoom;
    game.set_player_team("socket", "red".into()).unwrap();
    game.engine.start().unwrap();

    assert!(game.set_player_team("socket", "blue".into()).is_none());
    assert_eq!(game.players[0].team_id.as_deref(), Some("red"));
    assert_eq!(game.engine.players[0].team_id.as_deref(), Some("red"));
}

#[tokio::test]
async fn t4_bots_do_not_keep_stale_lobbies_or_finished_games_alive() {
    for phase in [GamePhase::ShowRoom, GamePhase::Finished] {
        let (registry, game_id) = registry_with_finished_game().await;
        let mut registry = registry.write().await;
        let game = registry.get_game_by_id(&game_id).unwrap();
        let invite_code = {
            let mut game = game.lock().unwrap();
            game.players = vec![test_bot_player("bot")];
            game.engine.players = game.players.clone();
            game.engine.phase = phase;
            game.last_activity_ms = 0;
            game.invite_code.clone()
        };
        registry.evict_stale_games(&make_socket_io());
        assert_eq!(registry.game_count(), 0, "phase: {phase:?}");
        assert!(registry.get_game_by_code(&invite_code).is_none());
    }
}

#[tokio::test]
async fn t4_periodic_snapshot_with_an_unconfirmed_result_is_durable() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, _) = registry_with_finished_game().await;
    let (ready, release) = pause_finale_rename();
    let save = snapshot::save_snapshot(&registry);
    tokio::pin!(save);
    tokio::select! {
        started = ready => started.unwrap(),
        _ = &mut save => {
            snapshot::BEFORE_FINALE_RENAME.lock().unwrap().take();
            panic!("snapshot skipped the sync before rename");
        }
    }
    release.send(()).unwrap();
    assert_eq!(save.await.unwrap().len(), 1);
}

#[tokio::test]
async fn t4_saved_finale_wakes_the_result_writer() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let wake = Arc::clone(&registry.read().await.finale_snapshot_saved);
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    crate::socket::lifecycle::finish_and_broadcast(
        &make_socket_io(),
        &game,
        &game_id,
        Some(&registry),
    )
    .await;

    tokio::time::timeout(std::time::Duration::ZERO, wake.notified())
        .await
        .expect("the saved finale must wake the result writer before the next interval");
    assert!(snapshot::snapshot_file().exists());
}

#[tokio::test]
async fn finale_waits_until_the_result_is_on_disk() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    // A file in place of the state directory makes every write fail.
    std::fs::write(snapshot::snapshot_dir(), "").unwrap();

    let io = make_socket_io();
    let finale =
        crate::socket::lifecycle::finish_and_broadcast(&io, &game, &game_id, Some(&registry));
    tokio::pin!(finale);
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(200), &mut finale)
            .await
            .is_err(),
        "the finale must wait for the write"
    );
    {
        let game = game.lock().unwrap();
        assert!(!game.finish_broadcast_done);
        assert!(game.last_manager_status.is_none());
        assert!(game.final_results_projection.is_none());
    }

    std::fs::remove_file(snapshot::snapshot_dir()).unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(10), finale)
        .await
        .expect("the finale follows once the write succeeds");
    assert!(game.lock().unwrap().finish_broadcast_done);
    let mut restarted = GameRegistry::new(&None, test_quiz()).await;
    restarted.load_snapshot().await;
    assert!(restarted.result_outbox[&game_id].is_some());
}

#[tokio::test]
async fn late_display_gets_the_winners_from_a_snapshot_without_them_in_the_results() {
    use razzoozle_protocol::game::ExperienceMode;

    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    let invite_code = {
        let mut game = game.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game.flower_battle_effects.victory_resolved = true;
        game.flower_battle_winner_team_ids = Some(vec!["red".into()]);
        game.invite_code.clone()
    };
    crate::socket::lifecycle::finish_and_broadcast(
        &make_socket_io(),
        &game,
        &game_id,
        Some(&registry),
    )
    .await;
    snapshot::save_snapshot(&registry).await.unwrap();

    // Older servers stored the results without the winners.
    let file = snapshot::snapshot_file();
    let mut stored: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    let results = stored["games"][0]["finalResultsProjection"]
        .as_object_mut()
        .unwrap();
    assert!(results.remove("winnerTeamIds").is_some());
    std::fs::write(&file, stored.to_string()).unwrap();

    let mut restarted = GameRegistry::new(&None, test_quiz()).await;
    assert!(restarted.load_snapshot().await.is_empty());
    let restarted = Arc::new(tokio::sync::RwLock::new(restarted));
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(1).await;
    crate::socket::display::register(&sockets[0], finale_test_context(&restarted, &io, "beamer"));
    clients[0]
        .emit(
            constants::display::PIN_JOIN,
            serde_json::json!({ "pin": invite_code, "gameId": game_id }),
        )
        .await;
    let paired = socket_events_until(&clients[0], constants::display::PAIR_SUCCESS).await;
    let transition = event_payload(&paired, constants::experience::TRANSITION).unwrap();
    assert_eq!(transition["phase"], "game_complete");
    assert_eq!(
        transition["resultsProjection"]["winnerTeamIds"],
        serde_json::json!(["red"])
    );
    socket_role::release(&sockets[0].id.to_string());
    server.abort();
}

#[tokio::test]
async fn reconnect_and_display_wait_for_the_finale_snapshot_on_wire() {
    use razzoozle_protocol::game::ExperienceMode;

    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let registry = Arc::new(registry);
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    let (invite_code, token) = {
        let mut game = game.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game.flower_battle_effects.victory_resolved = true;
        game.flower_battle_winner_team_ids = Some(vec!["blue".into()]);
        game.players[0].team_id = Some("blue".into());
        (
            game.invite_code.clone(),
            game.players[0].player_token.clone().unwrap(),
        )
    };
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    crate::socket::player::register(&sockets[0], finale_test_context(&registry, &io, "player"));
    crate::socket::display::register(&sockets[1], finale_test_context(&registry, &io, "beamer"));

    let (ready, release) = pause_finale_rename();
    let finale = tokio::spawn({
        let (registry, io, game_id) = (registry.clone(), io.clone(), game_id.clone());
        async move {
            crate::socket::lifecycle::finish_and_broadcast(&io, &game, &game_id, Some(&registry))
                .await;
        }
    });
    tokio::time::timeout(std::time::Duration::from_secs(5), ready)
        .await
        .unwrap()
        .unwrap();
    clients[0]
        .emit(
            constants::player::RECONNECT,
            serde_json::json!({
                "gameId": game_id, "playerToken": token
            }),
        )
        .await;
    let player = socket_events_until(&clients[0], constants::player::SUCCESS_RECONNECT).await;
    let reconnect = event_payload(&player, constants::player::SUCCESS_RECONNECT).unwrap();
    assert_ne!(reconnect["status"]["name"], "FINISHED");
    assert_eq!(
        reconnect["flowerBattlePlayerStatus"]["victoryResolved"],
        false
    );
    assert_eq!(
        reconnect["flowerBattlePlayerStatus"]["winnerTeamIds"],
        serde_json::json!([])
    );
    assert!(event_payload(&player, constants::experience::TRANSITION).is_none());

    clients[1]
        .emit(
            constants::display::PIN_JOIN,
            serde_json::json!({
                "pin": invite_code, "gameId": game_id
            }),
        )
        .await;
    let display = socket_events_until(&clients[1], constants::display::PAIR_SUCCESS).await;
    let transition = event_payload(&display, constants::experience::TRANSITION).unwrap();
    assert_ne!(transition["phase"], "game_complete");
    assert_ne!(transition["payload"]["data"]["state"]["phase"], "end");
    assert!(event_payload(&display, constants::flower_battle::GAME_COMPLETED).is_none());
    assert!(!snapshot::snapshot_file().exists());

    release.send(()).unwrap();
    finale.await.unwrap();
    assert!(snapshot::snapshot_file().is_file());
    let player = socket_events_until(&clients[0], constants::game::STATUS).await;
    let finished = event_payload(&player, constants::game::STATUS).unwrap();
    assert_eq!(finished["name"], "FINISHED");
    assert_eq!(finished["data"]["top"][0]["points"], 700);
    let display = socket_events_until(&clients[1], constants::experience::TRANSITION).await;
    assert_eq!(
        event_payload(&display, constants::flower_battle::GAME_COMPLETED).unwrap()["winnerTeamIds"],
        serde_json::json!(["blue"])
    );
    assert_eq!(
        event_payload(&display, constants::experience::TRANSITION).unwrap()["phase"],
        "game_complete"
    );
    for socket in &sockets {
        socket_role::release(&socket.id.to_string());
    }
    server.abort();
}

#[tokio::test(start_paused = true)]
async fn finale_falls_back_after_five_seconds_of_failed_writes() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    std::fs::write(snapshot::snapshot_dir(), "").unwrap();

    let start = tokio::time::Instant::now();
    crate::socket::lifecycle::finish_and_broadcast(
        &make_socket_io(),
        &game,
        &game_id,
        Some(&registry),
    )
    .await;
    assert_eq!(start.elapsed(), std::time::Duration::from_secs(5));
    assert!(game.lock().unwrap().finish_broadcast_done);
    assert!(!snapshot::snapshot_file().exists());
}

#[tokio::test]
async fn reset_during_successful_snapshot_io_suppresses_the_finale_on_wire() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let registry = Arc::new(registry);
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    socket.join(game_id.clone()).unwrap();
    socket.join(format!("display:{game_id}")).unwrap();
    game.lock().unwrap().manager_socket_id = socket.id.to_string();

    let (ready, release) = pause_finale_rename();
    let finale = tokio::spawn({
        let (registry, io, game_id, game) =
            (registry.clone(), io.clone(), game_id.clone(), game.clone());
        async move {
            crate::socket::lifecycle::finish_and_broadcast(&io, &game, &game_id, Some(&registry))
                .await;
        }
    });
    tokio::time::timeout(std::time::Duration::from_secs(5), ready)
        .await
        .unwrap()
        .unwrap();
    tokio::time::timeout(
        std::time::Duration::from_secs(2),
        crate::socket::manager::games_list::remove_game_and_reset(&registry, &io, &game_id),
    )
    .await
    .expect("the host removes the game while the write is blocked");
    socket.emit("test:resetSentinel", &true).unwrap();
    let reset = socket_events_until(&client, "test:resetSentinel").await;
    assert_eq!(
        event_payload(&reset, constants::game::RESET),
        Some(&serde_json::json!("errors:game.managerDisconnected"))
    );
    assert!(event_payload(&reset, constants::game::STATUS).is_none());
    assert!(registry.read().await.get_game_by_id(&game_id).is_none());
    release.send(()).unwrap();
    finale.await.unwrap();

    assert!(
        snapshot::snapshot_file().is_file(),
        "snapshot write must succeed"
    );
    assert!(!game.lock().unwrap().finish_broadcast_done);
    socket.emit("test:sentinel", &true).unwrap();
    let after = socket_events_until(&client, "test:sentinel").await;
    assert!(
        after.iter().all(|(event, _)| event == "test:sentinel"),
        "{after:?}"
    );
    server.abort();
}

#[tokio::test]
async fn failing_writes_do_not_hold_the_finale_of_a_removed_game() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    std::fs::write(snapshot::snapshot_dir(), "").unwrap();
    assert!(registry.write().await.remove_game(&game_id));

    let io = make_socket_io();
    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        crate::socket::lifecycle::finish_and_broadcast(&io, &game, &game_id, Some(&registry)),
    )
    .await
    .expect("nothing is left to wait for");
    assert!(!game.lock().unwrap().finish_broadcast_done);
}

#[tokio::test]
async fn restart_repairs_a_finale_marked_done_without_its_result() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let game = registry.read().await.get_game_by_id(&game_id).unwrap();
    game.lock().unwrap().finish_broadcast_done = true;
    snapshot::save_snapshot(&registry).await.unwrap();

    let mut restarted = GameRegistry::new(&None, test_quiz()).await;
    let plan = restarted
        .load_snapshot()
        .await
        .pop()
        .expect("an incomplete finale must be repeated");
    let restarted = Arc::new(tokio::sync::RwLock::new(restarted));
    crate::socket::lifecycle::resume_game_lifecycle(make_socket_io(), Arc::clone(&restarted), plan)
        .await;

    // A display paired now gets the podium, not the last round.
    let game = restarted.read().await.get_game_by_id(&game_id).unwrap();
    let (name, data) = game.lock().unwrap().display_join_status();
    assert_eq!(name, "FINISHED");
    assert_eq!(data["top"][0]["points"], 700);
}

#[tokio::test]
async fn shutdown_saves_snapshot_before_waiting_for_results() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let (registry, game_id) = registry_with_finished_game().await;
    let registry = Arc::new(registry);
    let saved = Arc::clone(&registry.read().await.finale_snapshot_saved);
    let (release, blocked) = tokio::sync::oneshot::channel();
    let result_task = tokio::spawn({
        let (registry, game_id) = (registry.clone(), game_id.clone());
        async move {
            blocked.await.unwrap();
            registry.write().await.acknowledge_result(&game_id);
        }
    });
    let shutdown = tokio::spawn(async move {
        snapshot::save_shutdown_snapshot(&registry, Some(result_task)).await;
    });

    let early_save =
        tokio::time::timeout(std::time::Duration::from_secs(5), saved.notified()).await;
    let before_ack = snapshot::load_snapshot().await;
    release.send(()).unwrap();
    shutdown.await.unwrap();

    early_save.expect("the snapshot must be saved while the result task is still blocked");
    assert_eq!(before_ack.games[0].0.game_id, game_id);
    assert_eq!(before_ack.games[0].0.engine.players[0].points, 700);
    assert_eq!(before_ack.pending_results[0].game_id, game_id);
    assert!(snapshot::load_snapshot().await.pending_results.is_empty());
}

#[tokio::test]
async fn shutdown_returns_durable_results_when_no_writer_was_active() {
    let (game_id, pending, saved) = {
        let _guard = ConfigPathGuard::acquire().unwrap();
        let (registry, game_id) = registry_with_finished_game().await;
        let pending = snapshot::save_shutdown_snapshot(&registry, None).await;
        (game_id, pending, snapshot::load_snapshot().await)
    };

    assert_eq!(saved.pending_results.len(), 1);
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].game_id, game_id);
    assert_eq!(
        serde_json::to_value(pending[0].as_ref()).unwrap(),
        serde_json::to_value(&saved.pending_results[0]).unwrap()
    );
}

#[tokio::test]
async fn concurrent_snapshots_do_not_break_each_other() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let registry = tokio::sync::RwLock::new(GameRegistry::new(&None, test_quiz()).await);
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        for _ in 0..20 {
            let (first, second, third) = tokio::join!(
                snapshot::save_snapshot(&registry),
                snapshot::save_snapshot(&registry),
                snapshot::save_snapshot(&registry),
            );
            first.unwrap();
            second.unwrap();
            third.unwrap();
        }
    })
    .await
    .expect("all queued snapshot writers must make progress");
}

#[tokio::test]
#[ignore = "requires a migrated disposable PostgreSQL database"]
async fn finished_result_retries_after_removal_and_restart_without_duplicates() {
    result_retries_after_removal_and_restart(true).await;
}

#[tokio::test]
#[ignore = "requires a migrated disposable PostgreSQL database"]
async fn r93a_evicted_partial_result_retries_after_restart_without_duplicates() {
    result_retries_after_removal_and_restart(false).await;
}

async fn result_retries_after_removal_and_restart(finished: bool) {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let options: sqlx::postgres::PgConnectOptions =
        crate::migrate::tests::test_database_url().parse().unwrap();
    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_with(options.clone())
        .await
        .unwrap();
    let unavailable = sqlx::postgres::PgPoolOptions::new().connect_lazy_with(options);
    unavailable.close().await;

    let quiz = test_quiz();
    let quiz_id = uuid::Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO quizzes (id, subject) VALUES ($1, $2)")
        .bind(&quiz_id)
        .bind(&quiz.subject)
        .execute(&pool)
        .await
        .unwrap();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, &quiz_id, quiz.clone());
    let (game_id, invite_code, _) = registry
        .create_game(
            "manager".into(),
            Some(quiz_id.clone()),
            "host".into(),
            None,
            false,
            serde_json::Value::Null,
            None,
        )
        .unwrap();
    let game = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game.lock().unwrap();
        game.selected_modes.end_screen = Some(razzoozle_protocol::game::EndScreen::Private);
        game.add_player("socket".into(), "player".into(), "Alice".into(), None)
            .unwrap();
    }
    let (_layer, io) = SocketIo::new_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    let registry = tokio::sync::RwLock::new(registry);
    if finished {
        crate::socket::lifecycle::finish_and_broadcast(&io, &game, &game_id, Some(&registry)).await;
    } else {
        {
            let mut game = game.lock().unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.engine
                .record_answer("player", Some(0), None, None)
                .unwrap();
            game.engine
                .reveal(razzoozle_protocol::status::ScoringMode::Speed)
                .unwrap();
            game.console_detached_at_ms = Some(get_now_ms() - 60 * 60 * 1_000);
        }
        let mut registry = registry.write().await;
        registry.evict_stale_games(&io);
        assert!(registry.get_game_by_id(&game_id).is_none());
    }

    if finished {
        // A crash right after the finale, before any periodic snapshot.
        let mut crashed = GameRegistry::new(&None, quiz.clone()).await;
        crashed.load_snapshot().await;
        assert!(crashed.result_outbox[&game_id].is_some());
    }

    let pending = snapshot::save_snapshot(&registry).await.unwrap();
    snapshot::persist_pending_results(&registry, &Some(unavailable), pending).await;
    assert!(registry.read().await.result_outbox[&game_id].is_some());
    assert_eq!(registry.write().await.remove_game(&game_id), finished);
    snapshot::save_snapshot(&registry).await.unwrap();

    let live_pool = Some(pool.clone());
    let mut restarted = GameRegistry::new(&None, quiz.clone()).await;
    restarted.load_snapshot().await;
    assert!(restarted.get_game_by_code(&invite_code).is_none());
    assert!(restarted.result_outbox[&game_id].is_some());
    let restarted = tokio::sync::RwLock::new(restarted);
    let pending = snapshot::save_snapshot(&restarted).await.unwrap();
    snapshot::persist_pending_results(&restarted, &live_pool, pending).await;
    assert!(restarted.read().await.result_outbox.is_empty());
    let result_id: String = sqlx::query_scalar("SELECT id FROM game_results WHERE quiz_id = $1")
        .bind(&quiz_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    let public_lookup = crate::db::get_result_by_id(&live_pool, &game_id, None).await;
    let saved = crate::db::get_result_by_id(&live_pool, &result_id, None)
        .await
        .unwrap();
    let mut expected_player = serde_json::json!({"username": "Alice", "points": 0, "rank": 1});
    if !finished {
        // Only the abandoned game reached a reveal, which assigns the result ID.
        let answer = &saved["questions"][0]["playerAnswers"][0];
        assert!(answer["playerId"].is_string());
        expected_player["playerId"] = answer["playerId"].clone();
        assert_eq!(saved["recap"]["endReason"], "abandoned");
        assert_eq!(answer["correct"], false);
        assert_eq!(saved["questions"].as_array().unwrap().len(), 1);
    }
    assert_eq!(saved["players"], serde_json::json!([expected_player]));

    // A crash after commit can leave the already inserted result in the last snapshot.
    let mut replayed = GameRegistry::new(&None, quiz).await;
    replayed.load_snapshot().await;
    assert!(replayed.result_outbox[&game_id].is_some());
    let replayed = tokio::sync::RwLock::new(replayed);
    let pending = snapshot::save_snapshot(&replayed).await.unwrap();
    snapshot::persist_pending_results(&replayed, &live_pool, pending).await;
    assert!(replayed.read().await.result_outbox.is_empty());
    assert_eq!(
        crate::db::get_result_by_id(&live_pool, &result_id, None).await,
        Some(saved)
    );
    let result_count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM game_results WHERE quiz_id = $1")
            .bind(&quiz_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(result_count, 1);

    assert!(crate::db::delete_result(&live_pool, &result_id, None).await);
    sqlx::query("DELETE FROM quizzes WHERE id = $1")
        .bind(&quiz_id)
        .execute(&pool)
        .await
        .unwrap();
    assert!(
        public_lookup.is_none(),
        "the public game ID can read the private result"
    );
}

#[tokio::test]
async fn test_showroom_transport_disconnect_keeps_slot() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
    }

    let result = registry.mark_player_disconnected("player-socket", false);
    assert!(
        result.is_some(),
        "mark_player_disconnected should return Some"
    );

    let (ret_game_id, ret_manager_socket_id, removed_socket_id, total_players, removed) =
        result.unwrap();

    assert_eq!(ret_game_id, game_id, "game_id should match");
    assert_eq!(
        ret_manager_socket_id, "manager-socket",
        "manager_socket_id should match"
    );
    assert_eq!(
        removed_socket_id, "player-socket",
        "third element should be player socket_id"
    );
    assert_eq!(total_players, 1, "player should still be in roster");
    assert!(
        !removed,
        "removed flag should be false for keep-slot disconnect"
    );

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let game = game_ref.lock().unwrap();
        assert_eq!(
            game.players.len(),
            1,
            "player should still be in players list"
        );
        assert!(
            !game.players[0].connected,
            "player should be marked disconnected"
        );
        assert_eq!(
            game.players[0].id, "player-socket",
            "player socket_id should match"
        );
    }
}

#[tokio::test]
async fn test_showroom_leave_hard_removes() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.pyramid_skipped_question_by_player
            .insert("player-client".to_string(), 0);
    }

    let result = registry.mark_player_disconnected("player-socket", true);
    assert!(
        result.is_some(),
        "mark_player_disconnected should return Some"
    );

    let (ret_game_id, ret_manager_socket_id, removed_socket_id, total_players, removed) =
        result.unwrap();

    assert_eq!(ret_game_id, game_id, "game_id should match");
    assert_eq!(
        ret_manager_socket_id, "manager-socket",
        "manager_socket_id should match"
    );
    assert_eq!(
        removed_socket_id, "player-socket",
        "third element should be player SOCKET id, not client_id (regression test #84)"
    );
    assert_ne!(removed_socket_id, "player-client", "must not be client_id");
    assert_eq!(total_players, 0, "player should be removed from roster");
    assert!(removed, "removed flag should be true for hard remove");

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let game = game_ref.lock().unwrap();
        assert_eq!(
            game.players.len(),
            0,
            "player should be removed from players list"
        );
        assert!(
            !game.player_item_inventories.contains_key("player-client"),
            "hard removal must discard the authoritative inventory"
        );
        assert!(
            !game
                .pyramid_skipped_question_by_player
                .contains_key("player-client"),
            "hard removal must discard per-question skip state"
        );
    }
}

#[tokio::test]
async fn test_midgame_disconnect_keeps_slot_even_with_flag() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.phase = GamePhase::SelectAnswer;
    }

    let result = registry.mark_player_disconnected("player-socket", true);
    assert!(
        result.is_some(),
        "mark_player_disconnected should return Some"
    );

    let (_ret_game_id, _ret_manager_socket_id, _removed_socket_id, total_players, removed) =
        result.unwrap();

    assert_eq!(total_players, 1, "player should still be in roster");
    assert!(
        !removed,
        "removed should be false because we're mid-game, not ShowRoom"
    );

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let game = game_ref.lock().unwrap();
        assert_eq!(
            game.players.len(),
            1,
            "player should still be in players list"
        );
        assert!(
            !game.players[0].connected,
            "player should be marked disconnected"
        );
    }
}

#[tokio::test]
async fn test_disconnect_cleans_socket_index() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
    }

    registry.mark_player_disconnected("player-socket", false);

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let game = game_ref.lock().unwrap();
    assert_eq!(
        game.players.len(),
        1,
        "player slot kept after keep-slot disconnect"
    );
    assert!(!game.players[0].connected, "player marked disconnected");
}

#[tokio::test]
async fn test_keep_slot_player_still_findable_by_client_id() {
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "player-client".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
    }

    registry.mark_player_disconnected("player-socket", false);

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let game = game_ref.lock().unwrap();
        let player = game.players.iter().find(|p| p.client_id == "player-client");
        assert!(
            player.is_some(),
            "player should be findable by client_id after keep-slot disconnect"
        );
        let player = player.unwrap();
        assert_eq!(player.id, "player-socket", "socket_id should still match");
        assert!(!player.connected, "player should be marked disconnected");
    }
}

#[tokio::test]
async fn test_evict_running_abandoned_game_with_stale_last_activity() {
    // W1-1b: RUNNING game with dead manager + stale activity should be evicted
    // by new logic (currently RED on origin/main — fix not yet implemented).
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket-dead".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        // Move to RUNNING phase (SelectAnswer)
        game.add_player(
            "player-socket-1".to_string(),
            "player-client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.phase = GamePhase::SelectAnswer;
        game.players[0].connected = false;
        // Bots stay `connected` for the whole game and must not keep it alive.
        game.players.push(test_bot_player("bot-client-1"));
        // Mark as stale (>5 min old)
        game.last_activity_ms = 0;
    }

    let io = make_socket_io();
    crate::socket::test_support::capture_logs();
    registry.evict_stale_games(&io);
    let logs = crate::socket::test_support::captured_logs();

    assert!(
        registry.get_game_by_id(&game_id).is_none(),
        "RUNNING game with dead manager and stale activity should be evicted"
    );
    let expected = format!(
        "Evicting abandoned RUNNING game: gameId={game_id}, phase=SelectAnswer, \
         manager_socket_id=manager-socket-dead, last_activity_ms=0, now_ms="
    );
    let line = logs
        .lines()
        .find(|line| line.contains(&expected))
        .unwrap_or_else(|| panic!("{logs}"));
    let stamp = line.split(&expected).nth(1).unwrap();
    assert!(
        !stamp.is_empty() && stamp.chars().all(|c| c.is_ascii_digit()),
        "{line}"
    );
}

#[tokio::test]
async fn test_dont_evict_running_game_with_fresh_activity() {
    // W1-1b: RUNNING game with dead manager but fresh activity should NOT be evicted
    // (should GREEN on origin/main — is_stale check blocks eviction).
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket-dead".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        // Move to RUNNING phase
        game.add_player(
            "player-socket-1".to_string(),
            "player-client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.phase = GamePhase::SelectAnswer;
        // Keep activity fresh (recent timestamp)
        game.last_activity_ms = get_now_ms();
    }

    let io = make_socket_io();
    registry.evict_stale_games(&io);

    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "RUNNING game with fresh activity should not be evicted even if manager is dead"
    );
}

// W1-1b Q5 fourth case — "RUNNING + stale + manager socket RESOLVABLE → not evicted"
// — is not unit-testable here. `evict_stale_games` resolves manager liveness via
// `io.get_socket(sid)` (socketioxide-0.15.2 io.rs:925), which only returns `Some`
// for a socket that completed a real transport handshake. `make_socket_io()`
// (this file, line 75) builds a bare `SocketIo` with an empty namespace and no
// connected client — every sid, "dead" or not, resolves to `None`, same as every
// other test in this module (state/tests.rs, socket/lifecycle/tests.rs,
// socket/reveal_helpers.rs all use the identical zero-socket pattern). Getting a
// resolvable socket requires a real bound server plus a websocket/polling client
// completing the socket.io handshake; socketioxide has no public mock/insert API
// for this (only an internal `__test_harness` cargo feature used by its own
// integration tests together with a real hyper server + tokio-tungstenite
// client — not exposed to downstream crates, and adopting it here would add new
// dev-dependencies no other test in this crate needs). The manager-alive,
// game-not-evicted path is exercised end-to-end instead by the mp-loop flow in
// e2e/stagehand/mp-loop.spec.ts, where a live manager keeps a RUNNING game from
// ever reaching the reaper.

#[tokio::test]
async fn test_evict_running_abandoned_only_after_last_player_disconnects() {
    // A host who closes the tab during the manual leaderboard phase leaves a
    // stale RUNNING game with a dead manager. It must survive while a real
    // player is connected and be evicted a full TTL after the last disconnect.
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);

    let (game_id, _, _) = registry
        .create_game(
            "manager-socket-dead".to_string(),
            Some("test-quiz".to_string()),
            "manager-client".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        // Move to RUNNING phase with connected players
        game.add_player(
            "player-socket-1".to_string(),
            "player-client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.add_player(
            "player-socket-2".to_string(),
            "player-client-2".to_string(),
            "Bob".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.phase = GamePhase::ShowLeaderboard;
        // Mark as stale; both players are connected (default from add_player)
        game.last_activity_ms = 0;
    }
    registry.index_player_socket("player-socket-1".to_string(), game_id.clone());
    registry.index_player_socket("player-socket-2".to_string(), game_id.clone());
    let make_stale = |registry: &GameRegistry| {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        game_ref.lock().unwrap().last_activity_ms = 0;
    };

    let io = make_socket_io();
    registry.evict_stale_games(&io);
    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "two connected players keep the game"
    );

    registry.mark_player_disconnected("player-socket-1", false);
    make_stale(&registry);
    registry.evict_stale_games(&io);
    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "one connected player still keeps the game"
    );

    registry.mark_player_disconnected("player-socket-2", false);
    registry.evict_stale_games(&io);
    assert!(
        registry.get_game_by_id(&game_id).is_some(),
        "the idle clock restarts at the last sweep with a connected player"
    );

    make_stale(&registry);
    registry.evict_stale_games(&io);
    assert!(
        registry.get_game_by_id(&game_id).is_none(),
        "with nobody connected the stale game is evicted"
    );
}

#[tokio::test]
async fn an_idle_game_waits_the_full_deadline_after_its_host_dropped_out() {
    use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
    use std::time::Duration;

    for phase in [GamePhase::ShowRoom, GamePhase::ShowLeaderboard] {
        let registry = empty_registry().await;
        let (_client, socket, ctx, server) =
            connect_with_role(7, "user", "host", registry.clone()).await;
        let _server = AbortOnDrop(server);
        crate::socket::game::register(&socket, ctx.clone());

        // The phones are locked and the class has been talking for six minutes.
        let idle_since = get_now_ms() - GAME_EVICTION_TTL_MS - 60_000;
        let (hosted, other) = {
            let mut registry = registry.write().await;
            seed_quiz(&mut registry, "test-quiz", test_quiz());
            let mut idle_game = |host: String| {
                let (game_id, _, _) = registry
                    .create_game(
                        host,
                        Some("test-quiz".into()),
                        "host".into(),
                        Some(7),
                        false,
                        serde_json::json!({ "enabled": false }),
                        None,
                    )
                    .unwrap();
                let game = registry.get_game_by_id(&game_id).unwrap();
                let mut game = game.lock().unwrap();
                game.add_player("ada-socket".into(), "ada".into(), "Ada".into(), None)
                    .unwrap();
                game.players[0].connected = false;
                game.engine.phase = phase;
                game.last_activity_ms = idle_since;
                game_id
            };
            (
                idle_game(socket.id.to_string()),
                idle_game("gone-host".into()),
            )
        };

        let hosted_game = registry.read().await.get_game_by_id(&hosted).unwrap();
        socket.disconnect().ok();
        tokio::time::timeout(Duration::from_secs(2), async {
            while hosted_game.lock().unwrap().last_activity_ms == idle_since {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .ok();

        let mut registry = registry.write().await;
        registry.evict_stale_games(&ctx.io);
        assert!(
            registry.get_game_by_id(&hosted).is_some(),
            "{phase:?}: removed right after the host dropped out"
        );
        assert!(
            registry.get_game_by_id(&other).is_none(),
            "{phase:?}: another host's drop does not keep an abandoned game"
        );

        // Nobody came back: the same deadline as ever ends the game.
        hosted_game.lock().unwrap().last_activity_ms = idle_since;
        registry.evict_stale_games(&ctx.io);
        assert!(registry.get_game_by_id(&hosted).is_none(), "{phase:?}");
    }
}

#[tokio::test]
async fn test_pyramid_kick_player_reveals_and_cleans_socket_to_game_index() {
    use crate::socket::manager::players::remove_kicked_player;
    use std::time::Duration;

    let (mut registry, game_id, abort) = pyramid_round_with_pending_player().await;
    let player_socket_id = "ben-socket";
    // Verify player is indexed in socket_to_game
    assert!(
        registry.is_socket_indexed(player_socket_id),
        "Player socket should be indexed after join"
    );

    // The kick handler removes the player under the game lock, then deindexes.
    {
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game_ref.lock().unwrap();
        assert_eq!(
            remove_kicked_player(&mut game, player_socket_id).as_deref(),
            Some("ben")
        );
    }

    // This is the fix: deindex the player socket after removal (#144)
    registry.deindex_player_socket(player_socket_id);

    // Verify player is NO LONGER indexed in socket_to_game
    assert!(
        !registry.is_socket_indexed(player_socket_id),
        "Player socket should NOT be indexed after kick and deindex (fix for #144)"
    );
    tokio::time::timeout(Duration::ZERO, abort.notified())
        .await
        .expect("kicking the last pending player should trigger a reveal");
}

// ── #477: configurable per-game participant cap ──────────────────────────────

#[test]
fn test_resolve_player_cap_none_and_nonpositive_default_to_hard_ceiling() {
    assert_eq!(resolve_player_cap(None), None);
    assert_eq!(resolve_player_cap(Some(0)), None);
    assert_eq!(resolve_player_cap(Some(-5)), None);
}

#[test]
fn test_resolve_player_cap_valid_value_passes_through() {
    assert_eq!(resolve_player_cap(Some(50)), Some(50));
}

#[test]
fn test_resolve_player_cap_clamps_above_hard_ceiling() {
    assert_eq!(resolve_player_cap(Some(5000)), Some(MAX_PLAYERS_PER_GAME));
    assert_eq!(resolve_player_cap(Some(201)), Some(MAX_PLAYERS_PER_GAME));
}

#[test]
fn test_resolve_player_cap_exactly_at_ceiling_passes_through() {
    assert_eq!(
        resolve_player_cap(Some(MAX_PLAYERS_PER_GAME as i64)),
        Some(MAX_PLAYERS_PER_GAME)
    );
    assert_eq!(resolve_player_cap(Some(200)), Some(200));
}

#[test]
fn test_player_cap_allows_join_under_configured_limit() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let mut game = Game::new(
        "game-1".to_string(),
        "INV1".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );
    game.player_cap = Some(3);

    for i in 0..2 {
        game.add_player(
            format!("socket-{i}"),
            format!("client-{i}"),
            format!("User{i}"),
            None,
        )
        .unwrap();
    }
    assert!(
        !game.is_at_player_cap(),
        "2 players with cap 3 must still allow join"
    );
}

#[test]
fn test_player_cap_allows_join_exactly_at_configured_limit_boundary() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let mut game = Game::new(
        "game-1".to_string(),
        "INV1".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );
    game.player_cap = Some(3);

    // 2 players: one under the limit — the 3rd (last allowed) join may still go through.
    for i in 0..2 {
        game.add_player(
            format!("socket-{i}"),
            format!("client-{i}"),
            format!("User{i}"),
            None,
        )
        .unwrap();
    }
    assert!(
        !game.is_at_player_cap(),
        "2/3: last allowed join must still be permitted"
    );

    // 3rd player joins — cap reached; a 4th join must be rejected by login.rs.
    game.add_player(
        "socket-2".to_string(),
        "client-2".to_string(),
        "User2".to_string(),
        None,
    )
    .unwrap();
    assert!(
        game.is_at_player_cap(),
        "3/3: limit reached, next join must be rejected"
    );
}

#[test]
fn test_player_cap_rejects_join_above_configured_limit() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let mut game = Game::new(
        "game-1".to_string(),
        "INV1".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );
    game.player_cap = Some(3);

    for i in 0..3 {
        game.add_player(
            format!("socket-{i}"),
            format!("client-{i}"),
            format!("User{i}"),
            None,
        )
        .unwrap();
    }
    assert!(
        game.is_at_player_cap(),
        "3 players at cap 3: a 4th join would be rejected in login.rs"
    );
}

#[test]
fn test_player_cap_unconfigured_falls_back_to_previous_hard_ceiling_behavior() {
    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let game = Game::new(
        "game-1".to_string(),
        "INV1".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );
    // player_cap stays None from Game::new — prior hard-ceiling behaviour unchanged.
    assert_eq!(game.effective_player_cap(), MAX_PLAYERS_PER_GAME);
}

#[test]
fn test_participant_cap_from_selected_modes_wiring() {
    use razzoozle_protocol::game::SelectedModes;

    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };

    // Test case 1: Valid cap value (50) passes through
    let mut game1 = Game::new(
        "game-cap-valid".to_string(),
        "INV1".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz.clone(),
    );
    let modes1 = SelectedModes {
        round_recap: None,
        scoring_mode: None,
        team_mode: None,
        klassen: None,
        end_screen: None,
        participant_cap: Some(50),
        experience_mode: None,
        team_assignment: Default::default(),
        leaderboard: None,
        time_limit: None,
        team_count: None,
    };
    // Simulate socket handler wiring: extract and validate
    let requested_cap1 = modes1.participant_cap;
    game1.player_cap = crate::state::resolve_player_cap(requested_cap1);
    assert_eq!(
        game1.player_cap,
        Some(50),
        "Valid cap value 50 must pass through unchanged"
    );

    // Test case 2: Over-ceiling cap (250) gets clamped to MAX_PLAYERS_PER_GAME (200)
    let mut game2 = Game::new(
        "game-cap-clamped".to_string(),
        "INV2".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz.clone(),
    );
    let modes2 = SelectedModes {
        round_recap: None,
        scoring_mode: None,
        team_mode: None,
        klassen: None,
        end_screen: None,
        participant_cap: Some(250),
        experience_mode: None,
        team_assignment: Default::default(),
        leaderboard: None,
        time_limit: None,
        team_count: None,
    };
    let requested_cap2 = modes2.participant_cap;
    game2.player_cap = crate::state::resolve_player_cap(requested_cap2);
    assert_eq!(
        game2.player_cap,
        Some(MAX_PLAYERS_PER_GAME),
        "Cap value 250 must be clamped down to server ceiling 200"
    );

    // Test case 3: None cap (client omits it) falls back to hard ceiling behaviour
    let mut game3 = Game::new(
        "game-cap-none".to_string(),
        "INV3".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );
    let modes3 = SelectedModes {
        round_recap: None,
        scoring_mode: None,
        team_mode: None,
        klassen: None,
        end_screen: None,
        participant_cap: None,
        experience_mode: None,
        team_assignment: Default::default(),
        leaderboard: None,
        time_limit: None,
        team_count: None,
    };
    let requested_cap3 = modes3.participant_cap;
    game3.player_cap = crate::state::resolve_player_cap(requested_cap3);
    assert_eq!(
        game3.player_cap, None,
        "None cap must remain None (hardcoded ceiling applies)"
    );
}

#[test]
fn test_participant_cap_snapshot_stores_clamped_value_not_raw_client_value() {
    use razzoozle_protocol::game::SelectedModes;

    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };

    // Test: client sends 250 (over ceiling 200), both player_cap AND snapshot.participant_cap must show 200
    let mut game = Game::new(
        "game-snapshot-clamp".to_string(),
        "INV1".to_string(),
        "manager-1".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );

    // Simulate socket handler: client sends 250
    let client_modes = SelectedModes {
        round_recap: None,
        scoring_mode: None,
        team_mode: None,
        klassen: None,
        end_screen: None,
        participant_cap: Some(250),
        experience_mode: None,
        team_assignment: Default::default(),
        leaderboard: None,
        time_limit: None,
        team_count: None,
    };

    // Handler: extract + clamp + snapshot
    let requested_player_cap = client_modes.participant_cap;
    game.player_cap = crate::state::resolve_player_cap(requested_player_cap);
    // BUG FIX: snapshot must store clamped value, not raw
    game.selected_modes = SelectedModes {
        round_recap: None,
        scoring_mode: None,
        team_mode: None,
        klassen: None,
        end_screen: None,
        participant_cap: game.player_cap.map(|u| u as i64),
        experience_mode: None,
        team_assignment: Default::default(),
        leaderboard: None,
        time_limit: None,
        team_count: None,
    };

    // Verify: both must be 200, not 250
    assert_eq!(
        game.player_cap,
        Some(MAX_PLAYERS_PER_GAME),
        "player_cap must be clamped to 200"
    );
    assert_eq!(
        game.selected_modes.participant_cap,
        Some(MAX_PLAYERS_PER_GAME as i64),
        "snapshot.participant_cap must also be 200, not raw 250 — readers of snapshot must see wirksam value"
    );
}

#[test]
fn test_participant_cap_snapshot_roundtrip_preserves_value() {
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
    use razzoozle_protocol::game::SelectedModes;

    let empty_quiz = Quizz {
        subject: "Test".to_string(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };

    // Create a game with a participant cap
    let mut game = Game::new(
        "game-roundtrip-test".to_string(),
        "INV999".to_string(),
        "manager-roundtrip".to_string(),
        "test-quiz".to_string(),
        empty_quiz.clone(),
    );

    // Set participant cap to 50 (below ceiling, will pass through unmodified)
    game.selected_modes = SelectedModes {
        round_recap: None,
        scoring_mode: Some("speed".to_string()),
        team_mode: Some(true),
        klassen: None,
        end_screen: None,
        participant_cap: Some(50),
        experience_mode: None,
        team_assignment: Default::default(),
        leaderboard: None,
        time_limit: None,
        team_count: None,
    };
    game.player_cap = crate::state::resolve_player_cap(Some(50));

    // Write to snapshot
    let snapshot_json = game_to_snapshot(&game);

    // Verify snapshot contains the participant_cap
    assert_eq!(
        snapshot_json
            .get("selectedModes")
            .and_then(|m| m.get("participantCap"))
            .and_then(|p| p.as_i64()),
        Some(50),
        "snapshot must contain participantCap = 50"
    );

    // Read from snapshot
    let restored_game =
        game_from_snapshot(&snapshot_json).expect("snapshot restoration should not fail");

    // Verify roundtrip: selected_modes.participant_cap restored
    assert_eq!(
        restored_game.selected_modes.participant_cap,
        Some(50),
        "restored selected_modes.participant_cap must be 50"
    );

    // Verify roundtrip: player_cap restored (clamped from selected_modes)
    assert_eq!(
        restored_game.player_cap,
        Some(50),
        "restored player_cap must be 50 (unclamped, below ceiling)"
    );

    // Test with a clamped value: client sends 500, ceiling is 200
    let mut game2 = Game::new(
        "game-roundtrip-clamped".to_string(),
        "INV888".to_string(),
        "manager-clamped".to_string(),
        "test-quiz".to_string(),
        empty_quiz,
    );

    // Simulate handler: clamp 500 to 200
    game2.selected_modes.participant_cap = Some(200); // Already clamped by resolve_player_cap
    game2.player_cap = Some(200); // MAX_PLAYERS_PER_GAME = 200

    // Write to snapshot
    let snapshot_json2 = game_to_snapshot(&game2);

    // Read from snapshot
    let restored_game2 =
        game_from_snapshot(&snapshot_json2).expect("snapshot restoration should not fail");

    // Verify clamped value round-trips correctly
    assert_eq!(
        restored_game2.selected_modes.participant_cap,
        Some(200),
        "restored selected_modes.participant_cap must be 200 (clamped)"
    );
    assert_eq!(
        restored_game2.player_cap,
        Some(200),
        "restored player_cap must be 200 (clamped ceiling)"
    );
}
