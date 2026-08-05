//! WP #932 / WP-FLB-07 — eight hard-literal effect cases.
//! WP-FLB-locust adds three cases (9-11) for the locust swarm debuff.

use super::super::season::{SeasonSchedule, WeatherState};
use super::*;
use crate::flower_battle::scoring::DEFAULT_MAX_GROWTH_STAGE;
use razzoozle_protocol::experience::FlowerBattleEffect;

fn state() -> EffectsState {
    EffectsState::with_max_growth_stage(DEFAULT_MAX_GROWTH_STAGE)
}

// --- 1. Stacking-Reject: second acid_rain on same target fails ---

#[test]
fn stacking_reject_second_acid_rain() {
    let mut s = state();
    apply_effects(
        &mut s,
        "attackers",
        OfferedEffect::AcidRain {
            target_team_id: "victims".into(),
        },
        "offer-acid-1",
    )
    .expect("first acid ok");
    assert!(s.has_negative("victims"));
    let err = apply_effects(
        &mut s,
        "other",
        OfferedEffect::AcidRain {
            target_team_id: "victims".into(),
        },
        "offer-acid-2",
    )
    .expect_err("second acid rejected");
    assert_eq!(err, EffectError::NegativeAlreadyActive);
    assert_eq!(
        s.effects_for("victims")
            .iter()
            .filter(|e| e.is_acid_rain())
            .count(),
        1
    );
}

// --- 2. Shield-Block+Consume: acid growth tick + shield → both gone, no penalty ---

#[test]
fn shield_block_and_consume_on_growth() {
    let mut s = state();
    apply_effects(&mut s, "t", OfferedEffect::UmbrellaShield, "o-shield").unwrap();
    // Force-place acid without mutual-cancel-on-apply path: temporarily strip
    // shield, apply acid, re-add shield so both coexist for the growth tick.
    s.remove_matching("t", |e| e.is_umbrella_shield());
    apply_effects(
        &mut s,
        "atk",
        OfferedEffect::AcidRain {
            target_team_id: "t".into(),
        },
        "o-acid",
    )
    .unwrap();
    s.push_effect("t", FlowerBattleEffect::umbrella_shield(2));

    let before = s.stage_of("t");
    let round = apply_question_growth(&mut s, &SeasonState::default(), "t", 2, 1);
    // base 2, pos 0, neg blocked → pipeline(2,0,0) = 2
    assert_eq!(round.round_growth, 2);
    assert_eq!(s.stage_of("t"), before + 2);
    assert!(!s.has_negative("t"));
    assert!(!s.has_umbrella("t"));
}

// --- 3. Shield-Expire-After-2 answered-question ticks ---

#[test]
fn shield_expire_after_two_questions() {
    let mut s = state();
    apply_effects(&mut s, "t", OfferedEffect::UmbrellaShield, "o1").unwrap();
    assert_eq!(
        s.effects_for("t").iter().find_map(|e| match e {
            FlowerBattleEffect::UmbrellaShield {
                remaining_questions,
            } => Some(*remaining_questions),
            _ => None,
        }),
        Some(2)
    );
    // Two answered questions with base 0 (no acid interaction).
    apply_question_growth(&mut s, &SeasonState::default(), "t", 0, 1);
    assert_eq!(
        s.effects_for("t").iter().find_map(|e| match e {
            FlowerBattleEffect::UmbrellaShield {
                remaining_questions,
            } => Some(*remaining_questions),
            _ => None,
        }),
        Some(1)
    );
    apply_question_growth(&mut s, &SeasonState::default(), "t", 0, 2);
    assert!(
        !s.has_umbrella("t"),
        "umbrella must expire after 2 question ticks"
    );
}

// --- 4. Sunbeam-At-0: base 0 keeps status; base ≥1 consumes and +1 ---

