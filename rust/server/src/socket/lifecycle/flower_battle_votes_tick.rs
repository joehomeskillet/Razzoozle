//! FlowerBattle pre-reveal vote evaluation (WP #933 L-03/L-04).

use crate::state::{get_now_ms, Game};
use razzoozle_engine::flower_battle::{
    apply_effects, offer_seed, parse_offer_options, powerup_requires_target, record_attack,
    validate_target_choice, OfferedEffect, VoteKind, VoteState, VotingResult, OPTION_ACID_RAIN,
    OPTION_FERTILIZER, OPTION_LOCUST_SWARM, OPTION_SUNBEAM, OPTION_UMBRELLA_SHIELD,
    TARGET_VOTE_TIMEOUT_MS,
};
use razzoozle_protocol::constants;
use razzoozle_protocol::experience::{PowerupSelected, PowerupTargetCandidate, PowerupTargetVote};
use razzoozle_protocol::player::Player;
use razzoozle_protocol::status::{GameStatus, WaitData};
use socketioxide::SocketIo;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tracing::{info, warn};

use super::flower_battle_emit::{
    emit_player_statuses, emit_powerup_applied, emit_powerup_selected, is_flower_battle,
};

/// Resolve power-up / target votes **before** reveal (L-04).
///
/// Forces evaluation at each session's deadline so mid-question votes still
/// resolve when the answer window ends. Handles all five `VotingResult` arms.
pub async fn resolve_votes_before_reveal(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
) {
    let need_target_wait = {
        let mut game = game_ref.lock().unwrap();
        if game.removal_signal.is_none()
            || !is_flower_battle(&game)
            || game.flower_battle_effects.victory_resolved
        {
            return;
        }
        let opened = evaluate_all_votes(io, &mut game, game_id, /*allow_open_target=*/ true);
        if opened {
            show_question_closed(io, &game, game_id);
        }
        opened
    };

    if need_target_wait {
        let wait = tokio::time::sleep(Duration::from_millis(TARGET_VOTE_TIMEOUT_MS as u64));
        if super::wait_in_game(game_ref, wait).await.is_none() {
            return;
        }
        let mut game = game_ref.lock().unwrap();
        if game.removal_signal.is_none() || game.flower_battle_effects.victory_resolved {
            return;
        }
        let _ = evaluate_all_votes(io, &mut game, game_id, /*allow_open_target=*/ false);
    }
}

/// The answer window is over, but SHOW_RESULT only follows the target vote.
/// Stop the visible countdown at 0 and move every player off the answer fields,
/// like a submitted answer does. The target vote dialog stays on top of WAIT.
pub(super) fn show_question_closed(io: &SocketIo, game: &Game, game_id: &str) {
    if game.selected_modes.time_limit_enabled() {
        io.to(game_id.to_string())
            .emit(constants::game::COOLDOWN, &0)
            .ok();
    }
    let wait_status = GameStatus::Wait(WaitData {
        text: "game:waitingForAnswers".to_string(),
        team_mode: None,
        team_assignment: None,
        team_count: game.selected_modes.team_count,
        team_id: None,
        team_roster: None,
    });
    for player in game.players.iter().filter(|player| player.connected) {
        let Ok(socket_id) = player.id.parse() else {
            continue;
        };
        if let Some(socket) = io.get_socket(socket_id) {
            socket.emit(constants::game::STATUS, &wait_status).ok();
        }
    }
}

