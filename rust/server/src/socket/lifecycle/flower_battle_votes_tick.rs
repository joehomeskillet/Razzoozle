//! FlowerBattle pre-reveal vote evaluation (WP #933 L-03/L-04).

use crate::state::{get_now_ms, Game};
use razzoozle_engine::flower_battle::{
    apply_effects, offer_seed, powerup_requires_target, record_attack, OfferedEffect, VoteState,
    VotingResult, OPTION_ACID_RAIN, OPTION_FERTILIZER, OPTION_LOCUST_SWARM, OPTION_SUNBEAM,
    OPTION_UMBRELLA_SHIELD, TARGET_VOTE_TIMEOUT_MS,
};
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
        if !is_flower_battle(&game) || game.flower_battle_effects.victory_resolved {
            return;
        }
        evaluate_all_votes(io, &mut game, game_id, /*allow_open_target=*/ true)
    };

    if need_target_wait {
        tokio::time::sleep(Duration::from_millis(TARGET_VOTE_TIMEOUT_MS as u64)).await;
        let mut game = game_ref.lock().unwrap();
        if game.flower_battle_effects.victory_resolved {
            return;
        }
        let _ = evaluate_all_votes(io, &mut game, game_id, /*allow_open_target=*/ false);
    }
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
                let offer_id = active_offer_id(game_id, game, &team_id);
                emit_powerup_selected(
                    io,
                    game_id,
                    &team_id,
                    &offer_id,
                    option_index,
                    &option_id,
                    force_ms,
                );
                if powerup_requires_target(&option_id) {
                    if allow_open_target {
                        let candidates = other_team_ids(game, &team_id);
                        let now = get_now_ms() as i64;
                        let seed = offer_seed(
                            game_id,
                            &team_id,
                            game.engine.current_question_index as i32,
                        );
                        let prev = game.flower_battle_previous_attacker.clone();
                        let target_vote = VoteState::new_target(
                            now + TARGET_VOTE_TIMEOUT_MS,
                            seed,
                            candidates,
                            team_id.clone(),
                            prev,
                            option_id.clone(),
                        );
                        game.flower_battle_votes
                            .insert(team_id.clone(), target_vote);
                        opened_target = true;
                    } else {
                        // No further transition possible without a target
                        // window (already past it) — dead-end, close it out.
                        emit_powerup_selected(
                            io,
                            game_id,
                            &team_id,
                            &offer_id,
                            option_index,
                            &option_id,
                            force_ms,
                        );
                        vote_closed = true;
                    }
                } else {
                    if let Some(offered) = option_to_offered(&option_id, None) {
                        apply_and_emit(io, game, game_id, &team_id, offered, &option_id);
                        effects_applied = true;
                    } else {
                        warn!(
                            "FLB powerup apply failed (no target): gameId={} team={} option_id={}",
                            game_id, team_id, option_id
                        );
                    }
                    vote_closed = true;
                }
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
                    apply_and_emit(io, game, game_id, &attacker, offered, &option_id);
                    effects_applied = true;
                    record_attack(
                        &mut game.flower_battle_previous_attacker,
                        &target,
                        &attacker,
                    );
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

    // WP-EFFECT-VISIBLE: Emit player statuses after applying effects so
    // clients see the new active_effects immediately (not after next reveal).
    if effects_applied {
        emit_player_statuses(io, game_id, game);
    }

    opened_target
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
) {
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
        }
        Err(e) => {
            warn!(
                "FLB apply_effects failed: gameId={} team={} err={:?}",
                game_id, acting_team, e
            );
        }
    }
}