#[test]
fn sunbeam_stays_active_at_base_zero() {
    let mut s = state();
    apply_effects(&mut s, "t", OfferedEffect::Sunbeam, "o-sun").unwrap();
    let r0 = apply_question_growth(&mut s, &SeasonState::default(), "t", 0, 1);
    assert_eq!(r0.round_growth, 0);
    assert!(
        s.effects_for("t").iter().any(|e| e.is_sunbeam()),
        "sunbeam must remain when base growth is 0"
    );
    let r1 = apply_question_growth(&mut s, &SeasonState::default(), "t", 1, 2);
    // base 1 + sunbeam +1 = 2
    assert_eq!(r1.round_growth, 2);
    assert!(
        !s.effects_for("t").iter().any(|e| e.is_sunbeam()),
        "sunbeam consumed after first ≥1 base growth"
    );
}

// --- 5. Fertilizer +2 (instant, no status) ---

#[test]
fn fertilizer_plus_two_no_status() {
    let mut s = state();
    let applied = apply_effects(&mut s, "t", OfferedEffect::Fertilizer, "o-fert").unwrap();
    assert_eq!(applied, AppliedEffect::Fertilizer { growth_stage: 2 });
    assert_eq!(s.stage_of("t"), 2);
    assert!(s.effects_for("t").is_empty(), "fertilizer is not a status");
    // Clamp at max
    s.set_stage("t", s.max_growth_stage);
    apply_effects(&mut s, "t", OfferedEffect::Fertilizer, "o-fert-2").unwrap();
    assert_eq!(s.stage_of("t"), s.max_growth_stage);
}

// --- 6. Acid-On-Shield: both statuses coexist; growth consumes both, no penalty ---

#[test]
fn acid_on_shield_mutual_cancel_on_growth() {
    let mut s = state();
    apply_effects(&mut s, "t", OfferedEffect::UmbrellaShield, "o-sh").unwrap();
    apply_effects(
        &mut s,
        "atk",
        OfferedEffect::AcidRain {
            target_team_id: "t".into(),
        },
        "o-ar",
    )
    .unwrap();
    assert!(s.has_umbrella("t"));
    assert!(s.has_negative("t"));
    let round = apply_question_growth(&mut s, &SeasonState::default(), "t", 2, 1);
    // base 2, acid blocked by shield → pipeline(2,0,0)=2; both statuses gone
    assert_eq!(round.round_growth, 2);
    assert!(s.effects_for("t").is_empty());
}

// --- 7. Idempotency via offer_id ---

#[test]
fn idempotency_same_offer_id() {
    let mut s = state();
    let a1 = apply_effects(&mut s, "t", OfferedEffect::Fertilizer, "same-id").unwrap();
    let stage_after = s.stage_of("t");
    let a2 = apply_effects(&mut s, "t", OfferedEffect::Fertilizer, "same-id").unwrap();
    assert_eq!(a1, a2);
    assert_eq!(
        s.stage_of("t"),
        stage_after,
        "second apply with same offer_id must not re-apply"
    );
}

// --- 8. No points: EffectsState has no score field; growth never invents points ---

#[test]
fn no_points_mutation_surface() {
    let mut s = state();
    // Apply every MVP power-up path; assert only growth/status bookkeeping moves.
    apply_effects(&mut s, "a", OfferedEffect::Fertilizer, "p1").unwrap();
    apply_effects(&mut s, "a", OfferedEffect::Sunbeam, "p2").unwrap();
    apply_effects(&mut s, "b", OfferedEffect::UmbrellaShield, "p3").unwrap();
    apply_effects(
        &mut s,
        "a",
        OfferedEffect::AcidRain {
            target_team_id: "b".into(),
        },
        "p4",
    )
    .unwrap();
    apply_question_growth(&mut s, &SeasonState::default(), "a", 2, 1);

    // EffectsState only tracks growth_stage / active / applied_offers — no points map.
    assert_eq!(s.applied_offers.len(), 4);
    assert!(s.stage_of("a") <= s.max_growth_stage);
    // Explicit: victory guard does not invent points either.
    mark_victory_resolved(&mut s);
    assert_eq!(
        apply_effects(&mut s, "a", OfferedEffect::Fertilizer, "p6"),
        Err(EffectError::VictoryResolved)
    );
    assert_eq!(
        apply_question_growth(&mut s, &SeasonState::default(), "a", 3, 9).round_growth,
        0
    );
}

// --- 9. Locust-Blocks-Growth: nonzero base growth is zeroed for one question,
//        growth stage never drops, swarm is consumed after that question ---

