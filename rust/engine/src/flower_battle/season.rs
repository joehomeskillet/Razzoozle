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

use razzoozle_protocol::manager::StartWarningReason;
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
    /// V1.2 Addendum — purely cosmetic dusk/night dramaturgy flag for the
    /// last 2 scored rounds of the game. NOT tied to any real clock, NOT
    /// coupled to weather (SDD §14). `#[serde(default)]` is REQUIRED here:
    /// `SeasonState` round-trips through `serde_json` as a whole struct in
    /// `rust/server/src/state/snapshot.rs` (v9) — an old v9 snapshot saved
    /// before this field existed must still deserialize successfully with every
    /// OTHER season field intact, not silently reset to `Default` because one
    /// unknown-missing field made the whole struct fail to parse.
    #[serde(default)]
    pub finale_night: bool,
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
pub fn evaluate_season_start_gate(
    eligible_count: u32,
) -> Result<SeasonSchedule, StartWarningReason> {
    if eligible_count < 4 {
        return Err(StartWarningReason::SeasonInsufficientQuestions);
    }
    Ok(compute_season_schedule(eligible_count))
}

/// Deterministic per-round weather seed derived from the persisted CSPRNG
/// game seed (`Game::flower_battle_seed`, WP #939A) — NEVER wall-clock, NEVER
/// a fresh `Math.random`-equivalent (SDD §3 RNG contract).
pub fn weather_seed(game_seed: u64, round_ordinal: u32) -> u64 {
    const FNV_OFFSET: u64 = 0xcbf29ce484222325;
    const FNV_PRIME: u64 = 0x100000001b3;
    let mut h = FNV_OFFSET ^ game_seed;
    h = h.wrapping_mul(FNV_PRIME);
    h ^= 0xa5;
    h = h.wrapping_mul(FNV_PRIME);
    h ^= u64::from(round_ordinal);
    h = h.wrapping_mul(FNV_PRIME);
    h ^= u64::from(round_ordinal).rotate_left(13);
    h
}

fn weather_weight(kind: WeatherKind, season: SeasonKind) -> u32 {
    match kind {
        WeatherKind::Snow => {
            if season == SeasonKind::Winter {
                4
            } else {
                0
            }
        }
        WeatherKind::Sunbeam => {
            if season == SeasonKind::Winter {
                3
            } else {
                1
            }
        }
        WeatherKind::Rain => match season {
            SeasonKind::Spring | SeasonKind::Autumn => 3,
            _ => 1,
        },
        WeatherKind::Thunderstorm => match season {
            SeasonKind::Summer => 3,
            _ => 1,
        },
        WeatherKind::AcidRain | WeatherKind::UmbrellaShield | WeatherKind::Fertilizer => 1,
    }
}

/// Deterministic weighted weather draw from `seed` (see
/// `weather_seed`), biased by `season` per [`weather_weight`]. Pure, never
/// panics: an all-zero-weight table falls back to `Sunbeam`.
pub fn draw_weather(seed: u64, season: SeasonKind, acid_rain_enabled: bool) -> WeatherKind {
    const ALL: [WeatherKind; 7] = [
        WeatherKind::Sunbeam,
        WeatherKind::AcidRain,
        WeatherKind::UmbrellaShield,
        WeatherKind::Fertilizer,
        WeatherKind::Rain,
        WeatherKind::Thunderstorm,
        WeatherKind::Snow,
    ];
    let weights: Vec<u32> = ALL
        .iter()
        .map(|&kind| {
            if kind == WeatherKind::AcidRain && !acid_rain_enabled {
                0
            } else {
                weather_weight(kind, season)
            }
        })
        .collect();
    let total: u32 = weights.iter().sum();
    if total == 0 {
        return WeatherKind::Sunbeam;
    }
    // Tiny LCG draw (Numerical Recipes constants), same style as
    // `powerups::mod::SeedRng` — deliberately independent from that private
    // RNG type.
    let mut state = seed | 1;
    state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
    let mut roll = (state % u64::from(total)) as u32;
    for (kind, weight) in ALL.iter().zip(weights.iter()) {
        if roll < *weight {
            return *kind;
        }
        roll -= *weight;
    }
    ALL[ALL.len() - 1]
}

/// Round-lifecycle weather tick. Active weather ticks down, queued announcement
/// promotes one round later and a fresh weather is drawn when the announce slot
/// is empty.
pub fn advance_season_weather(
    season: &mut SeasonState,
    game_seed: u64,
    round_ordinal: u32,
    acid_rain_enabled: bool,
) {
    if !acid_rain_enabled {
        season.active_weather = season
            .active_weather
            .filter(|weather| weather.kind != WeatherKind::AcidRain);
        season.announced_weather = season
            .announced_weather
            .filter(|&kind| kind != WeatherKind::AcidRain);
    }
    if let Some(active) = season.active_weather.as_mut() {
        active.rounds_remaining = active.rounds_remaining.saturating_sub(1);
        if active.rounds_remaining == 0 {
            season.active_weather = None;
        }
    }
    if season.active_weather.is_none() {
        if let Some(kind) = season.announced_weather.take() {
            season.active_weather = Some(WeatherState {
                kind,
                rounds_remaining: 2,
                seed: weather_seed(game_seed, round_ordinal),
            });
        }
    }
    if season.announced_weather.is_none() {
        let seed = weather_seed(game_seed, round_ordinal.wrapping_add(1));
        season.announced_weather = Some(draw_weather(seed, season.current, acid_rain_enabled));
    }
}

/// Finale-Nacht flag. `total < 2` never triggers.
pub fn is_finale_night(current_question_index: u32, total: u32) -> bool {
    total >= 2 && current_question_index >= total - 2
}

/// SDD §5 Schritt 6 — accumulate one Winter-suppressed growth point for
/// `team_id`, capped at 2.
pub fn accumulate_dormant_growth(season: &mut SeasonState, team_id: &str) {
    let entry = season
        .dormant_growth
        .entry(team_id.to_string())
        .or_insert(0);
    *entry = (*entry + 1).min(2);
}

#[cfg(test)]
#[path = "season_tests.rs"]
mod season_tests;
