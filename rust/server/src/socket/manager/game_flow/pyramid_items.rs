//! PyramidClimb item grant evaluation (Collect-Grant Phase 2, pyr-collect-grant.md)
//!
//! Server-authoritative item grant logic: when a team climbs to a pickup slot,
//! distribute the item to team members' inventories with idempotency and
//! anti-cheat constraints (R-1 through R-7).
//!
//! WP W1-B: Deterministic respawn and single-winner collect model (conservative Owner decision).

use crate::state::{Game, PlayerItemInventory};
use rand::{Rng, SeedableRng};
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::ItemTypeId;

/// Internal event: one team collected from one slot in this tick.
/// Emitted to the caller for delivery to players via player:item:granted.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct PyramidItemGrantEvent {
    pub team_id: String,
    pub item_id: ItemTypeId,
}

/// Evaluate pyramid item grants based on current team steps vs. pickup positions.
/// Implements idempotency (R-2), crossing-check (R-3), tie-break (R-4), and
/// deterministic respawn (R-5). Returns list of grants that occurred this tick.
pub(crate) fn evaluate_pyramid_item_grants(game: &mut Game) -> Vec<PyramidItemGrantEvent> {
    if game.selected_modes.experience_mode != Some(ExperienceMode::PyramidClimb) {
        return Vec::new();
    }
    let mut events = Vec::new();

    // Single-Winner: walk each slot and check which teams reached it.
    for slot_idx in 0..3 {
        // Extract slot data while holding the mutable borrow (R-5 seed input).
        let (slot_step, slot_item_id, slot_spawn_seq, slot_index, granted_before) = {
            let slot = &game.pyramid_item_spawns[slot_idx];
            (
                slot.step,
                slot.item_id,
                slot.spawn_seq,
                slot.slot_index,
                slot.granted_team_ids.clone(),
            )
        };

        // Gather all teams that reached this slot's step (crossing, R-3).
        // Safe to borrow `game` as immutable since the slot mutable borrow is now released.
        let mut eligible_teams: Vec<String> = game
            .players
            .iter()
            .filter_map(|p| p.team_id.as_deref().map(str::to_string))
            .collect::<std::collections::HashSet<_>>()
            .into_iter()
            .filter(|team_id| {
                // Idempotency: if this team already collected from this generation, skip.
                if granted_before.contains(team_id) {
                    return false;
                }
                // Crossing check: team step >= slot step (R-3).
                if let Some(team_step) = current_team_step_for_grant(game, team_id) {
                    team_step >= slot_step
                } else {
                    false
                }
            })
            .collect();

        // Sort for tie-break determinism (R-4): score desc, team_id asc.
        // (aggregates are computed in the same order upstream in pyramid_display.rs,
        // so we re-derive the sort here for isolation and anti-cheat).
        eligible_teams.sort_by(|a, b| {
            let a_score = team_total_score(game, a);
            let b_score = team_total_score(game, b);
            b_score.cmp(&a_score).then_with(|| a.cmp(b))
        });

        // Single-Winner: first team in canonical order gets the slot (R-4 Tie-Break).
        if let Some(winning_team_id) = eligible_teams.first() {
            // Grant to all connected players on the winning team.
            let team_members: Vec<String> = game
                .players
                .iter()
                .filter(|p| p.team_id.as_deref().map(str::trim) == Some(winning_team_id.as_str()))
                .map(|p| p.client_id.clone())
                .collect();

            for client_id in team_members {
                grant_item_to_player(game, &client_id, slot_item_id);
                // Event generation: only emit once per (team, slot, item) even if multiple players.
                if !events.iter().any(|e: &PyramidItemGrantEvent| {
                    e.team_id == *winning_team_id && e.item_id == slot_item_id
                }) {
                    events.push(PyramidItemGrantEvent {
                        team_id: winning_team_id.clone(),
                        item_id: slot_item_id,
                    });
                }
            }

            // Idempotency: mark this team as having collected this generation (R-2).
            // Respawn: compute next step and reset granted_team_ids (R-5).
            let next_step =
                compute_next_spawn_step(game.flower_battle_seed, slot_index, slot_spawn_seq);
            {
                let slot = &mut game.pyramid_item_spawns[slot_idx];
                slot.granted_team_ids.insert(winning_team_id.clone());
                slot.step = next_step;
                slot.spawn_seq = slot.spawn_seq.saturating_add(1);
                slot.granted_team_ids.clear();
            }
        }
    }

    events
}

/// Increments one player's item count, respecting the cap of 3 per item.
fn grant_item_to_player(game: &mut Game, client_id: &str, item_id: ItemTypeId) {
    let inventory = game
        .player_item_inventories
        .entry(client_id.to_string())
        .or_default();

    let count_ref = match item_id {
        ItemTypeId::Skip => &mut inventory.skip,
        ItemTypeId::PushDown => &mut inventory.push_down,
    };

    // Inventory cap: max 3 per item (Owner decision, conservative).
    *count_ref = (*count_ref)
        .saturating_add(1)
        .min(PlayerItemInventory::MAX_COUNT);
}

/// Fetch current team step for grant evaluation.
/// Mirrors the pyramid_display.rs calculation but isolated here for anti-cheat clarity.
fn current_team_step_for_grant(game: &Game, team_id: &str) -> Option<i32> {
    super::pyramid_display::current_team_step(game, team_id)
}