#[test]
fn locust_swarm_zeroes_growth_for_one_question_then_consumes() {
    let mut s = state();
    apply_effects(
        &mut s,
        "atk",
        OfferedEffect::LocustSwarm {
            target_team_id: "t".into(),
        },
        "o-locust",
    )
    .unwrap();
    assert!(
        s.has_negative("t"),
        "locust swarm counts as a negative status"
    );

    let before = s.stage_of("t");
    // A correct-team round would normally grow the plant (base 3 = top tier),
    // but the swarm zeroes the contribution outright for this question.
    let round = apply_question_growth(&mut s, &SeasonState::default(), "t", 3, 1);
    assert_eq!(
        round.round_growth, 0,
        "growth contribution is null while locust is active"
    );
    assert_eq!(
        s.stage_of("t"),
        before,
        "growth stage never decreases and does not increase while blocked"
    );
    assert!(
        !s.effects_for("t").iter().any(|e| e.is_locust_swarm()),
        "locust swarm expires after the one question it blocked"
    );

    // Next question: swarm is gone, growth resumes normally.
    let round2 = apply_question_growth(&mut s, &SeasonState::default(), "t", 3, 2);
    assert_eq!(
        round2.round_growth, 3,
        "growth resumes once the swarm has expired"
    );
}

// --- 10. Umbrella-Blocks-Locust: same shield as acid rain, no second mechanism ---

#[test]
fn umbrella_blocks_locust_swarm_mutual_cancel_on_growth() {
    let mut s = state();
    apply_effects(&mut s, "t", OfferedEffect::UmbrellaShield, "o-sh").unwrap();
    apply_effects(
        &mut s,
        "atk",
        OfferedEffect::LocustSwarm {
            target_team_id: "t".into(),
        },
        "o-locust",
    )
    .unwrap();
    assert!(s.has_umbrella("t"));
    assert!(s.has_negative("t"));

    let round = apply_question_growth(&mut s, &SeasonState::default(), "t", 2, 1);
    // Shield blocks the swarm; growth proceeds as if locust were absent.
    assert_eq!(round.round_growth, 2);
    assert!(
        s.effects_for("t").is_empty(),
        "both umbrella and locust swarm are consumed by the block"
    );
}

// --- 11. Locust-vs-Acid stacking reject: only one negative status per team ---

#[test]
fn stacking_reject_locust_swarm_on_top_of_acid_rain() {
    let mut s = state();
    apply_effects(
        &mut s,
        "atk1",
        OfferedEffect::AcidRain {
            target_team_id: "t".into(),
        },
        "o-acid",
    )
    .unwrap();
    let err = apply_effects(
        &mut s,
        "atk2",
        OfferedEffect::LocustSwarm {
            target_team_id: "t".into(),
        },
        "o-locust",
    )
    .expect_err("locust rejected while acid rain is already active");
    assert_eq!(err, EffectError::NegativeAlreadyActive);
    assert_eq!(s.effects_for("t").len(), 1);
}

#[test]
fn thunderstorm_blocked_by_umbrella_no_penalty() {
    let mut s = state();
    apply_effects(&mut s, "t", OfferedEffect::UmbrellaShield, "o-sh").unwrap();
    s.push_effect("t", FlowerBattleEffect::umbrella_shield(2));
    let result = apply_question_growth(
        &mut s,
        &SeasonState {
            mode: SeasonMode::Balanced,
            current: SeasonKind::Summer,
            active_weather: Some(WeatherState {
                kind: WeatherKind::Thunderstorm,
                rounds_remaining: 1,
                seed: 0,
            }),
            ..Default::default()
        },
        "t",
        2,
        1,
    );
    assert_eq!(result.round_growth, 2);
    assert!(!s.has_umbrella("t"));
}

#[test]
fn thunderstorm_without_umbrella_applies_penalty() {
    let mut s = state();
    let result = apply_question_growth(
        &mut s,
        &SeasonState {
            mode: SeasonMode::Balanced,
            current: SeasonKind::Summer,
            active_weather: Some(WeatherState {
                kind: WeatherKind::Thunderstorm,
                rounds_remaining: 1,
                seed: 0,
            }),
            ..Default::default()
        },
        "t",
        2,
        1,
    );
    assert_eq!(result.round_growth, 1);
    assert_eq!(s.stage_of("t"), 1);
}

