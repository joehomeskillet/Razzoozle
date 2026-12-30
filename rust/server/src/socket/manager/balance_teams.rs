//! manager:balanceTeams — host rebalance of lobby teams (WP #952).
//!
//! Pure helpers (`smallest_team`, `plan_balance`, …) are unit-tested here and reused
//! by player login / selectTeam for auto-assignment.

use super::super::HandlerCtx;
use super::{answer_host_command, Refusal};
use crate::is_game_host;
use crate::state::TEAMS;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use socketioxide::extract::{AckSender, Data, SocketRef};
use tracing::warn;

/// Count of connected players currently on each TEAMS slot (unassigned ignored).
pub(crate) fn team_counts(players: &[(bool, Option<&str>)]) -> [usize; 4] {
    let mut counts = [0usize; 4];
    for (connected, team) in players {
        if !*connected {
            continue;
        }
        if let Some(tid) = team {
            if let Some(i) = TEAMS.iter().position(|t| t == tid) {
                counts[i] += 1;
            }
        }
    }
    counts
}

fn team_limit(team_count: usize) -> usize {
    team_count.clamp(2, TEAMS.len())
}

/// First of `teams` (TEAMS indices) with the fewest players.
fn smallest_of(teams: &[usize], counts: &[usize; 4]) -> usize {
    let mut best = teams[0];
    for &team in teams {
        if counts[team] < counts[best] {
            best = team;
        }
    }
    best
}

/// The teams (TEAMS indices) that take players: those in use within the first
/// `team_count` slots. With fewer than two of them there is no contest yet, so
/// the first `team_count` teams are open.
fn open_teams(counts: &[usize; 4], team_count: usize) -> Vec<usize> {
    let limit = team_limit(team_count);
    let used: Vec<usize> = (0..limit).filter(|&i| counts[i] > 0).collect();
    if used.len() < 2 {
        (0..limit).collect()
    } else {
        used
    }
}

/// Smallest TEAMS entry among the first `team_count` slots by connected-player
/// count. Empty (0) counts as smallest.
/// Tie-break: TEAMS order (red → blue → green → yellow).
pub(crate) fn smallest_team(players: &[(bool, Option<&str>)], team_count: usize) -> &'static str {
    let limit = team_limit(team_count);
    TEAMS[smallest_of(&[0, 1, 2, 3][..limit], &team_counts(players))]
}

/// Open a team within the first `team_count` slots until there are two
/// opponents, then keep those teams eligible even if they empty.
pub(crate) fn assign_late_join_team(
    players: &[(bool, Option<&str>)],
    starting_teams: &mut [bool; TEAMS.len()],
    team_count: usize,
) -> Option<&'static str> {
    let limit = team_limit(team_count);
    let counts = team_counts(players);
    let open_another_team = starting_teams[..limit].iter().filter(|&&used| used).count() < 2;
    let team = (0..limit)
        .filter(|&i| {
            if open_another_team {
                !starting_teams[i]
            } else {
                starting_teams[i]
            }
        })
        .min_by_key(|&i| counts[i])?;
    starting_teams[team] = true;
    Some(TEAMS[team])
}

/// Numeric-aware player-id order (numeric ids by value; else lexicographic).
fn cmp_player_id(a: &str, b: &str) -> std::cmp::Ordering {
    match (a.parse::<u128>(), b.parse::<u128>()) {
        (Ok(na), Ok(nb)) => na.cmp(&nb),
        _ => a.cmp(b),
    }
}

/// Plan a balanced lobby with as few team changes as possible.
///
/// - Only connected players and only the teams in use (see `open_teams`)
/// - Players without a team go to the smallest one first
/// - Then single players move from the largest to the smallest team until the
///   sizes differ by one at most. The last by player id moves first.
/// - Returns only **changed** (player_id, new_team) pairs, empty when balanced
fn is_allowed_team(team: Option<&str>, team_count: usize) -> bool {
    let limit = team_limit(team_count);
    team.map(str::trim)
        .is_some_and(|tid| TEAMS[..limit].contains(&tid))
}

