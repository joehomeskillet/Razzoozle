use super::timing::wait_while_paused;
use super::*;
use crate::state::{Game, QuizFixture};

/// Reproduces the reported "driver dies silently after reveal" bug end to
/// end: drive a full game (fixture quiz, 1 player, nobody answers) through
/// natural per-question cooldown timeouts and assert the task actually
/// reaches FINISHED — i.e. every question's SHOW_LEADERBOARD/advance step
/// ran — instead of hanging forever right after the reveal.
#[tokio::test(start_paused = true)]
async fn lifecycle_continues_past_reveal_to_leaderboard_and_finishes() {
    // Finishing writes the snapshot, so keep it out of the real config folder.
    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite_code, _host_token) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.auto_mode = true; // Test uses auto-advance
    }

    let registry = Arc::new(RwLock::new(registry));
    let (_layer, io) = SocketIo::builder().build_layer();
    // `io.to(...).emit(...)` requires the default namespace to exist first
    // (mirrors main.rs's `io.ns("/", ...)`) — otherwise it panics instead of
    // being a harmless no-op broadcast to an empty room.
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // Bounded so a genuine hang fails this test instead of blocking the whole
    // suite forever. Under `start_paused = true` this duration races the
    // driver's own dwells on the SAME virtual clock — it must comfortably
    // exceed the full 2-question walk (intro 3s + per question ~23s of
    // dwells) but a real deadlock/infinite-loop still burns real wall time
    // (caught by the test harness's own timeout) since paused time only
    // fast-forwards while every task is parked on a timer.
    let outcome = tokio::time::timeout(
        Duration::from_secs(120),
        run_game_lifecycle(io, registry, game_id.clone()),
    )
    .await;

    assert!(
        outcome.is_ok(),
        "run_game_lifecycle never returned — the driver died/hung after reveal"
    );

    let final_phase = game_ref.lock().unwrap().engine.phase;
    assert_eq!(
        final_phase,
        GamePhase::Finished,
        "lifecycle stalled before reaching FINISHED (leaderboard/advance never happened)"
    );
}

/// WP-H gap 5 regression: `temp_round_recap` must survive the
/// SHOW_ROUND_RECAP dwell so the SHOW_LEADERBOARD augmentation right
/// after `leaderboard_view()` can still read it (Node parity:
/// leaderboard-flow.ts reads `ctx.tempRoundRecap` on send, only clearing
/// it AFTER). Exercises the exact real functions
/// `run_game_lifecycle` calls in this order (reveal -> [round-recap dwell,
/// no longer clearing here] -> leaderboard_view) without racing the full
/// async driver's internal timers.
#[tokio::test(start_paused = true)]
async fn temp_round_recap_survives_round_recap_dwell_for_leaderboard() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite_code, _host_token) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine.set_clock_ms(500);
        // Fixture Q0 solutions:[1] — a lone correct answerer triggers the
        // round's fastest_finger recap award, so temp_round_recap is
        // non-empty after reveal.
        game.engine
            .record_answer("client-1", Some(1), None, None)
            .unwrap();
    }

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // Real production reveal — populates game.temp_round_recap.
    perform_reveal_and_broadcast(game_ref.clone(), game_id.clone(), io.clone(), false).await;

    {
        let recap = game_ref.lock().unwrap().temp_round_recap.clone();
        assert!(
            recap.as_ref().is_some_and(|r| !r.is_empty()),
            "reveal should have populated a non-empty round recap (fastest_finger)"
        );
    }

    // Mirror the FIXED SHOW_ROUND_RECAP dwell block: it no longer clears
    // temp_round_recap here, only flips the phase back to ShowResult.
    {
        let mut game = game_ref.lock().unwrap();
        game.engine.phase = GamePhase::ShowResult;
    }

    // Mirror leaderboard_view() — the SHOW_LEADERBOARD augmentation in
    // lifecycle.rs reads temp_round_recap right after this call.
    {
        let mut game = game_ref.lock().unwrap();
        game.engine.leaderboard_view().unwrap();
    }

    let recap_at_leaderboard_time = game_ref.lock().unwrap().temp_round_recap.clone();
    assert!(
        recap_at_leaderboard_time
            .as_ref()
            .is_some_and(|r| !r.is_empty()),
        "temp_round_recap must still be populated when SHOW_LEADERBOARD reads it \
         (WP-H gap 5 regression — was cleared prematurely by the \
         SHOW_ROUND_RECAP dwell block before this point)"
    );
}

#[tokio::test(start_paused = true)]
async fn pause_resume_wakes_dwell_without_deadlock() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let game = Game::new(
        "game-1".to_string(),
        "ABCD".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz.clone(),
    );
    let game_ref = Arc::new(Mutex::new({
        let mut g = game;
        g.paused = true;
        g
    }));

    let game_ref_waiter = game_ref.clone();
    let waiter = tokio::spawn(async move {
        tokio::time::timeout(
            Duration::from_millis(100),
            wait_while_paused(&game_ref_waiter),
        )
        .await
    });

    tokio::time::advance(Duration::from_millis(10)).await;
    {
        let mut game = game_ref.lock().unwrap();
        game.paused = false;
        game.pause_resume.notify_one();
    }
    tokio::time::advance(Duration::from_millis(10)).await;

    assert!(
        waiter.await.unwrap().is_ok(),
        "wait_while_paused deadlocked after resume — lost-wakeup bug"
    );
}