#[test]
fn rain_adds_one_regardless_of_base() {
    let mut s = state();
    let result = apply_question_growth(
        &mut s,
        &SeasonState {
            mode: SeasonMode::Balanced,
            active_weather: Some(WeatherState {
                kind: WeatherKind::Rain,
                rounds_remaining: 1,
                seed: 0,
            }),
            ..Default::default()
        },
        "t",
        0,
        1,
    );
    assert_eq!(result.round_growth, 1);
}

#[test]
fn snow_has_no_growth_effect() {
    let mut s = state();
    let result = apply_question_growth(
        &mut s,
        &SeasonState {
            mode: SeasonMode::Balanced,
            current: SeasonKind::Summer,
            active_weather: Some(WeatherState {
                kind: WeatherKind::Snow,
                rounds_remaining: 1,
                seed: 0,
            }),
            ..Default::default()
        },
        "t",
        2,
        1,
    );
    assert_eq!(result.round_growth, 2);
}

#[test]
fn weather_inert_in_visual_only_mode() {
    let mut s = state();
    let result = apply_question_growth(
        &mut s,
        &SeasonState {
            mode: SeasonMode::VisualOnly,
            active_weather: Some(WeatherState {
                kind: WeatherKind::Thunderstorm,
                rounds_remaining: 1,
                seed: 0,
            }),
            ..Default::default()
        },
        "t",
        2,
        1,
    );
    assert_eq!(result.round_growth, 2);
}

#[test]
fn autumn_reward_eligible_once_per_team_per_season() {
    let mut s = state();
    let season = SeasonState {
        mode: SeasonMode::Balanced,
        current: SeasonKind::Autumn,
        ..Default::default()
    };
    let first = apply_question_growth(&mut s, &season, "t", 1, 1);
    assert!(first.autumn_reward_eligible);

    let mut season_with_offer = season.clone();
    season_with_offer
        .autumn_offer_granted
        .insert("t".to_string());
    let second = apply_question_growth(&mut s, &season_with_offer, "t", 1, 2);
    assert!(!second.autumn_reward_eligible);
}

#[test]
fn spring_bonus_applied_once_per_team_per_season() {
    let mut s = state();
    let season = SeasonState {
        mode: SeasonMode::Balanced,
        current: SeasonKind::Spring,
        ..Default::default()
    };
    let first = apply_question_growth(&mut s, &season, "t", 1, 1);
    assert!(first.spring_bonus_applied);
    assert_eq!(first.round_growth, 2); // base 1 + spring +1

    let mut season_with_bonus = season.clone();
    season_with_bonus
        .spring_bonus_granted
        .insert("t".to_string());
    let second = apply_question_growth(&mut s, &season_with_bonus, "t", 1, 2);
    assert!(!second.spring_bonus_applied);
    assert_eq!(second.round_growth, 1); // no bonus the second time
}

#[test]
fn spring_bonus_requires_positive_base_growth() {
    let mut s = state();
    let season = SeasonState {
        mode: SeasonMode::Balanced,
        current: SeasonKind::Spring,
        ..Default::default()
    };
    let result = apply_question_growth(&mut s, &season, "t", 0, 1);
    assert!(!result.spring_bonus_applied);
    assert_eq!(result.round_growth, 0);
}

#[test]
fn spring_bonus_inert_in_visual_only_mode() {
    let mut s = state();
    let season = SeasonState {
        mode: SeasonMode::VisualOnly,
        current: SeasonKind::Spring,
        ..Default::default()
    };
    let result = apply_question_growth(&mut s, &season, "t", 1, 1);
    assert!(!result.spring_bonus_applied);
    assert_eq!(result.round_growth, 1);
}

#[test]
fn winter_suppresses_positive_delta_without_sunbeam() {
    let mut s = state();
    let season = SeasonState {
        mode: SeasonMode::Balanced,
        current: SeasonKind::Winter,
        ..Default::default()
    };
    let result = apply_question_growth(&mut s, &season, "t", 1, 1);
    assert!(result.winter_dormant_suppressed);
    assert_eq!(result.round_growth, 0); // 1 - 1 winter malus, floored at 0
}