pub(crate) fn plan_balance(
    players: &[(String, bool, Option<String>)],
    team_count: usize,
) -> Vec<(String, String)> {
    let view: Vec<(bool, Option<&str>)> = players
        .iter()
        .map(|(_, connected, team)| (*connected, team.as_deref()))
        .collect();
    let mut counts = team_counts(&view);
    let open = open_teams(&counts, team_count);
    let mut changes = plan_fill_teamless(players, team_count);
    for (_, team) in &changes {
        if let Some(i) = TEAMS.iter().position(|t| t == team) {
            counts[i] += 1;
        }
    }

    let limit = team_limit(team_count);
    let mut assigned: Vec<(&str, usize)> = players
        .iter()
        .filter(|(_, connected, _)| *connected)
        .filter_map(|(id, _, team)| {
            let team = TEAMS[..limit]
                .iter()
                .position(|t| Some(*t) == team.as_deref())?;
            Some((id.as_str(), team))
        })
        .collect();
    assigned.sort_by(|a, b| cmp_player_id(b.0, a.0));

    loop {
        let smallest = smallest_of(&open, &counts);
        // Reversed: `max_by_key` keeps the last of equals, TEAMS order wants the first.
        let Some(&largest) = open.iter().rev().max_by_key(|&&i| counts[i]) else {
            break;
        };
        if counts[largest] - counts[smallest] <= 1 {
            break;
        }
        // Players placed above are in the smallest teams, so this one had chosen.
        let Some(at) = assigned.iter().position(|(_, team)| *team == largest) else {
            break;
        };
        let (id, _) = assigned.remove(at);
        counts[largest] -= 1;
        counts[smallest] += 1;
        changes.push((id.to_string(), TEAMS[smallest].to_string()));
    }
    changes.sort_by(|a, b| cmp_player_id(&a.0, &b.0));
    changes
}

/// Fill ONLY currently-unassigned connected players (and any connected players
/// still on closed teams above `team_count`) into the smallest team in use
/// (see `open_teams`), one at a time (index tie-break = TEAMS order), leaving
/// already-assigned allowed teams untouched (#952 experience-mode
/// auto-team-assign).
///
/// Unlike `plan_balance` (full lobby rebalance, may move already-picked
/// players), this never reassigns a player who already has an allowed team —
/// it only fills gaps or clears closed teams, so it is safe to run right before
/// an Experience-mode game starts (and for a late joiner into an already-running
/// one) without disturbing allowed teams players chose themselves.
pub(crate) fn plan_fill_teamless(
    players: &[(String, bool, Option<String>)],
    team_count: usize,
) -> Vec<(String, String)> {
    let view: Vec<(bool, Option<&str>)> = players
        .iter()
        .map(|(_, connected, team)| (*connected, team.as_deref()))
        .collect();
    let mut counts = team_counts(&view);
    let open = open_teams(&counts, team_count);

    let mut teamless: Vec<&str> = players
        .iter()
        .filter(|(_, connected, team)| *connected && !is_allowed_team(team.as_deref(), team_count))
        .map(|(id, _, _)| id.as_str())
        .collect();
    teamless.sort_by(|a, b| cmp_player_id(a, b));

    let mut changes = Vec::with_capacity(teamless.len());
    for id in teamless {
        let best = smallest_of(&open, &counts);
        counts[best] += 1;
        changes.push((id.to_string(), TEAMS[best].to_string()));
    }
    changes
}

/// Plan reassignments for lobby players whose `team_id` is outside the first
/// `team_count` teams (for example in a `w009` snapshot restored before start).
/// Unassigned (`None`) players stay untouched, and all players count regardless
/// of `connected` so snapshot restore runs before anyone reconnects.
pub(crate) fn plan_closed_lobby_teams(
    players: &[razzoozle_protocol::player::Player],
    team_count: usize,
) -> Vec<(String, String)> {
    let limit = team_limit(team_count);
    if limit >= TEAMS.len() {
        return Vec::new();
    }
    let mut counts = [0usize; 4];
    for p in players {
        if let Some(tid) = p.team_id.as_deref().map(str::trim) {
            if let Some(i) = TEAMS[..limit].iter().position(|t| *t == tid) {
                counts[i] += 1;
            }
        }
    }
    let open = open_teams(&counts, team_count);
    let mut closed: Vec<&str> = players
        .iter()
        .filter(|p| {
            p.team_id
                .as_deref()
                .map(str::trim)
                .is_some_and(|tid| !tid.is_empty() && !TEAMS[..limit].contains(&tid))
        })
        .map(|p| p.id.as_str())
        .collect();
    closed.sort_by(|a, b| cmp_player_id(a, b));

    let mut changes = Vec::with_capacity(closed.len());
    for id in closed {
        let best = smallest_of(&open, &counts);
        counts[best] += 1;
        changes.push((id.to_string(), TEAMS[best].to_string()));
    }
    changes
}

