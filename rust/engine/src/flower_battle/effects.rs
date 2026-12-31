//! FlowerBattle power-up status model (WP #932 / WP-FLB-07).
//! Pure transforms — no clocks/I/O/points. Growth: base→pos→neg→min0→clamp via
//! [`apply_question_growth`] → [`crate::flower_battle::scoring::apply_growth_pipeline`].

use std::collections::HashMap;

use razzoozle_protocol::experience::FlowerBattleEffect;

use super::scoring::apply_growth_pipeline;
use super::season::{SeasonKind, SeasonMode, SeasonState, WeatherKind};
use super::win_check::PLANT_MAX_GROWTH_STAGE;

// Constants

/// Instant growth delta when fertilizer is applied (before clamp).
pub const FERTILIZER_GROWTH_BONUS: u8 = 2;
/// Extra stages when sunbeam consumes on base growth ≥ 1.
pub const SUNBEAM_GROWTH_BONUS: i32 = 1;
/// Stages removed from next positive growth by acid rain (min 0).
pub const ACID_RAIN_GROWTH_PENALTY: i32 = 1;
/// Umbrella starts with this many answered-question ticks remaining.
pub const UMBRELLA_INITIAL_QUESTIONS: u8 = 2;
/// Sentinel for consume-on-use effects with no fixed question expiry.
pub const NO_FIXED_EXPIRY: i32 = 0;

// Offered effect + errors

/// Power-up chosen by a team (offer resolution input). Fertilizer is instant.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OfferedEffect {
    Fertilizer,
    Sunbeam,
    UmbrellaShield,
    /// `target_team_id` is the victim of the acid rain status.
    AcidRain {
        target_team_id: String,
    },
    /// `target_team_id` is the victim of the locust swarm status.
    LocustSwarm {
        target_team_id: String,
    },
}

/// Result of a successful [`apply_effects`] call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AppliedEffect {
    /// Instant stage bump (no lasting status).
    Fertilizer { growth_stage: u8 },
    /// Status stored on the (possibly different) target team.
    Status {
        team_id: String,
        effect: FlowerBattleEffect,
    },
    /// Placeholder after snapshot restore (offer id known; payload not rehydrated).
    RestoredIdempotent,
}

/// Result of [`apply_question_growth`] (extended in WP-SEASON-1A to carry the
/// Autumn-reward-offer trigger flag alongside the existing round growth value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuestionGrowthResult {
    /// Same value the function returned directly pre-WP-SEASON-1A.
    pub round_growth: u8,
    /// `true` exactly once per team per Autumn season.
    pub autumn_reward_eligible: bool,
    /// `true` exactly once per team per Spring season (WP-SEASON-1E, SDD §5
    /// Schritt 4). Caller inserts `team_id` into `season.spring_bonus_granted`.
    pub spring_bonus_applied: bool,
    /// `true` when a positive Winter delta was suppressed this round
    /// (WP-SEASON-1E, SDD §5 Schritt 6) — caller calls
    /// [`super::season::accumulate_dormant_growth`] for `team_id`.
    pub winter_dormant_suppressed: bool,
}

/// Errors from [`apply_effects`] (non-idempotent failures).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EffectError {
    /// Victory already resolved — no further effect mutation.
    VictoryResolved,
    /// Target already has a negative status (max one per team).
    NegativeAlreadyActive,
    /// Acid rain without a non-empty target team id.
    MissingTarget,
}

// State

/// Per-session flower-battle effect bookkeeping (engine-side; snapshotted as
/// `activeEffects` + `appliedOfferIds` at SNAPSHOT_VERSION 5).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EffectsState {
    /// Cumulative plant growth stage per team (0..=max_growth_stage).
    pub growth_stage: HashMap<String, u8>,
    /// Active statuses per team (max one negative).
    pub active: HashMap<String, Vec<FlowerBattleEffect>>,
    /// Idempotency map: offer_id → prior application result.
    pub applied_offers: HashMap<String, AppliedEffect>,
    pub max_growth_stage: u8,
    /// After victory resolution, all apply / growth ticks are no-ops / errors.
    pub victory_resolved: bool,
}

impl Default for EffectsState {
    fn default() -> Self {
        Self {
            growth_stage: HashMap::new(),
            active: HashMap::new(),
            applied_offers: HashMap::new(),
            // Plant ceiling = victory threshold (WP #933); per-round base still
            // uses scoring::DEFAULT_MAX_GROWTH_STAGE via ratio tiers only.
            max_growth_stage: PLANT_MAX_GROWTH_STAGE,
            victory_resolved: false,
        }
    }
}

