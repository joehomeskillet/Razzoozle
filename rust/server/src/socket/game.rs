//! Game lifecycle handlers: CREATE and DISCONNECT
use super::HandlerCtx;
use crate::socket::manager::game_flow::experience;
use crate::state::{socket_role, FlowerBattleSettings};
use razzoozle_protocol::constants;
use razzoozle_protocol::game::{CreateGamePayload, EndScreen, ExperienceMode, GameCreate};
use razzoozle_protocol::status::ScoringMode;
use socketioxide::extract::{SocketRef, TryData};
use tracing::info;

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_create(socket, ctx.clone());
    register_disconnect(socket, ctx);
}

fn resolve_end_screen(requested: Option<EndScreen>, allowed: Option<&str>) -> EndScreen {
    let allowed = || {
        allowed
            .unwrap_or("full,top3,private")
            .split(',')
            .filter_map(|token| match token.trim() {
                "full" => Some(EndScreen::Full),
                "top3" => Some(EndScreen::Top3),
                "private" => Some(EndScreen::Private),
                _ => None,
            })
    };
    requested
        .filter(|mode| allowed().any(|candidate| candidate == *mode))
        .or_else(|| allowed().next())
        .unwrap_or(EndScreen::Full)
}

fn register_create(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::game::CREATE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, TryData(create_payload): TryData<GameCreate>| {
            let ctx = ctx.clone();
            let Ok(create_payload) = create_payload else {
                socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidPayload").ok();
                return;
            };

            // Parse payload — handle both legacy string and new CreateGamePayload
            let (quizz_id, selected_modes, requested_class_id, question_order_seed, start) = match create_payload {
                GameCreate::Legacy(id) => {
                    // Old client: bare quizzId string → no mode selection
                    let qid = if id.is_empty() { None } else { Some(id) };
                    (qid, None, None, None, None)
                },
                GameCreate::CreatePayload(payload) => {
                    // New client: extract quizzId + validate modes + optional class + seed
                    let start = payload.request_id.is_some().then(|| payload.clone());
                    let qid = if payload.quizz_id.is_empty() { None } else { Some(payload.quizz_id) };
                    (qid, payload.selected_modes, payload.class_id, payload.question_order_seed, start)
                }
            };
            let request_id = start.as_ref().and_then(|start| start.request_id);
            let team_count = selected_modes.as_ref().and_then(|m| m.team_count);
            if team_count.is_some_and(|count| !(2..=4).contains(&count)) {
                socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidPayload").ok();
                return;
            }

            let received = std::time::Instant::now();
            tokio::spawn(async move {
                // W0-A3: Require authentication to create a game; get owner_user_id from session
                // SEC-03 (User-Policy): only authenticated hosts, fail-closed.
                // Held until the new game names this session as its host.
                let (user, _claim) = match ctx.claim_host_session().await {
                    Ok(Some(session)) => session,
                    Ok(None) => {
                        tracing::warn!(
                            "game:create denied: unauthenticated (client_id={})",
                            crate::http::logs::log_device_ref(&ctx.client_id)
                        );
                        socket.emit(constants::manager::UNAUTHORIZED, &serde_json::json!([])).ok();
                        return;
                    }
                    Err(_) => {
                        tracing::warn!("game:create could not verify the session");
                        socket.emit(constants::game::ERROR_MESSAGE, "errors:game.serverBusy").ok();
                        return;
                    }
                };

                // WP #445 (Security): Claim Manager role for this socket.
                // Fail-closed on role conflict (socketId may already hold Player/Display role).
                let socket_id = socket.id.to_string();
                if let Err(held_role) = socket_role::try_claim(&socket_id, socket_role::VerifiedRole::Manager) {
                    tracing::warn!(
                        "manager role conflict: socketId={} held_role={:?} requested=Manager",
                        socket_id, held_role
                    );
                    socket
                        .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                        .ok();
                    return;
                }

                // SEC-03: per-user create limit (60/h) — Cap not exhaustible from one source.
                if let Err(wait_ms) = crate::http::RATE_LIMITER
                    .check_game_create_rate(&format!("user:{}", user.user_id))
                {
                    tracing::warn!("game:create denied: rate limit (user_id={})", user.user_id);
                    let wait = serde_json::json!({ "minutes": wait_ms.div_ceil(60_000).max(1) });
                    socket
                        .emit(constants::game::ERROR_MESSAGE, &("errors:game.createLimit", wait))
                        .ok();
                    return;
                }

                if let Some(pool) = &ctx.db_pool {
                    let Some(id) = quizz_id.as_deref().filter(|id| !id.is_empty()) else {
                        socket.emit(constants::game::ERROR_MESSAGE, "errors:quizz.notFound").ok();
                        return;
                    };
                    match crate::db::quiz_usable_by(pool, id, &user).await {
                        // Without quizzes in the database the registry plays those from files.
                        Ok(Some(true) | None) => {}
                        Ok(Some(false)) => {
                            socket.emit(constants::game::ERROR_MESSAGE, "errors:quizz.notFound").ok();
                            return;
                        }
                        Err(error) => {
                            tracing::warn!(%error, "game:create could not check quiz access");
                            socket.emit(constants::game::ERROR_MESSAGE, "errors:game.serverBusy").ok();
                            return;
                        }
                    }
                }
                let owner_user_id = Some(user.user_id);

                // Read global config for availability gates
                let (team_mode_avail, low_latency_enabled, _, randomize_answers, _,
                     low_latency_config, klassen_enabled, end_screen_modes, experience_modes_enabled,
                     _, flower_battle_powerups_enabled, flower_battle_acid_rain_enabled,
                     flower_battle_powerup_threshold) =
                    crate::db::get_game_config(&ctx.db_pool).await;

                let low_latency = low_latency_enabled.unwrap_or(false);

                // Validate + snapshot modes against availability
                let (validated_scoring_mode, validated_team_mode, validated_klassen, validated_end_screen, validated_experience_mode) = {
                    let req_scoring = selected_modes.as_ref()
                        .and_then(|m| m.scoring_mode.as_ref())
                        .and_then(|s| if s == "speed" { Some(ScoringMode::Speed) } else if s == "accuracy" { Some(ScoringMode::Accuracy) } else { None });

                    let req_team = selected_modes.as_ref().and_then(|m| m.team_mode).unwrap_or(false);
                    let req_klassen = selected_modes.as_ref().and_then(|m| m.klassen).unwrap_or(false);
                    let req_end_screen = selected_modes.as_ref().and_then(|m| m.end_screen);
                    let req_experience_mode = selected_modes.as_ref().and_then(|m| m.experience_mode);

                    // Drop unavailable modes: only keep if both requested AND enabled
                    let team = req_team && team_mode_avail.unwrap_or(false);
                    let klassen = req_klassen && klassen_enabled.unwrap_or(false);

                    // Scoring mode: use request if available, else default to Speed
                    let scoring = if let Some(sm) = req_scoring {
                        sm
                    } else {
                        ScoringMode::Speed
                    };

                    let end_screen = resolve_end_screen(req_end_screen, end_screen_modes.as_deref());

                    // Experience mode: clamp not-enabled → None (no error). Empty CSV = none unlocked.
                    let allowed_modes_str =
                        experience_modes_enabled.unwrap_or_else(|| "".to_string());
                    let experience_mode =
                        experience::validate_experience_mode(req_experience_mode, &allowed_modes_str);

                    (scoring, team, klassen, end_screen, experience_mode)
                };

                // Wave-1 §B / A10: klassen games MUST bind a class_id.
                // Klassen requested but disabled by global config → treat as free-join.
                // Klassen enabled+requested without class_id → reject (incomplete create).
                let bound_class_id = if validated_klassen {
                    match requested_class_id {
                        Some(cid) if cid > 0 => Some(cid),
                        _ => {
                            tracing::warn!(
                                "game:create denied: klassen requested without class_id (user_id={})",
                                user.user_id
                            );
                            socket
                                .emit(constants::game::ERROR_MESSAGE, "errors:game.invalidPayload")
                                .ok();
                            return;
                        }
                    }
                } else {
                    None
                };

                // WP-E1: reject game start when the bound class is inactive.
                // Owner-scoped lookup (admin sees any class). Missing/not-owned → invalidPayload.
                if let Some(cid) = bound_class_id {
                    let me = if user.role == "admin" {
                        None
                    } else {
                        Some(user.user_id)
                    };
                    match crate::db::get_class(&ctx.db_pool, cid, me).await {
                        Ok(class) => {
                            let active = class
                                .get("active")
                                .and_then(|v| v.as_bool())
                                .unwrap_or(true);
                            if !active {
                                tracing::warn!(
                                    "game create denied: check=class_inactive class={}",
                                    cid
                                );
                                socket
                                    .emit(
                                        constants::game::ERROR_MESSAGE,
                                        "errors:game.classInactive",
                                    )
                                    .ok();
                                return;
                            }
                        }
                        Err(_) => {
                            tracing::warn!(
                                "game:create denied: class not found/not owned class={} user_id={}",
                                cid,
                                user.user_id
                            );
                            socket
                                .emit(constants::game::ERROR_MESSAGE, "errors:game.invalidPayload")
                                .ok();
                            return;
                        }
                    }
                }

                // Fetch achievements config for this game (N3 requirement)
                let ach_rows = crate::db::get_achievements(&ctx.db_pool).await;

                let mut registry = ctx.registry.write().await;

                // Under the lock that creates the game, or two attempts of one
                // start that waited above would open two.
                if let Some(game) = start.as_ref().and_then(|start| {
                    reopen_started_game(&socket, &ctx, &registry, user.user_id, (start, received))
                }) {
                    socket.emit(constants::manager::GAME_CREATED, &game).ok();
                    return;
                }

                // C3 — active-game cap; also rejects an unresolved quizzId
                // (parity with Node — see create_game's own doc comment).
                let create_result = registry.create_game(socket.id.to_string(), quizz_id.clone(), ctx.client_id.clone(), owner_user_id, low_latency, low_latency_config.unwrap_or_else(|| serde_json::json!({"enabled": false})), question_order_seed);

                match create_result {
                    Ok((game_id, invite_code, host_token)) => {
                        info!("Game created: gameId={}", game_id);
                        super::manager::games_list::detach_from_other_games(
                            &socket, &registry, &game_id,
                        );

                        // Join socket to the game room
                        socket.join(game_id.clone()).ok();
                        // WP #877 follow-up (wire-level leak fix) — the manager
                        // socket also joins the display room from creation
                        // onward (not just on a later manager:reconnect, see
                        // auth.rs), so status_emit::broadcast_status's
                        // `.except(display_room)` during Experience modes has
                        // a deterministic, always-a-member manager socket to
                        // exclude-then-backfill via direct emit — no gap
                        // where content briefly leaks or briefly hides before
                        // the first reconnect.
                        socket.join(format!("display:{}", game_id)).ok();

                        // Inject achievements config and mode snapshots via setters (inside the write guard)
                        let overrides = razzoozle_engine::achievements::rows_to_overrides(&ach_rows);
                        let cfg = razzoozle_engine::achievements::merge_config(&overrides);
                        if let Some(game_arc) = registry.get_game_by_id(&game_id) {
                            let mut g = game_arc.lock().unwrap();
                            g.manager_session = ctx.session_hash();
                            g.create_request = start.map(|start| (start, received));
                            g.engine.set_achievements_config(cfg);
                            g.engine.set_randomize_answers(randomize_answers.unwrap_or(false));
                            g.engine.set_scoring_mode(validated_scoring_mode);
                            if validated_experience_mode == Some(ExperienceMode::FlowerBattle) {
                                g.flower_battle_settings = FlowerBattleSettings::from_config(
                                    flower_battle_powerups_enabled,
                                    flower_battle_acid_rain_enabled,
                                    flower_battle_powerup_threshold,
                                );
                            }

                            // Wave-1: bind class for klassen mode
                            g.class_id = bound_class_id;

                            // #477: per-game participant cap. Validate and clamp via the
                            // single validation point (resolve_player_cap).
                            let requested_player_cap = selected_modes.as_ref().and_then(|m| m.participant_cap);
                            g.player_cap = crate::state::resolve_player_cap(requested_player_cap);

                            // Snapshot per-game mode selection with CLAMPED cap value
                            // (not the raw client value, so snapshot always reflects wirksam state).
                            // The toggle-off branch drops a requested auto mode; Flower and
                            // Pyramid still assign a team when the player joins.
                            let team_assignment = experience::team_assignment_for_create(
                                validated_team_mode,
                                selected_modes
                                    .as_ref()
                                    .map(|m| m.team_assignment)
                                    .unwrap_or_default(),
                            );
                            g.selected_modes = experience::build_selected_modes_snapshot(
                                validated_scoring_mode,
                                validated_team_mode,
                                validated_klassen,
                                validated_end_screen,
                                g.player_cap.map(|u| u as i64),
                                validated_experience_mode,
                                team_assignment,
                            );
                            if let Some(requested) = &selected_modes {
                                g.selected_modes.leaderboard = requested.leaderboard;
                                g.selected_modes.time_limit = requested.time_limit;
                                g.selected_modes.team_count = team_count;
                                g.engine.set_time_limit(requested.time_limit_enabled());
                            }
                            if matches!(validated_experience_mode, None | Some(ExperienceMode::Classic)) {
                                g.selected_modes.round_recap = selected_modes.as_ref().and_then(|m| m.round_recap);
                            }
                            super::display::attach_kept_displays(&mut g, &ctx.io, &ctx.registry);
                        }

                        // Emit manager:gameCreated with protocol type
                        let payload = razzoozle_protocol::manager::ManagerGameCreated {
                            game_id,
                            invite_code,
                            host_token: Some(host_token),
                            team_count,
                            request_id,
                        };

                        socket
                            .emit(constants::manager::GAME_CREATED, &payload)
                            .ok();
                    }
                    Err(e) => {
                        socket
                            .emit(constants::game::ERROR_MESSAGE, e)
                            .ok();
                    }
                }
            });
        }
    });
}

