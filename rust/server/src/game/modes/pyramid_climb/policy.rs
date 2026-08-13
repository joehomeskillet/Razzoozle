//! pyramid_climb/policy.rs — Server-authoritative round resolution for
//! PyramidClimb. Pure / deterministic: same inputs -> same outputs, no RNG,
//! no wall-clock. Safe to unit-test in isolation. [`crate::socket`] owns the
//! wiring / emission which is explicitly out of scope here.

// PYR-WP-08: the policy is intentionally not yet consumed by socket handlers
// (the wiring is a follow-up WP). Without this allow, the gate clippy pass
// would emit ~12 "never used" findings without any consumer — drain with the
// integration WP, then drop the allow.
#![allow(dead_code)]

use razzoozle_engine::state::ModeOutcome;
use razzoozle_engine::team_vote::ConfidenceLevel;
use std::collections::HashMap;

/// Why a team's step changed this round. SEMANTIC only — never an animation
/// term (no "jump"/"slip"/"fall"). Clients choose their own animation from
/// this value (Wave 3 motion sequences); never the reverse.
#[allow(clippy::enum_variant_names)] // every variant encodes a confidence-graded reason; the suffix is the contract.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MovementReason {
    CorrectLowConfidence,
    CorrectMediumConfidence,
    CorrectHighConfidence,
    IncorrectLowConfidence,
    IncorrectMediumConfidence,
    IncorrectHighConfidence,
    /// Correct answer but no confidence vote resolved for the team this round
    /// (empty/tied vote) — flat low-confidence-equivalent reward.
    CorrectNoConfidence,
    /// Incorrect answer, no confidence vote resolved — no movement (conservative default).
    IncorrectNoConfidence,
}

/// One versioned movement event per team per round resolution.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TeamMovementResolved {
    pub team_id: String,
    pub from_step: i32,
    pub to_step: i32,
    /// Actual applied delta AFTER clamping to `0..=max_step` (may differ from the
    /// raw matrix value at the pyramid's top/bottom).
    pub delta: i32,
    pub reason: MovementReason,
}

/// Confidence -> step delta matrix. Serverside source of truth, configurable
/// per game (defaults below match the design brief).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProgressionMatrix {
    pub correct_low: i32,
    pub correct_medium: i32,
    pub correct_high: i32,
    pub incorrect_low: i32,
    pub incorrect_medium: i32,
    pub incorrect_high: i32,
}

impl Default for ProgressionMatrix {
    fn default() -> Self {
        Self {
            correct_low: 1,
            correct_medium: 2,
            correct_high: 3,
            incorrect_low: 0,
            incorrect_medium: -1,
            incorrect_high: -2,
        }
    }
}

pub const MIN_MAX_STEP: i32 = 10;
pub const MAX_MAX_STEP: i32 = 12;
pub const DEFAULT_MAX_STEP: i32 = 12;

/// Serverautoritative round resolver for PyramidClimb. Pure / deterministic:
/// same inputs -> same outputs, no RNG, no wall-clock reads.
#[derive(Debug, Clone, Copy)]
pub struct ClimbResolutionPolicy {
    pub matrix: ProgressionMatrix,
    max_step: i32,
}

impl ClimbResolutionPolicy {
    /// `max_step` is clamped into [MIN_MAX_STEP, MAX_MAX_STEP] at construction —
    /// callers can never smuggle an out-of-range pyramid height through config.
    pub fn new(matrix: ProgressionMatrix, max_step: i32) -> Self {
        Self {
            matrix,
            max_step: max_step.clamp(MIN_MAX_STEP, MAX_MAX_STEP),
        }
    }

    pub fn max_step(&self) -> i32 {
        self.max_step
    }
}

impl Default for ClimbResolutionPolicy {
    fn default() -> Self {
        Self::new(ProgressionMatrix::default(), DEFAULT_MAX_STEP)
    }
}