/// The target vote a returning player can still take part in: `POWERUP_SELECTED`
/// is sent only once, and their new socket missed it.
///
/// `None` without an open target vote of the player's own team and after their vote.
pub fn open_target_vote_for_reconnect(
    game_id: &str,
    game: &Game,
    player: &Player,
) -> Option<PowerupSelected> {
    let team_id = player.team_id.as_deref()?;
    let vote = game.flower_battle_votes.get(team_id)?;
    if vote.kind != VoteKind::Target
        || vote.deadline_ms <= get_now_ms() as i64
        || vote.votes.contains_key(&player.client_id)
    {
        return None;
    }
    let option_id = vote.pending_option_id()?;
    let (_, offer) = game
        .flower_battle_offers
        .iter()
        .filter(|((gid, tid, _), _)| gid == game_id && tid == team_id)
        .max_by_key(|((_, _, q), _)| *q)?;
    // The teams fixed when the vote opened, not the current roster: a team whose
    // last player left since then can still be chosen on the live screens.
    let candidates = target_candidates(game, team_id, vote.candidates.clone());
    Some(PowerupSelected {
        game_id: game_id.to_string(),
        team_id: team_id.to_string(),
        offer_id: offer.id.clone(),
        option_index: parse_offer_options(&offer.offer_type)
            .iter()
            .position(|option| *option == option_id)?,
        option_id: option_id.to_string(),
        selected_at_server_ms: offer.expires_at,
        target_vote: Some(PowerupTargetVote {
            deadline_at_server_ms: vote.deadline_ms,
            candidates,
        }),
    })
}

/// Returns true if any new target vote was opened (caller should wait).
fn evaluate_all_votes(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    allow_open_target: bool,
) -> bool {
    let team_ids: Vec<String> = game.flower_battle_votes.keys().cloned().collect();
    let mut opened_target = false;
    let mut effects_applied = false;
    // Opened after the loop: the candidates must show every effect applied in
    // this pass, and the map yields the teams in random order.
    let mut targeted = vec![];

    for team_id in team_ids {
        let Some(vote) = game.flower_battle_votes.get_mut(&team_id) else {
            continue;
        };
        let force_ms = vote.deadline_ms;
        let result = vote.evaluate_at(force_ms);
        // Terminal outcomes must not linger in `flower_battle_votes`: a
        // resolved-but-never-removed entry makes `offer_and_open_vote`'s
        // anti-clobber guard (`contains_key`) permanently mistake a closed
        // vote for a still-open one, silently dropping every later offer for
        // that team (WP-FLB-powerup-vote-regression, #1197 fallout).
        let mut vote_closed = false;
        match result {
            VotingResult::Pending => {}
            // Defensive: an already-cached-resolved entry has no further
            // transition either — purge it the same way.
            VotingResult::AlreadyResolved(ref cached) => {
                info!(
                    "FLB vote already resolved: gameId={} team={} cached_result={:?}",
                    game_id, team_id, cached
                );
                vote_closed = true;
            }
            VotingResult::PowerupSelected {
                option_index,
                option_id,
            } => {
                info!(
                    "FLB powerup selected: gameId={} team={} option_index={} option_id={}",
                    game_id, team_id, option_index, option_id
                );
                if powerup_requires_target(&option_id) {
                    targeted.push((team_id, option_index, option_id, force_ms));
                    continue;
                }
                let offer_id = active_offer_id(game_id, game, &team_id);
                emit_powerup_selected(
                    io,
                    game_id,
                    &team_id,
                    &offer_id,
                    option_index,
                    &option_id,
                    force_ms,
                    None,
                );
                if let Some(offered) = option_to_offered(&option_id, None) {
                    if apply_and_emit(io, game, game_id, &team_id, offered, &option_id) {
                        effects_applied = true;
                    }
                } else {
                    warn!(
                        "FLB powerup apply failed (no target): gameId={} team={} option_id={}",
                        game_id, team_id, option_id
                    );
                }
                vote_closed = true;
            }
            VotingResult::TargetSelected {
                team_id: target,
                option_id,
            } => {
                let attacker = team_id.clone();
                info!(
                    "FLB target vote resolved: gameId={} attacker={} target={}",
                    game_id, attacker, target
                );
                if let Some(offered) = option_to_offered(&option_id, Some(target.as_str())) {
                    // A target that already has a negative effect rejects the
                    // attack. Only a successful apply may replace the attacker.
                    if apply_and_emit(io, game, game_id, &attacker, offered, &option_id) {
                        effects_applied = true;
                        record_attack(
                            &mut game.flower_battle_previous_attacker,
                            &target,
                            &attacker,
                        );
                    }
                }
                vote_closed = true;
            }
            VotingResult::AcidRainSkippedNoTarget => {
                let offer_id = active_offer_id(game_id, game, &team_id);
                emit_powerup_selected(
                    io,
                    game_id,
                    &team_id,
                    &offer_id,
                    0,
                    OPTION_ACID_RAIN,
                    force_ms,
                    None,
                );
                info!(
                    "FLB acid_rain skipped (no target): gameId={} team={}",
                    game_id, team_id
                );
                vote_closed = true;
            }
        }

        if vote_closed {
            game.flower_battle_votes.remove(&team_id);
        }
    }

    for (team_id, option_index, option_id, force_ms) in targeted {
        if open_target_vote(
            io,
            game,
            game_id,
            &team_id,
            option_index,
            &option_id,
            force_ms,
            allow_open_target,
        ) {
            opened_target = true;
        } else {
            // No legal target, or already past the target window:
            // no further transition possible, close it out.
            info!(
                "FLB {} skipped (no target): gameId={} team={}",
                option_id, game_id, team_id
            );
            game.flower_battle_votes.remove(&team_id);
        }
    }

    // WP-EFFECT-VISIBLE: Emit player statuses after applying effects so
    // clients see the new active_effects immediately (not after next reveal).
    if effects_applied {
        emit_player_statuses(io, game_id, game);
    }

    opened_target
}

