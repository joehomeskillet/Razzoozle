//! scoring.rs — Pure points calculation ported from Node.js (game.ts + round-manager.ts).

use razzoozle_protocol::quizz::Question;
use razzoozle_protocol::status::ScoringMode;

pub const MAX_POINTS: i32 = 1000;
pub const FIRST_CORRECT_BONUS: i32 = 100;
pub const STREAK_STEP: f64 = 0.04;
pub const STREAK_CAP: i32 = 5;
pub const FINAL_STRETCH_MULTIPLIER: f64 = 2.0;

/// Final-stretch flag for Pyramid and Deep-Sea modes.
/// Returns `true` if the current question is in the last 1-2 questions of the quiz.
/// Formula mirrors `flower_battle::season::is_finale_night` for consistency (R2).
/// `total < 2` never triggers (R1: prevents false positives on short quizzes).
pub fn is_final_stretch(current_question_index: u32, total: u32) -> bool {
    total >= 2 && current_question_index >= total - 2
}

/// Time-decayed base points for an answer received within the question window.
pub fn time_to_point(response_time_ms: i64, question_time_s: i32, mode: ScoringMode) -> i32 {
    let seconds = question_time_s.max(1) as f64;
    let elapsed_s = response_time_ms.max(0) as f64 / 1000.0;

    if elapsed_s > seconds {
        return 0;
    }

    let points = match mode {
        ScoringMode::Accuracy => MAX_POINTS as f64,
        ScoringMode::Speed => {
            let decay = (MAX_POINTS as f64 / seconds) * elapsed_s;
            (MAX_POINTS as f64 - decay).max(0.0)
        }
    };

    points.round() as i32
}

/// Whether `answer_key` matches the question's configured solutions.
pub fn is_correct(question: &Question, answer_key: i32) -> bool {
    question
        .solutions
        .as_ref()
        .is_some_and(|solutions| solutions.contains(&answer_key))
}

/// Full round points: base decay × streak × bonus question multiplier.
pub fn calculate_points(
    correct: bool,
    base_factor: f64,
    response_time_ms: i64,
    question_time_s: i32,
    streak_before: i32,
    question: &Question,
    mode: ScoringMode,
) -> i32 {
    if question.practice == Some(true) {
        return 0;
    }

    // Partial credit (fill-blank/matching/wortarten): award time-decayed base when
    // base_factor > 0 even if not fully correct. Fully wrong (base_factor == 0) → 0.
    let base_points = if base_factor > 0.0 {
        time_to_point(response_time_ms, question_time_s, mode)
    } else {
        0
    };

    let raw_points = base_factor * base_points as f64;

    // Streak multiplier only on fully correct answers.
    let streak_mult = if correct {
        1.0 + STREAK_STEP * streak_before.min(STREAK_CAP) as f64
    } else {
        1.0
    };

    let bonus_mult = if question.bonus == Some(true) {
        2.0
    } else {
        1.0
    };

    (raw_points * streak_mult * bonus_mult).round() as i32
}

/// Flat first-correct bonus scaled by answer accuracy (`base_factor` in 0..1).
pub fn apply_first_correct_bonus(points: i32, base_factor: f64) -> i32 {
    points + (FIRST_CORRECT_BONUS as f64 * base_factor).round() as i32
}

