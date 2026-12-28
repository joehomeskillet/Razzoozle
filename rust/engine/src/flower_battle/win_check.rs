//! Shared Flower Battle ranking for regular, early and interrupted finales.

use super::effects::EffectsState;
use razzoozle_protocol::status::TeamStanding;

/// Cumulative plant growth stage that ends the battle immediately.
pub const VICTORY_GROWTH_STAGE: u8 = 10;

/// Plant ceiling (`EffectsState.max_growth_stage`) — same as victory threshold.
pub const PLANT_MAX_GROWTH_STAGE: u8 = VICTORY_GROWTH_STAGE;

/// Order teams by growth, then by quiz points. Team IDs only stabilize the
/// order of shared ranks. Keep plants whose last player was removed.
pub fn rank_teams(effects: &EffectsState, mut teams: Vec<TeamStanding>) -> Vec<TeamStanding> {
    teams.retain(|team| !team.team_id.trim().is_empty());
    for team_id in effects.growth_stage.keys() {
        if !teams.iter().any(|team| &team.team_id == team_id) {
            teams.push(TeamStanding {
                team_id: team_id.clone(),
                ..TeamStanding::default()
            });
        }
    }
    for team in &mut teams {
        team.growth_stage = Some(effects.stage_of(&team.team_id));
    }
    teams.sort_by(|a, b| {
        (b.growth_stage, b.points)
            .cmp(&(a.growth_stage, a.points))
            .then_with(|| a.team_id.cmp(&b.team_id))
    });

    let mut previous = None;
    let mut rank = 0;
    for (index, team) in teams.iter_mut().enumerate() {
        let key = (team.growth_stage, team.points);
        if previous != Some(key) {
            rank = index as i32 + 1;
            previous = Some(key);
        }
        team.rank = Some(rank);
    }
    teams
}

pub fn winner_team_ids(standings: &[TeamStanding]) -> Vec<String> {
    standings
        .iter()
        .take_while(|team| team.rank == Some(1))
        .map(|team| team.team_id.clone())
        .collect()
}

#[cfg(test)]
#[path = "win_check_tests.rs"]
mod win_check_tests;