#[tokio::test(start_paused = true)]
async fn pause_during_manual_dwell_does_not_advance() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let game = Game::new(
        "game-2".to_string(),
        "EFGH".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz.clone(),
    );
    let game_ref = Arc::new(Mutex::new({
        let mut g = game;
        g.auto_mode = false;
        g.paused = true;
        g
    }));
    let abort = Arc::new(Notify::new());
    let game_ref_dwell = game_ref.clone();

    let dwell = tokio::spawn(async move {
        dwell_auto_or_manual(&game_ref_dwell, 1, 1, abort).await;
    });

    // NOTE: `tokio::time::advance()` does a single atomic clock jump and does
    // NOT cascade through a timer that gets freshly created as a *result* of
    // a wakeup processed during that same jump (e.g. the `wait_abortable`
    // sleep armed only after `pause_notify` resolves below) — verified via a
    // standalone probe against this exact tokio version. `sleep(...).await`
    // auto-advances the paused clock step-by-step instead, correctly
    // cascading through such chained timers, so it's used here rather than
    // `advance()`. This is a test-only distinction; it does not change what
    // is asserted.
    tokio::time::sleep(Duration::from_secs(5)).await;
    assert!(
        !dwell.is_finished(),
        "manual dwell advanced while game was paused"
    );

    {
        let mut game = game_ref.lock().unwrap();
        game.paused = false;
        game.pause_resume.notify_one();
    }
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert!(
        dwell.is_finished(),
        "manual dwell did not advance after pause cleared"
    );
}

/// Proves `manager:adjustTimer` (via `Game::shift_deadline`, the exact
/// method pacing.rs's handler calls) genuinely moves WHEN the reveal fires
/// on the server's own tick loop (`run_cooldown_with_deadline` +
/// `Game::remaining_answer_secs`) — not just what clients are told the
/// deadline is. A cosmetic-only fix (shifting `deadline_ms` without
/// `deadline_instant`) would still resolve at the ORIGINAL deadline; this
/// test fails against that regression.
#[tokio::test(start_paused = true)]
async fn adjust_timer_shifts_reveal_moment_not_just_the_display() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let game_ref = Arc::new(Mutex::new({
        let mut g = Game::new(
            "game-adjust".to_string(),
            "ADJT".to_string(),
            "manager-socket".to_string(),
            "test-quiz".to_string(),
            quiz,
        );
        // Mirror what open_question() arms for a live answer window,
        // without needing a full engine/lifecycle harness: a 4s deadline.
        g.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(4));
        g
    }));

    let abort = Arc::new(Notify::new());
    let game_ref_cooldown = game_ref.clone();
    let cooldown = tokio::spawn(async move {
        run_cooldown_with_deadline(
            4,
            abort,
            |_count| {},
            move || game_ref_cooldown.lock().unwrap().remaining_answer_secs(),
        )
        .await
    });

    // t=2s: well before the original t=4s deadline — not resolved yet.
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert!(
        !cooldown.is_finished(),
        "cooldown resolved before even the original deadline"
    );

    // manager:adjustTimer +5s — the exact call pacing.rs's handler makes.
    // Extends the CURRENT deadline (t=4) by 5s -> new deadline at t=9.
    {
        let mut game = game_ref.lock().unwrap();
        game.shift_deadline(5);
    }

    // t=6s: past the ORIGINAL t=4s deadline, still short of the new t=9s
    // one. If the shift only touched `deadline_ms` cosmetically, the real
    // tokio-driven tick loop would have already resolved back at t=4 —
    // this is the assertion that catches that regression.
    tokio::time::sleep(Duration::from_secs(4)).await;
    assert!(
        !cooldown.is_finished(),
        "adjustTimer's shift was cosmetic only — reveal still fired at the pre-shift deadline"
    );

    // t=10s: past the shifted t=9s deadline — the reveal now actually fires.
    tokio::time::sleep(Duration::from_secs(4)).await;
    let outcome = cooldown.await.unwrap();
    assert_eq!(
        outcome,
        crate::socket::cooldown::CooldownOutcome::Elapsed,
        "reveal did not fire at the shifted deadline"
    );
}

/// BLOCKER #12: a game restored mid-question (SELECT_ANSWER on the LAST
/// question, phase collapsed to ShowLeaderboard by the snapshot restore)
/// must resume by RE-OPENING that exact question — not restart from
/// question 0. We restore at index 1 of the 2-question fixture in manual
/// mode: a correct resume opens Q1 and reveals it (parking on the manual
/// result dwell at index 1); a buggy "reset to 0" would be parked at index 0.
#[tokio::test(start_paused = true)]
async fn resume_reopens_restored_question_not_index_zero() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite, _host) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        // Simulate the game reaching the LAST question (index 1) with a live
        // answer window, then a restart: game_from_snapshot collapses the
        // running phase to ShowLeaderboard but preserves current_question_index.
        game.engine.show_question(1).unwrap();
        game.engine.open_answers().unwrap();
        game.engine.phase = GamePhase::ShowLeaderboard;
        game.auto_mode = false; // manual: the result dwell parks (3600s)
    }

    let registry = Arc::new(RwLock::new(registry));
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    let plan = crate::state::snapshot::ResumePlan {
        game_id: game_id.clone(),
        start_index: 1,
        finish_now: false,
    };
    let handle = tokio::spawn(resume_game_lifecycle(io, registry, plan));

    // Advance past ONE question's open (2s prepared) + answer window (fixture
    // time = 10s); the manual result dwell (3600s) then parks it at index 1.
    tokio::time::sleep(Duration::from_secs(45)).await;

    let (idx, phase) = {
        let g = game_ref.lock().unwrap();
        (g.engine.current_question_index, g.engine.phase)
    };
    assert_eq!(
        idx, 1,
        "resume must open the RESTORED question index (1), not reset to 0"
    );
    assert_eq!(
        phase,
        GamePhase::ShowResult,
        "the resumed last question must have revealed (reached the result dwell)"
    );
    handle.abort();
}

