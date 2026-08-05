use super::*;

#[test]
fn compute_season_schedule_eight_rounds_even() {
    let schedule = compute_season_schedule(8);
    assert_eq!(schedule.rounds_per_season, [2, 2, 2, 2]);
    assert_eq!(schedule.total_scored_rounds, 8);
}

#[test]
fn compute_season_schedule_ten_rounds_distribution() {
    let schedule = compute_season_schedule(10);
    assert_eq!(schedule.rounds_per_season, [3, 3, 2, 2]);
    assert_eq!(schedule.total_scored_rounds, 10);
}

#[test]
fn compute_season_schedule_twenty_rounds_balanced() {
    let schedule = compute_season_schedule(20);
    assert_eq!(schedule.rounds_per_season, [5, 5, 5, 5]);
}

#[test]
fn compute_season_schedule_four_rounds_one_each() {
    let schedule = compute_season_schedule(4);
    assert_eq!(schedule.rounds_per_season, [1, 1, 1, 1]);
}

#[test]
fn compute_season_schedule_six_rounds_table() {
    let schedule = compute_season_schedule(6);
    assert_eq!(schedule.rounds_per_season, [2, 2, 1, 1]);
}

#[test]
fn compute_season_schedule_zero_rounds() {
    let schedule = compute_season_schedule(0);
    assert_eq!(schedule.rounds_per_season, [0, 0, 0, 0]);
    assert_eq!(schedule.total_scored_rounds, 0);
}

#[test]
fn compute_season_schedule_is_deterministic() {
    let first = compute_season_schedule(10);
    let second = compute_season_schedule(10);
    assert_eq!(first, second);
}

#[test]
fn season_for_index_follows_schedule_boundaries() {
    let schedule = compute_season_schedule(10);

    for idx in 0u32..3 {
        assert_eq!(season_for_index(idx, &schedule), SeasonKind::Spring);
    }
    for idx in 3u32..6 {
        assert_eq!(season_for_index(idx, &schedule), SeasonKind::Summer);
    }
    for idx in 6u32..8 {
        assert_eq!(season_for_index(idx, &schedule), SeasonKind::Autumn);
    }
    for idx in 8u32..10 {
        assert_eq!(season_for_index(idx, &schedule), SeasonKind::Winter);
    }
}

#[test]
fn season_for_index_skips_zero_length_bucket() {
    let schedule = SeasonSchedule {
        rounds_per_season: [0, 1, 1, 0],
        total_scored_rounds: 2,
    };
    assert_eq!(season_for_index(0, &schedule), SeasonKind::Summer);
}

#[test]
fn season_for_index_zero_schedule_defaults_to_winter() {
    let schedule = SeasonSchedule {
        rounds_per_season: [0, 0, 0, 0],
        total_scored_rounds: 0,
    };
    assert_eq!(season_for_index(0, &schedule), SeasonKind::Winter);
    assert_eq!(season_for_index(1, &schedule), SeasonKind::Winter);
    assert_eq!(season_for_index(999, &schedule), SeasonKind::Winter);
}

#[test]
fn evaluate_season_start_gate_rejects_below_minimum() {
    assert!(matches!(
        evaluate_season_start_gate(3),
        Err("seasonInsufficientQuestions")
    ));
}

#[test]
fn evaluate_season_start_gate_accepts_minimum() {
    let schedule = evaluate_season_start_gate(4).expect("minimum eligible questions allowed");
    assert_eq!(schedule.rounds_per_season, [1, 1, 1, 1]);
}

#[test]
fn evaluate_season_start_gate_rejects_empty() {
    assert!(matches!(
        evaluate_season_start_gate(0),
        Err("seasonInsufficientQuestions")
    ));
}