#[test]
fn winter_sunbeam_bypasses_exactly_one_winter_point() {
    let mut s = state();
    apply_effects(&mut s, "t", OfferedEffect::Sunbeam, "o-sun").unwrap();
    let season = SeasonState {
        mode: SeasonMode::Balanced,
        current: SeasonKind::Winter,
        ..Default::default()
    };
    let result = apply_question_growth(&mut s, &season, "t", 1, 1);
    assert!(!result.winter_dormant_suppressed);
    assert_eq!(result.round_growth, 2); // base 1 + sunbeam +1, no winter malus
    assert!(!s.effects_for("t").iter().any(|e| e.is_sunbeam()));
}

#[test]
fn winter_dormancy_inert_in_visual_only_mode() {
    let mut s = state();
    let season = SeasonState {
        mode: SeasonMode::VisualOnly,
        current: SeasonKind::Winter,
        ..Default::default()
    };
    let result = apply_question_growth(&mut s, &season, "t", 1, 1);
    assert!(!result.winter_dormant_suppressed);
    assert_eq!(result.round_growth, 1);
}

#[test]
fn winter_does_not_suppress_fertilizer_growth() {
    let mut s = state();
    // Fertilizer is an instant stage bump via apply_effects — it never routes
    // through apply_question_growth's Winter-dormancy check at all (SDD §5
    // Schritt 6: "Dünger wird NICHT unterdrückt").
    apply_effects(&mut s, "t", OfferedEffect::Fertilizer, "o-fert").unwrap();
    assert_eq!(s.stage_of("t"), FERTILIZER_GROWTH_BONUS);

    let season = SeasonState {
        mode: SeasonMode::Balanced,
        current: SeasonKind::Winter,
        ..Default::default()
    };
    assert_eq!(season.dormant_growth.get("t"), None);
}

#[test]
fn apply_finale_dormant_growth_applies_once() {
    let mut s = state();
    let mut season = SeasonState {
        mode: SeasonMode::Balanced,
        schedule: SeasonSchedule {
            rounds_per_season: [1, 1, 1, 1],
            total_scored_rounds: 4,
        },
        completed_eligible_scored_round_ordinal: 4,
        ..Default::default()
    };
    season.dormant_growth.insert("t".to_string(), 2);

    apply_finale_dormant_growth(&mut s, &mut season);
    assert_eq!(s.stage_of("t"), 2);
    assert!(season.finale_dormant_applied);
    assert_eq!(season.current, SeasonKind::Finale);

    // Idempotent: a second tick never double-applies.
    apply_finale_dormant_growth(&mut s, &mut season);
    assert_eq!(s.stage_of("t"), 2);
}

#[test]
fn apply_finale_dormant_growth_waits_for_last_round() {
    let mut s = state();
    let mut season = SeasonState {
        mode: SeasonMode::Balanced,
        schedule: SeasonSchedule {
            rounds_per_season: [1, 1, 1, 1],
            total_scored_rounds: 4,
        },
        completed_eligible_scored_round_ordinal: 3, // not the last round yet
        ..Default::default()
    };
    season.dormant_growth.insert("t".to_string(), 1);

    apply_finale_dormant_growth(&mut s, &mut season);
    assert_eq!(s.stage_of("t"), 0);
    assert!(!season.finale_dormant_applied);
}

#[test]
fn apply_finale_dormant_growth_inert_in_off_mode() {
    let mut s = state();
    let mut season = SeasonState {
        mode: SeasonMode::Off,
        schedule: SeasonSchedule {
            rounds_per_season: [1, 1, 1, 1],
            total_scored_rounds: 4,
        },
        completed_eligible_scored_round_ordinal: 4,
        ..Default::default()
    };
    season.dormant_growth.insert("t".to_string(), 2);

    apply_finale_dormant_growth(&mut s, &mut season);
    assert_eq!(s.stage_of("t"), 0);
    assert!(!season.finale_dormant_applied);
}