/// The game an earlier attempt of this numbered start has opened, as the answer
/// to this one. Another quiz or mode under the same number is another start. The
/// latest attempt comes from the connection the page uses now and gets the
/// controls; an overtaken or dropped one only hears about the game.
fn reopen_started_game(
    socket: &SocketRef,
    ctx: &HandlerCtx,
    registry: &crate::state::GameRegistry,
    user_id: i64,
    (start, received): (&CreateGamePayload, std::time::Instant),
) -> Option<razzoozle_protocol::manager::ManagerGameCreated> {
    let (game_ref, game_id, opened) =
        registry.get_all_games().into_iter().find_map(|game_ref| {
            let game = game_ref.lock().unwrap();
            let (opened_by, opened) = game.create_request.as_ref()?;
            let same_start = opened_by == start && game.owner_user_id == Some(user_id);
            let found = same_start.then(|| (game.game_id.clone(), *opened));
            drop(game);
            found.map(|(game_id, opened)| (game_ref, game_id, opened))
        })?;
    let latest = received > opened && socket.connected();
    if latest {
        super::manager::games_list::detach_from_other_games(socket, registry, &game_id);
        socket.join(game_id.clone()).ok();
        socket.join(format!("display:{game_id}")).ok();
    }

    let mut game = game_ref.lock().unwrap();
    if latest {
        game.manager_socket_id = socket.id.to_string();
        game.manager_client_id = Some(ctx.client_id.clone());
        game.manager_session = ctx.session_hash();
        game.create_request = Some((start.clone(), received));
    }
    Some(razzoozle_protocol::manager::ManagerGameCreated {
        game_id,
        invite_code: game.invite_code.clone(),
        host_token: Some(game.host_token.clone()),
        team_count: game.selected_modes.team_count,
        request_id: start.request_id,
    })
}

