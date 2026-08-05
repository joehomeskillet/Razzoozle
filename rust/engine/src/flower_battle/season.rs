//! FlowerBattle Season/Weather contract types (WP-SEASON-0).
//!
//! Contract-freeze only — pure type definitions + serde derives, NO gameplay
//! logic yet (schedule computation lands in WP-SEASON-1, resolution-order
//! docking in WP-SEASON-2, weather seeding in WP-SEASON-5). See
//! `docs/sdd/flower-battle-v3-seasons.md` §3 for the wire skizze this module
//! implements, and §13 (Addendum V1.1) for the Rain/Thunderstorm/Snow weather
//! kinds added by owner decision on top of the original 4.
//!
//! Rides the existing `FlowerBattleState`/`Game` envelope additively — no new
//! `GamePhase`, no second root state (SDD §1 non-goal).

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

/// One of the four seasons, or the one-shot Finale ("Fruehlingserwachen")
/// event. Finale is a `SeasonKind` value, never a 5th `GamePhase` (SDD §1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SeasonKind {
    #[default]
    Spring,
    Summer,
    Autumn,
    Winter,
    Finale,
}

/// Season system activation level. `Balanced` is the product default;
/// `Off` is also the safe fallback for pre-v9 snapshot restore (SDD §9).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SeasonMode {
    #[default]
    Off,
    VisualOnly,
    Balanced,
    Chaotic,
}

/// Deterministic round allocation across the 4 seasons, computed once at
/// game start from the eligible (scored, non-practice) question count —
/// NEVER from wall-clock (SDD §4). `WP-SEASON-1` implements the algorithm
/// that fills this struct; this WP only freezes the shape.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct SeasonSchedule {
    /// `[spring, summer, autumn, winter]` round counts, ceil-div distributed
    /// with overshoot returned to the earliest seasons (SDD §4).
    pub rounds_per_season: [u32; 4],
    /// Sum of `rounds_per_season` — the total eligible scored round count.
    pub total_scored_rounds: u32,
}

/// Weather kind. Sunbeam/AcidRain/UmbrellaShield/Fertilizer are existing
/// power-up effects reused under a weather framing (SDD §3); Rain/
/// Thunderstorm/Snow are global weather added by owner decision (SDD §13 /
/// Addendum V1.1) and are NOT tied to any single team.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WeatherKind {
    /// Umgeht GENAU 1 Winterpunkt (SDD §5 Schritt 2/6).
    Sunbeam,
    /// Existing effect — weather framing only.
    AcidRain,
    /// Existing effect — weather framing only.
    UmbrellaShield,
    /// NICHT von Winter unterdrückt (SDD §5 Schritt 6, Produktvorgabe).
    Fertilizer,
    /// +1 Wachstum für ALLE Teams in der Runde (Addendum V1.1).
    Rain,
    /// -1 für alle Teams außer Schirm-geschützte (Addendum V1.1).
    Thunderstorm,
    /// Rein visuell, keine Wachstumswirkung (Addendum V1.1).
    Snow,
}

/// Active weather instance. At most one at a time (SDD §3/§9).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WeatherState {
    pub kind: WeatherKind,
    /// 1-2 rounds remaining before this weather ends.
    pub rounds_remaining: u8,
    /// Server-authoritative CSPRNG draw (same source as `flower_battle_seed`,
    /// WP #939A) — never `Math.random`, never client-seeded.
    pub seed: u64,
}

/// Full Season/Weather state carried on `Game` (SDD §3), snapshotted
/// additively at `SNAPSHOT_VERSION` ≥ 9 (SDD §9).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct SeasonState {
    pub mode: SeasonMode,
    pub schedule: SeasonSchedule,
    pub current: SeasonKind,
    /// Rundenbasierter Fortschritt — NIE Wall-Clock. Counts only
    /// season-relevant (scored, non-practice) rounds (SDD §4).
    pub completed_eligible_scored_round_ordinal: u32,
    /// Per-team accumulated Winter-suppressed growth, capped at 2 (SDD §5
    /// Schritt 6), applied exactly once at the Finale trigger (SDD §5
    /// Schritt 11).
    pub dormant_growth: HashMap<String, u8>,
    /// Idempotency guard — the Spring bonus is granted at most once per
    /// team per season (SDD §5 Schritt 4).
    pub spring_bonus_granted: HashSet<String>,
    /// Idempotency guard — the Autumn reward offer is granted at most once
    /// per team per season (SDD §5 Schritt 5).
    pub autumn_offer_granted: HashSet<String>,
    /// At most one active weather at a time, serverseitig geseedet.
    pub active_weather: Option<WeatherState>,
    /// Set exactly one round before `active_weather` (SDD §Weather).
    pub announced_weather: Option<WeatherKind>,
    /// Idempotency guard for the one-shot Finale `dormant_growth` apply
    /// (SDD §5 Schritt 11) — prevents a double-apply on a repeated tick.
    pub finale_dormant_applied: bool,
}

/// SDD §4 schedule algorithm. Ceil-div across 4 seasons, overshoot returned
/// to the earliest seasons so the sum is always exactly `eligible_count`.
pub fn compute_season_schedule(eligible_count: u32) -> SeasonSchedule {
    let per_season = eligible_count.div_ceil(4);
    let mut rounds = [per_season; 4];
    let overshoot = (per_season * 4).saturating_sub(eligible_count);
    for round in rounds
        .iter_mut()
        .skip(4usize.saturating_sub(overshoot as usize))
    {
        *round = round.saturating_sub(1);
    }
    SeasonSchedule {
        rounds_per_season: rounds,
        total_scored_rounds: eligible_count,
    }
}

/// Which season a given 0-based scored-round index falls into, given a
/// computed `SeasonSchedule`. Cumulative-bucket lookup over
/// `rounds_per_season = [spring, summer, autumn, winter]`. `index` beyond
/// schedule returns Winter.
pub fn season_for_index(index: u32, schedule: &SeasonSchedule) -> SeasonKind {
    let [spring, summer, autumn, _winter] = schedule.rounds_per_season;
    if index < spring {
        SeasonKind::Spring
    } else if index < spring + summer {
        SeasonKind::Summer
    } else if index < spring + summer + autumn {
        SeasonKind::Autumn
    } else {
        SeasonKind::Winter
    }
}

/// D1 (owner decision, 2026-08-04): season mode may only activate when there
/// are at least 4 eligible (scored, non-practice) questions — one per season
/// at minimum.
pub fn evaluate_season_start_gate(eligible_count: u32) -> Result<SeasonSchedule, &'static str> {
    if eligible_count < 4 {
        return Err("seasonInsufficientQuestions");
    }
    Ok(compute_season_schedule(eligible_count))
}

#[cfg(test)]
#[path = "season_tests.rs"]
mod season_tests;