impl ClimbResolutionPolicy {
    /// Resolve one round for every team present in `correctness`.
    ///
    /// - `current_steps`: team_id -> step BEFORE this round (missing team = step 0).
    /// - `correctness`: team_id -> whether the team's resolved collective answer was correct.
    /// - `confidence`: team_id -> resolved confidence from
    ///   `razzoozle_engine::team_vote::resolve_team_confidence` (`None` = no vote resolved).
    ///
    /// Returns `(events, updated_steps)`. `events` is sorted by `team_id` for a
    /// stable wire order (matches HashMap iteration being otherwise unordered).
    pub fn resolve_round(
        &self,
        current_steps: &HashMap<String, i32>,
        correctness: &HashMap<String, bool>,
        confidence: &HashMap<String, Option<ConfidenceLevel>>,
    ) -> (Vec<TeamMovementResolved>, HashMap<String, i32>) {
        let mut team_ids: Vec<&String> = correctness.keys().collect();
        team_ids.sort();

        let mut updated = current_steps.clone();
        let mut events = Vec::with_capacity(team_ids.len());

        for team_id in team_ids {
            let from_step = *current_steps.get(team_id).unwrap_or(&0);
            let is_correct = correctness[team_id];
            let level = confidence.get(team_id).copied().flatten();

            let (raw_delta, reason) = self.delta_for(is_correct, level);
            let to_step = (from_step + raw_delta).clamp(0, self.max_step);
            let applied_delta = to_step - from_step;

            updated.insert(team_id.clone(), to_step);
            events.push(TeamMovementResolved {
                team_id: team_id.clone(),
                from_step,
                to_step,
                delta: applied_delta,
                reason,
            });
        }

        (events, updated)
    }

    fn delta_for(&self, is_correct: bool, level: Option<ConfidenceLevel>) -> (i32, MovementReason) {
        match (is_correct, level) {
            (true, Some(ConfidenceLevel::Low)) => (
                self.matrix.correct_low,
                MovementReason::CorrectLowConfidence,
            ),
            (true, Some(ConfidenceLevel::Medium)) => (
                self.matrix.correct_medium,
                MovementReason::CorrectMediumConfidence,
            ),
            (true, Some(ConfidenceLevel::High)) => (
                self.matrix.correct_high,
                MovementReason::CorrectHighConfidence,
            ),
            (true, None) => (self.matrix.correct_low, MovementReason::CorrectNoConfidence),
            (false, Some(ConfidenceLevel::Low)) => (
                self.matrix.incorrect_low,
                MovementReason::IncorrectLowConfidence,
            ),
            (false, Some(ConfidenceLevel::Medium)) => (
                self.matrix.incorrect_medium,
                MovementReason::IncorrectMediumConfidence,
            ),
            (false, Some(ConfidenceLevel::High)) => (
                self.matrix.incorrect_high,
                MovementReason::IncorrectHighConfidence,
            ),
            (false, None) => (0, MovementReason::IncorrectNoConfidence),
        }
    }
}