/// Announces a selected targeted power-up and, if a target is legal, replaces the
/// team's power-up vote with its target vote. Returns whether one was opened.
#[allow(clippy::too_many_arguments)]
fn open_target_vote(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    team_id: &str,
    option_index: usize,
    option_id: &str,
    selected_at_server_ms: i64,
    allow_open_target: bool,
) -> bool {
    let candidates = if allow_open_target {
        target_candidates(game, team_id, other_team_ids(game, team_id))
    } else {
        vec![]
    };
    // Without a legal target nobody could vote: skip the window
    // instead of making the whole class wait for it.
    let target_vote = candidates
        .iter()
        .any(|c| c.selectable)
        .then(|| PowerupTargetVote {
            deadline_at_server_ms: get_now_ms() as i64 + TARGET_VOTE_TIMEOUT_MS,
            candidates,
        });
    let offer_id = active_offer_id(game_id, game, team_id);
    emit_powerup_selected(
        io,
        game_id,
        team_id,
        &offer_id,
        option_index,
        option_id,
        selected_at_server_ms,
        target_vote.clone(),
    );
    let Some(open) = target_vote else {
        return false;
    };
    let seed = offer_seed(game_id, team_id, game.engine.current_question_index as i32);
    let mut vote = VoteState::new_target(
        open.deadline_at_server_ms,
        seed,
        open.candidates.into_iter().map(|c| c.team_id).collect(),
        team_id.to_string(),
        game.flower_battle_previous_attacker.clone(),
        option_id.to_string(),
    );
    vote.offer_id = offer_id.clone();
    game.flower_battle_votes.insert(team_id.to_string(), vote);
    true
}

/// The given opposing teams with the state the vote dialog needs. `selectable`
/// uses the same rule the vote handler enforces.
fn target_candidates(
    game: &Game,
    attacker: &str,
    team_ids: Vec<String>,
) -> Vec<PowerupTargetCandidate> {
    team_ids
        .into_iter()
        .map(|team_id| {
            let previous = game
                .flower_battle_previous_attacker
                .get(&team_id)
                .and_then(|p| p.as_deref());
            PowerupTargetCandidate {
                shielded: game
                    .flower_battle_effects
                    .effects_for(&team_id)
                    .iter()
                    .any(|e| e.is_umbrella_shield()),
                selectable: validate_target_choice(attacker, &team_id, previous).is_ok(),
                team_id,
            }
        })
        .collect()
}

fn other_team_ids(game: &Game, attacker: &str) -> Vec<String> {
    let mut teams = std::collections::BTreeSet::new();
    for p in &game.players {
        if let Some(ref tid) = p.team_id {
            let t = tid.trim();
            if !t.is_empty() && t != attacker {
                teams.insert(t.to_string());
            }
        }
    }
    teams.into_iter().collect()
}