impl EffectsState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_max_growth_stage(max_growth_stage: u8) -> Self {
        Self {
            max_growth_stage,
            ..Self::default()
        }
    }

    /// Snapshot helper: flat list of teams that currently hold any status.
    pub fn active_effects_for_snapshot(&self) -> Vec<(String, u8, Vec<FlowerBattleEffect>)> {
        let mut team_ids: Vec<String> = self
            .active
            .keys()
            .chain(self.growth_stage.keys())
            .cloned()
            .collect();
        team_ids.sort();
        team_ids.dedup();
        team_ids
            .into_iter()
            .map(|tid| {
                let stage = self.growth_stage.get(&tid).copied().unwrap_or(0);
                let effects = self.active.get(&tid).cloned().unwrap_or_default();
                (tid, stage, effects)
            })
            .filter(|(_, stage, effects)| *stage > 0 || !effects.is_empty())
            .collect()
    }

    pub fn applied_offer_ids(&self) -> Vec<String> {
        let mut ids: Vec<String> = self.applied_offers.keys().cloned().collect();
        ids.sort();
        ids
    }

    /// Effects slice for a team (offer exclusion filters).
    pub fn effects_for(&self, team_id: &str) -> &[FlowerBattleEffect] {
        self.active
            .get(team_id)
            .map(|v| v.as_slice())
            .unwrap_or(&[])
    }

    pub fn stage_of(&self, team_id: &str) -> u8 {
        self.growth_stage.get(team_id).copied().unwrap_or(0)
    }

    /// Alias used by snapshot tests / display projections.
    #[inline]
    pub fn growth_of(&self, team_id: &str) -> u8 {
        self.stage_of(team_id)
    }

    pub fn set_stage(&mut self, team_id: &str, stage: u8) {
        let capped = stage.min(self.max_growth_stage);
        self.growth_stage.insert(team_id.to_string(), capped);
    }

    pub fn has_negative(&self, team_id: &str) -> bool {
        self.effects_for(team_id).iter().any(|e| e.is_negative())
    }

    /// Whether an attack fits on `target_team_id`. [`apply_effects`] and the
    /// server's target vote share this rule.
    pub fn validate_attack_target(&self, target_team_id: &str) -> Result<(), EffectError> {
        if target_team_id.is_empty() {
            return Err(EffectError::MissingTarget);
        }
        // Max one negative status per target; shield does not block apply.
        if self.has_negative(target_team_id) {
            return Err(EffectError::NegativeAlreadyActive);
        }
        Ok(())
    }

    pub fn has_umbrella(&self, team_id: &str) -> bool {
        self.effects_for(team_id)
            .iter()
            .any(|e| e.is_umbrella_shield())
    }

    pub fn remove_matching<F>(&mut self, team_id: &str, mut pred: F)
    where
        F: FnMut(&FlowerBattleEffect) -> bool,
    {
        if let Some(list) = self.active.get_mut(team_id) {
            list.retain(|e| !pred(e));
            if list.is_empty() {
                self.active.remove(team_id);
            }
        }
    }

    pub fn push_effect(&mut self, team_id: &str, effect: FlowerBattleEffect) {
        self.active
            .entry(team_id.to_string())
            .or_default()
            .push(effect);
    }
}

// apply_effects

/// Apply a resolved power-up offer to `state`.
///
/// - Idempotent on `offer_id` (returns the prior [`AppliedEffect`]).
/// - Never mutates player points / scores.
/// - Guard: [`EffectError::VictoryResolved`] after victory.
/// - Max one negative status per target team.
pub fn apply_effects(
    state: &mut EffectsState,
    acting_team_id: &str,
    offered: OfferedEffect,
    offer_id: &str,
) -> Result<AppliedEffect, EffectError> {
    if let Some(prev) = state.applied_offers.get(offer_id) {
        return Ok(prev.clone());
    }
    if state.victory_resolved {
        return Err(EffectError::VictoryResolved);
    }

    let applied = match offered {
        OfferedEffect::Fertilizer => {
            let next = state
                .stage_of(acting_team_id)
                .saturating_add(FERTILIZER_GROWTH_BONUS);
            state.set_stage(acting_team_id, next);
            AppliedEffect::Fertilizer {
                growth_stage: state.stage_of(acting_team_id),
            }
        }
        OfferedEffect::Sunbeam => {
            let effect = FlowerBattleEffect::sunbeam(NO_FIXED_EXPIRY);
            state.push_effect(acting_team_id, effect.clone());
            AppliedEffect::Status {
                team_id: acting_team_id.to_string(),
                effect,
            }
        }
        OfferedEffect::UmbrellaShield => {
            // Coexists with acid_rain until the next positive-growth tick
            // (mutual consume happens in [`apply_question_growth`]).
            let effect = FlowerBattleEffect::umbrella_shield(UMBRELLA_INITIAL_QUESTIONS);
            state.push_effect(acting_team_id, effect.clone());
            AppliedEffect::Status {
                team_id: acting_team_id.to_string(),
                effect,
            }
        }
        OfferedEffect::AcidRain { target_team_id } => {
            state.validate_attack_target(&target_team_id)?;
            let effect = FlowerBattleEffect::acid_rain(acting_team_id, NO_FIXED_EXPIRY);
            state.push_effect(&target_team_id, effect.clone());
            AppliedEffect::Status {
                team_id: target_team_id,
                effect,
            }
        }
        OfferedEffect::LocustSwarm { target_team_id } => {
            state.validate_attack_target(&target_team_id)?;
            let effect = FlowerBattleEffect::locust_swarm(acting_team_id, NO_FIXED_EXPIRY);
            state.push_effect(&target_team_id, effect.clone());
            AppliedEffect::Status {
                team_id: target_team_id,
                effect,
            }
        }
    };

    state
        .applied_offers
        .insert(offer_id.to_string(), applied.clone());
    Ok(applied)
}

