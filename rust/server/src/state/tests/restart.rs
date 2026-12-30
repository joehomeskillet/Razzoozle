//! A restart in the middle of a question, from the snapshot file to the sockets.
use super::*;
use crate::socket::lifecycle::{request_abort, resume_game_lifecycle};
use crate::state::snapshot::ResumePlan;
use std::time::Duration;

const QUESTION_SECS: i64 = 30;

type SharedRegistry = Arc<tokio::sync::RwLock<GameRegistry>>;

/// Stop with a snapshot and boot from it, as `main` does.
async fn restart(registry: &SharedRegistry) -> (SharedRegistry, ResumePlan) {
    snapshot::save_snapshot(registry).await.unwrap();
    boot().await
}

async fn boot() -> (SharedRegistry, ResumePlan) {
    let mut restarted = GameRegistry::new(&None, test_quiz()).await;
    let plan = restarted.load_snapshot().await.pop().expect("resume plan");
    (Arc::new(tokio::sync::RwLock::new(restarted)), plan)
}

#[tokio::test]
async fn w0_team_count_reaches_waiting_players() {
    use crate::socket::{
        display, game, manager, p1_test_session, player, test_support::AbortOnDrop,
    };
    use razzoozle_protocol::status::Status;
    use serde_json::json;

    let _guard = ConfigPathGuard::acquire().unwrap();
    let quiz = test_quiz();
    for options in [
        None,
        Some(json!({"leaderboard": "all", "timeLimit": false, "teamCount": 2})),
    ] {
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        seed_quiz(&mut registry, "test-quiz", quiz.clone());
        let registry = Arc::new(tokio::sync::RwLock::new(registry));
        let team_count = options
            .as_ref()
            .and_then(|options| options.get("teamCount"));
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let server = AbortOnDrop(server);
        let mut host = finale_test_context(&registry, &io, "host");
        host.session_token = Some(p1_test_session(91_009, "user"));
        game::register(&sockets[0], host);
        player::register(&sockets[1], finale_test_context(&registry, &io, "phone"));

        clients[0]
            .emit(
                constants::game::CREATE,
                match &options {
                    Some(options) => json!({"quizzId": "test-quiz", "selectedModes": options}),
                    None => json!("test-quiz"),
                },
            )
            .await;
        let events = socket_events_until(&clients[0], constants::manager::GAME_CREATED).await;
        let created = event_payload(&events, constants::manager::GAME_CREATED).unwrap();
        assert_eq!(created.get("teamCount"), team_count, "GAME_CREATED");
        let game_id = created["gameId"].as_str().unwrap();

        clients[1]
            .emit(
                constants::player::LOGIN,
                json!({"gameId": game_id, "data": {"username": "Ada"}}),
            )
            .await;
        let events = socket_events_until(&clients[1], constants::game::STATUS).await;
        let wait = event_payload(&events, constants::game::STATUS).unwrap();
        assert_eq!(wait["name"], "WAIT");
        assert_eq!(wait["data"].get("teamCount"), team_count, "initial WAIT");
        let joined = event_payload(&events, constants::game::SUCCESS_JOIN).unwrap();
        let player_token = joined["playerToken"].as_str().unwrap();
        drop(server);

        let mut registry = registry;
        for after_restart in [false, true] {
            if after_restart {
                // A recorded status from before S7 can exist without teamCount.
                let game = registry.read().await.get_game_by_id(game_id).unwrap();
                let lobby = (
                    Status::ShowRoom,
                    json!({
                        "text": "game:waitingForPlayers", "inviteCode": created["inviteCode"]
                    }),
                );
                {
                    let mut game = game.lock().unwrap();
                    game.last_manager_status = Some(lobby.clone());
                    game.last_display_status = Some(lobby);
                }
                snapshot::save_snapshot(&registry).await.unwrap();
                let mut restarted = GameRegistry::new(&None, quiz.clone()).await;
                assert!(
                    restarted.load_snapshot().await.is_empty(),
                    "lobby stays a lobby"
                );
                registry = Arc::new(tokio::sync::RwLock::new(restarted));
            }

            let game = registry.read().await.get_game_by_id(game_id).unwrap();
            let snapshot = {
                let game = game.lock().unwrap();
                assert_eq!(
                    game.selected_modes.team_count(),
                    if options.is_some() { 2 } else { 4 }
                );
                assert_eq!(game.selected_modes.time_limit_enabled(), options.is_none());
                assert_eq!(
                    game.engine.scoring_seconds(10),
                    if options.is_some() { i32::MAX } else { 10 }
                );
                snapshot::game_to_snapshot(&game)
            };
            for field in ["leaderboard", "timeLimit", "teamCount"] {
                assert_eq!(
                    snapshot["selectedModes"].get(field),
                    options.as_ref().and_then(|options| options.get(field)),
                    "{field}, after restart: {after_restart}"
                );
            }

            let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
            let _server = AbortOnDrop(server);
            let mut host = finale_test_context(&registry, &io, "host");
            host.session_token = Some(p1_test_session(91_009, "user"));
            manager::auth::register(&sockets[0], host);
            player::register(&sockets[1], finale_test_context(&registry, &io, "phone"));
            display::register(&sockets[2], finale_test_context(&registry, &io, "display"));

            for (client, request, payload, response, status_name) in [
                (
                    &clients[0],
                    constants::manager::RECONNECT,
                    json!({"gameId": game_id}),
                    constants::manager::SUCCESS_RECONNECT,
                    "SHOW_ROOM",
                ),
                (
                    &clients[1],
                    constants::player::RECONNECT,
                    json!({"gameId": game_id, "playerToken": player_token}),
                    constants::player::SUCCESS_RECONNECT,
                    "WAIT",
                ),
                (
                    &clients[2],
                    constants::display::PIN_JOIN,
                    json!({"gameId": game_id, "pin": created["inviteCode"]}),
                    constants::game::STATUS,
                    "SHOW_ROOM",
                ),
            ] {
                client.emit(request, payload).await;
                let events = socket_events_until(client, response).await;
                let payload = event_payload(&events, response).unwrap();
                let status = payload.get("status").unwrap_or(payload);
                assert_eq!(status["name"], status_name, "{request}");
                assert_eq!(
                    status["data"].get("teamCount"),
                    team_count,
                    "{request}, after restart: {after_restart}"
                );
            }
        }
    }
}