/// Maps a resolved vote's option id (+ optional target) to the engine's
/// `OfferedEffect`.
///
/// `locust_swarm` is wired here (WP-LOCUST-2) but not yet reachable end to
/// end: `powerup_requires_target` and the `VotingResult::TargetSelected` /
/// `AcidRainSkippedNoTarget` handling above are still acid_rain-specific
/// (hardcode `OPTION_ACID_RAIN`) because the voting UI for locust_swarm is
/// explicitly out of scope for the frozen contract
/// (`docs/sdd/flower-battle-locust-swarm-contract.md`, "Nicht Teil dieses
/// Vertrags"). Generalizing the target-vote call sites to carry the winning
/// option id is follow-up work once that UI lands.
fn option_to_offered(option_id: &str, target: Option<&str>) -> Option<OfferedEffect> {
    match option_id {
        OPTION_FERTILIZER => Some(OfferedEffect::Fertilizer),
        OPTION_SUNBEAM => Some(OfferedEffect::Sunbeam),
        OPTION_UMBRELLA_SHIELD => Some(OfferedEffect::UmbrellaShield),
        OPTION_ACID_RAIN => target.map(|t| OfferedEffect::AcidRain {
            target_team_id: t.to_string(),
        }),
        OPTION_LOCUST_SWARM => target.map(|t| OfferedEffect::LocustSwarm {
            target_team_id: t.to_string(),
        }),
        _ => None,
    }
}

fn active_offer_id(game_id: &str, game: &Game, team_id: &str) -> String {
    game.flower_battle_offers
        .iter()
        .filter(|((gid, tid, _), _)| gid == game_id && tid == team_id)
        .max_by_key(|((_, _, q), _)| *q)
        .map(|(_, o)| o.id.clone())
        .unwrap_or_else(|| {
            format!(
                "vote_result_{game_id}_{team_id}_{}",
                game.engine.current_question_index
            )
        })
}

