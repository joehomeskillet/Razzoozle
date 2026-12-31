//! eval.rs — Answer evaluation for all question types.
//! Ported from packages/socket/src/services/game/answer-eval.ts + text-match.ts

use razzoozle_protocol::quizz::{Question, QuestionType, SliderPrecision};
use unicode_normalization::UnicodeNormalization;

const SLIDER_TOLERANCE_FRACTION: f64 = 0.05;

fn slider_range(min: f64, max: f64) -> f64 {
    let range = (max - min).abs();
    if range == 0.0 {
        1.0
    } else {
        range
    }
}

fn decimal_places(value: f64) -> usize {
    value
        .to_string()
        .split_once('.')
        .map_or(0, |(_, fraction)| fraction.len())
}

fn slider_default_step(min: f64, max: f64) -> f64 {
    // Match sliderDefaultStep in packages/common/src/utils/slider.ts.
    let range_places = (-((max - min) / 10.0).log10()).ceil() as usize;
    let places = decimal_places(min)
        .max(decimal_places(max))
        .max(range_places);
    format!("1e-{places}").parse().expect("power of ten")
}

fn slider_grid_value(min: f64, max: f64, target: f64, step: f64) -> f64 {
    let last_tick = ((max - min) / step + 1e-9).floor();
    let tick = ((target - min) / step).round().min(last_tick);
    let value = min + tick * step;
    let places = decimal_places(min).max(decimal_places(step));
    if places > 100 {
        value
    } else {
        format!("{value:.places$}")
            .parse()
            .expect("formatted grid value")
    }
}

/// Snap an in-range target to the closest selectable value for a slider.
pub fn slider_selectable_value(question: &Question, target: f64) -> Option<f64> {
    let (min, max) = (question.min?, question.max?);
    let step = question
        .step
        .unwrap_or_else(|| slider_default_step(min, max));
    (step > 0.0 && target >= min && target <= max)
        .then(|| slider_grid_value(min, max, target, step))
}

pub fn slider_tolerance(question: &Question) -> Option<f64> {
    if question.r#type != Some(QuestionType::Slider) {
        return None;
    }
    let (min, max, correct) = (question.min?, question.max?, question.correct?);
    let range = slider_range(min, max);
    let Some(precision) = question.precision else {
        return Some(
            question
                .step
                .unwrap_or(0.0)
                .max(range * SLIDER_TOLERANCE_FRACTION),
        );
    };
    let step = question
        .step
        .unwrap_or_else(|| slider_default_step(min, max));
    Some(match precision {
        SliderPrecision::Exact => {
            let nearest = slider_grid_value(min, max, correct, step);
            (step / 2.0).max((correct - nearest).abs())
        }
        SliderPrecision::Rough => step.max(range * 0.1),
    })
}

/// Answer submission from client (can be multiple types)
#[derive(Debug, Clone, PartialEq)]
pub struct AnswerInput {
    pub answer_key: Option<f64>, // slider value, or option index for choice/boolean
    pub answer_keys: Option<Vec<i32>>, // for multiple-select
    // type-answer, sentence-builder, wortarten, sequencing,
    // fill-blank/matching (JSON selectedIndices), drop-pin (JSON {x,y})
    pub answer_text: Option<String>,
}

impl AnswerInput {
    /// `answer_key` as an option index; None for a fractional value.
    pub fn answer_index(&self) -> Option<i32> {
        self.answer_key
            .filter(|k| k.fract() == 0.0 && k.abs() <= f64::from(i32::MAX))
            .map(|k| k as i32)
    }
}

/// Result of evaluating an answer
#[derive(Debug, Clone, PartialEq)]
pub struct EvalResult {
    pub correct: bool,
    pub base: f64, // 0..1, where 1 = fully correct
}

/// Normalize text: trim, lowercase, NFD decompose, then remove combining marks
/// Matches Node.js normalizeText() behavior: "Café" → "cafe"
/// Fold typographic punctuation and spaces before lowercasing, as in the web normalizer.
pub fn normalize_text(s: &str) -> String {
    s.trim()
        .chars()
        .map(|c| match c {
            '’' | '‘' | 'ʼ' | '´' | '`' => '\'',
            '‐' | '‑' | '–' => '-',
            '\u{00a0}' | '\u{202f}' => ' ',
            _ => c,
        })
        .collect::<String>()
        .to_lowercase()
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect()
}