#[tokio::test]
async fn restored_console_detached_lobby_keeps_its_own_deadline() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);
    let now = get_now_ms();
    let detached_at = now - 10 * 60_000;
    let lobbies = [None, Some(detached_at)].map(|detached_at| {
        let (id, pin, _) = registry
            .create_game(
                "offline-host".into(),
                Some("test-quiz".into()),
                "host".into(),
                None,
                false,
                serde_json::Value::Null,
                None,
            )
            .unwrap();
        let game = registry.get_game_by_id(&id).unwrap();
        let mut game = game.lock().unwrap();
        if detached_at.is_none() {
            game.add_player("player".into(), "client".into(), "Ada".into(), None)
                .unwrap();
        }
        game.console_detached_at_ms = detached_at;
        (id, pin)
    });
    snapshot::save_snapshot(&tokio::sync::RwLock::new(registry))
        .await
        .unwrap();

    let [(ordinary, _), (detached, pin)] = lobbies;
    let mut restarted = GameRegistry::new(&None, test_quiz()).await;
    restarted.load_snapshot().await;
    for entry in &mut restarted.empty_games {
        entry.marked_at_ms = now - 6 * 60_000;
    }
    let io = make_socket_io();
    restarted.cleanup_empty_games(&io);
    assert!(restarted.get_game_by_id(&ordinary).is_none());

    restarted.evict_stale_games(&io);
    let game = restarted
        .get_game_by_code(&pin)
        .expect("empty detached lobby keeps its PIN after restart");
    {
        let mut game = game.lock().unwrap();
        assert_eq!(game.game_id, detached);
        assert!(game.players.is_empty());
        assert_eq!(game.console_detached_at_ms, Some(detached_at));
        game.console_detached_at_ms = Some(now - 60 * 60_000);
    }
    restarted.evict_stale_games(&io);
    assert!(restarted.get_game_by_id(&detached).is_none());
    assert!(restarted.get_game_by_code(&pin).is_none());
}