fn apply_and_emit(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    acting_team: &str,
    offered: OfferedEffect,
    option_id: &str,
) -> bool {
    let offer_id = game
        .flower_battle_offers
        .iter()
        .filter(|((gid, tid, _), _)| gid == game_id && tid == acting_team)
        .max_by_key(|((_, _, q), _)| *q)
        .map(|(_, o)| o.id.clone())
        .unwrap_or_else(|| {
            format!(
                "apply_{acting_team}_{option_id}_{}",
                game.engine.current_question_index
            )
        });

    match apply_effects(
        &mut game.flower_battle_effects,
        acting_team,
        offered,
        &offer_id,
    ) {
        Ok(applied) => {
            emit_powerup_applied(io, game_id, acting_team, option_id, &applied);
            true
        }
        Err(e) => {
            warn!(
                "FLB apply_effects failed: gameId={} team={} err={:?}",
                game_id, acting_team, e
            );
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use razzoozle_engine::flower_battle::VoteChoice;
    use razzoozle_protocol::constants::flower_battle::{POWERUP_APPLIED, POWERUP_SELECTED};
    use razzoozle_protocol::experience::FlowerBattleEffect;
    use razzoozle_protocol::game::ExperienceMode;
    use razzoozle_protocol::player::Player;
    use razzoozle_protocol::quizz::Quizz;
    use serde_json::{json, Value};

    const GAME: &str = "flb-votes";

    /// Red voted for acid rain, blue for fertilizer; both windows are over.
    fn two_team_game() -> Game {
        two_team_game_with(OPTION_FERTILIZER)
    }

    fn two_team_game_with(blue_option: &str) -> Game {
        let mut game = Game::new(
            GAME.into(),
            "PIN".into(),
            "mgr".into(),
            "qz".into(),
            Quizz {
                subject: "FLB".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        for (team, option) in [("red", OPTION_ACID_RAIN), ("blue", blue_option)] {
            game.players.push(Player {
                id: format!("s-{team}"),
                client_id: format!("c-{team}"),
                connected: true,
                username: team.into(),
                points: 0,
                streak: 0,
                player_token: None,
                is_bot: None,
                avatar: None,
                achievements: None,
                team_id: Some(team.into()),
                identifier_hash: None,
            });
            let mut vote = VoteState::new_powerup(1_000, 1, vec![option.into()], team);
            vote.vote(format!("c-{team}"), VoteChoice::PowerupOption(0), 500)
                .unwrap();
            game.flower_battle_votes.insert(team.into(), vote);
        }
        game
    }

    /// Runs the first evaluation pass and returns its flag plus the wire events.
    async fn evaluate_on_wire(game: &mut Game) -> (bool, Vec<(String, Value)>) {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        socket.join(GAME).unwrap();
        let opened = evaluate_all_votes(&io, game, GAME, true);
        let mut events = vec![];
        while events
            .iter()
            .filter(|(name, _)| name == POWERUP_SELECTED || name == POWERUP_APPLIED)
            .count()
            < 3
        {
            events.extend(client.poll_events().await);
        }
        server.abort();
        (opened, events)
    }

    fn selected_by_red(events: &[(String, Value)]) -> &Value {
        &events
            .iter()
            .find(|(name, p)| name == POWERUP_SELECTED && p["teamId"] == "red")
            .expect("red selection on the wire")
            .1
    }

    #[tokio::test]
    async fn target_vote_reaches_clients_with_its_real_deadline_and_candidates() {
        let mut game = two_team_game();
        game.flower_battle_effects
            .push_effect("blue", FlowerBattleEffect::umbrella_shield(1));

        let (opened, events) = evaluate_on_wire(&mut game).await;

        assert!(opened);
        let vote = &game.flower_battle_votes["red"];
        let selected = selected_by_red(&events);
        assert_eq!(selected["offerId"].as_str(), Some(vote.offer_id.as_str()));
        assert_eq!(
            selected["targetVote"],
            json!({
                "deadlineAtServerMs": vote.deadline_ms,
                "candidates": [{ "teamId": "blue", "shielded": true, "selectable": true }]
            })
        );
        assert!(vote.deadline_ms > get_now_ms() as i64);
        // Blue finishes in the same pass while red's vote stays open.
        let applied = events
            .iter()
            .find(|(name, _)| name == POWERUP_APPLIED)
            .unwrap();
        assert_eq!(applied.1["sourceTeamId"], "blue");
    }

    #[tokio::test]
    async fn target_vote_shows_a_shield_applied_later_in_the_same_pass() {
        // The map order is random: take a game that visits red before blue.
        let mut game = loop {
            let game = two_team_game_with(OPTION_UMBRELLA_SHIELD);
            if game.flower_battle_votes.keys().next().unwrap() == "red" {
                break game;
            }
        };

        let (opened, events) = evaluate_on_wire(&mut game).await;

        assert!(opened);
        assert_eq!(
            selected_by_red(&events)["targetVote"]["candidates"],
            json!([{ "teamId": "blue", "shielded": true, "selectable": true }])
        );
    }

    #[tokio::test]
    async fn no_target_vote_opens_when_the_only_opponent_is_blocked() {
        let mut game = two_team_game();
        record_attack(&mut game.flower_battle_previous_attacker, "blue", "red");

        let (opened, events) = evaluate_on_wire(&mut game).await;

        assert!(!opened, "nobody could vote, so the class must not wait");
        assert!(!game.flower_battle_votes.contains_key("red"));
        assert!(selected_by_red(&events).get("targetVote").is_none());
    }

    /// Acid rain on a team that already has a negative effect is rejected.
    /// That rejection must leave the last successful attacker in place.
    #[tokio::test]
    async fn g1_failed_attack_keeps_previous_attacker() {
        let mut game = two_team_game_with(OPTION_FERTILIZER);
        game.flower_battle_votes.clear();
        game.flower_battle_effects
            .push_effect("blue", FlowerBattleEffect::acid_rain("green", 0));
        game.flower_battle_previous_attacker
            .insert("blue".into(), Some("green".into()));
        let mut vote = VoteState::new_target(
            1_000,
            1,
            vec!["blue".into()],
            "red",
            game.flower_battle_previous_attacker.clone(),
            OPTION_ACID_RAIN,
        );
        vote.vote("c-red", VoteChoice::TargetTeam("blue".into()), 500)
            .unwrap();
        game.flower_battle_votes.insert("red".into(), vote);

        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        let _ = evaluate_all_votes(&io, &mut game, GAME, false);

        assert_eq!(
            game.flower_battle_previous_attacker
                .get("blue")
                .and_then(|attacker| attacker.as_deref()),
            Some("green"),
            "rejected attack replaced the last successful attacker"
        );
    }
}