// Growth pipeline integration

/// Resolve active statuses for one team's round growth, then run
/// [`apply_growth_pipeline`] (base → pos → neg → min0 → clamp).
///
/// Also ticks umbrella `remaining_questions` and consumes sunbeam / acid rain /
/// locust swarm according to MVP rules. Returns the **round** growth
/// contribution (not cumulative stage). Cumulative stage is updated in place.
///
/// After victory resolution this is a no-op returning `0`.
pub fn apply_question_growth(
    state: &mut EffectsState,
    season: &SeasonState,
    team_id: &str,
    base_growth: u8,
    _question_id: i32,
) -> QuestionGrowthResult {
    if state.victory_resolved {
        return QuestionGrowthResult {
            round_growth: 0,
            autumn_reward_eligible: false,
            spring_bonus_applied: false,
            winter_dormant_suppressed: false,
        };
    }

    let mut positive_modifiers: i32 = 0;
    let mut negative_modifiers: i32 = 0;
    let mut consume_sunbeam = false;
    let mut consume_acid = false;
    let mut consume_umbrella = false;
    let mut consume_locust = false;
    let mut locust_blocks_growth = false;

    let has_sunbeam = state.effects_for(team_id).iter().any(|e| e.is_sunbeam());
    let has_acid = state.effects_for(team_id).iter().any(|e| e.is_acid_rain());
    let has_locust = state
        .effects_for(team_id)
        .iter()
        .any(|e| e.is_locust_swarm());
    let has_umbrella = state
        .effects_for(team_id)
        .iter()
        .any(|e| e.is_umbrella_shield());

    // Sunbeam: next base ≥1 → +1, then consume. Base 0 keeps status.
    if has_sunbeam && base_growth >= 1 {
        positive_modifiers += SUNBEAM_GROWTH_BONUS;
        consume_sunbeam = true;
    }

    // Positive growth this round (after sunbeam) decides acid-rain consumption.
    let positive_growth = i32::from(base_growth) + positive_modifiers;
    if has_acid && positive_growth > 0 {
        if has_umbrella {
            // Shield blocks the negative; both statuses consumed.
            consume_acid = true;
            consume_umbrella = true;
        } else {
            negative_modifiers += ACID_RAIN_GROWTH_PENALTY;
            consume_acid = true;
        }
    }

    let season_mechanically_active =
        matches!(season.mode, SeasonMode::Balanced | SeasonMode::Chaotic);

    // SDD §5 Schritt 4/6 — Spring bonus / Winter dormancy. Deliberately BEFORE
    // Locust and BEFORE weather (see comment above): uses the Sunbeam+Acid-rain
    // delta only, matching "Delta nach Schritt 2-3" literally.
    let mut spring_bonus_applied = false;
    let mut winter_dormant_suppressed = false;
    if season_mechanically_active {
        if season.current == SeasonKind::Spring
            && base_growth >= 1
            && !season.spring_bonus_granted.contains(team_id)
        {
            positive_modifiers += 1;
            spring_bonus_applied = true;
        }
        let delta_after_sunbeam_and_acid = positive_growth - negative_modifiers;
        if season.current == SeasonKind::Winter
            && delta_after_sunbeam_and_acid > 0
            && !consume_sunbeam
        {
            negative_modifiers += 1;
            winter_dormant_suppressed = true;
        }
    }

    // Locust swarm: this question's growth contribution is zeroed outright
    // (not reduced like acid rain), then the swarm is consumed — it targets
    // exactly one question. Umbrella blocks it at the same site, same shield,
    // no second protection mechanism (acid_rain and locust_swarm can never
    // coexist on a team — `is_negative()` enforces max one at apply time).
    if has_locust {
        if has_umbrella {
            consume_locust = true;
            consume_umbrella = true;
        } else {
            locust_blocks_growth = true;
            consume_locust = true;
        }
    }

    if season_mechanically_active {
        if let Some(weather) = season.active_weather {
            match weather.kind {
                WeatherKind::Rain => {
                    positive_modifiers += 1;
                }
                WeatherKind::Thunderstorm => {
                    if has_umbrella {
                        consume_umbrella = true;
                    } else {
                        negative_modifiers += 1;
                    }
                }
                WeatherKind::Snow => {}
                WeatherKind::Sunbeam
                | WeatherKind::AcidRain
                | WeatherKind::UmbrellaShield
                | WeatherKind::Fertilizer => {}
            }
        }
    }

    let autumn_reward_eligible = season_mechanically_active
        && season.current == SeasonKind::Autumn
        && base_growth >= 1
        && !season.autumn_offer_granted.contains(team_id);

    let round = if locust_blocks_growth {
        0
    } else {
        apply_growth_pipeline(
            base_growth,
            positive_modifiers,
            negative_modifiers,
            state.max_growth_stage,
        )
    };

    // Cumulative stage: add round contribution, re-clamp. Growth stage never
    // decreases — a blocked round simply adds 0.
    let next = state.stage_of(team_id).saturating_add(round);
    state.set_stage(team_id, next);

    if consume_sunbeam {
        state.remove_matching(team_id, |e| e.is_sunbeam());
    }
    if consume_acid {
        state.remove_matching(team_id, |e| e.is_acid_rain());
    }
    if consume_locust {
        state.remove_matching(team_id, |e| e.is_locust_swarm());
    }
    if consume_umbrella {
        state.remove_matching(team_id, |e| e.is_umbrella_shield());
    } else {
        // Tick umbrella only when it was not consumed by a block this round.
        tick_umbrella(state, team_id);
    }

    QuestionGrowthResult {
        round_growth: round,
        autumn_reward_eligible,
        spring_bonus_applied,
        winter_dormant_suppressed,
    }
}