/// Ada (red) and Ben (blue) in the first question. Ada answered correctly after
/// `answered_secs`, Ben did not. Then the server restarts, with the answer
/// window still `open` or already closed.
struct Restarted {
    _guard: ConfigPathGuard,
    game_id: String,
    tokens: [String; 2],
    ada_response_ms: i64,
    registry: SharedRegistry,
    plan: ResumePlan,
}

impl Restarted {
    async fn after(answered_secs: i64, open: bool, mode: ExperienceMode) -> Self {
        Self::after_with(answered_secs, open, mode, |_| {}).await
    }

    /// `before` changes the game while the answer window is still open.
    async fn after_with(
        answered_secs: i64,
        open: bool,
        mode: ExperienceMode,
        before: impl FnOnce(&mut Game),
    ) -> Self {
        let guard = ConfigPathGuard::acquire().unwrap();
        let mut quiz = test_quiz();
        quiz.questions[0].time = QUESTION_SECS as i32;
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        seed_quiz(&mut registry, "test-quiz", quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-host".into(),
                Some("test-quiz".into()),
                "host".into(),
                None,
                false,
                serde_json::Value::Null,
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let tokens = {
            let mut game = game_ref.lock().unwrap();
            let game = &mut *game;
            game.selected_modes.experience_mode = Some(mode);
            let tokens = ["ada", "ben"].map(|name| {
                game.add_player(format!("{name}-old"), name.into(), name.into(), None)
                    .unwrap()
                    .player_token
                    .unwrap()
            });
            for players in [&mut game.players, &mut game.engine.players] {
                players[0].team_id = Some("red".into());
                players[1].team_id = Some("blue".into());
            }
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            let now = get_now_ms() as i64;
            game.engine.set_clock_ms(now - answered_secs * 1000);
            game.engine.open_answers().unwrap();
            game.engine.set_clock_ms(now);
            game.engine
                .record_answer("ada", Some(1), None, None)
                .unwrap();
            let left_secs = if open {
                QUESTION_SECS - answered_secs
            } else {
                0
            };
            game.deadline_ms = now + left_secs * 1000;
            game.deadline_instant =
                Some(tokio::time::Instant::now() + Duration::from_secs(left_secs as u64));
            before(game);
            if !open {
                game.close_answer_window();
            }
            tokens
        };
        let (registry, plan) = restart(&Arc::new(tokio::sync::RwLock::new(registry))).await;
        Self {
            _guard: guard,
            game_id,
            tokens,
            ada_response_ms: answered_secs * 1000,
            registry,
            plan,
        }
    }

    /// Boot again from the snapshot after a change to it.
    async fn boot_from(&mut self, change: impl FnOnce(&mut serde_json::Value)) {
        let file = snapshot::snapshot_file();
        let mut stored: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        change(&mut stored["games"][0]);
        std::fs::write(&file, stored.to_string()).unwrap();
        (self.registry, self.plan) = boot().await;
    }

    /// Boot from the snapshot as the previous release wrote it.
    async fn boot_from_older_release(&mut self) {
        self.boot_from(|game| {
            let game = game.as_object_mut().unwrap();
            game.remove("answerWindow").expect("a current snapshot");
            game.remove("windowParticipants")
                .expect("a current snapshot");
        })
        .await;
    }

    async fn game(&self) -> Arc<Mutex<Game>> {
        let registry = self.registry.read().await;
        registry.get_game_by_id(&self.game_id).unwrap()
    }

    /// Both devices reconnect, then the lifecycle continues.
    async fn resume(&self) -> Resumed {
        self.resume_with(&[0, 1]).await
    }

    async fn reconnect(&self, clients: &[PollingSocketClient], index: usize) {
        clients[index]
            .emit(
                constants::player::RECONNECT,
                serde_json::json!({ "gameId": self.game_id, "playerToken": self.tokens[index] }),
            )
            .await;
        socket_events_until(&clients[index], constants::game::TOTAL_PLAYERS).await;
    }

    /// Only the `devices` are back before the lifecycle continues.
    async fn resume_with(&self, devices: &[usize]) -> Resumed {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        for (index, name) in ["ada", "ben"].into_iter().enumerate() {
            crate::socket::player::register(
                &sockets[index],
                finale_test_context(&self.registry, &io, name),
            );
        }
        for index in devices {
            self.reconnect(&clients, *index).await;
        }
        let lifecycle = tokio::spawn(resume_game_lifecycle(
            io,
            Arc::clone(&self.registry),
            self.plan.clone(),
        ));
        let resumed = Resumed {
            clients,
            tasks: [lifecycle, server],
        };
        wait_until(&self.game().await, "answer phase", |game| {
            game.engine.phase == GamePhase::SelectAnswer
        })
        .await;
        resumed
    }
}

struct Resumed {
    clients: Vec<PollingSocketClient>,
    tasks: [tokio::task::JoinHandle<()>; 2],
}

impl Drop for Resumed {
    fn drop(&mut self) {
        self.tasks.iter().for_each(|task| task.abort());
    }
}

async fn wait_until(game: &Arc<Mutex<Game>>, what: &str, reached: impl Fn(&Game) -> bool) {
    tokio::time::timeout(Duration::from_secs(5), async {
        while !reached(&game.lock().unwrap()) {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("the game never reached: {what}"));
}

fn status<'a>(
    events: &'a [(String, serde_json::Value)],
    name: &str,
) -> Option<&'a serde_json::Value> {
    events.iter().find_map(|(event, payload)| {
        (event == constants::game::STATUS && payload["name"] == name).then_some(&payload["data"])
    })
}

/// The time Ben has left, from what his device got up to the first countdown
/// second.
async fn time_left_for_ben(resumed: &Resumed) -> i64 {
    let ben = socket_events_until(&resumed.clients[1], constants::game::COOLDOWN).await;
    let open = status(&ben, "SELECT_ANSWER").expect("Ben gets the open question");
    assert!(open.get("timeLimit").is_none(), "timed question");
    open["answerDeadlineAtServerMs"].as_i64().unwrap() - open["serverNowMs"].as_i64().unwrap()
}

/// Ben answers after the restart. Both answers count once, Ada's as the first.
async fn ben_answers_and_both_score(restarted: &Restarted, resumed: &Resumed) {
    let game_ref = restarted.game().await;
    resumed.clients[1]
        .emit(
            constants::player::SELECTED_ANSWER,
            serde_json::json!({
                "gameId": restarted.game_id,
                "data": { "answerKey": 1, "playerToken": restarted.tokens[1], "questionIndex": 0 }
            }),
        )
        .await;
    // Everyone has answered, which ends the question.
    wait_until(&game_ref, "result", |game| {
        game.engine.phase == GamePhase::ShowResult
    })
    .await;

    let game = game_ref.lock().unwrap();
    let ada = game.engine.result_for("ada").unwrap();
    let ben = game.engine.result_for("ben").unwrap();
    assert!(ada.correct && ada.first_correct, "{ada:?}");
    assert_eq!(ada.response_time_ms, restarted.ada_response_ms);
    assert!(ben.correct && !ben.first_correct, "{ben:?}");
    assert!(ben.response_time_ms >= ada.response_time_ms, "{ben:?}");
    assert!(ada.points > ben.points && ben.points > 0, "{ada:?} {ben:?}");
    assert_eq!(game.engine.recap_stats["ada"].answered, 1);
    assert_eq!(game.engine.questions_history.len(), 1);
}

#[tokio::test]
async fn r92a_reopening_a_snapshot_keeps_the_hosts_time_extension() {
    let restarted = Restarted::after_with(12, true, ExperienceMode::Classic, |game| {
        game.shift_deadline(10);
    })
    .await;
    let resumed = restarted.resume().await;
    ben_answers_and_both_score(&restarted, &resumed).await;
    let game = restarted.game().await;
    assert_eq!(
        game.lock()
            .unwrap()
            .engine
            .result_for("ada")
            .unwrap()
            .points,
        800
    );
}

async fn wager(restarted: &Restarted, resumed: &Resumed, index: usize) {
    resumed.clients[index]
        .emit(
            constants::player::SELECT_CONFIDENCE,
            serde_json::json!({
                "gameId": restarted.game_id, "playerToken": restarted.tokens[index], "confidence": "low"
            }),
        )
        .await;
}

async fn reopened_pyramid_after_adas_wager() -> (Restarted, Resumed) {
    let restarted = Restarted::after(12, true, ExperienceMode::PyramidClimb).await;
    let resumed = restarted.resume_with(&[0]).await;
    let game_ref = restarted.game().await;
    wager(&restarted, &resumed, 0).await;
    wait_until(&game_ref, "Ada's wager", |game| {
        game.pyramid_confidence_votes.contains_key("ada")
    })
    .await;
    (restarted, resumed)
}

#[tokio::test]
async fn reopened_pyramid_waits_for_the_missing_answer_after_adas_wager() {
    let (restarted, resumed) = reopened_pyramid_after_adas_wager().await;
    let game_ref = restarted.game().await;
    // An early reveal would have run on the next countdown tick.
    tokio::time::pause();
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert!(game_ref.lock().unwrap().answer_window_open());
    tokio::time::resume();
    restarted.reconnect(&resumed.clients, 1).await;
    let ben_wagers = async {
        wait_until(&game_ref, "Ben's answer", |game| {
            game.engine.current_answers.contains_key("ben")
        })
        .await;
        wager(&restarted, &resumed, 1).await;
    };
    tokio::join!(ben_answers_and_both_score(&restarted, &resumed), ben_wagers);
}

#[tokio::test]
async fn reopened_pyramid_can_finish_after_grace_if_ben_never_returns() {
    let (restarted, _resumed) = reopened_pyramid_after_adas_wager().await;
    let game_ref = restarted.game().await;
    tokio::time::pause();
    tokio::time::sleep(Duration::from_secs(9)).await;
    assert!(game_ref.lock().unwrap().answer_window_open());
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!(game_ref.lock().unwrap().engine.phase, GamePhase::ShowResult);
}

#[tokio::test]
async fn a_confirmed_answer_counts_exactly_once_after_a_restart() {
    let restarted = Restarted::after_with(12, true, ExperienceMode::Classic, |game| {
        game.selected_modes.time_limit = Some(true);
        game.selected_modes.team_count = Some(2);
    })
    .await;
    let resumed = restarted.resume().await;

    let left = time_left_for_ben(&resumed).await;
    assert!((16_000..=18_000).contains(&left), "{left} ms left");
    let ada = socket_events_until(&resumed.clients[0], constants::game::COOLDOWN).await;
    assert!(status(&ada, "SELECT_ANSWER").is_none(), "{ada:?}");
    let wait = status(&ada, "WAIT").expect("Ada waits");
    assert_eq!(wait["text"], "game:waitingForAnswers");
    assert_eq!(wait["teamCount"], 2);
    ben_answers_and_both_score(&restarted, &resumed).await;
}

#[tokio::test]
async fn wp1369_legacy_stage_ten_snapshot_keeps_the_open_question() {
    let restarted = Restarted::after_with(12, true, ExperienceMode::FlowerBattle, |game| {
        // The previous release still opened questions after a plant reached stage 10.
        game.flower_battle_effects.set_stage("blue", 10);
    })
    .await;
    let resumed = restarted.resume().await;
    resumed.clients[1]
        .emit(
            constants::player::SELECTED_ANSWER,
            serde_json::json!({
                "gameId": restarted.game_id,
                "data": { "answerKey": 0, "playerToken": restarted.tokens[1], "questionIndex": 0 }
            }),
        )
        .await;

    let game = restarted.game().await;
    wait_until(&game, "scored flower round", |game| {
        !game.engine.questions_history.is_empty()
    })
    .await;
    let game = game.lock().unwrap();
    assert_eq!(game.engine.phase, GamePhase::ShowResult);
    assert!(!game.finish_broadcast_done);
    assert_eq!(game.engine.questions_history.len(), 1);
    assert!(game.engine.result_for("ada").unwrap().correct);
    assert!(!game.engine.result_for("ben").unwrap().correct);
    assert_eq!(game.flower_battle_effects.stage_of("blue"), 10);
    assert!(game.flower_battle_winner_team_ids.is_none());
}

#[tokio::test]
async fn wp1369_legacy_stage_ten_snapshot_opens_the_next_question() {
    for phase in [
        GamePhase::ShowResult,
        GamePhase::ShowRoundRecap,
        GamePhase::ShowLeaderboard,
    ] {
        let restarted = Restarted::after_with(12, true, ExperienceMode::FlowerBattle, |game| {
            game.engine.reveal(game.engine.scoring_mode).unwrap();
            assert!(game.engine.quiz.questions.len() > 1);
            for player in &mut game.engine.players {
                player.points = 500;
            }
            game.flower_battle_effects.set_stage("blue", 10);
            game.flower_battle_effects.set_stage("red", 10);
            game.engine.phase = phase;
        })
        .await;
        assert!(!restarted.plan.finish_now, "snapshot saved in {phase:?}");
        assert_eq!(restarted.plan.start_index, 1);

        let _resumed = restarted.resume().await;
        let game = restarted.game().await;
        let game = game.lock().unwrap();
        assert!(!game.finish_broadcast_done);
        assert_eq!(game.engine.current_question_index, 1);
        assert_eq!(game.engine.questions_history.len(), 1);
        assert!(game
            .engine
            .players
            .iter()
            .all(|player| player.points == 500));
        assert_eq!(game.flower_battle_effects.stage_of("blue"), 10);
        assert_eq!(game.flower_battle_effects.stage_of("red"), 10);
        assert!(game.flower_battle_winner_team_ids.is_none());
    }
}

/// The extra time is time to answer. It neither beats Ada's answer nor is it too
/// late to score.
#[tokio::test]
async fn a_question_interrupted_at_the_last_second_leaves_time_to_answer() {
    let restarted = Restarted::after(QUESTION_SECS - 1, true, ExperienceMode::Classic).await;
    let resumed = restarted.resume().await;
    assert_eq!(time_left_for_ben(&resumed).await, 10_000);
    ben_answers_and_both_score(&restarted, &resumed).await;
}

/// The first snapshot after a boot is written at once, the question opens two
/// seconds later. Another restart in between must not skip it.
#[tokio::test]
async fn a_second_restart_before_the_question_reopens_keeps_the_answer() {
    let mut restarted = Restarted::after(12, true, ExperienceMode::Classic).await;
    let first_plan = restarted.plan.clone();
    (restarted.registry, restarted.plan) = restart(&restarted.registry).await;
    assert_eq!(restarted.plan, first_plan);

    let resumed = restarted.resume().await;
    let left = time_left_for_ben(&resumed).await;
    assert!((16_000..=18_000).contains(&left), "{left} ms left");
    ben_answers_and_both_score(&restarted, &resumed).await;
}

/// Another restart during the extra time. What is left of it does not count as
/// response time either, or an answer in time would score nothing.
#[tokio::test]
async fn a_second_restart_during_the_extra_time_keeps_answers_in_time() {
    let mut restarted = Restarted::after(QUESTION_SECS - 1, true, ExperienceMode::Classic).await;
    drop(restarted.resume().await);
    (restarted.registry, restarted.plan) = restart(&restarted.registry).await;

    let resumed = restarted.resume().await;
    assert_eq!(time_left_for_ben(&resumed).await, 10_000);
    tokio::time::sleep(Duration::from_secs(2)).await;
    ben_answers_and_both_score(&restarted, &resumed).await;
}

/// FlowerBattle holds the phase for a target vote after the time is up. A restart
/// then must not open the question again, where every answer would score nothing.
#[tokio::test]
async fn a_restart_after_the_time_was_up_goes_to_the_result() {
    let restarted = Restarted::after(12, false, ExperienceMode::FlowerBattle).await;
    let resumed = restarted.resume().await;
    let game_ref = restarted.game().await;
    wait_until(&game_ref, "wait for the devices", |game| {
        game.cooldown_abort.is_some()
    })
    .await;
    // The host skips the wait.
    request_abort(&game_ref, GamePhase::SelectAnswer);
    wait_until(&game_ref, "growth", |game| {
        let growth = &game.flower_battle_effects.growth_stage;
        growth.get("red").is_some_and(|stage| *stage > 0)
    })
    .await;

    let ben = resumed.clients[1].poll_events().await;
    assert!(status(&ben, "SHOW_PREPARED").is_none(), "{ben:?}");
    let game = game_ref.lock().unwrap();
    let ada = game.engine.result_for("ada").unwrap();
    assert!(ada.correct && ada.points > 0, "{ada:?}");
    assert_eq!(ada.response_time_ms, restarted.ada_response_ms);
    assert!(!game.engine.result_for("ben").unwrap().answered);
}

/// Whoever was there when the time was up counts for the team, and nobody else:
/// Ada, although her device only comes back after the result, but not her
/// teammate Ben, who was offline then and is back before the result.
#[tokio::test]
async fn reconnects_after_the_time_was_up_do_not_change_the_team_growth() {
    for older_release in [false, true] {
        let mut restarted =
            Restarted::after_with(12, false, ExperienceMode::FlowerBattle, |game| {
                for players in [&mut game.players, &mut game.engine.players] {
                    players[1].team_id = Some("red".into());
                    players[1].connected = false;
                }
            })
            .await;
        if older_release {
            restarted.boot_from_older_release().await;
        } else {
            // A second restart during the wait still knows who was there.
            (restarted.registry, restarted.plan) = restart(&restarted.registry).await;
        }
        let resumed = restarted.resume_with(&[1]).await;
        let game_ref = restarted.game().await;
        wait_until(&game_ref, "wait for the devices", |game| {
            game.cooldown_abort.is_some()
        })
        .await;
        request_abort(&game_ref, GamePhase::SelectAnswer);
        wait_until(&game_ref, "the round tick", |game| {
            game.flower_battle_sun_points.contains_key("red")
        })
        .await;
        {
            let game = game_ref.lock().unwrap();
            assert!(!game.players[0].connected && game.players[1].connected);
        }
        restarted.reconnect(&resumed.clients, 0).await;

        let game = game_ref.lock().unwrap();
        assert!(game.engine.players[0].connected);
        assert!(game.engine.result_for("ada").unwrap().points > 0);
        // Ada's ratio alone is 0.8. With Ben it would be 0.4, too little to grow.
        assert_eq!(game.flower_battle_effects.growth_stage["red"], 2);
    }
}

#[tokio::test]
async fn restart_keeps_the_target_vote_open_only_for_its_remaining_time() {
    use razzoozle_engine::flower_battle::{VoteChoice, VoteState, OPTION_ACID_RAIN};

    let restarted = Restarted::after_with(12, false, ExperienceMode::FlowerBattle, |game| {
        let now = get_now_ms() as i64;
        let mut vote = VoteState::new_target(
            now + 3000,
            7,
            vec!["blue".into()],
            "red",
            Default::default(),
            OPTION_ACID_RAIN,
        );
        vote.vote("ada", VoteChoice::TargetTeam("blue".into()), now)
            .unwrap();
        game.flower_battle_votes.insert("red".into(), vote);
    })
    .await;
    let _resumed = restarted.resume().await;
    let game_ref = restarted.game().await;
    wait_until(&game_ref, "target wait", |game| {
        game.cooldown_abort.is_some()
    })
    .await;
    tokio::time::pause();
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(
        game_ref.lock().unwrap().engine.phase,
        GamePhase::SelectAnswer
    );
    tokio::time::sleep(Duration::from_secs(3)).await;
    let game = game_ref.lock().unwrap();
    assert_eq!(game.engine.phase, GamePhase::ShowResult);
    assert_eq!(
        game.flower_battle_previous_attacker["blue"].as_deref(),
        Some("red")
    );
    assert!(game.flower_battle_votes.is_empty());
}

#[tokio::test]
async fn reopened_flower_battle_counts_only_teammates_present_before_the_target_vote() {
    use razzoozle_engine::flower_battle::{VoteChoice, VoteKind, VoteState, OPTION_ACID_RAIN};

    let restarted = Restarted::after_with(12, true, ExperienceMode::FlowerBattle, |game| {
        game.add_player("cy-old".into(), "cy".into(), "Cy".into(), None)
            .unwrap();
        for players in [&mut game.players, &mut game.engine.players] {
            players[1].team_id = Some("red".into());
            players[2].team_id = Some("blue".into());
        }
    })
    .await;
    let resumed = restarted.resume_with(&[0]).await;
    let game_ref = restarted.game().await;
    let mut vote = VoteState::new_powerup(1_000, 1, vec![OPTION_ACID_RAIN.into()], "red");
    vote.vote("ada", VoteChoice::PowerupOption(0), 500).unwrap();
    game_ref
        .lock()
        .unwrap()
        .flower_battle_votes
        .insert("red".into(), vote);
    request_abort(&game_ref, GamePhase::SelectAnswer);
    wait_until(&game_ref, "target vote", |game| {
        game.flower_battle_votes["red"].kind == VoteKind::Target && !game.answer_window_open()
    })
    .await;
    restarted.reconnect(&resumed.clients, 1).await;
    assert!(game_ref.lock().unwrap().engine.players[1].connected);

    tokio::time::pause();
    tokio::time::sleep(Duration::from_secs(13)).await;
    let game = game_ref.lock().unwrap();
    assert_eq!(game.engine.phase, GamePhase::ShowResult);
    // Ada alone earns two stages. Counting Ben's missing answer would give zero.
    assert_eq!(game.flower_battle_effects.stage_of("red"), 2);
}

/// The update itself is a restart: the previous release saved the answers and the
/// deadline, but no answer window.
#[tokio::test]
async fn a_snapshot_of_the_previous_release_keeps_the_confirmed_answer() {
    let mut restarted = Restarted::after(12, true, ExperienceMode::Classic).await;
    restarted.boot_from_older_release().await;
    let resumed = restarted.resume().await;
    let left = time_left_for_ben(&resumed).await;
    assert!((16_000..=18_000).contains(&left), "{left} ms left");
    ben_answers_and_both_score(&restarted, &resumed).await;
}

/// The host had cut the time by ten seconds. That moved the deadline, but not the
/// start the response times count from.
#[tokio::test]
async fn a_shortened_question_of_the_previous_release_keeps_its_response_times() {
    let mut restarted = Restarted::after(12, true, ExperienceMode::Classic).await;
    let resumed = restarted.resume().await;
    restarted.game().await.lock().unwrap().shift_deadline(-10);
    tokio::time::sleep(Duration::from_secs(1)).await;
    drop(resumed);
    snapshot::save_snapshot(&restarted.registry).await.unwrap();
    restarted.boot_from_older_release().await;

    let resumed = restarted.resume().await;
    ben_answers_and_both_score(&restarted, &resumed).await;
    let game_ref = restarted.game().await;
    let game = game_ref.lock().unwrap();
    let ben_ms = game.engine.result_for("ben").unwrap().response_time_ms;
    assert!((13_000..=15_000).contains(&ben_ms), "{ben_ms} ms");
}

/// Snapshots from before photos had a limit hold larger ones.
#[tokio::test]
async fn oversized_avatars_of_an_old_snapshot_reach_no_device() {
    let mut restarted = Restarted::after(12, true, ExperienceMode::Classic).await;
    let photo = format!("data:image/jpeg;base64,{}", "A".repeat(AVATAR_MAX_CHARS));
    let small = "dicebear:adventurer:ben";
    restarted
        .boot_from(|game| {
            game["players"][0]["avatar"] = serde_json::json!(photo);
            game["players"][1]["avatar"] = serde_json::json!(small);
            let leaderboard = serde_json::json!({
                "name": "SHOW_LEADERBOARD",
                "data": {
                    "oldLeaderboard": game["players"],
                    "leaderboard": game["players"],
                    "roundRecap": [{ "key": "fastest_finger", "winnerName": "Ada", "winnerAvatar": photo }],
                },
            });
            game["lastManagerStatus"] = leaderboard.clone();
            game["lastDisplayStatus"] = leaderboard;
        })
        .await;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    crate::socket::player::register(
        &sockets[0],
        finale_test_context(&restarted.registry, &io, "ada"),
    );
    clients[0]
        .emit(
            constants::player::RECONNECT,
            serde_json::json!({ "gameId": restarted.game_id, "playerToken": restarted.tokens[0] }),
        )
        .await;
    let mut wire = socket_events_until(&clients[0], constants::game::TOTAL_PLAYERS).await;
    let game_ref = restarted.game().await;
    crate::socket::status_emit::complete_manager_reconnect(&sockets[1], &game_ref, true, true);
    wire.extend(socket_events_until(&clients[1], constants::game::STATUS).await);
    server.abort();
    assert!(status(&wire, "SHOW_LEADERBOARD").is_some());
    for (event, payload) in &wire {
        assert!(
            !payload.to_string().contains(&photo),
            "{event} carries the oversized photo"
        );
    }

    let game = game_ref.lock().unwrap();
    assert_eq!(game.players[1].avatar.as_deref(), Some(small));
    assert!(game.engine.players[0].avatar.is_none());
    // Neither a player copy nor a stored status brings it back.
    let saved = snapshot::game_to_snapshot(&game).to_string();
    assert!(!saved.contains(&photo));
}
