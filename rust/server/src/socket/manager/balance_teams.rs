//! manager:balanceTeams — host rebalance of lobby teams (WP #952).
//!
//! Pure helpers (`smallest_team`, `plan_balance`) are unit-tested here and reused
//! by player login / selectTeam for auto-assignment.

use super::super::HandlerCtx;
use crate::is_game_host;
use crate::state::TEAMS;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use socketioxide::extract::{Data, SocketRef};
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

/// Smallest TEAMS entry by connected-player count. Empty (0) counts as smallest.
/// Tie-break: TEAMS order (red → blue → green → yellow).
pub(crate) fn smallest_team(players: &[(bool, Option<&str>)]) -> &'static str {
    let counts = team_counts(players);
    let mut best = 0usize;
    for i in 1..TEAMS.len() {
        if counts[i] < counts[best] {
            best = i;
        }
    }
    TEAMS[best]
}

/// Numeric-aware player-id order (numeric ids by value; else lexicographic).
fn cmp_player_id(a: &str, b: &str) -> std::cmp::Ordering {
    match (a.parse::<u128>(), b.parse::<u128>()) {
        (Ok(na), Ok(nb)) => na.cmp(&nb),
        _ => a.cmp(b),
    }
}

/// Plan target team per connected player for a balanced lobby.
///
/// - Only connected players
/// - Sorted by player id (numeric when possible)
/// - Fills TEAMS in order with as-even sizes as possible
/// - Returns only **changed** (player_id, new_team) pairs — idempotent when already balanced
///   under this deterministic assignment.
pub(crate) fn plan_balance(players: &[(String, bool, Option<String>)]) -> Vec<(String, String)> {
    let mut connected: Vec<(String, Option<String>)> = players
        .iter()
        .filter(|(_, connected, _)| *connected)
        .map(|(id, _, team)| (id.clone(), team.clone()))
        .collect();
    connected.sort_by(|a, b| cmp_player_id(&a.0, &b.0));

    let n = connected.len();
    if n == 0 {
        return Vec::new();
    }

    let base = n / TEAMS.len();
    let rem = n % TEAMS.len();
    // Build target team list: first `base+1` for rem teams, then `base` for the rest.
    let mut targets: Vec<&'static str> = Vec::with_capacity(n);
    for (i, team) in TEAMS.iter().enumerate() {
        let count = base + if i < rem { 1 } else { 0 };
        for _ in 0..count {
            targets.push(*team);
        }
    }

    let mut changes = Vec::new();
    for (i, (id, current)) in connected.into_iter().enumerate() {
        let want = targets[i];
        let same = current.as_deref() == Some(want);
        if !same {
            changes.push((id, want.to_string()));
        }
    }
    changes
}