/// Apply planned `(player_id, new_team)` updates to both `players` and `engine_players`.
pub(crate) fn apply_team_changes(
    players: &mut [razzoozle_protocol::player::Player],
    engine_players: &mut [razzoozle_protocol::player::Player],
    changes: &[(String, String)],
) {
    for (player_id, new_team) in changes {
        if let Some(pos) = players.iter().position(|p| p.id == *player_id) {
            players[pos].team_id = Some(new_team.clone());
            if pos < engine_players.len() && engine_players[pos].id == *player_id {
                engine_players[pos].team_id = Some(new_team.clone());
            } else if let Some(ep) = engine_players.iter_mut().find(|ep| ep.id == *player_id) {
                ep.team_id = Some(new_team.clone());
            }
        }
    }
}

/// Two connected players need two teams. Moves the last one who joined when
/// all of them share one, and nobody otherwise.
pub(crate) fn plan_opponent(
    players: &[(String, bool, Option<String>)],
    team_count: usize,
) -> Option<(String, String)> {
    let view: Vec<(bool, Option<&str>)> = players
        .iter()
        .map(|(_, connected, team)| (*connected, team.as_deref()))
        .collect();
    let counts = team_counts(&view);
    let alone = counts.iter().filter(|&&n| n > 0).count() == 1;
    if !alone || counts.iter().sum::<usize>() < 2 {
        return None;
    }
    let (id, _, _) = players.iter().rev().find(|(_, connected, _)| *connected)?;
    Some((id.clone(), smallest_team(&view, team_count).to_string()))
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_with_leaderboard(socket, ctx, crate::socket::player::emit_leaderboard);
}