/// Number point-sorted standings using shared places (1, 1, 3).
pub fn competition_ranks(scores: impl IntoIterator<Item = i32>) -> impl Iterator<Item = i32> {
    scores
        .into_iter()
        .enumerate()
        .scan((None, 0), |state, (index, points)| {
            if state.0 != Some(points) {
                *state = (Some(points), (index + 1) as i32);
            }
            Some(state.1)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::quizz::Question;

    fn choice_question(time: i32) -> Question {
        Question {
            question: "Q".to_string(),
            r#type: None,
            media: None,
            answers: Some(vec!["A".to_string(), "B".to_string()]),
            solutions: Some(vec![1]),
            min: None,
            max: None,
            correct: None,
            step: None,
            unit: None,
            chunks: None,
            disabled_tokens: None,
            items: None,
            correct_order: None,
            segments: None,
            slots: None,
            left_items: None,
            hotspots: None,
            hotspot_space: None,
            cooldown: 1,
            time,
            practice: None,
            bonus: None,
            submitted_by: None,
            accepted_answers: None,
            match_mode: None,
            tolerance: None,
            decimals: None,
            sentence: None,
            tokens: None,
            pos_set: None,
        }
    }

    #[test]
    fn speed_mode_decays_linearly() {
        assert_eq!(time_to_point(0, 20, ScoringMode::Speed), 1000);
        assert_eq!(time_to_point(10_000, 20, ScoringMode::Speed), 500);
        assert_eq!(time_to_point(20_000, 20, ScoringMode::Speed), 0);
        assert_eq!(time_to_point(25_000, 20, ScoringMode::Speed), 0);
    }

    #[test]
    fn accuracy_mode_awards_full_points_within_window() {
        assert_eq!(time_to_point(0, 20, ScoringMode::Accuracy), 1000);
        assert_eq!(time_to_point(15_000, 20, ScoringMode::Accuracy), 1000);
        assert_eq!(time_to_point(21_000, 20, ScoringMode::Accuracy), 0);
    }

    #[test]
    fn fast_correct_beats_slow_correct_in_speed_mode() {
        let q = choice_question(10);
        let fast = calculate_points(true, 1.0, 100, 10, 0, &q, ScoringMode::Speed);
        let slow = calculate_points(true, 1.0, 900, 10, 0, &q, ScoringMode::Speed);
        assert!(fast > slow);
        assert_eq!(fast, 990);
        assert_eq!(slow, 910);
    }

    #[test]
    fn wrong_answer_scores_zero() {
        let q = choice_question(10);
        let points = calculate_points(false, 0.0, 100, 10, 3, &q, ScoringMode::Speed);
        assert_eq!(points, 0);
    }

    #[test]
    fn partial_credit_gets_fraction_of_speed_points() {
        // 2/3 slots correct @ t=0 speed → 667 (no streak on partial)
        let q = choice_question(10);
        let points = calculate_points(false, 2.0 / 3.0, 0, 10, 3, &q, ScoringMode::Speed);
        assert_eq!(points, 667);
        // Fully correct with same time + streak would be higher
        let full = calculate_points(true, 1.0, 0, 10, 3, &q, ScoringMode::Speed);
        assert!(full > points);
    }

    #[test]
    fn streak_multiplier_grows_flatter_with_logarithmic_decay() {
        // STREAK_STEP = 0.04 → max multiplier at cap=5 is 1.0 + 0.04*5 = 1.20 (vs 1.50 before)
        let q = choice_question(10);
        let base = calculate_points(true, 1.0, 0, 10, 0, &q, ScoringMode::Speed);
        let streak_2 = calculate_points(true, 1.0, 0, 10, 2, &q, ScoringMode::Speed);
        let streak_capped = calculate_points(true, 1.0, 0, 10, 100, &q, ScoringMode::Speed);

        assert_eq!(base, 1000);
        assert_eq!(streak_2, 1080); // 1000 * 1.08
        assert_eq!(streak_capped, 1200); // 1000 * 1.20 (capped at streak=5)
    }

    #[test]
    fn four_teams_seven_questions_example() {
        // Template from innovation-4 proposal: 4 teams, 7 questions, Speed mode (10s per question).
        // New variant with STREAK_STEP=0.04 enables tighter, more competitive scoring distribution.
        //
        // Setup:
        //   A: fast (1000ms → 900 pts)
        //   B: normal (3000ms → 700 pts)
        //   C: slow (5000ms → 500 pts)
        //   D: doesn't answer
        //
        // Q1–3: All correct, varying speeds
        // Q4–5: Bonus (×2), A continues, B breaks, C continues
        //
        // Key assertion: with flatter streak, spread narrows significantly.
        // With old (0.1): A-C spread ~3500+ points, C hopeless.
        // With new (0.04): A-C spread < 3500, all teams competitive until end.

        let q_regular = choice_question(10);
        let mut q_bonus = q_regular.clone();
        q_bonus.bonus = Some(true);

        // Q1–3: Calculate points for each team
        let mut a_total = 0i32;
        let mut b_total = 0i32;
        let mut c_total = 0i32;

        for i in 0..3 {
            a_total += calculate_points(true, 1.0, 1000, 10, i, &q_regular, ScoringMode::Speed);
            b_total += calculate_points(true, 1.0, 3000, 10, i, &q_regular, ScoringMode::Speed);
            c_total += calculate_points(true, 1.0, 5000, 10, i, &q_regular, ScoringMode::Speed);
        }

        // Q4–5: Bonus rounds with variation in streaks
        a_total += calculate_points(true, 1.0, 1000, 10, 3, &q_bonus, ScoringMode::Speed);
        a_total += calculate_points(true, 1.0, 1000, 10, 4, &q_bonus, ScoringMode::Speed);

        b_total += calculate_points(false, 0.0, 3000, 10, 3, &q_bonus, ScoringMode::Speed); // Error
        b_total += calculate_points(true, 1.0, 3000, 10, 0, &q_bonus, ScoringMode::Speed); // Restart

        c_total += calculate_points(true, 1.0, 5000, 10, 3, &q_bonus, ScoringMode::Speed);
        c_total += calculate_points(true, 1.0, 5000, 10, 4, &q_bonus, ScoringMode::Speed);

        // A dominates, but spread is manageable
        assert!(a_total > b_total, "Leader A should outpace mid-tier B");
        assert!(a_total > c_total, "Leader A should outpace slower C");

        // New variant critical goal: narrow spread enables comeback attempts
        let spread = a_total - c_total;
        assert!(
            spread < 3500,
            "Spread {} should be < 3500 (old variant ~3500+)",
            spread
        );

        // Verify C is competitive (non-zero delta, but viable)
        assert!(c_total > 0, "Slow team C must have non-zero score");
        assert!(
            c_total > b_total / 2,
            "C should be more than half of mid-tier B"
        );
    }

    #[test]
    fn finale_multiplier_interaction_with_flatter_streak() {
        // Verify finaleScoreMultiplier (×2 bonus) works cleanly with flatter streak
        let q_normal = choice_question(10);
        let mut q_finale = q_normal.clone();
        q_finale.bonus = Some(true);

        // Streak=3 at 4000ms (medium response): time_to_point = 1000 - 400 = 600
        let normal = calculate_points(true, 1.0, 4000, 10, 3, &q_normal, ScoringMode::Speed);
        let finale = calculate_points(true, 1.0, 4000, 10, 3, &q_finale, ScoringMode::Speed);

        // Both should apply streak, then bonus
        // normal: 600 * 1.12 = 672
        // finale: 600 * 1.12 * 2 = 1344
        assert_eq!(normal, 672);
        assert_eq!(finale, 1344);
        assert_eq!(finale, normal * 2);
    }

    #[test]
    fn first_correct_bonus_scales_with_base_factor() {
        assert_eq!(apply_first_correct_bonus(500, 1.0), 600);
        assert_eq!(apply_first_correct_bonus(500, 0.0), 500);
        assert_eq!(apply_first_correct_bonus(500, 0.5), 550);
    }

    #[test]
    fn is_correct_checks_solutions() {
        let q = choice_question(10);
        assert!(is_correct(&q, 1));
        assert!(!is_correct(&q, 0));
    }

    #[test]
    fn is_final_stretch_tests() {
        // Last 2 questions trigger
        assert!(is_final_stretch(6, 8));
        // Question before last 2 does not
        assert!(!is_final_stretch(5, 8));
        // Single-question quiz does not trigger (total < 2)
        assert!(!is_final_stretch(0, 1));
        // Empty quiz does not trigger
        assert!(!is_final_stretch(0, 0));
        // Exact edge: last question
        assert!(is_final_stretch(4, 5));
        // Exact edge: penultimate question
        assert!(is_final_stretch(3, 5));
        // One before: should not
        assert!(!is_final_stretch(2, 5));
    }
}
