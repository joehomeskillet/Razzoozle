//! A restart in the middle of a game, from the snapshot file to the sockets.
use super::*;
use crate::socket::lifecycle::{request_abort, resume_game_lifecycle};
use crate::state::snapshot::ResumePlan;
use std::time::Duration;

const QUESTION_SECS: i64 = 30;

/// The server crashes `elapsed_secs` into the first question, right after Ada has
/// seen her answer confirmed and before the next snapshot. Ben had not answered.
struct InterruptedQuestion {
    _guard: ConfigPathGuard,
    game_id: String,
    tokens: [String; 2],
    /// What the server recorded for Ada before the restart.
    ada_response_ms: i64,
    registry: Arc<tokio::sync::RwLock<GameRegistry>>,
    plan: ResumePlan,
}

impl InterruptedQuestion {
    async fn at(elapsed_secs: i64) -> Self {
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
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(1).await;
        let tokens = {
            let mut game = game_ref.lock().unwrap();
            let tokens = [
                ("ada", sockets[0].id.to_string()),
                ("ben", "ben-old".into()),
            ]
            .map(|(name, socket_id)| {
                game.add_player(socket_id, name.into(), name.into(), None)
                    .unwrap()
                    .player_token
                    .unwrap()
            });
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            let opened_at = get_now_ms() as i64 - elapsed_secs * 1000;
            game.engine.set_clock_ms(opened_at);
            game.engine.open_answers().unwrap();
            game.question_start_at_server_ms = opened_at;
            game.deadline_ms = opened_at + QUESTION_SECS * 1000;
            game.deadline_instant = Some(
                tokio::time::Instant::now()
                    + Duration::from_secs((QUESTION_SECS - elapsed_secs) as u64),
            );
            tokens
        };
        let registry = Arc::new(tokio::sync::RwLock::new(registry));
        snapshot::save_snapshot(&registry).await.unwrap();
        crate::socket::player::register(&sockets[0], finale_test_context(&registry, &io, "ada"));
        answer(&clients[0], &game_id, &tokens[0]).await;
        let confirmed = socket_events_until(&clients[0], constants::game::STATUS).await;
        assert_eq!(
            event_payload(&confirmed, constants::game::STATUS).unwrap()["name"],
            "WAIT"
        );
        let ada_response_ms =
            game_ref.lock().unwrap().engine.current_answers["ada"].response_time_ms;
        assert!(ada_response_ms >= elapsed_secs * 1000);

        let (registry, plan) = boot().await;
        server.abort();
        Self {
            _guard: guard,
            game_id,
            tokens,
            ada_response_ms,
            registry,
            plan,
        }
    }

    async fn game(&self) -> Arc<Mutex<Game>> {
        let registry = self.registry.read().await;
        registry.get_game_by_id(&self.game_id).unwrap()
    }

    /// Both devices reconnect, then the restarted server opens the question.
    async fn reopen(&self) -> Reopened {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        for (index, name) in ["ada", "ben"].into_iter().enumerate() {
            crate::socket::player::register(
                &sockets[index],
                finale_test_context(&self.registry, &io, name),
            );
            clients[index]
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({ "gameId": self.game_id, "playerToken": self.tokens[index] }),
                )
                .await;
            socket_events_until(&clients[index], constants::game::TOTAL_PLAYERS).await;
        }
        let lifecycle = tokio::spawn(resume_game_lifecycle(
            io,
            Arc::clone(&self.registry),
            self.plan.clone(),
        ));
        let reopened = Reopened {
            clients,
            lifecycle,
            server,
        };
        wait_for_phase(&self.game().await, GamePhase::SelectAnswer).await;
        reopened
    }
}

struct Reopened {
    clients: Vec<PollingSocketClient>,
    lifecycle: tokio::task::JoinHandle<()>,
    server: tokio::task::JoinHandle<()>,
}

impl Drop for Reopened {
    fn drop(&mut self) {
        self.lifecycle.abort();
        self.server.abort();
    }
}

/// Stop with a snapshot and boot from it, as `main` does.
async fn restart(
    registry: &tokio::sync::RwLock<GameRegistry>,
) -> (Arc<tokio::sync::RwLock<GameRegistry>>, ResumePlan) {
    snapshot::save_snapshot(registry).await.unwrap();
    boot().await
}

/// Boot from what the last process left on disk.
async fn boot() -> (Arc<tokio::sync::RwLock<GameRegistry>>, ResumePlan) {
    let mut restarted = GameRegistry::new(&None, test_quiz()).await;
    let plan = restarted.load_snapshot().await.pop().expect("resume plan");
    (Arc::new(tokio::sync::RwLock::new(restarted)), plan)
}