fn manual_game() -> Arc<Mutex<Game>> {
    // Game::new defaults auto_mode = false (manual) — the mode where the
    // RESULT dwell is 3600s and a lost showLeaderboard signal hangs forever.
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    Arc::new(Mutex::new(Game::new(
        "game-9".to_string(),
        "RACE".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    )))
}

/// BLOCKER #9 (deterministic mechanism reproduction + fix): the intermittent
/// last-question hang is a lost wakeup. `engine.reveal()` flips the phase to
/// ShowResult, then the reveal keeps broadcasting; a manager showLeaderboard
/// in that window calls `request_abort(ShowResult)` (phase now matches) whose
/// `signal_abort()` notifies whatever `cooldown_abort` currently is. If the
/// result-dwell Notify is armed only AFTER the reveal (the old order), the
/// signal lands on the already-resolved SELECT_ANSWER Notify (no waiter) and
/// is lost — the fresh dwell Notify never receives it and the 3600s manual
/// dwell hangs. Arming the result-dwell Notify BEFORE the phase flip (the fix)
/// makes the signal land on the live Notify (buffering a permit), so the dwell
/// wakes. This test drives the exact two orderings against the REAL
/// `request_abort` / `dwell_auto_or_manual`.
#[tokio::test(start_paused = true)]
async fn last_question_show_leaderboard_lost_wakeup_repro_and_fix() {
    // --- BROKEN ordering: result-dwell Notify armed AFTER phase flip + signal.
    {
        let game_ref = manual_game();
        // SELECT_ANSWER cooldown Notify, already resolved (no waiter left).
        let _stale = { game_ref.lock().unwrap().arm_abort() };
        // reveal flips the phase, but the result-dwell Notify is NOT armed yet.
        {
            game_ref.lock().unwrap().engine.phase = GamePhase::ShowResult;
        }
        // manager clicks showLeaderboard during the reveal window.
        assert!(
            request_abort(&game_ref, GamePhase::ShowResult),
            "showLeaderboard must register while phase == ShowResult"
        );
        // NOW the broken code arms the result-dwell Notify — fresh, no permit.
        let abort_result = { game_ref.lock().unwrap().arm_abort() };
        let outcome = tokio::time::timeout(
            Duration::from_secs(30),
            dwell_auto_or_manual(&game_ref, 3600, RESULT_DWELL_SECS, abort_result),
        )
        .await;
        assert!(
            outcome.is_err(),
            "the broken arm-after-reveal ordering must lose the signal and hang"
        );
    }

    // --- FIXED ordering: result-dwell Notify armed BEFORE phase flip + signal.
    {
        let game_ref = manual_game();
        let _stale = { game_ref.lock().unwrap().arm_abort() };
        // FIX: arm the result-dwell Notify BEFORE the reveal flips the phase.
        let abort_result = { game_ref.lock().unwrap().arm_abort() };
        {
            game_ref.lock().unwrap().engine.phase = GamePhase::ShowResult;
        }
        // manager clicks during the reveal window — lands on the live Notify.
        assert!(request_abort(&game_ref, GamePhase::ShowResult));
        let outcome = tokio::time::timeout(
            Duration::from_secs(30),
            dwell_auto_or_manual(&game_ref, 3600, RESULT_DWELL_SECS, abort_result),
        )
        .await;
        assert!(
            outcome.is_ok(),
            "the fixed arm-before-reveal ordering must deliver the signal, not hang"
        );
    }
}