/// Fill ONLY currently-unassigned connected players into the smallest team,
/// one at a time (index tie-break = TEAMS order), leaving already-assigned
/// players' teams untouched (#952 experience-mode auto-team-assign).
///
/// Unlike `plan_balance` (full lobby rebalance, may move already-picked
/// players), this never reassigns a player who already has a team — it only
/// fills gaps, so it is safe to run right before an Experience-mode game
/// starts (and for a late joiner into an already-running one) without
/// disturbing teams players chose themselves. Fully deterministic: processing
/// order is the same numeric-aware player-id order as `plan_balance` — never
/// wall-clock/random.
pub(crate) fn plan_fill_teamless(
    players: &[(String, bool, Option<String>)],
) -> Vec<(String, String)> {
    let view: Vec<(bool, Option<&str>)> = players
        .iter()
        .map(|(_, connected, team)| (*connected, team.as_deref()))
        .collect();
    let mut counts = team_counts(&view);

    let mut teamless: Vec<&str> = players
        .iter()
        .filter(|(_, connected, team)| {
            *connected && team.as_deref().map(str::trim).unwrap_or("").is_empty()
        })
        .map(|(id, _, _)| id.as_str())
        .collect();
    teamless.sort_by(|a, b| cmp_player_id(a, b));

    let mut changes = Vec::with_capacity(teamless.len());
    for id in teamless {
        let mut best = 0usize;
        for i in 1..TEAMS.len() {
            if counts[i] < counts[best] {
                best = i;
            }
        }
        counts[best] += 1;
        changes.push((id.to_string(), TEAMS[best].to_string()));
    }
    changes
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::BALANCE_TEAMS, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        warn!("manager control denied: event=balanceTeams check=require_user");
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };

                let Some(game_id) = payload
                    .get("gameId")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                else {
                    warn!("manager control denied: event=balanceTeams check=missing_gameId");
                    return;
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
                    return;
                };

                {
                    let game = game_ref.lock().unwrap();
                    if !is_game_host(&game, &payload, &ctx.client_id, Some(&user)) {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=is_game_host",
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=manager_socket_mismatch expected={} got={}",
                            game_id, game.manager_socket_id, socket.id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                    if game.engine.phase != GamePhase::ShowRoom {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=phase_not_show_room phase={:?}",
                            game_id, game.engine.phase
                        );
                        return;
                    }
                    if !game.selected_modes.team_mode.unwrap_or(false) {
                        warn!(
                            "manager control denied: event=balanceTeams gameId={} check=team_mode_off",
                            game_id
                        );
                        return;
                    }
                }

                let (changes, manager_socket_id, leaderboard) = {
                    let mut game = game_ref.lock().unwrap();
                    let snapshot: Vec<(String, bool, Option<String>)> = game
                        .players
                        .iter()
                        .map(|p| (p.id.clone(), p.connected, p.team_id.clone()))
                        .collect();
                    let changes = plan_balance(&snapshot);
                    for (player_id, new_team) in &changes {
                        if let Some(pos) = game.players.iter().position(|p| p.id == *player_id) {
                            game.players[pos].team_id = Some(new_team.clone());
                            if pos < game.engine.players.len()
                                && game.engine.players[pos].id == *player_id
                            {
                                game.engine.players[pos].team_id = Some(new_team.clone());
                            }
                        }
                    }
                    let manager_socket_id = game.manager_socket_id.clone();
                    let leaderboard = game.players.clone();
                    (changes, manager_socket_id, leaderboard)
                };

                // Broadcast each changed player to manager (NEW_PLAYER upsert) + full roster.
                if let Ok(sid) = manager_socket_id.parse() {
                    if let Some(mgr) = ctx.io.get_socket(sid) {
                        for player in &leaderboard {
                            if changes.iter().any(|(id, _)| id == &player.id) {
                                mgr.emit(constants::manager::NEW_PLAYER, player).ok();
                            }
                        }
                    }
                }

                ctx.io
                    .to(game_id.clone())
                    .emit(
                        constants::player::UPDATE_LEADERBOARD,
                        &razzoozle_protocol::player::PlayerUpdateLeaderboard {
                            leaderboard: leaderboard.clone(),
                        },
                    )
                    .ok();
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snap<'a>(rows: &'a [(&str, bool, Option<&'a str>)]) -> Vec<(bool, Option<&'a str>)> {
        rows.iter().map(|(_, c, t)| (*c, *t)).collect()
    }

    fn plan_rows(rows: &[(&str, bool, Option<&str>)]) -> Vec<(String, String)> {
        let owned: Vec<(String, bool, Option<String>)> = rows
            .iter()
            .map(|(id, c, t)| (id.to_string(), *c, t.map(|s| s.to_string())))
            .collect();
        plan_balance(&owned)
    }

    // ── smallest_team ──────────────────────────────────────────────────────

    #[test]
    fn smallest_team_all_empty_picks_red() {
        let players = snap(&[("1", true, None), ("2", true, None)]);
        assert_eq!(smallest_team(&players), "red");
    }

    #[test]
    fn smallest_team_picks_min_count() {
        // red=2, blue=1, green=0 → green
        let players = snap(&[
            ("1", true, Some("red")),
            ("2", true, Some("red")),
            ("3", true, Some("blue")),
        ]);
        assert_eq!(smallest_team(&players), "green");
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
        assert_eq!(smallest_team(&players), "red");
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
        assert_eq!(smallest_team(&players), "blue");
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
        // n=6 → targets red,red,blue,blue,green,yellow for sorted ids 1..6
        // 1→red (same), 2→red (change), 3→blue (change), 4→blue (change),
        // 5→green (change), 6→yellow (change) = 5 changes
        let first = plan_rows(&[
            ("5", true, Some("red")),
            ("1", true, Some("red")),
            ("3", true, Some("red")),
            ("2", true, Some("blue")),
            ("4", true, None),
            ("6", true, None),
        ]);
        assert_eq!(first.len(), 5);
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
        let second = plan_balance(&applied);
        assert!(
            second.is_empty(),
            "second plan must be empty after apply, got {:?}",
            second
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
        plan_fill_teamless(&owned)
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
        // 2 existing non-empty teams (red=1, blue=1) + 3 teamless → fill the
        // currently-smallest (green, yellow, then whichever is still min).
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
                ("3".into(), "green".into()),
                ("4".into(), "yellow".into()),
                ("5".into(), "red".into()),
            ]
        );

        // 3 existing non-empty teams + 1 teamless → fills the one empty team.
        let changes3 = fill_rows(&[
            ("1", true, Some("red")),
            ("2", true, Some("blue")),
            ("3", true, Some("green")),
            ("4", true, None),
        ]);
        assert_eq!(changes3, vec![("4".into(), "yellow".into())]);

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
        let target = smallest_team(&players);
        assert_eq!(target, "blue");

        // In login.rs, auto-assign guard checks `player.team_id.is_none()` before calling smallest_team.
        // Player 1 (red) would skip auto-assign on rejoin, preserving their team assignment.
    }
}