async fn answer(client: &PollingSocketClient, game_id: &str, token: &str) {
    client
        .emit(
            constants::player::SELECTED_ANSWER,
            serde_json::json!({
                "gameId": game_id,
                "data": { "answerKey": 1, "playerToken": token, "questionIndex": 0 }
            }),
        )
        .await;
}

async fn wait_for_phase(game: &Arc<Mutex<Game>>, phase: GamePhase) {
    tokio::time::timeout(Duration::from_secs(10), async {
        while game.lock().unwrap().engine.phase != phase {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("the game never reached {phase:?}"));
}

fn status<'a>(
    events: &'a [(String, serde_json::Value)],
    name: &str,
) -> Option<&'a serde_json::Value> {
    events.iter().find_map(|(event, payload)| {
        (event == constants::game::STATUS && payload["name"] == name).then_some(&payload["data"])
    })
}

/// Everything the device received up to the first countdown second, which
/// follows the answer screen.
async fn opening_of(client: &PollingSocketClient) -> Vec<(String, serde_json::Value)> {
    socket_events_until(client, constants::game::COOLDOWN).await
}

async fn wait_for_answer(game: &Arc<Mutex<Game>>, client_id: &str) {
    tokio::time::timeout(Duration::from_secs(5), async {
        while !game
            .lock()
            .unwrap()
            .engine
            .current_answers
            .contains_key(client_id)
        {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("the answer of {client_id} never arrived"));
}

/// Nothing here writes a snapshot by hand: the real round has to leave enough on
/// disk for the answers it confirmed.
#[tokio::test]
async fn a_crash_right_after_the_confirmation_loses_no_answer() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz);
    let (game_id, _, _) = registry
        .create_game(
            "offline-host".into(),
            Some("test-quiz".into()),
            "host".into(),
            None,
            false,
            serde_json::json!({"enabled": true}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let registry = Arc::new(tokio::sync::RwLock::new(registry));
    let mut tokens = Vec::new();
    for (socket, name) in sockets.iter().zip(["ben", "ada"]) {
        let mut game = game_ref.lock().unwrap();
        game.low_latency = true;
        let player = game
            .add_player(socket.id.to_string(), name.into(), name.into(), None)
            .unwrap();
        tokens.push(player.player_token.unwrap());
        crate::socket::player::register(socket, finale_test_context(&registry, &io, name));
    }
    game_ref.lock().unwrap().engine.start().unwrap();
    let lifecycle = tokio::spawn(resume_game_lifecycle(
        io,
        Arc::clone(&registry),
        ResumePlan {
            game_id: game_id.clone(),
            start_index: 0,
            finish_now: false,
        },
    ));
    wait_for_phase(&game_ref, GamePhase::SelectAnswer).await;
    for (client, token) in clients.iter().zip(&tokens) {
        answer(client, &game_id, token).await;
        let confirmed = socket_events_until(client, constants::player::ANSWER_ACK).await;
        assert!(status(&confirmed, "WAIT").is_some(), "{confirmed:?}");
    }
    // Aborted in the same breath: the round must not get to save anything more.
    lifecycle.abort();
    server.abort();
    let before = game_ref.lock().unwrap().engine.clone();
    assert_eq!(before.answer_order, ["ben", "ada"]);

    let (restarted, plan) = boot().await;
    assert_eq!((plan.start_index, plan.finish_now), (0, false));
    let restarted = restarted.read().await.get_game_by_id(&game_id).unwrap();
    let restarted = restarted.lock().unwrap();
    assert_eq!(restarted.engine.current_answers, before.current_answers);
    assert_eq!(restarted.engine.answer_order, before.answer_order);
}

#[tokio::test]
async fn a_confirmed_answer_counts_exactly_once_after_a_restart() {
    let question = InterruptedQuestion::at(12).await;
    let reopened = question.reopen().await;
    let game_ref = question.game().await;

    answer(&reopened.clients[1], &question.game_id, &question.tokens[1]).await;
    wait_for_answer(&game_ref, "ben").await;
    request_abort(&game_ref, GamePhase::SelectAnswer);
    wait_for_phase(&game_ref, GamePhase::ShowResult).await;

    let game = game_ref.lock().unwrap();
    let ada = game.engine.result_for("ada").unwrap();
    let ben = game.engine.result_for("ben").unwrap();
    assert!(ada.answered && ada.correct, "{ada:?}");
    assert_eq!(ada.response_time_ms, question.ada_response_ms);
    assert!(ada.first_correct, "Ada answered before Ben");
    assert!(ben.answered && ben.correct && !ben.first_correct, "{ben:?}");
    assert!(
        ben.response_time_ms > ada.response_time_ms,
        "the restart must not make Ben the faster one: {ben:?}"
    );
    let scored = game
        .engine
        .players
        .iter()
        .find(|player| player.client_id == "ada")
        .unwrap();
    assert_eq!(scored.points, ada.points);
    assert!(ada.points > ben.points && ben.points > 0);
    assert_eq!(game.engine.recap_stats["ada"].answered, 1);
    assert_eq!(game.engine.questions_history.len(), 1);
}

#[tokio::test]
async fn a_reopened_question_keeps_the_time_left_and_the_answered_player_waits() {
    let question = InterruptedQuestion::at(12).await;
    let reopened = question.reopen().await;

    let ben = opening_of(&reopened.clients[1]).await;
    let open = status(&ben, "SELECT_ANSWER").expect("Ben gets the open question");
    let left =
        open["answerDeadlineAtServerMs"].as_i64().unwrap() - open["serverNowMs"].as_i64().unwrap();
    assert!((16_000..=18_000).contains(&left), "{left} ms left");
    let shown =
        open["serverNowMs"].as_i64().unwrap() - open["questionStartAtServerMs"].as_i64().unwrap();
    assert!((12_000..=14_000).contains(&shown), "{shown} ms shown");

    let ada = opening_of(&reopened.clients[0]).await;
    assert!(status(&ada, "SELECT_ANSWER").is_none(), "{ada:?}");
    assert_eq!(
        status(&ada, "WAIT").expect("Ada waits")["text"],
        "game:waitingForAnswers"
    );
}

/// A device needs several seconds to come back. Whoever had one second left
/// gets time to answer, and the answer still scores, but the extra time does not
/// make it worth more than the one Ada gave before the crash.
#[tokio::test]
async fn a_question_interrupted_at_the_last_second_leaves_time_to_answer() {
    let question = InterruptedQuestion::at(QUESTION_SECS - 1).await;
    let reopened = question.reopen().await;
    let game_ref = question.game().await;

    let ben = opening_of(&reopened.clients[1]).await;
    let open = status(&ben, "SELECT_ANSWER").expect("Ben gets the open question");
    let left =
        open["answerDeadlineAtServerMs"].as_i64().unwrap() - open["serverNowMs"].as_i64().unwrap();
    assert_eq!(left, 10_000);

    tokio::time::sleep(Duration::from_secs(2)).await;
    answer(&reopened.clients[1], &question.game_id, &question.tokens[1]).await;
    wait_for_phase(&game_ref, GamePhase::ShowResult).await;
    let game = game_ref.lock().unwrap();
    let ada = game.engine.result_for("ada").unwrap();
    let ben = game.engine.result_for("ben").unwrap();
    assert!(ada.correct && ben.correct);
    assert!(ben.response_time_ms >= ada.response_time_ms, "{ben:?}");
    assert!(ada.points > ben.points && ben.points > 0, "{ada:?} {ben:?}");
}

/// Snapshots from before `answerWindow` have the deadline and the time they were
/// saved. Without those, the last recorded answer tells how far the question was.
#[tokio::test]
async fn an_older_snapshot_does_not_restart_the_scoring_clock() {
    for has_deadline in [true, false] {
        let mut question = InterruptedQuestion::at(12).await;
        snapshot::save_snapshot(&question.registry).await.unwrap();
        let file = snapshot::snapshot_file();
        let mut stored: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        let saved_at = stored["savedAt"].as_i64().unwrap();
        let game = stored["games"][0].as_object_mut().unwrap();
        game.remove("answerWindow").expect("the current format");
        if has_deadline {
            // Saved three seconds after Ada's answer.
            game["answerDeadlineAtServerMs"] = serde_json::json!(saved_at + 15_000);
        } else {
            game.remove("answerDeadlineAtServerMs");
        }
        std::fs::write(&file, stored.to_string()).unwrap();
        (question.registry, question.plan) = boot().await;

        let reopened = question.reopen().await;
        let game_ref = question.game().await;
        answer(&reopened.clients[1], &question.game_id, &question.tokens[1]).await;
        wait_for_answer(&game_ref, "ben").await;
        request_abort(&game_ref, GamePhase::SelectAnswer);
        wait_for_phase(&game_ref, GamePhase::ShowResult).await;

        let game = game_ref.lock().unwrap();
        let ada = game.engine.result_for("ada").unwrap();
        let ben = game.engine.result_for("ben").unwrap();
        let expected = if has_deadline { 15_000 } else { 12_000 };
        assert!(
            (expected..expected + 3_000).contains(&ben.response_time_ms),
            "{ben:?}"
        );
        assert!(ada.points > ben.points && ben.points > 0, "{ada:?} {ben:?}");
    }
}

/// The first snapshot after a boot is written at once, the next question opens
/// two seconds later. A second crash in between must not skip the question.
#[tokio::test]
async fn a_second_restart_before_the_question_reopens_keeps_the_answer() {
    let mut question = InterruptedQuestion::at(12).await;
    let (registry, plan) = restart(&question.registry).await;
    assert_eq!(plan, question.plan);
    question.registry = registry;

    let lifecycle = tokio::spawn(resume_game_lifecycle(
        make_socket_io(),
        Arc::clone(&question.registry),
        plan,
    ));
    wait_for_phase(&question.game().await, GamePhase::ShowQuestion).await;
    let (registry, plan) = restart(&question.registry).await;
    lifecycle.abort();
    assert_eq!(plan, question.plan);
    question.registry = registry;

    let reopened = question.reopen().await;
    let ben = opening_of(&reopened.clients[1]).await;
    let open = status(&ben, "SELECT_ANSWER").expect("Ben gets the open question");
    let left =
        open["answerDeadlineAtServerMs"].as_i64().unwrap() - open["serverNowMs"].as_i64().unwrap();
    assert!((16_000..=18_000).contains(&left), "{left} ms left");
    let game_ref = question.game().await;
    let game = game_ref.lock().unwrap();
    assert_eq!(
        game.engine.current_answers["ada"].response_time_ms,
        question.ada_response_ms
    );
    assert_eq!(game.engine.answer_order, ["ada"]);
}

#[tokio::test]
async fn oversized_avatars_of_an_old_snapshot_reach_no_device() {
    let _guard = ConfigPathGuard::acquire().unwrap();
    let quiz = test_quiz();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    seed_quiz(&mut registry, "test-quiz", quiz.clone());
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
    let small = "dicebear:adventurer:ben";
    let ada_token = {
        let game = registry.get_game_by_id(&game_id).unwrap();
        let mut game = game.lock().unwrap();
        game.selected_modes.team_mode = Some(true);
        game.add_player(
            "ben-old".into(),
            "ben".into(),
            "Ben".into(),
            Some(small.into()),
        )
        .unwrap();
        game.add_player("ada-old".into(), "ada".into(), "Ada".into(), None)
            .unwrap()
            .player_token
            .unwrap()
    };
    snapshot::save_snapshot(&tokio::sync::RwLock::new(registry))
        .await
        .unwrap();

    // Written before photos had a limit.
    let photo = format!("data:image/jpeg;base64,{}", "A".repeat(AVATAR_MAX_CHARS));
    let file = snapshot::snapshot_file();
    let mut stored: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    let game = &mut stored["games"][0];
    game["players"][1]["avatar"] = serde_json::json!(photo);
    let leaderboard = serde_json::json!({
        "name": "SHOW_LEADERBOARD",
        "data": {
            "oldLeaderboard": game["players"],
            "leaderboard": game["players"],
            "roundRecap": [{
                "key": "fastest_finger",
                "winnerName": "Ada",
                "winnerAvatar": photo,
            }],
        },
    });
    game["lastManagerStatus"] = leaderboard.clone();
    game["lastDisplayStatus"] = leaderboard;
    std::fs::write(&file, stored.to_string()).unwrap();

    let mut restarted = GameRegistry::new(&None, quiz).await;
    restarted.load_snapshot().await;
    let game_ref = restarted.get_game_by_id(&game_id).unwrap();
    let restarted = Arc::new(tokio::sync::RwLock::new(restarted));
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    crate::socket::player::register(&sockets[0], finale_test_context(&restarted, &io, "ada"));

    clients[0]
        .emit(
            constants::player::RECONNECT,
            serde_json::json!({ "gameId": game_id, "playerToken": ada_token }),
        )
        .await;
    let mut wire = socket_events_until(&clients[0], constants::game::TOTAL_PLAYERS).await;
    clients[0]
        .emit(
            constants::player::SELECT_TEAM,
            serde_json::json!({ "teamId": "red" }),
        )
        .await;
    wire.extend(socket_events_until(&clients[0], constants::player::UPDATE_LEADERBOARD).await);
    crate::socket::status_emit::complete_manager_reconnect(&sockets[1], &game_ref, true, true);
    let host = socket_events_until(&clients[1], constants::game::STATUS).await;
    assert!(
        status(&host, "SHOW_LEADERBOARD").is_some(),
        "the stored status is still replayed"
    );
    wire.extend(host);
    server.abort();

    for (event, payload) in &wire {
        assert!(
            !payload.to_string().contains(&photo),
            "{event} carries the oversized photo"
        );
    }
    let roster = event_payload(&wire, constants::player::UPDATE_LEADERBOARD).unwrap();
    assert_eq!(roster["leaderboard"][0]["avatar"], small);

    // The next snapshot must not store it again either.
    let saved = snapshot::game_to_snapshot(&game_ref.lock().unwrap()).to_string();
    assert!(!saved.contains(&photo), "the photo is still in the game");
}