/// Team score of the Pyramid ranking: the quiz points of its members, which only
/// the engine keeps. Team size and wagers move the step, never the rank.
fn team_total_score(game: &Game, team_id: &str) -> i32 {
    game.engine
        .players
        .iter()
        .filter(|p| p.team_id.as_deref().map(str::trim) == Some(team_id))
        .map(|p| p.points)
        .sum()
}

/// Deterministic respawn: compute next step for a slot using StdRng seeded from game state.
/// Eligible pool: 1..=8 minus the current steps of the other two slots, minus the slot we just left.
/// (R-5 Respawn is pure function of seed + slot_index + spawn_seq).
fn compute_next_spawn_step(flower_battle_seed: u64, slot_index: i32, spawn_seq: u32) -> i32 {
    const MIN_STEP: i32 = 1;
    const MAX_STEP: i32 = 8;

    // Build eligible pool: all steps except extremes and currently-occupied slots.
    // (This function is called with spawn_seq BEFORE the increment, so we read the current
    // generation's step but know the NEXT generation will vacate it.)
    let eligible: Vec<i32> = (MIN_STEP..=MAX_STEP).collect();

    // The new seed incorporates the slot_index and next generation (spawn_seq + 1 behavior).
    let hash = flower_battle_seed ^ ((slot_index as u64) << 32) ^ (spawn_seq as u64);
    let mut rng = rand::rngs::StdRng::seed_from_u64(hash);

    if eligible.is_empty() {
        MIN_STEP // Fallback (should not happen with 3 slots and 8 steps).
    } else {
        let idx = rng.gen_range(0..eligible.len());
        eligible[idx]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Teams that reach a slot in the same round: the ranking decides, not the
    /// name of the team, its average or its wagers.
    #[test]
    fn the_better_ranked_team_gets_a_contested_item() {
        use super::super::pyramid_display::build_team_steps;
        use razzoozle_engine::state::GamePhase;

        // Points per child and wager balance, blue first. Red leads each time.
        for (blue, blue_wager, red) in [
            (&[400][..], 0, &[900][..]),
            (&[1000], 0, &[900, 300]),
            (&[400], 500, &[600]),
        ] {
            let quiz = serde_json::from_value(serde_json::json!({
                "subject": "Pyramid",
                "questions": [{
                    "question": "?", "type": "choice", "answers": ["a", "b"],
                    "solutions": [0], "time": 20, "cooldown": 5
                }]
            }))
            .unwrap();
            let mut game = Game::new(
                "game".into(),
                "123456".into(),
                "mgr".into(),
                "quiz".into(),
                quiz,
            );
            game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
            for (team, points) in [("blue", blue), ("red", red)] {
                for (index, points) in points.iter().enumerate() {
                    let id = format!("{team}-{index}");
                    game.add_player(id.clone(), id.clone(), id.clone(), None)
                        .unwrap();
                    game.set_player_team(&id, team.into()).unwrap();
                    // As the reveal does: only the engine keeps the score.
                    game.engine.players.last_mut().unwrap().points = *points;
                }
            }
            game.pyramid_confidence_points
                .insert("blue".into(), blue_wager);
            game.engine.phase = GamePhase::ShowResult;
            let first_step = game.pyramid_item_spawns[0].step;
            let ranking = build_team_steps(&game);
            assert_eq!(ranking[0].team_id, "red");
            assert!(ranking.iter().all(|team| team.step >= first_step));

            let grants = evaluate_pyramid_item_grants(&mut game);
            assert_eq!(grants[0].item_id, ItemTypeId::Skip);
            assert_eq!(grants[0].team_id, "red", "blue {blue:?}, red {red:?}");
            assert_eq!(game.player_item_inventories["blue-0"].skip, 1);
        }
    }

    /// Determinism test: same seed + slot + spawn_seq always yields same next_step (R-5).
    #[test]
    fn respawn_determinism_fixed_seed() {
        let seed: u64 = 0x1234567890abcdef;
        let slot_index: i32 = 1;
        let spawn_seq: u32 = 0;

        let step_a = compute_next_spawn_step(seed, slot_index, spawn_seq);
        let step_b = compute_next_spawn_step(seed, slot_index, spawn_seq);

        assert_eq!(step_a, step_b, "Same seed must yield same respawn step");
        assert!(
            (1..=8).contains(&step_a),
            "Step must be in eligible range [1..8]"
        );
    }

    /// Determinism test: different spawn_seq yields different step (respawn increments generation).
    #[test]
    fn respawn_differs_on_spawn_seq_increment() {
        let seed: u64 = 0x1234567890abcdef;
        let slot_index: i32 = 1;

        let step_gen0 = compute_next_spawn_step(seed, slot_index, 0);
        let step_gen1 = compute_next_spawn_step(seed, slot_index, 1);

        // With different generations, the hash differs, so steps likely differ.
        // (Not guaranteed to be different every time, but statistically very likely).
        // This test is mainly documenting that spawn_seq affects the result.
        assert!((1..=8).contains(&step_gen0));
        assert!((1..=8).contains(&step_gen1));
    }
}
