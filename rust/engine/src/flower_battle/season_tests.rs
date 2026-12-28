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
        Err(StartWarningReason::SeasonInsufficientQuestions)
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
        Err(StartWarningReason::SeasonInsufficientQuestions)
    ));
}

#[test]
fn weather_seed_is_deterministic() {
    let first = weather_seed(9_223_372_036_854_775_807, 42);
    let second = weather_seed(9_223_372_036_854_775_807, 42);
    assert_eq!(first, second);
}

#[test]
fn weather_seed_changes_with_round_ordinal() {
    let first = weather_seed(123, 1);
    let second = weather_seed(123, 2);
    assert_ne!(first, second);
}

#[test]
fn draw_weather_snow_only_in_winter() {
    for season in [SeasonKind::Spring, SeasonKind::Summer, SeasonKind::Autumn] {
        for seed in 0u64..500u64 {
            assert_ne!(draw_weather(seed, season, true), WeatherKind::Snow);
        }
    }
}

#[test]
fn draw_weather_weighting_statistical() {
    let mut summer_thunderstorm = 0u32;
    let mut spring_thunderstorm = 0u32;
    let mut summer_rain = 0u32;
    let mut spring_rain = 0u32;
    for seed in 0u64..2000u64 {
        let summer = draw_weather(seed, SeasonKind::Summer, true);
        if matches!(summer, WeatherKind::Thunderstorm) {
            summer_thunderstorm += 1;
        }
        if matches!(summer, WeatherKind::Rain) {
            summer_rain += 1;
        }

        let spring = draw_weather(seed, SeasonKind::Spring, true);
        if matches!(spring, WeatherKind::Thunderstorm) {
            spring_thunderstorm += 1;
        }
        if matches!(spring, WeatherKind::Rain) {
            spring_rain += 1;
        }
    }

    assert!(summer_thunderstorm > spring_thunderstorm);
    assert!(summer_thunderstorm >= spring_thunderstorm + 10);
    assert!(spring_rain > summer_rain);
    assert!(spring_rain >= summer_rain + 10);
}

#[test]
fn advance_season_weather_lifecycle() {
    let mut state = SeasonState::default();
    assert!(state.active_weather.is_none());
    assert!(state.announced_weather.is_none());

    advance_season_weather(&mut state, 12, 0, true);
    assert!(state.active_weather.is_none());
    assert!(state.announced_weather.is_some());

    advance_season_weather(&mut state, 12, 1, true);
    assert!(state.active_weather.is_some());
    assert_eq!(state.active_weather.as_ref().unwrap().rounds_remaining, 2);
    assert!(state.announced_weather.is_some());

    let active = state.active_weather.unwrap();
    advance_season_weather(&mut state, 12, 2, true);
    assert_eq!(state.active_weather.as_ref().unwrap().rounds_remaining, 1);

    advance_season_weather(&mut state, 12, 3, true);
    assert!(state.active_weather.is_some() || state.announced_weather.is_some());
    assert_eq!(
        state.active_weather.as_ref().unwrap_or(&active).kind,
        active.kind
    );

    for idx in 4u32..12 {
        advance_season_weather(&mut state, 12, idx, true);
        assert!(!(state.active_weather.is_none() && state.announced_weather.is_none()));
    }
}

#[test]
fn is_finale_night_tests() {
    assert!(is_finale_night(6, 8));
    assert!(!is_finale_night(5, 8));
    assert!(!is_finale_night(0, 1));
    assert!(!is_finale_night(0, 0));
}

#[test]
fn accumulate_dormant_growth_caps_at_two() {
    let mut season = SeasonState::default();
    accumulate_dormant_growth(&mut season, "t");
    accumulate_dormant_growth(&mut season, "t");
    accumulate_dormant_growth(&mut season, "t");
    assert_eq!(season.dormant_growth.get("t"), Some(&2));
}