/// Early-finish check (generic `ModeOutcome` hook, #933/#884 shared contract).
/// Call AFTER `resolve_round` with the returned `updated_steps`.
///
/// Tie-break "fewer rounds wins" (per design brief) needs NO extra round-count
/// state: this is called once per round immediately after resolution, so if a
/// team had already reached `max_step` in an earlier round the game would
/// already have completed then. Every team at/above `max_step` in THE SAME
/// call is therefore a genuine same-round (joint) win.
pub fn check_mode_outcome(updated_steps: &HashMap<String, i32>, max_step: i32) -> ModeOutcome {
    let mut winners: Vec<String> = updated_steps
        .iter()
        .filter(|(_, &step)| step >= max_step)
        .map(|(team_id, _)| team_id.clone())
        .collect();

    if winners.is_empty() {
        return ModeOutcome::Ongoing;
    }

    winners.sort();
    ModeOutcome::Completed {
        winner_team_ids: winners,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bool_map(pairs: &[(&str, bool)]) -> HashMap<String, bool> {
        pairs.iter().map(|(k, v)| ((*k).to_string(), *v)).collect()
    }

    fn step_map(pairs: &[(&str, i32)]) -> HashMap<String, i32> {
        pairs.iter().map(|(k, v)| ((*k).to_string(), *v)).collect()
    }

    fn conf_map(
        pairs: &[(&str, Option<ConfidenceLevel>)],
    ) -> HashMap<String, Option<ConfidenceLevel>> {
        pairs.iter().map(|(k, v)| ((*k).to_string(), *v)).collect()
    }

    // 1. Matrix defaults match the design brief.
    #[test]
    fn matrix_default_values_match_brief() {
        let m = ProgressionMatrix::default();
        assert_eq!(m.correct_low, 1);
        assert_eq!(m.correct_medium, 2);
        assert_eq!(m.correct_high, 3);
        assert_eq!(m.incorrect_low, 0);
        assert_eq!(m.incorrect_medium, -1);
        assert_eq!(m.incorrect_high, -2);
    }

    // 2. Clamp at top: team at step=11, max_step=12, +3 correct-high -> to_step=12, delta=1.
    #[test]
    fn clamp_at_top_step_does_not_overshoot() {
        let policy = ClimbResolutionPolicy::default();
        let current = step_map(&[("rot", 11)]);
        let correctness = bool_map(&[("rot", true)]);
        let confidence = conf_map(&[("rot", Some(ConfidenceLevel::High))]);

        let (events, updated) = policy.resolve_round(&current, &correctness, &confidence);

        assert_eq!(events.len(), 1);
        let ev = &events[0];
        assert_eq!(ev.team_id, "rot");
        assert_eq!(ev.from_step, 11);
        assert_eq!(ev.to_step, 12);
        assert_eq!(ev.delta, 1, "applied delta must be 1, not the raw 3");
        assert_eq!(ev.reason, MovementReason::CorrectHighConfidence);
        assert_eq!(updated.get("rot"), Some(&12));
    }

    // 3. Clamp at bottom: team at step=1, -2 incorrect-high -> to_step=0, delta=-1.
    //    Additional: team at step=0 stays at 0 on incorrect (never negative).
    #[test]
    fn clamp_at_bottom_step_does_not_undershoot() {
        let policy = ClimbResolutionPolicy::default();
        let current = step_map(&[("rot", 1)]);
        let correctness = bool_map(&[("rot", false)]);
        let confidence = conf_map(&[("rot", Some(ConfidenceLevel::High))]);

        let (events, updated) = policy.resolve_round(&current, &correctness, &confidence);

        assert_eq!(events.len(), 1);
        let ev = &events[0];
        assert_eq!(ev.from_step, 1);
        assert_eq!(ev.to_step, 0);
        assert_eq!(ev.delta, -1, "applied delta must be -1, not the raw -2");
        assert_eq!(ev.reason, MovementReason::IncorrectHighConfidence);
        assert_eq!(updated.get("rot"), Some(&0));
    }

    #[test]
    fn step_zero_never_goes_negative_on_incorrect() {
        let policy = ClimbResolutionPolicy::default();
        let current = step_map(&[("rot", 0)]);
        let correctness = bool_map(&[("rot", false)]);
        let confidence = conf_map(&[("rot", Some(ConfidenceLevel::High))]);

        let (events, updated) = policy.resolve_round(&current, &correctness, &confidence);

        assert_eq!(events.len(), 1);
        let ev = &events[0];
        assert_eq!(ev.from_step, 0);
        assert_eq!(ev.to_step, 0);
        assert_eq!(ev.delta, 0);
        assert_eq!(ev.reason, MovementReason::IncorrectHighConfidence);
        assert_eq!(updated.get("rot"), Some(&0));
    }

    // 4. ClimbResolutionPolicy::new clamps max_step outside [10, 12].
    #[test]
    fn new_clamps_max_step_to_allowed_range() {
        let lo = ClimbResolutionPolicy::new(ProgressionMatrix::default(), 5);
        assert_eq!(lo.max_step(), MIN_MAX_STEP);

        let hi = ClimbResolutionPolicy::new(ProgressionMatrix::default(), 20);
        assert_eq!(hi.max_step(), MAX_MAX_STEP);

        let in_range = ClimbResolutionPolicy::new(ProgressionMatrix::default(), 11);
        assert_eq!(in_range.max_step(), 11);

        let exactly_min = ClimbResolutionPolicy::new(ProgressionMatrix::default(), MIN_MAX_STEP);
        assert_eq!(exactly_min.max_step(), MIN_MAX_STEP);

        let exactly_max = ClimbResolutionPolicy::new(ProgressionMatrix::default(), MAX_MAX_STEP);
        assert_eq!(exactly_max.max_step(), MAX_MAX_STEP);
    }

    // 5. Multi-winner: two teams reach max_step on the same resolve_round call.
    #[test]
    fn check_mode_outcome_returns_all_teams_reaching_max_step_sorted() {
        let mut updated = HashMap::new();
        updated.insert("rot".to_string(), 12);
        updated.insert("blau".to_string(), 12);
        updated.insert("gruen".to_string(), 5);

        let outcome = check_mode_outcome(&updated, 12);
        match outcome {
            ModeOutcome::Completed { winner_team_ids } => {
                assert_eq!(winner_team_ids, vec!["blau".to_string(), "rot".to_string()]);
            }
            other => panic!("expected Completed, got {:?}", other),
        }
    }

    // 6. No winner: all teams below max_step -> Ongoing.
    #[test]
    fn check_mode_outcome_returns_ongoing_when_no_one_at_max_step() {
        let mut updated = HashMap::new();
        updated.insert("rot".to_string(), 7);
        updated.insert("blau".to_string(), 11);
        updated.insert("gruen".to_string(), 0);

        let outcome = check_mode_outcome(&updated, 12);
        assert_eq!(outcome, ModeOutcome::Ongoing);
    }

    // 7. Determinism: same inputs -> same outputs (events + updated_steps).
    #[test]
    fn resolve_round_is_deterministic_for_identical_inputs() {
        let policy = ClimbResolutionPolicy::default();
        let current = step_map(&[("rot", 4), ("blau", 9), ("gruen", 0)]);
        let correctness = bool_map(&[("rot", true), ("blau", false), ("gruen", true)]);
        let confidence = conf_map(&[
            ("rot", Some(ConfidenceLevel::Medium)),
            ("blau", Some(ConfidenceLevel::Low)),
            ("gruen", Some(ConfidenceLevel::High)),
        ]);

        let (events_a, updated_a) = policy.resolve_round(&current, &correctness, &confidence);
        let (events_b, updated_b) = policy.resolve_round(&current, &correctness, &confidence);

        assert_eq!(events_a, events_b);
        assert_eq!(updated_a, updated_b);
    }

    // 8. CorrectNoConfidence / IncorrectNoConfidence.
    #[test]
    fn correct_no_confidence_uses_low_reward_and_correct_reason() {
        let policy = ClimbResolutionPolicy::default();
        let current = step_map(&[("rot", 3)]);
        let correctness = bool_map(&[("rot", true)]);
        // Missing entry entirely (no confidence resolved for this team).
        let confidence: HashMap<String, Option<ConfidenceLevel>> = HashMap::new();

        let (events, updated) = policy.resolve_round(&current, &correctness, &confidence);

        assert_eq!(events.len(), 1);
        let ev = &events[0];
        assert_eq!(
            ev.delta, 1,
            "correct+no-confidence defaults to correct_low = +1"
        );
        assert_eq!(ev.reason, MovementReason::CorrectNoConfidence);
        assert_eq!(updated.get("rot"), Some(&4));
    }

    #[test]
    fn incorrect_no_confidence_uses_zero_delta_and_correct_reason() {
        let policy = ClimbResolutionPolicy::default();
        let current = step_map(&[("rot", 7)]);
        let correctness = bool_map(&[("rot", false)]);
        // Explicit None variant.
        let confidence = conf_map(&[("rot", None)]);

        let (events, updated) = policy.resolve_round(&current, &correctness, &confidence);

        assert_eq!(events.len(), 1);
        let ev = &events[0];
        assert_eq!(ev.delta, 0);
        assert_eq!(ev.reason, MovementReason::IncorrectNoConfidence);
        assert_eq!(updated.get("rot"), Some(&7));
    }

    // Extra: events are sorted by team_id for stable wire order.
    #[test]
    fn events_are_sorted_by_team_id_regardless_of_hashmap_order() {
        let policy = ClimbResolutionPolicy::default();
        let current = step_map(&[("rot", 0), ("blau", 0), ("gruen", 0)]);
        let correctness = bool_map(&[("rot", true), ("blau", true), ("gruen", true)]);
        let confidence = conf_map(&[
            ("rot", Some(ConfidenceLevel::High)),
            ("blau", Some(ConfidenceLevel::Low)),
            ("gruen", Some(ConfidenceLevel::Medium)),
        ]);

        let (events, _) = policy.resolve_round(&current, &correctness, &confidence);
        let ids: Vec<&str> = events.iter().map(|e| e.team_id.as_str()).collect();
        assert_eq!(ids, vec!["blau", "gruen", "rot"]);
    }

    // Extra: missing team in current_steps defaults to step 0.
    #[test]
    fn missing_team_in_current_steps_defaults_to_step_zero() {
        let policy = ClimbResolutionPolicy::default();
        let current: HashMap<String, i32> = HashMap::new();
        let correctness = bool_map(&[("rot", true)]);
        let confidence = conf_map(&[("rot", Some(ConfidenceLevel::High))]);

        let (events, updated) = policy.resolve_round(&current, &correctness, &confidence);

        assert_eq!(events.len(), 1);
        let ev = &events[0];
        assert_eq!(ev.from_step, 0);
        assert_eq!(ev.to_step, 3);
        assert_eq!(ev.delta, 3);
        assert_eq!(ev.reason, MovementReason::CorrectHighConfidence);
        assert_eq!(updated.get("rot"), Some(&3));
    }
}