/// Standard Levenshtein edit distance (iterative DP)
fn levenshtein(a: &str, b: &str) -> usize {
    if a == b {
        return 0;
    }
    let b_len = b.chars().count();
    let mut prev: Vec<usize> = (0..=b_len).collect();
    let mut curr = vec![0; b_len + 1];

    for (i, a_char) in a.chars().enumerate() {
        curr[0] = i + 1;
        for (j, b_char) in b.chars().enumerate() {
            let cost = if a_char == b_char { 0 } else { 1 };
            curr[j + 1] = (prev[j + 1] + 1).min(curr[j] + 1).min(prev[j] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }

    prev[b_len]
}

/// Fuzzy threshold: one allowed edit per 10 chars, floor of 1
fn fuzzy_threshold(s: &str) -> usize {
    std::cmp::max(1, s.chars().count() / 10)
}

/// Match submitted text against accepted answers
fn match_answer(submitted: &str, accepted_answers: &[String], match_mode: &str) -> bool {
    let norm = normalize_text(submitted);

    for accepted in accepted_answers {
        match match_mode {
            "exact" => {
                // Match JavaScript trim(), which the phone applies before submitting.
                let whitespace =
                    |c: char| (c.is_whitespace() && c != '\u{0085}') || c == '\u{feff}';
                if submitted.trim_matches(whitespace) == accepted.trim_matches(whitespace) {
                    return true;
                }
            }
            "fuzzy" => {
                let norm_accepted = normalize_text(accepted);
                if levenshtein(&norm, &norm_accepted) <= fuzzy_threshold(&norm_accepted) {
                    return true;
                }
            }
            _ => {
                // "normalized" or default
                if norm == normalize_text(accepted) {
                    return true;
                }
            }
        }
    }

    false
}

/// Evaluate a player's answer against a question
pub fn evaluate_answer(question: &Question, answer: &AnswerInput) -> EvalResult {
    let q_type = &question.r#type;

    // Poll: no scoring
    if q_type == &Some(QuestionType::Poll) {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Word-cloud: wertungsfreies Sammelformat. Beitrag wird registriert,
    // nie als richtig/falsch gewertet, keine Punkte. Own branch (not merged
    // with Brainstorm/Confidence/MicroLesson) so a future new type without
    // an explicit decision does not silently inherit this default.
    if q_type == &Some(QuestionType::WordCloud) {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Brainstorm: wertungsfreies Sammelformat, wie Word-Cloud.
    if q_type == &Some(QuestionType::Brainstorm) {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Confidence: Selbsteinschätzung — kann nicht falsch sein, keine Punkte.
    if q_type == &Some(QuestionType::Confidence) {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Micro-lesson: Lehrinhalt, keine Frage — wertungsfrei.
    if q_type == &Some(QuestionType::MicroLesson) {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Type-answer: fuzzy text match
    if q_type == &Some(QuestionType::TypeAnswer) {
        if let Some(text) = &answer.answer_text {
            if let Some(accepted) = &question.accepted_answers {
                if !accepted.is_empty() {
                    let match_mode = question.match_mode.as_deref().unwrap_or("normalized");
                    let correct = match_answer(text, accepted, match_mode);
                    return EvalResult {
                        correct,
                        base: if correct { 1.0 } else { 0.0 },
                    };
                }
            }
        }
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Slider: proximity scoring within tolerance
    if q_type == &Some(QuestionType::Slider) {
        if let (Some(min), Some(max), Some(correct_val), Some(tolerance), Some(answer_val)) = (
            question.min,
            question.max,
            question.correct,
            slider_tolerance(question),
            answer.answer_key,
        ) {
            let dist = (answer_val - correct_val).abs();
            let accuracy = (1.0 - dist / slider_range(min, max)).max(0.0);

            let step = question.step.unwrap_or_else(|| {
                if question.precision.is_some() {
                    slider_default_step(min, max)
                } else {
                    0.0
                }
            });
            // Decimal steps are inexact in f64 (0.4 - 0.3 > 0.1): without the margin a
            // value exactly one step away would be rejected. The rounding error grows
            // with the operands, not with the step, so it is capped below half a step:
            // it must never reach the next value on the grid.
            let mut margin =
                2.0 * f64::EPSILON * (answer_val.abs() + correct_val.abs() + tolerance);
            if step > 0.0 {
                margin = margin.min(step * 0.45);
            }
            let within = dist <= tolerance + margin;

            return EvalResult {
                correct: within,
                base: if within { accuracy } else { 0.0 },
            };
        }
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Multiple-select: exact set match (order-independent)
    if q_type == &Some(QuestionType::MultipleSelect) {
        if let Some(submitted_ids) = &answer.answer_keys {
            if let Some(solutions) = &question.solutions {
                let mut solutions_sorted = solutions.clone();
                solutions_sorted.sort();
                solutions_sorted.dedup();

                let mut submitted_sorted = submitted_ids.clone();
                submitted_sorted.sort();
                submitted_sorted.dedup();

                let correct = solutions_sorted == submitted_sorted;
                return EvalResult {
                    correct,
                    base: if correct { 1.0 } else { 0.0 },
                };
            }
        }
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Sentence-builder: normalized text match against chunks
    if q_type == &Some(QuestionType::SentenceBuilder) {
        if let Some(text) = &answer.answer_text {
            if let Some(chunks) = &question.chunks {
                if !chunks.is_empty() {
                    let correct_sentence = chunks.join(" ");
                    let correct = normalize_text(text) == normalize_text(&correct_sentence);
                    return EvalResult {
                        correct,
                        base: if correct { 1.0 } else { 0.0 },
                    };
                }
            }
        }
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Mathematik: numeric answer with tolerance scoring (binary base)
    if q_type == &Some(QuestionType::Mathematik) {
        if let (Some(text), Some(correct_val), Some(tolerance)) =
            (&answer.answer_text, question.correct, question.tolerance)
        {
            // Parse the submitted text as f64, accepting both ',' and '.' as decimal separators
            let normalized = text.replace(',', ".");
            if let Ok(answer_val) = normalized.parse::<f64>() {
                if answer_val.is_finite() && correct_val.is_finite() {
                    let diff = (answer_val - correct_val).abs();
                    // Subtraction can round a decimal boundary outwards. Cap the
                    // allowance at one millionth of the authored tolerance.
                    let margin = (2.0 * f64::EPSILON * answer_val.abs().max(correct_val.abs()))
                        .min(tolerance * 1e-6);
                    let within_tolerance =
                        diff <= tolerance || (tolerance > 0.0 && diff - tolerance <= margin);
                    return EvalResult {
                        correct: within_tolerance,
                        base: if within_tolerance { 1.0 } else { 0.0 },
                    };
                }
            }
        }
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Wortarten: per-token POS tagging with partial credit
    // Parse answerText as JSON array of POS strings, compare per-token to solutions
    if q_type == &Some(QuestionType::Wortarten) {
        if let Some(answer_text) = &answer.answer_text {
            if let Some(solutions) = &question.solutions {
                if let Ok(submitted_pos) = serde_json::from_str::<Vec<String>>(answer_text) {
                    // Guard: length mismatch returns base 0
                    if submitted_pos.len() != solutions.len() {
                        return EvalResult {
                            correct: false,
                            base: 0.0,
                        };
                    }

                    // Convert solutions (i32 indices) to string POS tags via pos_set lookup
                    if let Some(pos_set) = &question.pos_set {
                        let correct_pos: Vec<String> = solutions
                            .iter()
                            .filter_map(|&idx| {
                                if idx >= 0 && (idx as usize) < pos_set.len() {
                                    Some(pos_set[idx as usize].clone())
                                } else {
                                    None
                                }
                            })
                            .collect();

                        // Length check after mapping (fail if any index was out of bounds)
                        if correct_pos.len() != solutions.len() {
                            return EvalResult {
                                correct: false,
                                base: 0.0,
                            };
                        }

                        // Disabled token indices are excluded from both numerator and
                        // denominator (they were never presented to the player). Length
                        // guards above stay on the FULL length; only the score sum skips
                        // disabled positions.
                        let disabled: &[i32] = question.disabled_tokens.as_deref().unwrap_or(&[]);

                        // Count correct tokens among active (non-disabled) positions only
                        let (correct_count, active_count) = submitted_pos
                            .iter()
                            .zip(correct_pos.iter())
                            .enumerate()
                            .filter(|(i, _)| !disabled.contains(&(*i as i32)))
                            .fold((0usize, 0usize), |(correct, active), (_, (s, c))| {
                                (correct + if s == c { 1 } else { 0 }, active + 1)
                            });

                        let base = if active_count == 0 {
                            0.0
                        } else {
                            correct_count as f64 / active_count as f64
                        };
                        let correct = active_count > 0 && base == 1.0;

                        return EvalResult { correct, base };
                    }
                }
            }
        }
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }
    // Sequencing: ordered item ID matching (exact order, no sorting)
    // Parse answerText as JSON array of item IDs, compare exactly to correct_order
    if q_type == &Some(QuestionType::Sequencing) {
        if let Some(answer_text) = &answer.answer_text {
            if let Some(correct_order) = &question.correct_order {
                if let Ok(submitted_order) = serde_json::from_str::<Vec<String>>(answer_text) {
                    // Exact order match (no sorting, unlike multiple-select)
                    let correct = submitted_order == *correct_order;
                    return EvalResult {
                        correct,
                        base: if correct { 1.0 } else { 0.0 },
                    };
                }
            }
        }
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    // Fill-blank + matching: shared slot scoring.
    // answerText = JSON array of selected option indices; base = correct/total.
    if q_type == &Some(QuestionType::FillBlank) || q_type == &Some(QuestionType::Matching) {
        return eval_slot_answer(question, answer);
    }

    // Drop-pin: JSON {x,y} relative 0–1; hit if point lies in ANY hotspot rect.
    if q_type == &Some(QuestionType::DropPin) {
        return eval_drop_pin(question, answer);
    }

    // Choice / Boolean (default): index-based solutions lookup
    if let Some(answer_key) = answer.answer_index() {
        if let Some(solutions) = &question.solutions {
            let correct = solutions.contains(&answer_key);
            return EvalResult {
                correct,
                base: if correct { 1.0 } else { 0.0 },
            };
        }
    }

    EvalResult {
        correct: false,
        base: 0.0,
    }
}

/// Shared slot-index scoring for fill-blank and matching.
///
/// - fill-blank: correct indices from `question.slots[*].correct_index`
/// - matching: correct indices from `question.left_items[*].correct_index`
/// - answerText: `JSON.stringify(selectedIndices: (number | null)[])`, null = still open
/// - base = correct_slots / total_slots (partial credit); fully correct iff base == 1.0
fn eval_slot_answer(question: &Question, answer: &AnswerInput) -> EvalResult {
    let correct_indices: Vec<i32> = if question.r#type == Some(QuestionType::FillBlank) {
        match &question.slots {
            Some(slots) if !slots.is_empty() => slots.iter().map(|s| s.correct_index).collect(),
            _ => {
                return EvalResult {
                    correct: false,
                    base: 0.0,
                };
            }
        }
    } else {
        match &question.left_items {
            Some(items) if !items.is_empty() => items.iter().map(|s| s.correct_index).collect(),
            _ => {
                return EvalResult {
                    correct: false,
                    base: 0.0,
                };
            }
        }
    };

    let Some(answer_text) = &answer.answer_text else {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    };

    let Ok(selected) = serde_json::from_str::<Vec<Option<i32>>>(answer_text) else {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    };

    if selected.len() != correct_indices.len() {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }

    let total = correct_indices.len();
    let correct_count = selected
        .iter()
        .zip(correct_indices.iter())
        .filter(|(s, c)| **s == Some(**c))
        .count();

    let base = correct_count as f64 / total as f64;
    EvalResult {
        correct: correct_count == total,
        base,
    }
}

/// Point-in-rectangle check for drop-pin. Rect is [x, y, x+w, y+h] in unit square.
fn eval_drop_pin(question: &Question, answer: &AnswerInput) -> EvalResult {
    let Some(hotspots) = question.hotspots.as_ref() else {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    };
    if hotspots.is_empty() {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }
    let Some(answer_text) = &answer.answer_text else {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(answer_text) else {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    };
    let (Some(x), Some(y)) = (
        v.get("x").and_then(|n| n.as_f64()),
        v.get("y").and_then(|n| n.as_f64()),
    ) else {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    };
    if !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) {
        return EvalResult {
            correct: false,
            base: 0.0,
        };
    }
    let hit = hotspots
        .iter()
        .any(|h| x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    EvalResult {
        correct: hit,
        base: if hit { 1.0 } else { 0.0 },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::quizz::{Hotspot, MatchingItem, Slot};

    fn test_question(q_type: QuestionType) -> Question {
        Question {
            question: "Test?".to_string(),
            r#type: Some(q_type),
            media: None,
            answers: None,
            solutions: None,
            min: None,
            max: None,
            correct: None,
            step: None,
            precision: None,
            unit: None,
            chunks: None,
            cooldown: 1,
            time: 10,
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
            disabled_tokens: None,
            items: None,
            correct_order: None,
            segments: None,
            slots: None,
            left_items: None,
            hotspots: None,
            hotspot_space: None,
        }
    }

    #[test]
    fn choice_correct() {
        let mut q = test_question(QuestionType::Choice);
        q.solutions = Some(vec![1]);
        let ans = AnswerInput {
            answer_key: Some(1.0),
            answer_keys: None,
            answer_text: None,
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn boolean_correct() {
        let mut q = test_question(QuestionType::Boolean);
        q.solutions = Some(vec![1]);
        let ans = AnswerInput {
            answer_key: Some(1.0),
            answer_keys: None,
            answer_text: None,
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
    }

    #[test]
    fn multiple_select_correct() {
        let mut q = test_question(QuestionType::MultipleSelect);
        q.solutions = Some(vec![0, 2]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: Some(vec![2, 0]),
            answer_text: None,
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
    }

    #[test]
    fn slider_exact() {
        let mut q = test_question(QuestionType::Slider);
        q.min = Some(0.0);
        q.max = Some(100.0);
        q.correct = Some(50.0);
        q.step = Some(1.0);
        let ans = AnswerInput {
            answer_key: Some(50.0),
            answer_keys: None,
            answer_text: None,
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn slider_precision_matches_shared_cases() {
        let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!(
            "../../../packages/common/src/validators/__fixtures__/slider-cases.json"
        ))
        .unwrap();
        for case in cases {
            let mut slider = case["slider"].clone();
            slider["question"] = "Guess".into();
            slider["type"] = "slider".into();
            slider["cooldown"] = 5.into();
            slider["time"] = 20.into();
            let question: Question = serde_json::from_value(slider).unwrap();
            let tolerance = slider_tolerance(&question).unwrap();
            let expected = case["tolerance"].as_f64().unwrap();
            assert!(
                (tolerance - expected).abs() < 1e-12,
                "{}: {tolerance}",
                case["name"]
            );
            for (field, expected) in [("accepted", true), ("rejected", false)] {
                for value in case[field].as_array().unwrap() {
                    let result = evaluate_answer(
                        &question,
                        &AnswerInput {
                            answer_key: value.as_f64(),
                            answer_keys: None,
                            answer_text: None,
                        },
                    );
                    assert_eq!(result.correct, expected, "{}: {}", case["name"], value);
                }
            }
        }
    }

    #[test]
    fn old_slider_scores_unchanged() {
        let question: Question = serde_json::from_value(serde_json::json!({
            "question": "Guess", "type": "slider", "min": 0, "max": 100,
            "correct": 26, "cooldown": 5, "time": 20
        }))
        .unwrap();
        let result = evaluate_answer(
            &question,
            &AnswerInput {
                answer_key: Some(31.0),
                answer_keys: None,
                answer_text: None,
            },
        );
        assert!(result.correct);
        assert_eq!(result.base, 0.95);
        assert!(serde_json::to_value(question)
            .unwrap()
            .get("precision")
            .is_none());
    }

    fn slider_result(min: f64, max: f64, step: f64, correct: f64, value: f64) -> EvalResult {
        let mut q = test_question(QuestionType::Slider);
        q.min = Some(min);
        q.max = Some(max);
        q.step = Some(step);
        q.correct = Some(correct);
        evaluate_answer(
            &q,
            &AnswerInput {
                answer_key: Some(value),
                answer_keys: None,
                answer_text: None,
            },
        )
    }

    #[test]
    fn slider_decimal_value_is_scored() {
        assert_eq!(slider_result(0.0, 5.0, 0.5, 2.5, 2.5).base, 1.0);
        assert!(!slider_result(0.0, 5.0, 0.5, 2.5, 3.5).correct);
    }

    #[test]
    fn slider_accepts_value_exactly_one_decimal_step_away() {
        // 0.4 - 0.3 is slightly larger than 0.1 in f64.
        assert!(slider_result(0.0, 1.0, 0.1, 0.3, 0.4).correct);
        assert!(!slider_result(0.0, 1.0, 0.1, 0.3, 0.5).correct);
    }

    #[test]
    fn slider_accepts_neighbour_step_of_a_large_value() {
        // The f64 distance between the two values is 0.0001000166.
        let score = |value| slider_result(1e9, 1e9 + 0.001, 0.0001, 1000000000.0001, value);
        assert!(score(1000000000.0002).correct);
        assert!(!score(1000000000.0003).correct);
    }

    #[test]
    fn slider_rejects_two_steps_at_the_limit_of_f64() {
        let score = |offset| slider_result(1e15, 1e15 + 2.0, 0.125, 1e15, 1e15 + offset);
        assert!(score(0.125).correct);
        assert!(!score(0.25).correct);
    }

    #[test]
    fn choice_never_matches_a_fractional_key() {
        let mut q = test_question(QuestionType::Choice);
        q.solutions = Some(vec![1]);
        let ans = AnswerInput {
            answer_key: Some(1.5),
            answer_keys: None,
            answer_text: None,
        };
        assert!(!evaluate_answer(&q, &ans).correct);
    }

    #[test]
    fn mathematik_exact() {
        let mut q = test_question(QuestionType::Mathematik);
        q.correct = Some(42.0);
        q.tolerance = Some(0.1);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("42".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn mathematik_within_tolerance() {
        let mut q = test_question(QuestionType::Mathematik);
        q.correct = Some(42.0);
        q.tolerance = Some(0.5);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("42.3".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn mathematik_accepts_decimal_boundaries_and_keeps_zero_tolerance_exact() {
        let mut q = test_question(QuestionType::Mathematik);
        for (text, solution, tolerance, correct) in [
            ("1,1", 1.0, 0.1, true),
            ("0.7", 1.0, 0.3, true),
            ("1.100001", 1.0, 0.1, false),
            ("1.0000000000000002", 1.0, 0.0, false),
            ("1", 1.0, 0.0, true),
            ("10000000000000002", 1e16, 1.5, false),
        ] {
            q.correct = Some(solution);
            q.tolerance = Some(tolerance);
            let result = evaluate_answer(
                &q,
                &AnswerInput {
                    answer_key: None,
                    answer_keys: None,
                    answer_text: Some(text.to_string()),
                },
            );
            assert_eq!(result.correct, correct, "{text} with tolerance {tolerance}");
            assert_eq!(result.base, if correct { 1.0 } else { 0.0 });
        }
    }

    #[test]
    fn mathematik_outside_tolerance() {
        let mut q = test_question(QuestionType::Mathematik);
        q.correct = Some(42.0);
        q.tolerance = Some(0.1);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("42.5".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    #[allow(clippy::approx_constant)]
    fn mathematik_comma_input() {
        let mut q = test_question(QuestionType::Mathematik);
        // The value 3.14 is intentional for testing comma input (e.g., "3,14"), not PI approximation.
        q.correct = Some(3.14);
        q.tolerance = Some(0.01);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("3,14".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn poll_always_neutral() {
        let q = test_question(QuestionType::Poll);
        let ans = AnswerInput {
            answer_key: Some(0.0),
            answer_keys: None,
            answer_text: None,
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn word_cloud_always_neutral() {
        let q = test_question(QuestionType::WordCloud);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("blau".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn brainstorm_always_neutral() {
        let q = test_question(QuestionType::Brainstorm);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("Idee 1".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn confidence_always_neutral() {
        let q = test_question(QuestionType::Confidence);
        let ans = AnswerInput {
            answer_key: Some(2.0),
            answer_keys: None,
            answer_text: None,
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn micro_lesson_always_neutral() {
        let q = test_question(QuestionType::MicroLesson);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: None,
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn type_answer_normalized() {
        let mut q = test_question(QuestionType::TypeAnswer);
        q.accepted_answers = Some(vec!["Paris".to_string()]);
        q.match_mode = Some("normalized".to_string());
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("  PARIS  ".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
    }

    #[test]
    fn sentence_builder_correct() {
        let mut q = test_question(QuestionType::SentenceBuilder);
        q.chunks = Some(vec!["C'est".into(), "Jean-Luc".into()]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("C’est\u{202f}Jean–Luc".into()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
    }

    #[test]
    fn wortarten_full_correct() {
        let mut q = test_question(QuestionType::Wortarten);
        q.pos_set = Some(vec![
            "Nomen".to_string(),
            "Verb".to_string(),
            "Adjektiv".to_string(),
            "Artikel".to_string(),
        ]);
        q.solutions = Some(vec![3, 0, 2]); // Artikel, Nomen, Adjektiv
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["Artikel","Nomen","Adjektiv"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn wortarten_partial_correct() {
        let mut q = test_question(QuestionType::Wortarten);
        q.pos_set = Some(vec![
            "Nomen".to_string(),
            "Verb".to_string(),
            "Adjektiv".to_string(),
            "Artikel".to_string(),
        ]);
        q.solutions = Some(vec![3, 0, 2]); // Artikel, Nomen, Adjektiv
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["Artikel","Verb","Adjektiv"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 2.0 / 3.0);
    }

    #[test]
    fn wortarten_length_mismatch() {
        let mut q = test_question(QuestionType::Wortarten);
        q.pos_set = Some(vec![
            "Nomen".to_string(),
            "Verb".to_string(),
            "Adjektiv".to_string(),
        ]);
        q.solutions = Some(vec![0, 1, 2]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["Nomen","Verb"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn wortarten_disabled_token_ignored_in_scoring() {
        // 3 tokens, middle one (index 1) disabled. Submitted answer gets it
        // wrong ("Verb" instead of "Adjektiv") but since it's disabled it must
        // NOT count against the score: 2/2 active correct => base 1.0, correct.
        let mut q = test_question(QuestionType::Wortarten);
        q.pos_set = Some(vec![
            "Nomen".to_string(),
            "Verb".to_string(),
            "Adjektiv".to_string(),
            "Artikel".to_string(),
        ]);
        q.solutions = Some(vec![3, 2, 0]); // Artikel, Adjektiv, Nomen
        q.disabled_tokens = Some(vec![1]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            // index 1 submitted is deliberately wrong; must be ignored
            answer_text: Some(r#"["Artikel","Verb","Nomen"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn wortarten_all_disabled_defensive_zero() {
        // Every token disabled => active_count == 0, base defensively 0.0, not correct.
        let mut q = test_question(QuestionType::Wortarten);
        q.pos_set = Some(vec!["Nomen".to_string(), "Verb".to_string()]);
        q.solutions = Some(vec![0, 1]);
        q.disabled_tokens = Some(vec![0, 1]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["Nomen","Verb"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn wortarten_without_disabled_tokens_matches_legacy_behavior() {
        // Regression guard: missing disabledTokens (None) behaves exactly like
        // the pre-W1 path — full-length scoring, no positions skipped.
        let mut q = test_question(QuestionType::Wortarten);
        q.pos_set = Some(vec![
            "Nomen".to_string(),
            "Verb".to_string(),
            "Adjektiv".to_string(),
            "Artikel".to_string(),
        ]);
        q.solutions = Some(vec![3, 0, 2]); // Artikel, Nomen, Adjektiv
        assert!(q.disabled_tokens.is_none());
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["Artikel","Verb","Adjektiv"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 2.0 / 3.0);
    }

    #[test]
    fn wortarten_out_of_bounds_disabled_index_is_harmless() {
        // disabledTokens containing an OOB index (>= tokens.length) must not
        // panic or affect scoring of the in-bounds positions.
        let mut q = test_question(QuestionType::Wortarten);
        q.pos_set = Some(vec![
            "Nomen".to_string(),
            "Verb".to_string(),
            "Adjektiv".to_string(),
        ]);
        q.solutions = Some(vec![0, 1, 2]);
        q.disabled_tokens = Some(vec![99, -1]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["Nomen","Verb","Adjektiv"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn normalize_text_with_composed_accent() {
        // Test that NFD decomposition is applied before filtering combining marks
        // "Café" (é = U+00E9, composed) should become "cafe" after normalization
        assert_eq!(normalize_text("Café"), "cafe");
        assert_eq!(normalize_text("CAFÉ"), "cafe");
        assert_eq!(normalize_text("  Café  "), "cafe");
    }

    #[test]
    fn type_answer_unicode_parity() {
        // Test that "cafe" matches "Café" in normalized mode (matching Node.js behavior)
        let mut q = test_question(QuestionType::TypeAnswer);
        q.accepted_answers = Some(vec!["Café".to_string()]);
        q.match_mode = Some("normalized".to_string());
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("cafe".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct, "cafe should match Café in normalized mode");
    }

    #[test]
    fn type_answer_exact_trims_both_sides() {
        let mut question = test_question(QuestionType::TypeAnswer);
        question.match_mode = Some("exact".into());
        for (accepted, submitted, correct) in [
            ("Bern ", "Bern", true),
            ("\u{a0}Bern", "Bern\u{202f}", true),
            ("Bern", "\u{feff}Bern ", true),
            ("Bern", "\u{85}Bern", false),
            ("St. Gallen", "St.\u{a0}Gallen", false),
            ("Bern", "bern", false),
            ("Café", "Cafe", false),
        ] {
            question.accepted_answers = Some(vec![accepted.into()]);
            let answer = AnswerInput {
                answer_key: None,
                answer_keys: None,
                answer_text: Some(submitted.into()),
            };
            assert_eq!(
                evaluate_answer(&question, &answer).correct,
                correct,
                "{accepted:?} vs {submitted:?}"
            );
        }
    }

    #[test]
    fn type_answer_folds_typographic_punctuation_and_spaces() {
        let mut question = test_question(QuestionType::TypeAnswer);
        for (plain, variant) in [
            ("l'eau", "l’eau"),
            ("l'eau", "l‘eau"),
            ("l'eau", "lʼeau"),
            ("l'eau", "l´eau"),
            ("l'eau", "l`eau"),
            ("Jean-Luc", "Jean‐Luc"),
            ("Jean-Luc", "Jean‑Luc"),
            ("Jean-Luc", "Jean–Luc"),
            ("très bien", "très\u{00a0}bien"),
            ("très bien", "très\u{202f}bien"),
        ] {
            for (accepted, submitted) in [(plain, variant), (variant, plain)] {
                question.accepted_answers = Some(vec![accepted.into()]);
                let mut answer = AnswerInput {
                    answer_key: None,
                    answer_keys: None,
                    answer_text: Some(submitted.into()),
                };
                question.match_mode = None;
                assert_eq!(
                    evaluate_answer(&question, &answer),
                    EvalResult {
                        correct: true,
                        base: 1.0,
                    },
                    "default: {accepted:?} vs {submitted:?}"
                );
                question.match_mode = Some("exact".into());
                assert!(!evaluate_answer(&question, &answer).correct);
                question.match_mode = Some("fuzzy".into());
                assert!(evaluate_answer(&question, &answer).correct);
                // The spelling variant must not use up the single allowed edit.
                answer.answer_text = Some(format!("{submitted}!"));
                assert!(
                    evaluate_answer(&question, &answer).correct,
                    "fuzzy: {accepted:?} vs {submitted:?} with one typo"
                );
            }
        }
    }

    fn fuzzy_type_answer(accepted: &str, submitted: &str) -> EvalResult {
        let mut q = test_question(QuestionType::TypeAnswer);
        q.accepted_answers = Some(vec![accepted.to_string()]);
        q.match_mode = Some("fuzzy".to_string());
        evaluate_answer(
            &q,
            &AnswerInput {
                answer_key: None,
                answer_keys: None,
                answer_text: Some(submitted.to_string()),
            },
        )
    }

    #[test]
    fn fuzzy_accepts_one_insertion_deletion_or_substitution() {
        for submitted in ["Bernn", "Ber", "Berx"] {
            assert!(fuzzy_type_answer("Bern", submitted).correct, "{submitted}");
        }
        assert!(!fuzzy_type_answer("Bern", "Bexx").correct);
    }

    #[test]
    fn fuzzy_rejects_unrelated_answers_when_solution_has_multibyte_letters() {
        // ß, œ and Cyrillic stay multi-byte after NFD. A byte-sized distance
        // matrix reports 0 and would mark these unrelated answers correct.
        assert!(!fuzzy_type_answer("Straße", "Hund!").correct);
        assert!(!fuzzy_type_answer("cœur", "nö?").correct);
        assert!(!fuzzy_type_answer("Москва", "keine Ahnung!").correct);
        // One substitution on a 6-character solution stays inside the threshold.
        assert!(fuzzy_type_answer("Straße", "Strase").correct);
        // Ten characters, threshold 1: two substitutions are not a typo.
        assert!(!fuzzy_type_answer("абвгдежзий", "ябвгдежзиа").correct);
        // Exact mode never fuzzy-matches.
        let mut exact = test_question(QuestionType::TypeAnswer);
        exact.accepted_answers = Some(vec!["Straße".to_string()]);
        exact.match_mode = Some("exact".to_string());
        let exact_result = evaluate_answer(
            &exact,
            &AnswerInput {
                answer_key: None,
                answer_keys: None,
                answer_text: Some("Strase".to_string()),
            },
        );
        assert!(!exact_result.correct);
    }

    #[test]
    fn sequencing_correct() {
        let mut q = test_question(QuestionType::Sequencing);
        q.correct_order = Some(vec![
            "item-a".to_string(),
            "item-b".to_string(),
            "item-c".to_string(),
        ]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["item-a","item-b","item-c"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn sequencing_wrong_order() {
        let mut q = test_question(QuestionType::Sequencing);
        q.correct_order = Some(vec![
            "item-a".to_string(),
            "item-b".to_string(),
            "item-c".to_string(),
        ]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"["item-c","item-a","item-b"]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn sequencing_invalid_json() {
        let mut q = test_question(QuestionType::Sequencing);
        q.correct_order = Some(vec!["item-a".to_string(), "item-b".to_string()]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("not-valid-json".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn histogram_text_normalization() {
        // Test that normalize_text is correctly applied for histogram key collapsing
        // Multiple variations of the same answer should produce the same normalized key
        assert_eq!(normalize_text("London"), "london");
        assert_eq!(normalize_text("LONDON"), "london");
        assert_eq!(normalize_text("LONDON "), "london");
        assert_eq!(normalize_text("  london  "), "london");
        assert_eq!(normalize_text("Lóndon"), "london"); // with accent

        // Empty/whitespace-only strings should become empty
        assert_eq!(normalize_text("   "), "");
        assert_eq!(normalize_text(""), "");
    }

    fn fill_blank_slots() -> Vec<Slot> {
        vec![
            Slot {
                options: vec!["a".into(), "b".into(), "c".into()],
                correct_index: 1,
            },
            Slot {
                options: vec!["x".into(), "y".into()],
                correct_index: 0,
            },
            Slot {
                options: vec!["p".into(), "q".into(), "r".into()],
                correct_index: 2,
            },
        ]
    }

    #[test]
    fn slot_scoring_fill_blank_all_correct() {
        let mut q = test_question(QuestionType::FillBlank);
        q.slots = Some(fill_blank_slots());
        q.segments = Some(vec!["".into(), "".into(), "".into(), "".into()]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"[1,0,2]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(result.correct);
        assert_eq!(result.base, 1.0);
    }

    #[test]
    fn slot_scoring_fill_blank_partial_credit() {
        // 2 of 3 slots correct → base 2/3 ≈ 0.667
        let mut q = test_question(QuestionType::FillBlank);
        q.slots = Some(fill_blank_slots());
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"[1,0,0]"#.to_string()), // last wrong
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert!((result.base - 2.0 / 3.0).abs() < 1e-9);
    }

    #[test]
    fn slot_scoring_fill_blank_all_wrong() {
        let mut q = test_question(QuestionType::FillBlank);
        q.slots = Some(fill_blank_slots());
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"[0,1,0]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn slot_scoring_fill_blank_length_mismatch() {
        let mut q = test_question(QuestionType::FillBlank);
        q.slots = Some(fill_blank_slots());
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"[1,0]"#.to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    #[test]
    fn slot_scoring_fill_blank_invalid_json() {
        let mut q = test_question(QuestionType::FillBlank);
        q.slots = Some(fill_blank_slots());
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("not-json".to_string()),
        };
        let result = evaluate_answer(&q, &ans);
        assert!(!result.correct);
        assert_eq!(result.base, 0.0);
    }

    /// When solo time runs out, open slots arrive as `null`.
    #[test]
    fn slot_scoring_counts_filled_slots_beside_open_ones() {
        let mut blanks = test_question(QuestionType::FillBlank);
        blanks.slots = Some(fill_blank_slots());
        let mut matching = test_question(QuestionType::Matching);
        matching.left_items = Some(
            fill_blank_slots()
                .into_iter()
                .map(|slot| MatchingItem {
                    label: "Item".into(),
                    options: slot.options,
                    correct_index: slot.correct_index,
                })
                .collect(),
        );
        let correct: Vec<i32> = fill_blank_slots().iter().map(|s| s.correct_index).collect();
        let total = correct.len() as f64;

        for question in [&blanks, &matching] {
            let base = |slots: serde_json::Value| {
                evaluate_answer(
                    question,
                    &AnswerInput {
                        answer_key: None,
                        answer_keys: None,
                        answer_text: Some(slots.to_string()),
                    },
                )
                .base
            };
            let mut open_end: Vec<Option<i32>> = correct.iter().copied().map(Some).collect();
            *open_end.last_mut().unwrap() = None;
            assert_eq!(base(serde_json::json!(open_end)), (total - 1.0) / total);
            assert_eq!(
                base(serde_json::json!(vec![None::<i32>; correct.len()])),
                0.0
            );
            // Answers without an open slot keep their score.
            assert_eq!(base(serde_json::json!(correct)), 1.0);
            assert_eq!(base(serde_json::json!(correct[1..])), 0.0);
            assert_eq!(base(serde_json::json!(vec!["0"; correct.len()])), 0.0);
        }
    }

    #[test]
    fn slot_scoring_matching_partial_and_full() {
        let mut q = test_question(QuestionType::Matching);
        q.left_items = Some(vec![
            MatchingItem {
                label: "Capital".into(),
                options: vec!["Paris".into(), "Lyon".into()],
                correct_index: 0,
            },
            MatchingItem {
                label: "River".into(),
                options: vec!["Seine".into(), "Rhine".into()],
                correct_index: 0,
            },
        ]);
        let partial = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"[0,1]"#.to_string()),
        };
        let r = evaluate_answer(&q, &partial);
        assert!(!r.correct);
        assert_eq!(r.base, 0.5);

        let full = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"[0,0]"#.to_string()),
        };
        let r = evaluate_answer(&q, &full);
        assert!(r.correct);
        assert_eq!(r.base, 1.0);
    }
    #[test]
    fn drop_pin_hit_interior() {
        let mut q = test_question(QuestionType::DropPin);
        q.hotspots = Some(vec![Hotspot {
            x: 0.2,
            y: 0.2,
            w: 0.3,
            h: 0.3,
        }]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"{"x":0.35,"y":0.4}"#.into()),
        };
        let r = evaluate_answer(&q, &ans);
        assert!(r.correct);
        assert_eq!(r.base, 1.0);
    }

    #[test]
    fn drop_pin_miss_outside() {
        let mut q = test_question(QuestionType::DropPin);
        q.hotspots = Some(vec![Hotspot {
            x: 0.2,
            y: 0.2,
            w: 0.3,
            h: 0.3,
        }]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"{"x":0.9,"y":0.9}"#.into()),
        };
        let r = evaluate_answer(&q, &ans);
        assert!(!r.correct);
        assert_eq!(r.base, 0.0);
    }

    #[test]
    fn drop_pin_corner_inclusive() {
        let mut q = test_question(QuestionType::DropPin);
        q.hotspots = Some(vec![Hotspot {
            x: 0.1,
            y: 0.1,
            w: 0.2,
            h: 0.2,
        }]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some(r#"{"x":0.1,"y":0.1}"#.into()),
        };
        let r = evaluate_answer(&q, &ans);
        assert!(r.correct);
    }

    #[test]
    fn drop_pin_invalid_json() {
        let mut q = test_question(QuestionType::DropPin);
        q.hotspots = Some(vec![Hotspot {
            x: 0.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        }]);
        let ans = AnswerInput {
            answer_key: None,
            answer_keys: None,
            answer_text: Some("nope".into()),
        };
        let r = evaluate_answer(&q, &ans);
        assert!(!r.correct);
        assert_eq!(r.base, 0.0);
    }

    /// Exhaustiveness guard (#504): forces a COMPILE ERROR whenever
    /// `QuestionType` gains a new variant that isn't added to the `match`
    /// below. The match deliberately has no `_` catch-all arm, so rustc
    /// rejects the build the moment a variant is missing here — this is how
    /// WordCloud/Brainstorm/Confidence/MicroLesson silently fell through to
    /// the Choice/Boolean default in the first place, and it must not
    /// happen again for the next new type.
    #[test]
    fn all_question_types_have_an_explicit_eval_branch() {
        let all_types = [
            QuestionType::Choice,
            QuestionType::Boolean,
            QuestionType::Slider,
            QuestionType::Poll,
            QuestionType::MultipleSelect,
            QuestionType::TypeAnswer,
            QuestionType::SentenceBuilder,
            QuestionType::Mathematik,
            QuestionType::Wortarten,
            QuestionType::Sequencing,
            QuestionType::FillBlank,
            QuestionType::Matching,
            QuestionType::DropPin,
            QuestionType::WordCloud,
            QuestionType::Brainstorm,
            QuestionType::Confidence,
            QuestionType::MicroLesson,
        ];

        for q_type in all_types {
            // Exhaustive match, WITHOUT a `_` arm: a QuestionType variant
            // missing from this list fails to compile.
            match &q_type {
                QuestionType::Choice
                | QuestionType::Boolean
                | QuestionType::Slider
                | QuestionType::Poll
                | QuestionType::MultipleSelect
                | QuestionType::TypeAnswer
                | QuestionType::SentenceBuilder
                | QuestionType::Mathematik
                | QuestionType::Wortarten
                | QuestionType::Sequencing
                | QuestionType::FillBlank
                | QuestionType::Matching
                | QuestionType::DropPin
                | QuestionType::WordCloud
                | QuestionType::Brainstorm
                | QuestionType::Confidence
                | QuestionType::MicroLesson => {}
            }

            // Every declared type must reach a return path without
            // panicking, even with generic/incomplete answer+question data.
            let q = test_question(q_type);
            let ans = AnswerInput {
                answer_key: Some(0.0),
                answer_keys: Some(vec![0]),
                answer_text: Some("x".to_string()),
            };
            let _ = evaluate_answer(&q, &ans);
        }
    }
}
