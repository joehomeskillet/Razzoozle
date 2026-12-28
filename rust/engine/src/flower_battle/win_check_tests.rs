use super::*;

fn place_teams(stages: &[(&str, u8)], scores: &[(&str, i32)]) -> Vec<TeamStanding> {
    let mut effects = EffectsState::with_max_growth_stage(VICTORY_GROWTH_STAGE);
    for (team_id, stage) in stages {
        effects.set_stage(team_id, *stage);
    }
    let teams = scores
        .iter()
        .map(|(team_id, points)| TeamStanding {
            team_id: (*team_id).to_owned(),
            points: *points,
            ..TeamStanding::default()
        })
        .collect();
    rank_teams(&effects, teams)
}

#[test]
fn stage_10_beats_a_higher_score() {
    let rankings = place_teams(&[("red", 10), ("blue", 7)], &[("red", 100), ("blue", 200)]);
    assert_eq!(winner_team_ids(&rankings), ["red"]);
}

#[test]
fn quiz_points_break_equal_growth_at_and_below_stage_10() {
    for stage in [8, 10] {
        let rankings = place_teams(
            &[("red", stage), ("blue", stage), ("green", stage - 1)],
            &[("red", 50), ("blue", 80), ("green", 100)],
        );
        assert_eq!(winner_team_ids(&rankings), ["blue"]);
    }
}

#[test]
fn shared_winners_have_the_same_rank() {
    let rankings = place_teams(
        &[("red", 8), ("blue", 8), ("green", 3), ("yellow", 4)],
        &[("red", 40), ("blue", 40), ("green", 999), ("yellow", 20)],
    );
    assert_eq!(winner_team_ids(&rankings), ["blue", "red"]);
    assert_eq!(
        rankings.iter().map(|team| team.rank).collect::<Vec<_>>(),
        [Some(1), Some(1), Some(3), Some(4)]
    );
    assert_eq!(rankings[2].team_id, "yellow");
}

#[test]
fn missing_growth_and_missing_score_default_to_zero() {
    let rankings = place_teams(&[("red", 1)], &[("blue", 100)]);
    assert_eq!(winner_team_ids(&rankings), ["red"]);
    assert_eq!(rankings[0].points, 0);
    assert_eq!(rankings[1].growth_stage, Some(0));
}