fn register_disconnect(socket: &SocketRef, ctx: HandlerCtx) {
    let registry = ctx.registry.clone();
    let io_handle = ctx.io.clone();
    let socket_id = socket.id.to_string();
    let ops = super::SocketOps::of(socket);

    socket.on_disconnect(move |_: SocketRef| {
        let registry = registry.clone();
        let io_handle = io_handle.clone();
        let socket_id = socket_id.clone();

        ops.spawn(async move {
            super::display::on_disconnect(&socket_id, &io_handle, &registry);
            socket_role::release(&socket_id);
            let removed_player = {
                let mut registry = registry.write().await;
                // #83: transport disconnect is never a lobby hard-remove — a
                // flaky connection must keep the roster slot for reconnect
                // even in ShowRoom, same grace mid-game already had.
                let player = registry.mark_player_disconnected(&socket_id, false);
                if player.is_none() {
                    // The host: a quiet game waits its full idle deadline from here.
                    if let Some(game) = registry.get_game_by_socket_id(&socket_id) {
                        game.lock().unwrap().touch();
                    }
                }
                player
            };

            if let Some((
                game_id,
                manager_socket_id,
                removed_player_socket_id,
                total_players,
                removed,
            )) = removed_player
            {
                info!(
                    "Player disconnected: gameId={}, socketId={}, totalPlayers={}",
                    game_id, removed_player_socket_id, total_players
                );

                io_handle
                    .to(game_id.clone())
                    .emit(constants::game::TOTAL_PLAYERS, &(total_players as i32))
                    .ok();

                if removed {
                    if let Ok(sid) = manager_socket_id.parse() {
                        if let Some(manager_socket) = io_handle.get_socket(sid) {
                            manager_socket
                                .emit(constants::manager::REMOVE_PLAYER, &removed_player_socket_id)
                                .ok();
                        }
                    }
                }
            } else {
                info!("Client disconnected: socketId={}", socket_id);
            }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::lifecycle::finish_and_broadcast;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::state::Game;
    use razzoozle_protocol::game::TeamAssignment;
    use razzoozle_protocol::quizz::Quizz;
    use std::sync::{Arc, Mutex};

    #[tokio::test]
    async fn create_distinguishes_a_database_failure_from_a_missing_session() {
        use crate::socket::test_support::{
            closed_pool, connect_with_role, empty_registry, AbortOnDrop,
        };

        for database_unavailable in [true, false] {
            let registry = empty_registry().await;
            let (client, socket, mut ctx, server) =
                connect_with_role(7, "user", "host-client", registry.clone()).await;
            let _server = AbortOnDrop(server);
            if database_unavailable {
                ctx.db_pool = closed_pool().await;
            } else {
                ctx.session_token = None;
            }
            register_create(&socket, ctx);
            client
                .emit(constants::game::CREATE, serde_json::json!("quiz"))
                .await;

            let expected = if database_unavailable {
                r#"42["game:errorMessage","errors:game.serverBusy"]"#
            } else {
                r#"42["manager:unauthorized",[]]"#
            };
            assert_eq!(client.poll_packets().await, expected);
            assert!(registry.read().await.get_all_games().is_empty());
        }
    }

    #[tokio::test]
    async fn create_limit_names_the_wait_instead_of_a_busy_server() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        let user_id = 987_654_321;
        let key = format!("user:{user_id}");
        while crate::http::RATE_LIMITER
            .check_game_create_rate(&key)
            .is_ok()
        {}
        let (client, socket, ctx, server) =
            connect_with_role(user_id, "user", "host-client", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        register_create(&socket, ctx);
        client
            .emit(constants::game::CREATE, serde_json::json!("quiz"))
            .await;

        assert_eq!(
            client.poll_packets().await,
            r#"42["game:errorMessage","errors:game.createLimit",{"minutes":60}]"#
        );
        socket_role::release(&socket.id.to_string());
    }

    #[tokio::test]
    async fn omitted_end_screen_defaults_to_private_at_game_creation() {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let game_id = "private-finale";
        let mut game = Game::new(
            game_id.into(),
            "INV".into(),
            sockets[0].id.to_string(),
            "quiz".into(),
            Quizz {
                subject: "Wintertiere".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes = experience::build_selected_modes_snapshot(
            ScoringMode::Speed,
            false,
            false,
            resolve_end_screen(None, Some("private")),
            None,
            None,
            TeamAssignment::default(),
        );
        sockets[0].join(format!("display:{game_id}")).unwrap();
        for (index, username) in ["Fuchs", "Igel", "Dachs", "Hase", "Eule", "Reh"]
            .into_iter()
            .enumerate()
        {
            let socket_id = if index == 1 {
                sockets[1].id.to_string()
            } else {
                format!("socket-{index}")
            };
            game.add_player(socket_id, format!("client-{index}"), username.into(), None)
                .unwrap();
            game.engine.players.last_mut().unwrap().points = 600 - index as i32 * 100;
        }
        let game_ref = Arc::new(Mutex::new(game));
        finish_and_broadcast(&io, &game_ref, game_id, None).await;

        let events = clients[1].poll_events().await;
        let status = &events
            .iter()
            .find(|(event, _)| event == constants::game::STATUS)
            .expect("personalized FINISHED")
            .1;
        let transition = &events
            .iter()
            .find(|(event, _)| event == constants::experience::TRANSITION)
            .expect("terminal player transition")
            .1;
        assert_eq!(status["name"], "FINISHED");
        assert_eq!(status["data"]["endScreen"], "private");
        assert!(status["data"].get("rank").is_none());
        assert_eq!(
            status["data"]["top"],
            serde_json::json!([{ "id": "1", "username": "Igel", "points": 500 }])
        );
        assert!(transition["resultsProjection"].get("playerRank").is_none());
        assert_eq!(
            transition["resultsProjection"]["displayResults"],
            serde_json::json!([])
        );
        server.abort();
    }

    #[tokio::test]
    async fn w0_game_create_rejects_invalid_mode_options() {
        use crate::socket::test_support::{connect_with_role, AbortOnDrop};
        use crate::state::{GameRegistry, QuizFixture};
        use serde_json::json;

        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let registry = Arc::new(tokio::sync::RwLock::new(registry));
        let (client, socket, ctx, server) =
            connect_with_role(91_010, "user", "s7-invalid-host", registry).await;
        let _server = AbortOnDrop(server);
        register_create(&socket, ctx);

        for options in [
            json!({"teamCount": 1}),
            json!({"teamCount": 5}),
            json!({"teamCount": "3"}),
            json!({"leaderboard": "top3"}),
            json!({"timeLimit": "false"}),
        ] {
            client
                .emit(
                    constants::game::CREATE,
                    json!({"quizzId": "test-quiz", "selectedModes": options}),
                )
                .await;
            let events = client.poll_events().await;
            assert_eq!(events.len(), 1, "{options}");
            assert_eq!(events[0].0, constants::game::ERROR_MESSAGE, "{options}");
            assert_eq!(events[0].1, "errors:game.invalidPayload", "{options}");
        }
    }

    #[tokio::test]
    async fn game_pin_stays_out_of_the_creation_log() {
        use crate::socket::test_support::{capture_logs, captured_logs, connect_with_role};
        use crate::state::{GameRegistry, QuizFixture};

        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let registry = Arc::new(tokio::sync::RwLock::new(registry));
        let (client, socket, ctx, server) =
            connect_with_role(91_001, "user", "log-host", registry).await;
        register_create(&socket, ctx);

        capture_logs();
        client
            .emit(constants::game::CREATE, serde_json::json!("test-quiz"))
            .await;
        let events = client.poll_events().await;
        let created = &events
            .iter()
            .find(|(event, _)| event == constants::manager::GAME_CREATED)
            .unwrap_or_else(|| panic!("game should be created: {events:?}"))
            .1;
        let game_id = created["gameId"].as_str().unwrap();
        let pin = created["inviteCode"].as_str().unwrap();
        assert_eq!(pin.len(), 6);
        let logs = captured_logs();
        let expected = format!("Game created: gameId={game_id}");
        assert!(logs.lines().any(|line| line.ends_with(&expected)), "{logs}");
        server.abort();
    }

    /// The console opens only the game it is waiting for.
    #[tokio::test]
    async fn game_created_names_the_request_it_answers() {
        use crate::socket::test_support::{connect_with_role, AbortOnDrop};
        use crate::state::{GameRegistry, QuizFixture};
        use serde_json::json;

        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let registry = Arc::new(tokio::sync::RwLock::new(registry));
        let (client, socket, ctx, server) =
            connect_with_role(91_020, "user", "request-host", registry).await;
        let _server = AbortOnDrop(server);
        register_create(&socket, ctx);

        for (payload, request_id) in [
            (json!({"quizzId": "test-quiz", "requestId": 7}), Some(7)),
            // Clients from the cache name no request and read none.
            (json!({"quizzId": "test-quiz"}), None),
            (json!("test-quiz"), None),
        ] {
            client.emit(constants::game::CREATE, payload.clone()).await;
            let events = client.poll_events().await;
            let created = &events
                .iter()
                .find(|(event, _)| event == constants::manager::GAME_CREATED)
                .unwrap_or_else(|| panic!("no game for {payload}: {events:?}"))
                .1;
            assert_eq!(
                created.get("requestId").and_then(|id| id.as_u64()),
                request_id
            );
        }
        socket_role::release(&socket.id.to_string());
    }

    async fn created(client: &PollingSocketClient) -> serde_json::Value {
        loop {
            let events = client.poll_events().await;
            if let Some((_, game)) = events
                .into_iter()
                .find(|(event, _)| event == constants::manager::GAME_CREATED)
            {
                return game;
            }
        }
    }

    async fn registry_with_quiz() -> Arc<tokio::sync::RwLock<crate::state::GameRegistry>> {
        use crate::state::{GameRegistry, QuizFixture};

        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        Arc::new(tokio::sync::RwLock::new(registry))
    }

    /// The first attempt can also be the slower one. Its connection is gone and
    /// must not take the controls from the one the page uses now.
    #[tokio::test]
    async fn an_overtaken_start_does_not_take_the_controls() {
        use crate::socket::test_support::{connect_with_role, AbortOnDrop};

        let registry = registry_with_quiz().await;
        let (_dropped, dropped_socket, dropped_ctx, dropped_server) =
            connect_with_role(91_023, "user", "overtaken-host", registry.clone()).await;
        let _dropped_server = AbortOnDrop(dropped_server);
        let (client, socket, ctx, server) =
            connect_with_role(91_023, "user", "overtaken-host", registry.clone()).await;
        let _server = AbortOnDrop(server);
        register_create(&socket, ctx);

        let earlier = std::time::Instant::now();
        let start = serde_json::json!({"quizzId": "test-quiz", "requestId": 7});
        client.emit(constants::game::CREATE, start.clone()).await;
        let game = created(&client).await;

        let registry = registry.read().await;
        let start = serde_json::from_value(start).unwrap();
        let attempt = (&start, earlier);
        let answer =
            reopen_started_game(&dropped_socket, &dropped_ctx, &registry, 91_023, attempt).unwrap();
        assert_eq!(answer.game_id, game["gameId"]);
        let game_ref = registry.get_game_by_id(&answer.game_id).unwrap();
        assert_eq!(
            game_ref.lock().unwrap().manager_socket_id,
            socket.id.to_string()
        );
        socket_role::release(&socket.id.to_string());
    }

    /// A repeat is the same start of the same account. The number alone may come
    /// from a page that counts from 1 again after a reload.
    #[tokio::test]
    async fn a_number_used_for_another_start_opens_a_new_game() {
        use crate::socket::test_support::{connect_with_role, AbortOnDrop};

        let registry = registry_with_quiz().await;
        let other_quiz = crate::state::QuizFixture::load().unwrap();
        registry
            .write()
            .await
            .quizzes
            .insert("other-quiz".into(), other_quiz);
        let (client, socket, ctx, server) =
            connect_with_role(91_024, "user", "number-host", registry).await;
        let _server = AbortOnDrop(server);
        register_create(&socket, ctx);
        let mut games = Vec::new();
        for start in [
            serde_json::json!({"quizzId": "test-quiz", "requestId": 1}),
            serde_json::json!({"quizzId": "other-quiz", "requestId": 1}),
            serde_json::json!({"quizzId": "test-quiz", "requestId": 1, "selectedModes": {"teamCount": 3}}),
            serde_json::json!({"quizzId": "test-quiz", "requestId": 1}),
        ] {
            client.emit(constants::game::CREATE, start).await;
            games.push(created(&client).await["gameId"].clone());
        }
        assert_ne!(games[0], games[1], "another quiz");
        assert_ne!(games[0], games[2], "other modes");
        assert_eq!(games[0], games[3], "a repeat");
        socket_role::release(&socket.id.to_string());
    }

    /// The repeating connection can drop as well, before its start is processed.
    #[tokio::test]
    async fn a_dropped_repeat_does_not_take_the_controls() {
        use crate::socket::test_support::{connect_with_role, AbortOnDrop};

        let registry = registry_with_quiz().await;
        let (host, host_socket, host_ctx, host_server) =
            connect_with_role(91_025, "user", "drop-host", registry.clone()).await;
        let _host_server = AbortOnDrop(host_server);
        register_create(&host_socket, host_ctx);
        let (repeat, repeat_socket, repeat_ctx, repeat_server) =
            connect_with_role(91_025, "user", "drop-host", registry.clone()).await;
        let _repeat_server = AbortOnDrop(repeat_server);
        register_create(&repeat_socket, repeat_ctx);

        let start = serde_json::json!({"quizzId": "test-quiz", "requestId": 7});
        host.emit(constants::game::CREATE, start.clone()).await;
        let game = created(&host).await;
        let busy = registry.write().await;
        repeat.emit(constants::game::CREATE, start).await;
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        repeat_socket.clone().disconnect().unwrap();
        drop(busy);

        // The lock is fair: the repeat has been processed once this one is granted.
        let registry = registry.write().await;
        let game_ref = registry
            .get_game_by_id(game["gameId"].as_str().unwrap())
            .unwrap();
        let game = game_ref.lock().unwrap();
        assert_eq!(game.manager_socket_id, host_socket.id.to_string());
        for socket in [&host_socket, &repeat_socket] {
            socket_role::release(&socket.id.to_string());
        }
    }

    /// The first start may still wait for the database when the page repeats it
    /// on a new connection. A list of running games is empty at that moment.
    #[tokio::test]
    async fn a_repeated_start_opens_one_game() {
        use crate::socket::test_support::{connect_with_role, AbortOnDrop};

        let registry = registry_with_quiz().await;
        let mut hosts = Vec::new();
        for user_id in [91_021, 91_021, 91_022] {
            let (client, socket, ctx, server) =
                connect_with_role(user_id, "user", "repeat-host", registry.clone()).await;
            register_create(&socket, ctx);
            hosts.push((client, socket, AbortOnDrop(server)));
        }
        let [(dropped, ..), (returned, returned_socket, _), (other, ..)] = &hosts[..] else {
            unreachable!()
        };
        let start = serde_json::json!({"quizzId": "test-quiz", "requestId": 7});

        // Neither start can open its game before both have arrived.
        let busy = registry.write().await;
        dropped.emit(constants::game::CREATE, start.clone()).await;
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        returned.emit(constants::game::CREATE, start.clone()).await;
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        drop(busy);
        let first = created(dropped).await;
        assert_eq!(created(returned).await, first);
        {
            let registry = registry.read().await;
            let games = registry.get_all_games();
            assert_eq!(games.len(), 1);
            let game = games[0].lock().unwrap();
            assert_eq!(game.manager_socket_id, returned_socket.id.to_string());
            let rooms = returned_socket.rooms().unwrap();
            assert!(rooms.iter().any(|room| *room == game.game_id));
        }

        // The number counts within one account only.
        other.emit(constants::game::CREATE, start.clone()).await;
        assert_ne!(created(other).await["gameId"], first["gameId"]);

        // Once that game is over, the same number opens a new one.
        let ended = first["gameId"].as_str().unwrap();
        assert!(registry.write().await.remove_game(ended));
        returned.emit(constants::game::CREATE, start).await;
        assert_ne!(created(returned).await["gameId"], first["gameId"]);
        for (_, socket, _) in &hosts {
            socket_role::release(&socket.id.to_string());
        }
    }

    #[tokio::test]
    #[ignore = "requires the isolated database"]
    async fn r94l_create_copies_flower_battle_settings_for_each_game() {
        use crate::socket::test_support::{connect_with_role, AbortOnDrop};
        use crate::state::{snapshot::game_to_snapshot, GameRegistry, QuizFixture};
        use serde_json::json;

        let pool = sqlx::PgPool::connect(&crate::migrate::tests::test_database_url())
            .await
            .unwrap();
        let before = crate::db::get_game_config(&Some(pool.clone())).await;
        let test_id = uuid::Uuid::new_v4().to_string();
        let user_id = crate::db::users::create_user(&pool, &test_id, "test-password", "admin")
            .await
            .unwrap();
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert(test_id.clone(), quiz);
        let registry = Arc::new(tokio::sync::RwLock::new(registry));
        let (client, socket, mut ctx, server) =
            connect_with_role(user_id, "admin", "flower-config-host", registry.clone()).await;
        let _server = AbortOnDrop(server);
        ctx.session_token = Some(
            crate::db::users::mint_session(&pool, user_id, 1)
                .await
                .unwrap(),
        );
        ctx.db_pool = Some(pool.clone());
        register_create(&socket, ctx);

        let mut created_ids = Vec::new();
        for (powerups, acid_rain, threshold) in [(false, false, 5), (true, true, 1)] {
            crate::db::update_game_config(
                &Some(pool.clone()),
                &json!({
                    "experienceModesEnabled": "flowerbattle",
                    "flowerBattlePowerupsEnabled": powerups,
                    "flowerBattleAcidRainEnabled": acid_rain,
                    "flowerBattlePowerupThreshold": threshold,
                }),
            )
            .await
            .unwrap();
            client
                .emit(
                    constants::game::CREATE,
                    json!({
                        "quizzId": test_id,
                        "selectedModes": { "experienceMode": "flowerBattle" },
                    }),
                )
                .await;
            let events = client.poll_events().await;
            created_ids.push(
                events
                    .into_iter()
                    .find(|(event, _)| event == constants::manager::GAME_CREATED)
                    .and_then(|(_, payload)| payload["gameId"].as_str().map(str::to_owned)),
            );
        }

        sqlx::query(
            "UPDATE games_config SET experience_modes_enabled = $1, flower_battle_powerups_enabled = $2,
             flower_battle_acid_rain_enabled = $3, flower_battle_powerup_threshold = $4 WHERE id = 1",
        ).bind(before.8).bind(before.10).bind(before.11).bind(before.12).execute(&pool).await.unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&pool)
            .await
            .unwrap();
        socket_role::release(&socket.id.to_string());

        let registry = registry.read().await;
        let saved_settings: Vec<_> = created_ids
            .into_iter()
            .map(|game_id| {
                let game = registry
                    .get_game_by_id(&game_id.expect("created Flower Battle game"))
                    .unwrap();
                let game = game.lock().unwrap();
                game_to_snapshot(&game)["flowerBattleSettings"].clone()
            })
            .collect();
        assert_eq!(
            saved_settings,
            vec![
                json!({"powerupsEnabled": false, "acidRainEnabled": false, "powerupThreshold": 5}),
                json!({"powerupsEnabled": true, "acidRainEnabled": true, "powerupThreshold": 1}),
            ]
        );
    }
}