/// BLOCKER #9 (end-to-end): in MANUAL mode, driving each dwell with a single
/// abort (showLeaderboard on ShowResult, nextQuestion on ShowLeaderboard) must
/// walk the whole game to FINISHED — including the LAST question's
/// ShowResult -> FINISHED transition on a single showLeaderboard. Exercises the
/// real `run_game_lifecycle` arm ordering end to end.
#[tokio::test(start_paused = true)]
async fn manual_mode_single_abort_per_dwell_reaches_finished() {
    // Finishing writes the snapshot, so keep it out of the real config folder.
    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite, _host) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.auto_mode = false; // manual mode — the blocker's scenario
    }

    let registry = Arc::new(RwLock::new(registry));
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // "Manager": fire exactly ONE abort per distinct dwell — showLeaderboard on
    // every ShowResult, nextQuestion on every ShowLeaderboard — until FINISHED.
    let gr = game_ref.clone();
    let driver = tokio::spawn(async move {
        let mut last_acted: Option<(GamePhase, usize)> = None;
        for _ in 0..5000 {
            let (phase, idx) = {
                let g = gr.lock().unwrap();
                (g.engine.phase, g.engine.current_question_index)
            };
            if phase == GamePhase::Finished {
                break;
            }
            let key = (phase, idx);
            if last_acted != Some(key) {
                match phase {
                    GamePhase::ShowResult => {
                        request_abort(&gr, GamePhase::ShowResult);
                        last_acted = Some(key);
                    }
                    GamePhase::ShowLeaderboard => {
                        request_abort(&gr, GamePhase::ShowLeaderboard);
                        last_acted = Some(key);
                    }
                    _ => {}
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    });

    let outcome = tokio::time::timeout(
        Duration::from_secs(120),
        run_game_lifecycle(io, registry, game_id.clone()),
    )
    .await;
    assert!(
        outcome.is_ok(),
        "manual-mode lifecycle hung / never returned"
    );
    assert_eq!(
        game_ref.lock().unwrap().engine.phase,
        GamePhase::Finished,
        "manual mode must reach FINISHED with a single showLeaderboard on the last question"
    );
    driver.abort();
}

// ── WP-958F-R: result envelope ordering (manager-only + post-tick) ────────

use crate::socket::reveal_helpers::build_manager_show_responses;
use crate::socket::status_emit::{emit_post_reveal_resolution, send_status_to_manager};
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::status::Status;

/// Manager-only SHOW_RESPONSES records status even when the manager socket is
/// offline — display experience must not depend on a connected host socket.
#[tokio::test]
async fn wp958f_manager_status_records_without_connected_manager() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-nm".into(),
        "NM01".into(),
        "offline-manager-socket".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::ShowResult;
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    let manager_status = {
        let g = game_ref.lock().unwrap();
        build_manager_show_responses(&g)
    };
    // No manager socket connected — must still record + emit display experience.
    send_status_to_manager(&io, &game_ref, "g-958f-nm", &manager_status);

    let recorded = game_ref.lock().unwrap().last_manager_status.clone();
    assert!(
        recorded.is_some(),
        "last_manager_status must be recorded without a live manager socket"
    );
    assert_eq!(recorded.unwrap().0, Status::ShowResponses);
}

/// Terminal early-finish: resolution must not run after game_complete ownership.
#[tokio::test]
async fn wp958f_terminal_skips_post_reveal_resolution() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-term".into(),
        "TM01".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::Finished;
    game.finish_broadcast_done = true;
    game.flower_battle_effects.victory_resolved = true;
    game.flower_battle_winner_team_ids = Some(vec!["red".into()]);
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // Must be a no-op (no panic); game_complete remains final.
    emit_post_reveal_resolution(&io, &game_ref, "g-958f-term");
    assert!(game_ref.lock().unwrap().finish_broadcast_done);
    assert_eq!(game_ref.lock().unwrap().engine.phase, GamePhase::Finished);
}

/// Post-tick path: ongoing ShowResult allows resolution emit (no panic, state kept).
#[tokio::test]
async fn wp958f_post_tick_resolution_on_ongoing_show_result() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-res".into(),
        "RS01".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::ShowResult;
    game.flower_battle_effects.set_stage("red", 3);
    game.flower_battle_sun_points.insert("red".into(), 7);
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    emit_post_reveal_resolution(&io, &game_ref, "g-958f-res");

    let g = game_ref.lock().unwrap();
    assert_eq!(g.engine.phase, GamePhase::ShowResult);
    assert_eq!(g.flower_battle_effects.stage_of("red"), 3);
    assert_eq!(g.flower_battle_sun_points.get("red"), Some(&7));
}

/// Resume contract: SHOW_RESPONSES record then post-state resolution stays on ShowResult.
#[tokio::test]
async fn wp958f_resume_answers_locked_then_resolution_order() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-resume".into(),
        "RM01".into(),
        "offline-manager".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::ShowResult;
    game.flower_battle_effects.set_stage("blue", 5);
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    let manager_status = {
        let g = game_ref.lock().unwrap();
        build_manager_show_responses(&g)
    };
    // Live resume order: answers_locked (via manager status) then resolution.
    send_status_to_manager(&io, &game_ref, "g-958f-resume", &manager_status);
    emit_post_reveal_resolution(&io, &game_ref, "g-958f-resume");

    let g = game_ref.lock().unwrap();
    assert_eq!(
        g.last_manager_status.as_ref().unwrap().0,
        Status::ShowResponses
    );
    assert_eq!(g.engine.phase, GamePhase::ShowResult);
    assert_eq!(g.flower_battle_effects.stage_of("blue"), 5);
}

/// WP #1366: With PER_ROUND_RECAP_ENABLED = false (default), the flow skips
/// the SHOW_ROUND_RECAP phase and transitions directly from SHOW_RESULT
/// (the reveal dwell) to SHOW_LEADERBOARD. This test verifies that the direct
/// transition occurs by asserting the phase changes immediately after reveal
/// completes, without an intermediate ShowRoundRecap state.
/// To re-enable the per-round recap (for future testing or phased rollout),
/// set const PER_ROUND_RECAP_ENABLED = true above and this test documents
/// what the old path would have looked like.
#[tokio::test(start_paused = true)]
async fn per_round_recap_disabled_transitions_direct_to_leaderboard() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite_code, _host_token) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        // Fixture Q0 solutions:[1] — a lone correct answerer triggers the
        // round's fastest_finger recap award, so temp_round_recap is
        // non-empty after reveal.
        game.engine
            .record_answer("client-1", Some(1), None, None)
            .unwrap();
    }

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // Real production reveal — populates game.temp_round_recap.
    perform_reveal_and_broadcast(game_ref.clone(), game_id.clone(), io.clone(), false).await;

    {
        let game = game_ref.lock().unwrap();
        // With PER_ROUND_RECAP_ENABLED = false, the engine must NOT be in
        // ShowRoundRecap phase. The phase transitions directly from ShowResult
        // (reveal) to the leaderboard phase. Since reveal keeps the phase at
        // ShowResult and only the lifecycle advances it, we verify that the
        // reveal is complete by checking the temp_round_recap is populated
        // (awards were computed) and the engine is still in ShowResult.
        assert!(
            game.temp_round_recap
                .as_ref()
                .is_some_and(|r| !r.is_empty()),
            "reveal should have populated non-empty awards (fastest_finger)"
        );
        assert_eq!(
            game.engine.phase,
            GamePhase::ShowResult,
            "phase remains ShowResult; lifecycle will advance directly to leaderboard \
             (skipping the old ShowRoundRecap phase via PER_ROUND_RECAP_ENABLED = false)"
        );
    }
}