fn tick_umbrella(state: &mut EffectsState, team_id: &str) {
    let Some(list) = state.active.get_mut(team_id) else {
        return;
    };
    let mut expired = false;
    for e in list.iter_mut() {
        if let FlowerBattleEffect::UmbrellaShield {
            remaining_questions,
        } = e
        {
            if *remaining_questions > 0 {
                *remaining_questions -= 1;
            }
            if *remaining_questions == 0 {
                expired = true;
            }
        }
    }
    if expired {
        list.retain(|e| {
            !matches!(
                e,
                FlowerBattleEffect::UmbrellaShield {
                    remaining_questions: 0
                }
            )
        });
        if list.is_empty() {
            state.active.remove(team_id);
        }
    }
}

/// Mark victory resolved — further [`apply_effects`] / growth ticks are guarded.
pub fn mark_victory_resolved(state: &mut EffectsState) {
    state.victory_resolved = true;
}

/// SDD §5 Schritt 11 — Finale ("Fruehlingserwachen") one-shot application of
/// each team's accumulated Winter `dormant_growth`, via the same
/// [`apply_growth_pipeline`] bracket (`positive_modifiers = dormant_growth[team]`,
/// no special path). Idempotent via `finale_dormant_applied`; inert outside
/// `SeasonMode::Balanced`/`Chaotic` — same gating pattern as everywhere else in
/// this file (dormant_growth can only be non-zero under those modes anyway,
/// this guard just makes the no-op explicit and defensive).
pub fn apply_finale_dormant_growth(state: &mut EffectsState, season: &mut SeasonState) {
    if season.finale_dormant_applied {
        return;
    }
    if !matches!(season.mode, SeasonMode::Balanced | SeasonMode::Chaotic) {
        return;
    }
    let total = season.schedule.total_scored_rounds;
    if total == 0 || season.completed_eligible_scored_round_ordinal < total {
        return;
    }

    let team_ids: Vec<String> = season.dormant_growth.keys().cloned().collect();
    for team_id in team_ids {
        let amount = i32::from(season.dormant_growth.get(&team_id).copied().unwrap_or(0));
        if amount == 0 {
            continue;
        }
        let round = apply_growth_pipeline(0, amount, 0, state.max_growth_stage);
        let next = state.stage_of(&team_id).saturating_add(round);
        state.set_stage(&team_id, next);
    }

    season.finale_dormant_applied = true;
    season.current = SeasonKind::Finale;
}

#[cfg(test)]
#[path = "effects_tests.rs"]
mod effects_tests;