fn register_with_leaderboard(
    socket: &SocketRef,
    ctx: HandlerCtx,
    emit_leaderboard: impl Fn(&socketioxide::SocketIo, &str, &[razzoozle_protocol::player::Player])
        + Clone
        + Send
        + Sync
        + 'static,
) {
    socket.on(constants::manager::BALANCE_TEAMS, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            let emit_leaderboard = emit_leaderboard.clone();

            answer_host_command(ack, async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        warn!("manager control denied: event=balanceTeams check=require_user");
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                };

                let Some(game_id) = payload
                    .get("gameId")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                else {
                    warn!("manager control denied: event=balanceTeams check=missing_gameId");
                    return Err(Refusal::GameNotFound);
                };

                let game_opt = {
                    let registry = ctx.registry.read().await;
                    registry.get_game_by_id(&game_id)
                };

                let Some(game_ref) = game_opt else {
                    warn!(
                        "manager control denied: event=balanceTeams gameId={} check=game_not_found",
                        game_id
                    );
                    return Err(Refusal::GameNotFound);
                };

                {
                    let mut game = game_ref.lock().unwrap();
                    if !is_game_host(&game, &payload, &ctx.client_id, Some(&user)) {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=is_game_host",
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=manager_socket_mismatch expected={} got={}",
                            game_id, game.manager_socket_id, socket.id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                    if game.is_outdated_host_command(&payload)
                        || game.engine.phase != GamePhase::ShowRoom
                    {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=phase_not_show_room phase={:?}",
                            game_id, game.engine.phase
                        );
                        return Err(Refusal::Outdated);
                    }
                    if !game.selected_modes.team_mode.unwrap_or(false)
                        && !game.assigns_team_without_a_picker()
                    {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=team_mode_off",
                            game_id
                        );
                        return Err(Refusal::Denied);
                    }

                    let snapshot: Vec<(String, bool, Option<String>)> = game
                        .players
                        .iter()
                        .map(|p| (p.id.clone(), p.connected, p.team_id.clone()))
                        .collect();
                    let changes = plan_balance(&snapshot, game.selected_modes.team_count());
                    let game_mut = &mut *game;
                    apply_team_changes(&mut game_mut.players, &mut game_mut.engine.players, &changes);
                    if let Ok(sid) = game.manager_socket_id.parse() {
                        if let Some(mgr) = ctx.io.get_socket(sid) {
                            for player in &game.players {
                                if changes.iter().any(|(id, _)| id == &player.id) {
                                    mgr.emit(constants::manager::NEW_PLAYER, player).ok();
                                }
                            }
                        }
                    }
                    // Publish before another team choice can change the roster.
                    emit_leaderboard(&ctx.io, &game_id, &game.players);
                    crate::socket::display::broadcast_lobby_players(&ctx.io, &game);
                }
                Ok(())
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn balance_without_team_picker_is_limited_to_automatic_team_modes() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use razzoozle_protocol::game::ExperienceMode;
        use serde_json::json;
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = crate::socket::test_support::AbortOnDrop(server);
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(std::collections::HashMap::from([("quiz".into(), quiz)]));
        let (game_id, ..) = registry
            .create_game(
                socket.id.to_string(),
                Some("quiz".into()),
                "host".into(),
                Some(1),
                false,
                json!({}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.team_mode = Some(false);
            for id in ["Ada", "Ben", "Cleo", "Dina"] {
                game.add_player(id.into(), id.into(), id.into(), None)
                    .unwrap();
            }
        }
        register(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "host".into(),
                db_pool: None,
                session_token: Some(crate::socket::p1_test_session(1, "user")),
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        let balanced = [Some("red"), Some("red"), Some("blue"), Some("blue")];
        for (mode, expected_ack, expected_teams) in [
            (ExperienceMode::Classic, "431[false]", [None; 4]),
            (ExperienceMode::FlowerBattle, "431[true]", balanced),
            (ExperienceMode::PyramidClimb, "431[true]", balanced),
        ] {
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(mode);
                if mode != ExperienceMode::Classic {
                    for (player, team) in game.players.iter_mut().zip(["red", "red", "red", "blue"])
                    {
                        player.team_id = Some(team.into());
                    }
                    game.engine.players = game.players.clone();
                }
            }
            client
                .emit_with_ack(
                    constants::manager::BALANCE_TEAMS,
                    Some(json!({ "gameId": game_id })),
                )
                .await;
            let mut packets = client.poll_packets().await;
            while !packets.contains("431[") {
                packets = client.poll_packets().await;
            }
            assert!(
                packets.split('\u{1e}').any(|packet| packet == expected_ack),
                "{mode:?}: {packets}"
            );
            let game = game_ref.lock().unwrap();
            for players in [&game.players, &game.engine.players] {
                let teams: Vec<_> = players.iter().map(|p| p.team_id.as_deref()).collect();
                assert_eq!(teams, expected_teams, "{mode:?}");
            }
        }
    }

    #[tokio::test]
    async fn balance_publishes_before_a_new_team_selection_can_change_the_roster() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use serde_json::json;
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = crate::socket::test_support::AbortOnDrop(server);
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(std::collections::HashMap::from([("quiz".into(), quiz)]));
        let (game_id, ..) = registry
            .create_game(
                socket.id.to_string(),
                Some("quiz".into()),
                "host".into(),
                Some(1),
                false,
                json!({ "enabled": false }),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.team_mode = Some(true);
            game.add_player("mia".into(), "mia".into(), "Mia".into(), None)
                .unwrap();
            game.players[0].team_id = Some("green".into());
            game.add_player("ben".into(), "ben".into(), "Ben".into(), None)
                .unwrap();
        }

        let (published, mut observed) = tokio::sync::mpsc::unbounded_channel();
        register_with_leaderboard(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "host".into(),
                db_pool: None,
                session_token: Some(crate::socket::p1_test_session(1, "user")),
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
            move |io, game_id, leaderboard| {
                published
                    .send((game_ref.try_lock().is_err(), leaderboard[1].team_id.clone()))
                    .unwrap();
                crate::socket::player::emit_leaderboard(io, game_id, leaderboard);
            },
        );

        client
            .emit_with_ack(
                constants::manager::BALANCE_TEAMS,
                Some(json!({ "gameId": game_id })),
            )
            .await;
        let (locked, team) =
            tokio::time::timeout(std::time::Duration::from_secs(2), observed.recv())
                .await
                .unwrap()
                .unwrap();
        assert_eq!(team.as_deref(), Some("red"));
        assert!(
            locked,
            "a player can change teams before the balanced roster is published"
        );
    }

    #[tokio::test]
    async fn two_teams_split_seven_players_4_3() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use serde_json::json;
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = crate::socket::test_support::AbortOnDrop(server);
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(std::collections::HashMap::from([("quiz".into(), quiz)]));
        let (game_id, ..) = registry
            .create_game(
                socket.id.to_string(),
                Some("quiz".into()),
                "host".into(),
                Some(1),
                false,
                json!({ "enabled": false }),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.team_mode = Some(true);
            game.selected_modes.team_count = Some(2);
            for i in 1..=7 {
                game.add_player(format!("p{i}"), format!("c{i}"), format!("Kind{i}"), None)
                    .unwrap();
            }
        }

        register(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "host".into(),
                db_pool: None,
                session_token: Some(crate::socket::p1_test_session(1, "user")),
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        client
            .emit_with_ack(
                constants::manager::BALANCE_TEAMS,
                Some(json!({ "gameId": game_id })),
            )
            .await;
        let _ = client.poll_packets().await;

        let game = game_ref.lock().unwrap();
        let mut counts = std::collections::HashMap::new();
        for p in &game.players {
            let tid = p.team_id.as_deref().expect("assigned team");
            assert!(
                matches!(tid, "red" | "blue"),
                "only red and blue allowed for team_count=2, got {tid}"
            );
            *counts.entry(tid.to_string()).or_insert(0usize) += 1;
        }
        assert_eq!(counts.get("red").copied().unwrap_or(0), 4);
        assert_eq!(counts.get("blue").copied().unwrap_or(0), 3);

        // Also check auto-start fill for 7 teamless players with team_count = 2.
        let owned: Vec<(String, bool, Option<String>)> =
            (1..=7).map(|i| (i.to_string(), true, None)).collect();
        let filled = plan_fill_teamless(&owned, 2);
        assert_eq!(filled.iter().filter(|(_, t)| t == "red").count(), 4);
        assert_eq!(filled.iter().filter(|(_, t)| t == "blue").count(), 3);
    }

    fn snap<'a>(rows: &'a [(&str, bool, Option<&'a str>)]) -> Vec<(bool, Option<&'a str>)> {
        rows.iter().map(|(_, c, t)| (*c, *t)).collect()
    }

    fn plan_rows(rows: &[(&str, bool, Option<&str>)]) -> Vec<(String, String)> {
        let owned: Vec<(String, bool, Option<String>)> = rows
            .iter()
            .map(|(id, c, t)| (id.to_string(), *c, t.map(|s| s.to_string())))
            .collect();
        plan_balance(&owned, 4)
    }

    // ── smallest_team ──────────────────────────────────────────────────────

    #[test]
    fn smallest_team_all_empty_picks_red() {
        let players = snap(&[("1", true, None), ("2", true, None)]);
        assert_eq!(smallest_team(&players, 4), "red");
    }

    #[test]
    fn smallest_team_picks_min_count() {
        // red=2, blue=1, green=0 → green
        let players = snap(&[
            ("1", true, Some("red")),
            ("2", true, Some("red")),
            ("3", true, Some("blue")),
        ]);
        assert_eq!(smallest_team(&players, 4), "green");
    }

    #[test]
    fn smallest_team_tie_break_teams_order() {
        // red=1, blue=1, green=1, yellow=1 → red (first among equal)
        let players = snap(&[
            ("1", true, Some("red")),
            ("2", true, Some("blue")),
            ("3", true, Some("green")),
            ("4", true, Some("yellow")),
        ]);
        assert_eq!(smallest_team(&players, 4), "red");
    }

    #[test]
    fn smallest_team_ignores_disconnected() {
        // red has 1 connected + 5 disconnected; blue has 0 connected → blue
        let players = snap(&[
            ("1", true, Some("red")),
            ("2", false, Some("red")),
            ("3", false, Some("red")),
            ("4", true, None),
        ]);
        assert_eq!(smallest_team(&players, 4), "blue");
    }

    #[test]
    fn smallest_team_respects_team_count() {
        let players = snap(&[("1", true, Some("red")), ("2", true, Some("blue"))]);
        assert_eq!(smallest_team(&players, 2), "red");
        assert_eq!(smallest_team(&players, 3), "green");

        let three = snap(&[
            ("1", true, Some("red")),
            ("2", true, Some("blue")),
            ("3", true, Some("green")),
        ]);
        assert_eq!(smallest_team(&three, 3), "red");
        assert_eq!(smallest_team(&three, 4), "yellow");
    }

    #[test]
    fn assign_late_join_team_respects_team_count() {
        let mut starting = [false, true, false, false];
        let players = snap(&[("1", true, Some("blue"))]);
        assert_eq!(
            assign_late_join_team(&players, &mut starting, 2),
            Some("red")
        );
        assert_eq!(starting, [true, true, false, false]);

        let players_two = snap(&[("1", true, Some("blue")), ("2", true, Some("red"))]);
        assert_eq!(
            assign_late_join_team(&players_two, &mut starting, 2),
            Some("red")
        );
        assert_eq!(starting, [true, true, false, false]);

        let mut starting_three = [false, false, true, false];
        let players_green = snap(&[("1", true, Some("green"))]);
        assert_eq!(
            assign_late_join_team(&players_green, &mut starting_three, 3),
            Some("red")
        );
        assert_eq!(starting_three, [true, false, true, false]);
    }

    // ── plan_balance ───────────────────────────────────────────────────────

    #[test]
    fn balance_assigns_unassigned_evenly() {
        let changes = plan_rows(&[
            ("10", true, None),
            ("20", true, None),
            ("30", true, None),
            ("40", true, None),
        ]);
        // sorted 10,20,30,40 → red,blue,green,yellow (base=1 each)
        assert_eq!(
            changes,
            vec![
                ("10".into(), "red".into()),
                ("20".into(), "blue".into()),
                ("30".into(), "green".into()),
                ("40".into(), "yellow".into()),
            ]
        );
    }

    #[test]
    fn balance_minimal_moves_already_correct() {
        let changes = plan_rows(&[
            ("10", true, Some("red")),
            ("20", true, Some("blue")),
            ("30", true, Some("green")),
            ("40", true, Some("yellow")),
        ]);
        assert!(
            changes.is_empty(),
            "idempotent when already balanced: {:?}",
            changes
        );
    }

    #[test]
    fn balance_phase_input_skips_disconnected() {
        // Only two connected → red + blue; disconnected ignored
        let changes = plan_rows(&[
            ("10", true, None),
            ("20", false, Some("red")),
            ("30", true, None),
        ]);
        assert_eq!(
            changes,
            vec![("10".into(), "red".into()), ("30".into(), "blue".into()),]
        );
    }

    #[test]
    fn balance_idempotent_double_plan() {
        // red=3, blue=1, two without a team: both go to blue, nobody else moves.
        let first = plan_rows(&[
            ("5", true, Some("red")),
            ("1", true, Some("red")),
            ("3", true, Some("red")),
            ("2", true, Some("blue")),
            ("4", true, None),
            ("6", true, None),
        ]);
        assert_eq!(
            first,
            vec![("4".into(), "blue".into()), ("6".into(), "blue".into())]
        );
        let mut applied: Vec<(String, bool, Option<String>)> = vec![
            ("5".into(), true, Some("red".into())),
            ("1".into(), true, Some("red".into())),
            ("3".into(), true, Some("red".into())),
            ("2".into(), true, Some("blue".into())),
            ("4".into(), true, None),
            ("6".into(), true, None),
        ];
        for (id, team) in &first {
            if let Some(row) = applied.iter_mut().find(|(i, _, _)| i == id) {
                row.2 = Some(team.clone());
            }
        }
        let second = plan_balance(&applied, 4);
        assert!(
            second.is_empty(),
            "second plan must be empty after apply, got {:?}",
            second
        );
    }

    #[test]
    fn balance_moves_only_the_surplus_between_teams_in_use() {
        let changes = plan_rows(&[
            ("1", true, Some("red")),
            ("2", true, Some("red")),
            ("3", true, Some("red")),
            ("4", true, Some("red")),
            ("5", true, Some("red")),
            ("6", true, Some("blue")),
        ]);
        assert_eq!(
            changes,
            vec![("4".into(), "blue".into()), ("5".into(), "blue".into())]
        );
    }

    #[test]
    fn balance_splits_a_single_team_across_all_four() {
        let changes = plan_rows(&[
            ("1", true, Some("red")),
            ("2", true, Some("red")),
            ("3", true, Some("red")),
            ("4", true, Some("red")),
            ("5", false, Some("blue")),
        ]);
        assert_eq!(
            changes,
            vec![
                ("2".into(), "yellow".into()),
                ("3".into(), "green".into()),
                ("4".into(), "blue".into()),
            ]
        );
    }

    #[test]
    fn balance_numeric_id_order() {
        // Lexicographic would put "10" before "2"; numeric puts 2 before 10.
        let changes = plan_rows(&[("10", true, None), ("2", true, None)]);
        assert_eq!(
            changes,
            vec![("2".into(), "red".into()), ("10".into(), "blue".into()),]
        );
    }

    // ── plan_fill_teamless (Experience-mode auto-assign, #952) ─────────────

    fn fill_rows(rows: &[(&str, bool, Option<&str>)]) -> Vec<(String, String)> {
        let owned: Vec<(String, bool, Option<String>)> = rows
            .iter()
            .map(|(id, c, t)| (id.to_string(), *c, t.map(|s| s.to_string())))
            .collect();
        plan_fill_teamless(&owned, 4)
    }

    #[test]
    fn fill_teamless_three_teams_excludes_yellow() {
        let owned: Vec<(String, bool, Option<String>)> =
            (1..=7).map(|i| (i.to_string(), true, None)).collect();
        let changes = plan_fill_teamless(&owned, 3);
        assert_eq!(
            changes,
            vec![
                ("1".into(), "red".into()),
                ("2".into(), "blue".into()),
                ("3".into(), "green".into()),
                ("4".into(), "red".into()),
                ("5".into(), "blue".into()),
                ("6".into(), "green".into()),
                ("7".into(), "red".into()),
            ]
        );
    }

    #[test]
    fn fill_teamless_noop_when_none_teamless() {
        let changes = fill_rows(&[("1", true, Some("red")), ("2", true, Some("blue"))]);
        assert!(changes.is_empty());
    }

    #[test]
    fn fill_teamless_leaves_existing_assignments_untouched() {
        // 1 on red already; 2 teamless newcomers must fill blue/green, not
        // touch player 1's red pick (unlike plan_balance's full rebalance).
        let changes = fill_rows(&[
            ("1", true, Some("red")),
            ("2", true, None),
            ("3", true, None),
        ]);
        assert_eq!(
            changes,
            vec![("2".into(), "blue".into()), ("3".into(), "green".into())]
        );
    }

    #[test]
    fn fill_teamless_all_players_teamless_spreads_evenly_across_four() {
        // 6 teamless players, 4 teams → sizes 2,2,1,1 (diff <= 1), tie-break
        // by TEAMS order (red, blue first to reach 2).
        let changes = fill_rows(&[
            ("1", true, None),
            ("2", true, None),
            ("3", true, None),
            ("4", true, None),
            ("5", true, None),
            ("6", true, None),
        ]);
        assert_eq!(changes.len(), 6);
        let mut counts = std::collections::HashMap::new();
        for (_, team) in &changes {
            *counts.entry(team.clone()).or_insert(0) += 1;
        }
        let sizes: Vec<i32> = counts.values().copied().collect();
        assert!(
            *sizes.iter().max().unwrap() - *sizes.iter().min().unwrap() <= 1,
            "team size spread must be <= 1, got {:?}",
            counts
        );
    }

    #[test]
    fn fill_teamless_fairness_across_two_to_four_existing_teams() {
        // Two teams in use: nobody ends up alone in a third one.
        let changes = fill_rows(&[
            ("1", true, Some("red")),
            ("2", true, Some("blue")),
            ("3", true, None),
            ("4", true, None),
            ("5", true, None),
        ]);
        assert_eq!(
            changes,
            vec![
                ("3".into(), "red".into()),
                ("4".into(), "blue".into()),
                ("5".into(), "red".into()),
            ]
        );

        // 3 teams in use + 1 teamless → the smallest of the three.
        let changes3 = fill_rows(&[
            ("1", true, Some("red")),
            ("2", true, Some("blue")),
            ("3", true, Some("green")),
            ("4", true, None),
        ]);
        assert_eq!(changes3, vec![("4".into(), "red".into())]);

        // 4 existing non-empty teams (already balanced) + 0 teamless → no-op.
        let changes4 = fill_rows(&[
            ("1", true, Some("red")),
            ("2", true, Some("blue")),
            ("3", true, Some("green")),
            ("4", true, Some("yellow")),
        ]);
        assert!(changes4.is_empty());
    }

    #[test]
    fn fill_teamless_disconnected_ignored() {
        let changes = fill_rows(&[
            ("1", true, None),
            ("2", false, None), // disconnected — must not be assigned
        ]);
        assert_eq!(changes, vec![("1".into(), "red".into())]);
    }

    #[test]
    fn fill_teamless_deterministic_repeat_run() {
        let rows: Vec<(&str, bool, Option<&str>)> = vec![
            ("5", true, None),
            ("1", true, Some("red")),
            ("3", true, None),
            ("2", true, None),
        ];
        let first = fill_rows(&rows);
        let second = fill_rows(&rows);
        assert_eq!(first, second, "same input must always plan the same output");
    }

    #[test]
    fn auto_assign_respects_existing_team_rejoin() {
        // WP #952: Guard ensures rejoin does not re-assign team if already assigned.
        // Semantics: smallest_team() is only called when player.team_id.is_none().
        let players = snap(&[
            ("1", true, Some("red")), // Player already on red
            ("2", true, Some("red")),
            ("3", true, None), // New unassigned player
        ]);

        // smallest_team would assign Player 3 to blue (0 count vs red's 2)
        let target = smallest_team(&players, 4);
        assert_eq!(target, "blue");

        // In login.rs, auto-assign guard checks `player.team_id.is_none()` before calling smallest_team.
        // Player 1 (red) would skip auto-assign on rejoin, preserving their team assignment.
    }

    #[test]
    fn plan_opponent_respects_team_count() {
        let on_blue = vec![
            ("p1".into(), true, Some("blue".into())),
            ("p2".into(), true, Some("blue".into())),
        ];
        assert_eq!(
            plan_opponent(&on_blue, 2),
            Some(("p2".into(), "red".into()))
        );

        let on_red = vec![
            ("p1".into(), true, Some("red".into())),
            ("p2".into(), true, Some("red".into())),
        ];
        assert_eq!(
            plan_opponent(&on_red, 2),
            Some(("p2".into(), "blue".into()))
        );

        let on_closed_green = vec![
            ("p1".into(), true, Some("green".into())),
            ("p2".into(), true, Some("green".into())),
        ];
        assert_eq!(
            plan_opponent(&on_closed_green, 2),
            Some(("p2".into(), "red".into()))
        );

        let split = vec![
            ("p1".into(), true, Some("red".into())),
            ("p2".into(), true, Some("blue".into())),
        ];
        assert_eq!(plan_opponent(&split, 2), None);
    }

    #[test]
    fn plan_balance_moves_closed_teams_out_when_team_count_is_two() {
        let rows = vec![
            ("1".into(), true, Some("red".into())),
            ("2".into(), true, Some("green".into())),
            ("3".into(), true, Some("yellow".into())),
        ];
        let changes = plan_balance(&rows, 2);
        let mut final_teams = std::collections::HashMap::from([
            ("1", "red".to_string()),
            ("2", "green".to_string()),
            ("3", "yellow".to_string()),
        ]);
        for (id, team) in &changes {
            final_teams.insert(id.as_str(), team.clone());
        }
        for (id, team) in &final_teams {
            assert!(
                matches!(team.as_str(), "red" | "blue"),
                "player {id} stayed on closed team {team}"
            );
        }
        let red = final_teams.values().filter(|t| *t == "red").count();
        let blue = final_teams.values().filter(|t| *t == "blue").count();
        assert_eq!(red.abs_diff(blue), 1, "{final_teams:?}");
    }

    #[test]
    fn plan_fill_teamless_moves_closed_teams_to_allowed_teams() {
        let rows = vec![
            ("1".into(), true, Some("red".into())),
            ("2".into(), true, Some("green".into())),
            ("3".into(), true, None),
        ];
        let changes = plan_fill_teamless(&rows, 2);
        assert_eq!(
            changes,
            vec![("2".into(), "blue".into()), ("3".into(), "red".into())]
        );
    }
}