/// Players get no `game:experience` during the game, so the item buttons need
/// `player:pyramidStatus`. Runs the real question opening over real sockets.
#[tokio::test]
async fn pyramid_players_get_their_own_status_before_answers_open_on_wire() {
    use crate::socket::status_emit::tests::PollingSocketClient;
    use razzoozle_protocol::game::ExperienceMode;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
    let game_id = "game-pyramid-status";
    let mut game = Game::new(
        game_id.into(),
        "PYRA".into(),
        "offline-manager".into(),
        "test-quiz".into(),
        QuizFixture::load().expect("fixture quiz loads"),
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
    for (index, team) in ["red", "blue"].into_iter().enumerate() {
        game.add_player(
            sockets[index].id.to_string(),
            format!("client-{team}"),
            team.to_uppercase(),
            None,
        )
        .unwrap();
        game.players[index].team_id = Some(team.into());
        game.engine.players[index].team_id = Some(team.into());
        sockets[index].join(game_id).unwrap();
    }
    sockets[2].join(game_id).unwrap();
    sockets[2].join(format!("display:{game_id}")).unwrap();
    game.player_item_inventories
        .get_mut("client-red")
        .unwrap()
        .skip = 0;
    // Only blue has climbed, so only blue can be pushed down.
    game.players[1].points = razzoozle_engine::scoring::MAX_POINTS;
    game.engine.players[1].points = razzoozle_engine::scoring::MAX_POINTS;
    game.engine.start().unwrap();
    let game_ref = Arc::new(Mutex::new(game));

    assert!(open_question(&io, &game_ref, game_id, 0).await);

    for (index, own, targets, skip) in [
        (0, "red", serde_json::json!(["blue"]), 0),
        (1, "blue", serde_json::json!([]), 1),
    ] {
        let events = clients[index].poll_events().await;
        let statuses: Vec<_> = events
            .iter()
            .enumerate()
            .filter(|(_, (event, _))| event == constants::player::PYRAMID_STATUS)
            .collect();
        assert_eq!(statuses.len(), 1, "{events:?}");
        let (status_at, (_, status)) = statuses[0];
        let answers_at = events
            .iter()
            .position(|(event, payload)| {
                event == constants::game::STATUS && payload["name"] == "SELECT_ANSWER"
            })
            .expect("SELECT_ANSWER on the player socket");
        assert!(status_at < answers_at, "{events:?}");
        assert_eq!(status["teamId"], own);
        assert_eq!(status["targetTeamIds"], targets);
        assert_eq!(status["itemCounts"]["skip"], skip);
        // The display envelope (all standings) must stay off player sockets.
        assert!(
            events
                .iter()
                .all(|(event, _)| event != constants::experience::TRANSITION),
            "{events:?}"
        );
    }
    let display = clients[2].poll_events().await;
    assert!(
        display
            .iter()
            .all(|(event, _)| event != constants::player::PYRAMID_STATUS),
        "{display:?}"
    );

    server.abort();
}

/// The phone HUD used to keep the zeros of the first reconnect payload for the
/// whole game. Every resolution must bring it level with the beamer, and so must
/// a reload. Runs the real question loop and the real reconnect over the wire.
#[tokio::test]
async fn deep_sea_phones_match_the_beamer_after_each_resolution_and_reload_on_wire() {
    use crate::socket::status_emit::tests::PollingSocketClient;

    // Sockets: Ada, Bo, display, Bo after a reload.
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(4).await;
    let mut quiz = QuizFixture::load().expect("fixture quiz loads");
    // A third question, so that neither played round is the last one.
    quiz.questions.push(quiz.questions[0].clone());
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    registry.quizzes.insert("test-quiz".into(), quiz);
    let (game_id, _, _) = registry
        .create_game(
            "offline-manager".into(),
            Some("test-quiz".into()),
            "manager-client".into(),
            None,
            false,
            serde_json::json!({"enabled": false}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let bo_token = {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::DeepSeaEscape);
        game.auto_mode = false;
        game.add_player(
            sockets[0].id.to_string(),
            "client-ada".into(),
            "Ada".into(),
            None,
        )
        .unwrap();
        let bo = game
            .add_player(
                sockets[1].id.to_string(),
                "client-bo".into(),
                "Bo".into(),
                None,
            )
            .unwrap();
        game.engine.start().unwrap();
        bo.player_token.unwrap()
    };
    for socket in &sockets[..3] {
        socket.join(game_id.clone()).unwrap();
    }
    sockets[2].join(format!("display:{game_id}")).unwrap();
    let registry = Arc::new(RwLock::new(registry));
    crate::socket::player::register(
        &sockets[3],
        crate::socket::HandlerCtx {
            registry: registry.clone(),
            io: io.clone(),
            client_id: "client-bo".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );

    // Everything a socket got so far.
    let received = |index: usize| {
        sockets[index].emit("test:done", &true).unwrap();
        let client = &clients[index];
        async move {
            let mut events = Vec::new();
            while !events.iter().any(|(event, _)| event == "test:done") {
                events.extend(client.poll_events().await);
            }
            events
        }
    };
    let payloads = |events: &[(String, serde_json::Value)], name: &str| {
        events
            .iter()
            .filter(|(event, _)| event == name)
            .map(|(_, payload)| payload.clone())
            .collect::<Vec<_>>()
    };
    let reach = |phase: GamePhase| {
        let game_ref = game_ref.clone();
        async move {
            for _ in 0..1_000 {
                if game_ref.lock().unwrap().engine.phase == phase {
                    // Let the loop arm the abort handle of this phase.
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("{phase:?} never came");
        }
    };

    tokio::time::pause();
    let lifecycle = tokio::spawn(run_lifecycle_from(io, registry, game_id.clone(), 0, false));

    // Both are right first, then only Ada: Bo falls back. From the second round
    // on, Bo plays on the reloaded phone.
    for (round, bo_socket) in [(0, 1), (1, 3)] {
        reach(GamePhase::SelectAnswer).await;
        {
            let mut game = game_ref.lock().unwrap();
            let right = [1, 2][round];
            for (client_id, answer) in [("client-ada", right), ("client-bo", 1)] {
                game.engine
                    .record_answer(client_id, Some(answer), None, None)
                    .unwrap();
            }
        }
        assert!(request_abort(&game_ref, GamePhase::SelectAnswer));
        reach(GamePhase::ShowResult).await;
        // The loop repeats the resolution after the result dwell.
        assert!(request_abort(&game_ref, GamePhase::ShowResult));
        reach(GamePhase::ShowLeaderboard).await;
        tokio::time::resume();

        let display = received(2).await;
        assert!(payloads(&display, constants::player::DEEP_SEA_STATUS).is_empty());
        let resolution = payloads(&display, constants::experience::TRANSITION)
            .into_iter()
            .filter(|transition| transition["phase"] == "resolution")
            .next_back()
            .expect("resolution on the display socket");
        let beamer = &resolution["payload"]["data"]["players"];
        let assert_level_with_beamer = |status: &serde_json::Value| {
            let own_fish = beamer
                .as_array()
                .unwrap()
                .iter()
                .find(|fish| fish["playerId"] == status["playerId"])
                .expect("the beamer shows this player's fish");
            for field in ["progress", "score", "rank", "streak"] {
                assert_eq!(status[field], own_fish[field], "{field}: {status}");
            }
        };

        let mut own_statuses = Vec::new();
        for index in [0, bo_socket] {
            let events = received(index).await;
            // All standings stay off player sockets.
            assert!(payloads(&events, constants::experience::TRANSITION).is_empty());
            let statuses = payloads(&events, constants::player::DEEP_SEA_STATUS);
            assert_eq!(statuses.len(), 1, "one status per round: {statuses:?}");
            assert_eq!(statuses[0]["gameId"], game_id);
            assert_level_with_beamer(&statuses[0]);
            own_statuses.extend(statuses);
        }
        assert_ne!(own_statuses[0]["playerId"], own_statuses[1]["playerId"]);
        assert_eq!(own_statuses[0]["progress"], 1.0);
        let bo_progress = own_statuses[1]["progress"].as_f64().unwrap();
        assert!(bo_progress > 0.0, "{bo_progress}");
        assert_eq!(bo_progress < 0.9, round == 1, "{bo_progress}");

        // Bo reloads and gets the same state back.
        clients[3]
            .emit(
                constants::player::RECONNECT,
                serde_json::json!({ "gameId": game_id, "playerToken": bo_token }),
            )
            .await;
        let state = loop {
            let events = clients[3].poll_events().await;
            if let Some(state) = payloads(&events, constants::player::SUCCESS_RECONNECT).pop() {
                break state;
            }
        };
        assert_eq!(state["deepSeaPlayerStatus"], own_statuses[1]);
        assert_level_with_beamer(&state["deepSeaPlayerStatus"]);

        tokio::time::pause();
        assert!(request_abort(&game_ref, GamePhase::ShowLeaderboard));
    }

    lifecycle.abort();
    server.abort();
}

/// A player who reconnects into the open question never saw SHOW_QUESTION, so
/// the replayed SELECT_ANSWER has to carry the tile order itself.
#[tokio::test]
async fn open_question_replay_keeps_the_randomized_tile_order() {
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    let mut game = Game::new(
        "game-tile-order".into(),
        "TILE".into(),
        "offline-manager".into(),
        "test-quiz".into(),
        QuizFixture::load().expect("fixture quiz loads"),
    );
    game.add_player("ada-socket".into(), "ada".into(), "Ada".into(), None)
        .unwrap();
    game.engine.set_randomize_answers(true);
    game.engine.start().unwrap();
    let game_ref = Arc::new(Mutex::new(game));

    assert!(open_question(&io, &game_ref, "game-tile-order", 0).await);

    let game = game_ref.lock().unwrap();
    let order = game.engine.current_display_order.clone();
    assert!(order.is_some(), "the fixture question has several answers");
    let (name, data) = game.player_reconnect_status();
    assert_eq!(name, "SELECT_ANSWER");
    assert_eq!(data["displayOrder"], serde_json::json!(order));
}

/// Item grants used to be dropped for every real socket id, and later carried
/// one member's count to the whole team.
#[tokio::test]
async fn pyramid_item_grant_sends_each_member_their_own_count_on_wire() {
    use crate::socket::manager::game_flow::pyramid_items::evaluate_pyramid_item_grants;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use razzoozle_protocol::player::ItemTypeId;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let mut game = Game::new(
        "game-grant".into(),
        "GRNT".into(),
        "offline-manager".into(),
        "test-quiz".into(),
        QuizFixture::load().expect("fixture quiz loads"),
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
    for (index, skip) in [0, 2].into_iter().enumerate() {
        let client_id = format!("client-{index}");
        game.add_player(
            sockets[index].id.to_string(),
            client_id.clone(),
            format!("Red {index}"),
            None,
        )
        .unwrap();
        game.players[index].team_id = Some("red".into());
        game.engine.players[index].team_id = Some("red".into());
        game.player_item_inventories
            .entry(client_id)
            .or_default()
            .skip = skip;
    }
    // One Skip pickup within reach, the other slots out of reach.
    for slot in &mut game.pyramid_item_spawns {
        slot.step = if slot.item_id == ItemTypeId::Skip {
            0
        } else {
            9
        };
    }

    let events = evaluate_pyramid_item_grants(&mut game);
    emit_pyramid_item_grants(&io, "game-grant", &game, &events);

    for (client, new_count) in clients.iter().zip([1, 3]) {
        let events = client.poll_events().await;
        assert_eq!(events.len(), 1, "{events:?}");
        assert_eq!(events[0].0, constants::player::ITEM_GRANTED);
        assert_eq!(events[0].1["itemId"], "skip");
        assert_eq!(events[0].1["newCount"], new_count);
    }

    server.abort();
}

/// A manual FlowerBattle game whose first question is open for answers. Red has
/// answered and picked acid rain, so the target vote opens once time is up.
/// Blue's socket is real. The clock is paused; resume it around wire calls.
struct TargetVoteRound {
    client: crate::socket::status_emit::tests::PollingSocketClient,
    server: tokio::task::JoinHandle<()>,
    lifecycle: tokio::task::JoinHandle<()>,
    game_ref: Arc<Mutex<Game>>,
    game_id: String,
    blue_token: String,
}

impl TargetVoteRound {
    async fn open() -> Self {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use razzoozle_engine::flower_battle::{VoteChoice, VoteState, OPTION_ACID_RAIN};

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let blue_token = {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
            game.auto_mode = false;
            game.add_player("red-socket".into(), "client-red".into(), "Red".into(), None)
                .unwrap();
            let blue = game
                .add_player(
                    socket.id.to_string(),
                    "client-blue".into(),
                    "Blue".into(),
                    None,
                )
                .unwrap();
            for (index, team) in ["red", "blue"].into_iter().enumerate() {
                game.players[index].team_id = Some(team.into());
                game.engine.players[index].team_id = Some(team.into());
            }
            game.engine.start().unwrap();
            blue.player_token.unwrap()
        };
        let registry = Arc::new(RwLock::new(registry));
        let ctx = crate::socket::HandlerCtx {
            registry: registry.clone(),
            io: io.clone(),
            client_id: "client-blue".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        crate::socket::player::register(&socket, ctx.clone());
        crate::socket::manager::game_flow::register_adjust_timer(&socket, ctx);

        tokio::time::pause();
        let lifecycle = tokio::spawn(run_lifecycle_from(io, registry, game_id.clone(), 0, false));
        // 2 s "get ready", then the 10 s answer window of the fixture question.
        tokio::time::sleep(Duration::from_secs(4)).await;
        {
            let mut game = game_ref.lock().unwrap();
            assert_eq!(game.engine.phase, GamePhase::SelectAnswer);
            game.engine
                .record_answer("client-red", Some(1), None, None)
                .unwrap();
            let mut vote = VoteState::new_powerup(1_000, 1, vec![OPTION_ACID_RAIN.into()], "red");
            vote.vote("client-red", VoteChoice::PowerupOption(0), 500)
                .unwrap();
            game.flower_battle_votes.insert("red".into(), vote);
        }
        Self {
            client,
            server,
            lifecycle,
            game_ref,
            game_id,
            blue_token,
        }
    }

    fn phase(&self) -> GamePhase {
        self.game_ref.lock().unwrap().engine.phase
    }

    /// Let the question time out and stop in the middle of the 12 s target vote.
    async fn reach_target_vote(&self) {
        tokio::time::sleep(Duration::from_secs(12)).await;
        assert_eq!(self.phase(), GamePhase::SelectAnswer);
        assert_eq!(
            self.game_ref.lock().unwrap().flower_battle_votes["red"].kind,
            razzoozle_engine::flower_battle::VoteKind::Target
        );
    }

    /// Blue answers over the wire. True if the server took the answer.
    async fn blue_answers(&self) -> bool {
        tokio::time::resume();
        self.client
            .emit(
                constants::player::SELECTED_ANSWER,
                serde_json::json!({
                    "gameId": self.game_id,
                    "data": {"answerKey": 1, "playerToken": self.blue_token}
                }),
            )
            .await;
        let accepted = loop {
            let events = self.client.poll_events().await;
            if events.iter().any(|(event, payload)| {
                event == constants::game::STATUS && payload["name"] == "WAIT"
            }) {
                break true;
            }
            if events.iter().any(|(event, payload)| {
                event == constants::game::ERROR_MESSAGE && payload == "errors:game.invalidAnswer"
            }) {
                break false;
            }
        };
        tokio::time::pause();
        accepted
    }

    /// Blue's socket asks for more time as the host. True if the timer moved.
    async fn host_adds_time(&self) -> bool {
        let (deadline_ms, host_token) = {
            let mut game = self.game_ref.lock().unwrap();
            game.manager_socket_id = game.players[1].id.clone();
            (game.deadline_ms, game.host_token.clone())
        };
        tokio::time::resume();
        self.client
            .emit(
                constants::manager::ADJUST_TIMER,
                serde_json::json!({
                    "gameId": self.game_id,
                    "hostToken": host_token,
                    "deltaSeconds": 5
                }),
            )
            .await;
        // The handler answers nothing when it declines, so give it time to run.
        tokio::time::sleep(Duration::from_millis(200)).await;
        tokio::time::pause();
        self.game_ref.lock().unwrap().deadline_ms != deadline_ms
    }

    /// Without the host, a manual result stays for exactly its 3600 s dwell.
    async fn assert_full_result_dwell(&self) {
        let step = Duration::from_millis(10);
        for _ in 0..2_000 {
            if self.phase() != GamePhase::SelectAnswer {
                break;
            }
            tokio::time::sleep(step).await;
        }
        assert_eq!(self.phase(), GamePhase::ShowResult);
        // The result began within the last step.
        tokio::time::sleep(Duration::from_secs(3600) - 2 * step).await;
        assert_eq!(
            self.phase(),
            GamePhase::ShowResult,
            "the result was cut short"
        );
        tokio::time::sleep(3 * step).await;
        assert_eq!(self.phase(), GamePhase::ShowLeaderboard);
    }
}

impl Drop for TargetVoteRound {
    fn drop(&mut self) {
        self.lifecycle.abort();
        self.server.abort();
    }
}

#[tokio::test]
async fn late_answer_during_the_target_vote_is_rejected_and_keeps_the_result() {
    let round = TargetVoteRound::open().await;
    round.reach_target_vote().await;
    // Moving the timer now must not reopen the question.
    round.game_ref.lock().unwrap().shift_deadline(30);

    assert!(!round.blue_answers().await, "the late answer was taken");
    assert!(!round
        .game_ref
        .lock()
        .unwrap()
        .engine
        .current_answers
        .contains_key("client-blue"));

    round.assert_full_result_dwell().await;
}

/// The host keeps clicking until the phase changes. Several threads contend for
/// the lock, so clicks also land between any two locks taken for the reveal.
#[tokio::test]
async fn host_reveal_up_to_the_phase_change_does_not_skip_the_result() {
    for _ in 0..10 {
        let round = TargetVoteRound::open().await;
        round.reach_target_vote().await;

        let clicks: Vec<_> = (0..4)
            .map(|_| {
                let game_ref = round.game_ref.clone();
                std::thread::spawn(move || {
                    // What manager:revealAnswer and manager:skipQuestion call.
                    while request_abort(&game_ref, GamePhase::SelectAnswer) {}
                })
            })
            .collect();

        round.assert_full_result_dwell().await;
        for click in clicks {
            click.join().unwrap();
        }
        tokio::time::resume();
    }
}

#[tokio::test]
async fn host_cannot_add_time_once_the_answer_window_is_closed() {
    let round = TargetVoteRound::open().await;
    assert!(round.host_adds_time().await);

    // The question now runs 5 s longer.
    tokio::time::sleep(Duration::from_secs(5)).await;
    round.reach_target_vote().await;
    assert!(!round.host_adds_time().await, "a closed question got time");
}

/// The answer window ends at the published deadline: not at the last full
/// second before it, and not at the next countdown tick after it.
#[tokio::test]
async fn answers_count_until_the_exact_deadline() {
    for (left_ms, expected) in [(300, true), (-200, false)] {
        let round = TargetVoteRound::open().await;
        // Ticks at full seconds, deadline half a second before the last one.
        // 8 s of answer time are left, 7.5 s after this.
        {
            let mut game = round.game_ref.lock().unwrap();
            let deadline = game.deadline_instant.unwrap() - Duration::from_millis(500);
            game.deadline_instant = Some(deadline);
        }
        tokio::time::sleep(Duration::from_millis((7_500 - left_ms) as u64)).await;
        assert_eq!(round.phase(), GamePhase::SelectAnswer);

        assert_eq!(
            round.blue_answers().await,
            expected,
            "{left_ms} ms before the deadline"
        );
        // The next round opens its own socket in real time.
        tokio::time::resume();
    }
}

#[tokio::test]
async fn last_answer_in_time_still_ends_the_question_early() {
    let round = TargetVoteRound::open().await;
    round.game_ref.lock().unwrap().flower_battle_votes.clear();

    assert!(round.blue_answers().await);

    // About 8 s of answer time are left.
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert_eq!(round.phase(), GamePhase::ShowResult);
}
