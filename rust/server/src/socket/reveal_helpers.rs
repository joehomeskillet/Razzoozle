//! Helper functions for the reveal/auto-advance flow — factored to eliminate duplication
//! between manager:REVEAL_ANSWER handler and player auto-advance on all-answered

use crate::socket::lifecycle::{flower_battle_tick, pyramid_items_emit::emit_pyramid_item_grants};
use crate::socket::manager::game_flow::{pyramid_confidence, pyramid_items};
use crate::socket::status_emit::{emit_plugin_lifecycle, send_locked_status_to_manager};
use crate::state::Game;
use crate::{match_mode_from_str, question_type_wire};
use razzoozle_engine::eval::{normalize_text, slider_selectable_value};
use razzoozle_engine::round_recap::{compute_round_recap, RoundRecapRow};
use razzoozle_engine::scoring::competition_ranks;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::quizz::{Question, QuestionType, SequencingItem, SliderPrecision};
use razzoozle_protocol::status::{
    DropPinPoint, DropPinRevealData, GameStatus, ShowResponsesData, TokenPos,
};
use socketioxide::SocketIo;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use tracing::info;

/// Result-screen auto-advance countdown (mirrors Node AUTO_RESULT_MS).
const AUTO_RESULT_MS: i32 = 6000;

/// Count normalized contributions while keeping the most frequent spelling.
/// A bucket matching a solution uses the authored spelling instead.
fn public_text_responses(engine: &razzoozle_engine::state::GameState) -> HashMap<String, i32> {
    #[derive(Default)]
    struct Bucket<'a> {
        total: i32,
        spellings: HashMap<&'a str, (i32, std::cmp::Reverse<usize>)>,
    }

    let question = engine.current_question();
    let solutions = match question.r#type.as_ref() {
        Some(QuestionType::TypeAnswer) => question.accepted_answers.clone().unwrap_or_default(),
        Some(QuestionType::SentenceBuilder) => {
            format_correct_answer(question).into_iter().collect()
        }
        _ => Vec::new(),
    };
    // Cached displays still compare row labels with the authored solutions.
    let mut solution_spellings = HashMap::new();
    for solution in solutions {
        solution_spellings
            .entry(normalize_text(&solution))
            .or_insert(solution);
    }

    let mut buckets: HashMap<String, Bucket<'_>> = HashMap::new();
    // Older snapshots may contain answers without their submission order.
    let ordered: HashSet<_> = engine.answer_order.iter().collect();
    let mut unordered: Vec<_> = engine
        .current_answers
        .keys()
        .filter(|id| !ordered.contains(id))
        .collect();
    unordered.sort_unstable();
    for (index, client_id) in engine.answer_order.iter().chain(unordered).enumerate() {
        let Some(text) = engine
            .current_answers
            .get(client_id)
            .and_then(|answer| answer.answer_input.answer_text.as_deref())
        else {
            continue;
        };
        let shown = text.trim();
        let key = normalize_text(shown);
        if key.is_empty() {
            continue;
        }
        let bucket = buckets.entry(key).or_default();
        bucket.total += 1;
        // For equal counts, maximize the reverse of the first submission index.
        bucket
            .spellings
            .entry(shown)
            .or_insert((0, std::cmp::Reverse(index)))
            .0 += 1;
    }

    buckets
        .into_iter()
        .filter_map(|(key, bucket)| {
            if let Some(solution) = solution_spellings.remove(&key) {
                return Some((solution, bucket.total));
            }
            let (label, _) = bucket
                .spellings
                .into_iter()
                .max_by_key(|(_, preference)| *preference)?;
            Some((label.to_string(), bucket.total))
        })
        .collect()
}

fn slider_reveal_value(question: &Question) -> Option<f64> {
    let target = question.correct?;
    if question.precision == Some(SliderPrecision::Exact) {
        return Some(slider_selectable_value(question, target).unwrap_or(target));
    }
    Some(target)
}

/// Format the correct answer for a question, handling type-specific formatting
/// (decimals for mathematik, unit concatenation for slider/mathematik, etc.).
/// Returns None for unscored questions; used by both player SHOW_RESULT and manager SHOW_RESPONSES.
pub fn format_correct_answer(question: &Question) -> Option<String> {
    let is_unscored = question.r#type.as_ref().is_some_and(|t| t.is_unscored());

    if is_unscored {
        return None;
    }

    match question.r#type.as_ref() {
        Some(QuestionType::Slider) => {
            slider_reveal_value(question).map(|shown| match &question.unit {
                Some(unit) => format!("{shown} {unit}"),
                None => shown.to_string(),
            })
        }
        Some(QuestionType::TypeAnswer) => question
            .accepted_answers
            .as_ref()
            .and_then(|a| a.first().cloned()),
        Some(QuestionType::Mathematik) => question.correct.map(|c| {
            let decimals = question.decimals.unwrap_or(2).clamp(0, 6) as usize;
            let mut formatted = format!("{:.prec$}", c, prec = decimals);
            // Never show a rounded value that the server itself would reject.
            let rejected = |shown: f64| question.tolerance.is_some_and(|t| (shown - c).abs() > t);
            if formatted.parse().is_ok_and(rejected) {
                formatted = c.to_string();
            }
            if formatted.contains('.') {
                formatted = formatted
                    .trim_end_matches('0')
                    .trim_end_matches('.')
                    .to_string();
            }
            match &question.unit {
                Some(u) => format!("{} {}", formatted, u),
                None => formatted,
            }
        }),
        Some(QuestionType::Wortarten) => {
            // Return comma-separated POS tags from correct_chunks. Disabled token
            // positions are excluded from the join (they carry no POS tag).
            let disabled: &[i32] = question.disabled_tokens.as_deref().unwrap_or(&[]);
            question.solutions.as_ref().and_then(|sols| {
                question.pos_set.as_ref().map(|pos_set| {
                    sols.iter()
                        .enumerate()
                        .filter(|(i, _)| !disabled.contains(&(*i as i32)))
                        .filter_map(|(_, &idx)| pos_set.get(idx as usize).cloned())
                        .collect::<Vec<_>>()
                        .join(", ")
                })
            })
        }
        Some(QuestionType::FillBlank) => question.slots.as_ref().map(|slots| {
            slots
                .iter()
                .map(|s| {
                    s.options
                        .get(s.correct_index as usize)
                        .cloned()
                        .unwrap_or_default()
                })
                .collect::<Vec<_>>()
                .join(" · ")
        }),
        Some(QuestionType::DropPin) => None,
        // Same sentence the engine scores against.
        Some(QuestionType::SentenceBuilder) => question
            .chunks
            .as_ref()
            .filter(|chunks| !chunks.is_empty())
            .map(|chunks| chunks.join(" ")),
        Some(QuestionType::Sequencing) => {
            let items = question.items.as_deref()?;
            let labels: Vec<&str> = question
                .correct_order
                .as_ref()?
                .iter()
                .filter_map(|id| items.iter().find(|item| item.id == *id))
                .map(|item| item.label.as_str())
                .collect();
            (!labels.is_empty()).then(|| labels.join(" → "))
        }
        Some(QuestionType::Matching) => question.left_items.as_ref().map(|items| {
            items
                .iter()
                .map(|i| {
                    let opt = i
                        .options
                        .get(i.correct_index as usize)
                        .cloned()
                        .unwrap_or_default();
                    format!("{} → {}", i.label, opt)
                })
                .collect::<Vec<_>>()
                .join(" · ")
        }),
        _ => {
            // choice / boolean / multiple-select: map solution indices to answer texts
            let texts: Vec<String> = question
                .solutions
                .as_deref()
                .unwrap_or(&[])
                .iter()
                .filter_map(|&i| {
                    question
                        .answers
                        .as_ref()
                        .and_then(|a| a.get(i as usize).cloned())
                })
                .collect();
            if texts.is_empty() {
                None
            } else {
                Some(texts.join(", "))
            }
        }
    }
}

/// Return per-slot correct option labels for fill-blank reveal payloads.
pub fn format_correct_options(question: &Question) -> Option<Vec<String>> {
    match question.r#type.as_ref() {
        Some(QuestionType::FillBlank) => question.slots.as_ref().map(|slots| {
            slots
                .iter()
                .map(|slot| {
                    slot.options
                        .get(slot.correct_index as usize)
                        .cloned()
                        .unwrap_or_default()
                })
                .collect()
        }),
        _ => None,
    }
}

/// Return per-left-item correct option labels for matching reveal payloads.
pub fn format_correct_matches(question: &Question) -> Option<Vec<String>> {
    match question.r#type.as_ref() {
        Some(QuestionType::Matching) => question.left_items.as_ref().map(|items| {
            items
                .iter()
                .map(|item| {
                    item.options
                        .get(item.correct_index as usize)
                        .cloned()
                        .unwrap_or_default()
                })
                .collect()
        }),
        _ => None,
    }
}

fn format_correct_match_pairs(
    question: &Question,
    correct_matches: Option<&[String]>,
) -> Option<Vec<(String, String)>> {
    let left_items = question.left_items.as_ref()?;
    Some(
        left_items
            .iter()
            .zip(correct_matches?)
            .map(|(item, target)| (item.label.clone(), target.clone()))
            .collect(),
    )
}

/// Return the primary hotspot index when a drop-pin question has hit zones.
pub fn format_correct_hotspot_index(question: &Question) -> Option<i32> {
    match question.r#type.as_ref() {
        Some(QuestionType::DropPin)
            if question
                .hotspots
                .as_ref()
                .is_some_and(|hotspots| !hotspots.is_empty()) =>
        {
            Some(0)
        }
        _ => None,
    }
}

pub(crate) fn drop_pin_reveal(question: &Question) -> Option<DropPinRevealData> {
    if !matches!(question.r#type, Some(QuestionType::DropPin)) {
        return None;
    }
    let media = question
        .media
        .as_ref()
        .filter(|media| !media.url.is_empty())?;
    Some(DropPinRevealData {
        image_url: media.url.clone(),
        hotspots: question.hotspots.clone().unwrap_or_default(),
        hotspot_space: question
            .hotspot_space
            .clone()
            .filter(|space| space == "image" || space == "frame"),
        player_pin: None,
    })
}

/// Format per-token POS pairs for wortarten reveal (correctTokenPos field).
/// Returns None for non-wortarten questions. Disabled token positions are
/// excluded from the result (disabled tokens do not get a POS pair).
pub fn format_correct_token_pos(question: &Question) -> Option<Vec<TokenPos>> {
    match question.r#type.as_ref() {
        Some(QuestionType::Wortarten) => {
            let disabled: &[i32] = question.disabled_tokens.as_deref().unwrap_or(&[]);
            let tokens = question.tokens.as_ref()?;
            let solutions = question.solutions.as_ref()?;
            let pos_set = question.pos_set.as_ref()?;

            let result: Vec<TokenPos> = tokens
                .iter()
                .enumerate()
                .filter_map(|(i, token)| {
                    if disabled.contains(&(i as i32)) {
                        None
                    } else {
                        solutions.get(i).and_then(|&idx| {
                            pos_set.get(idx as usize).map(|pos| TokenPos {
                                token: token.clone(),
                                pos: pos.clone(),
                            })
                        })
                    }
                })
                .collect();

            if result.is_empty() {
                None
            } else {
                Some(result)
            }
        }
        _ => None,
    }
}

/// Build the manager-only SHOW_RESPONSES payload from current engine state.
pub fn build_manager_show_responses(game: &Game) -> GameStatus {
    let question = game.engine.current_question();
    let is_slider = matches!(question.r#type.as_ref(), Some(QuestionType::Slider));
    let is_type_answer = matches!(question.r#type.as_ref(), Some(QuestionType::TypeAnswer));
    let is_practice = question.practice == Some(true);
    let is_sentence_builder = matches!(
        question.r#type.as_ref(),
        Some(QuestionType::SentenceBuilder)
    );
    let is_word_cloud = matches!(question.r#type.as_ref(), Some(QuestionType::WordCloud));
    let is_brainstorm = matches!(question.r#type.as_ref(), Some(QuestionType::Brainstorm));
    let is_sequencing = matches!(question.r#type.as_ref(), Some(QuestionType::Sequencing));
    let collects_text = is_type_answer || is_sentence_builder || is_word_cloud || is_brainstorm;
    let mut responses = HashMap::new();
    let mut slider_values = Vec::new();

    for answer in game.engine.current_answers.values() {
        if let Some(answer_keys) = &answer.answer_input.answer_keys {
            for answer_key in answer_keys {
                *responses.entry(answer_key.to_string()).or_insert(0) += 1;
            }
        } else if let Some(answer_key) = answer.answer_input.answer_key {
            // Node parity: single-bucket branch counts -1 (type-answer unmatched text);
            // multiple-select handled by the answer_keys branch above so its -1 sentinel never lands here.
            *responses.entry(answer_key.to_string()).or_insert(0) += 1;

            if is_slider {
                slider_values.push(answer_key);
            }
        }
    }

    let text_responses = if is_type_answer && question.match_mode.as_deref() == Some("exact") {
        let mut counts = HashMap::new();
        for answer in game.engine.current_answers.values() {
            if let Some(text) = answer.answer_input.answer_text.as_ref() {
                // Exact scoring compares the original strings byte for byte.
                if !text.trim().is_empty() {
                    *counts.entry(text.clone()).or_insert(0) += 1;
                }
            }
        }
        counts
    } else if collects_text {
        public_text_responses(&game.engine)
    } else {
        HashMap::new()
    };

    let average_guess = if is_slider && !slider_values.is_empty() {
        // Round to the precision of the step: 1 → whole numbers, 0.25 → two decimals.
        let average = slider_values.iter().sum::<f64>() / slider_values.len() as f64;
        let decimal_places = |value: f64| {
            value
                .to_string()
                .split_once('.')
                .map_or(0, |(_, fraction)| fraction.len() as i32)
        };
        let decimals = question.step.map_or_else(
            || {
                // Match sliderDefaultStep and the default bounds of the web input.
                let min = question.min.unwrap_or(0.0);
                let max = question.max.unwrap_or(100.0);
                let range_decimals = if max > min {
                    (-((max - min) / 10.0).log10()).ceil() as i32
                } else {
                    0
                };
                decimal_places(min)
                    .max(decimal_places(max))
                    .max(range_decimals)
            },
            decimal_places,
        );
        let factor = 10f64.powi(decimals);
        let scaled = average * factor;
        Some(if scaled.is_finite() {
            scaled.round() / factor
        } else {
            average
        })
    } else {
        None
    };

    let results_map: HashMap<String, &_> = game
        .engine
        .last_round_results
        .iter()
        .map(|r| (r.client_id.clone(), r))
        .collect();
    let rank_map_for_manager = game.engine.ranks_by_client();

    let recap_rows_for_manager: Vec<RoundRecapRow> = game
        .engine
        .players
        .iter()
        .filter_map(|player| {
            let result = results_map.get(&player.client_id)?;
            Some(RoundRecapRow {
                client_id: player.client_id.clone(),
                username: player.username.clone(),
                avatar: player.avatar.clone(),
                is_bot: player.is_bot.unwrap_or(false),
                correct: result.correct,
                response_time_ms: if result.answered && game.selected_modes.time_limit_enabled() {
                    Some(result.response_time_ms)
                } else {
                    None
                },
                streak_after: result.streak,
                last_points: result.points,
            })
        })
        .collect();

    let first_correct_id_for_manager = game
        .engine
        .last_round_results
        .iter()
        .find(|r| r.first_correct)
        .map(|r| r.client_id.as_str());

    let has_prior_round_for_manager = game.engine.current_question_index > 0;

    let round_recap_for_manager = if is_practice {
        vec![]
    } else {
        compute_round_recap(
            &recap_rows_for_manager,
            &rank_map_for_manager,
            &game.engine.last_round_rank_before,
            first_correct_id_for_manager,
            has_prior_round_for_manager,
        )
    };
    let round_recap_opt_for_manager = if round_recap_for_manager.is_empty() {
        None
    } else {
        Some(round_recap_for_manager)
    };

    let correct_matches = format_correct_matches(question);
    let correct_match_pairs = format_correct_match_pairs(question, correct_matches.as_deref());
    GameStatus::ShowResponses(ShowResponsesData {
        question: question.question.clone(),
        responses,
        solutions: question.solutions.clone().unwrap_or_default(),
        answers: question.answers.clone().unwrap_or_default(),
        media: question.media.clone(),
        question_type: question
            .r#type
            .as_ref()
            .map(|t| question_type_wire(t).to_string()),
        correct: if is_slider {
            slider_reveal_value(question)
        } else {
            question.correct
        },
        correct_answer: format_correct_answer(question),
        unit: question.unit.clone(),
        // WP-H gap 4: Node parity (results-broadcast.ts spreads `...question`).
        cooldown: question.cooldown,
        time: question.time,
        min: question.min,
        max: question.max,
        step: question.step,
        average_guess,
        text_responses: if text_responses.is_empty() {
            None
        } else {
            Some(text_responses)
        },
        accepted_answers: if is_type_answer {
            question.accepted_answers.clone()
        } else {
            None
        },
        match_mode: if is_type_answer {
            question.match_mode.as_deref().and_then(match_mode_from_str)
        } else {
            None
        },
        chunks: if is_sentence_builder {
            question.chunks.clone()
        } else {
            None
        },
        correct_chunks: if is_sentence_builder {
            question.chunks.clone()
        } else {
            None
        },
        segments: question.segments.clone(),
        correct_options: format_correct_options(question),
        correct_matches,
        correct_match_pairs,
        correct_hotspot_index: format_correct_hotspot_index(question),
        drop_pin: drop_pin_reveal(question),
        correct_order: if is_sequencing {
            question.correct_order.clone()
        } else {
            None
        },
        items: if is_sequencing {
            question.items.clone()
        } else {
            None
        },
        correct_token_pos: format_correct_token_pos(question),
        round_recap: round_recap_opt_for_manager,
    })
}

/// Resolve the round, including mode scoring, and broadcast SHOW_RESULT to
/// each player and SHOW_RESPONSES to the manager. Phase-guarded via
/// `engine.reveal()` — safe to call from multiple racing triggers (cooldown
/// timeout, manager:skipQuestion/revealAnswer, all-answered): only the first
/// caller whose reveal succeeds actually broadcasts anything.
///
/// What happens AFTER the reveal (result dwell -> leaderboard -> next
/// question or FINISHED) is owned by `socket::lifecycle::run_game_lifecycle`
/// — this function does not schedule anything further. It returns the abort
/// handle for that result dwell, armed under the same lock as the phase change.
pub async fn perform_reveal_and_broadcast(
    game_ref: Arc<Mutex<Game>>,
    game_id: String,
    io_handle: SocketIo,
    is_auto_advance: bool,
) -> Arc<tokio::sync::Notify> {
    // Snapshots must see either the open round or both sets of scores.
    let mut game = game_ref.lock().unwrap();
    let scoring_mode = game.engine.scoring_mode;
    let revealed = game.engine.reveal(scoring_mode).is_ok();
    let abort_result = game.arm_abort();

    if revealed {
        if is_auto_advance {
            info!("Answer revealed (auto-advance): gameId={}", game_id);
        } else {
            info!("Answer revealed: gameId={}", game_id);
        }

        // Reuse the manager's histogram so every phone sees the very same counts.
        let manager_status = build_manager_show_responses(&game);
        // Send SHOW_RESULT to each player with their personalized data
        {
            let total_players = game.engine.players.len() as i32;

            // STEP 1: One-time extraction of constant fields (same across all players)
            let question = game.engine.current_question().clone();
            let correct_indices = match question.r#type {
                None
                | Some(
                    QuestionType::Choice | QuestionType::Boolean | QuestionType::MultipleSelect,
                ) => question.solutions.as_ref().and_then(|solutions| {
                    solutions
                        .iter()
                        .map(|&i| u32::try_from(i).ok())
                        .collect::<Option<Vec<_>>>()
                }),
                _ => None,
            };
            let response_count = match question.r#type {
                Some(QuestionType::Poll) => question.answers.as_ref().map(Vec::len),
                Some(QuestionType::Confidence) => Some(3),
                _ => None,
            };
            let responses = match (&manager_status, response_count) {
                (GameStatus::ShowResponses(manager), Some(count)) => Some(
                    (0..count)
                        .map(|i| manager.responses.get(&i.to_string()).copied().unwrap_or(0) as u32)
                        .collect::<Vec<_>>(),
                ),
                _ => None,
            };
            let correct_options = format_correct_options(&question);
            let correct_matches = format_correct_matches(&question);
            let correct_match_pairs =
                format_correct_match_pairs(&question, correct_matches.as_deref());
            let correct_hotspot_index = format_correct_hotspot_index(&question);
            let drop_pin = drop_pin_reveal(&question);
            let is_unscored = question.r#type.as_ref().is_some_and(|t| t.is_unscored());
            let bonus_flag = question.bonus.unwrap_or(false);
            let is_practice = question.practice == Some(true);
            // WP-H gap 2: Node parity (results-broadcast.ts:172-174) — reveal the
            // AUTHORED chunk order (not the shuffled one players answered with)
            // on sentence-builder SHOW_RESULT so the client can show the
            // correct sentence.
            let correct_chunks: Option<Vec<String>> = if matches!(
                question.r#type.as_ref(),
                Some(QuestionType::SentenceBuilder)
            ) {
                question.chunks.clone()
            } else if matches!(question.r#type.as_ref(), Some(QuestionType::Wortarten)) {
                // Wortarten: map solutions (indices) to pos_set strings for per-token
                // reveal coloring. Disabled token positions render as "" (reveal
                // sentinel) so the client shows them neutral instead of green/red.
                let disabled: &[i32] = question.disabled_tokens.as_deref().unwrap_or(&[]);
                question.solutions.as_ref().and_then(|sols| {
                    question.pos_set.as_ref().map(|pos_set| {
                        sols.iter()
                            .enumerate()
                            .map(|(i, &idx)| {
                                if disabled.contains(&(i as i32)) {
                                    String::new()
                                } else {
                                    pos_set.get(idx as usize).cloned().unwrap_or_default()
                                }
                            })
                            .collect()
                    })
                })
            } else if matches!(question.r#type.as_ref(), Some(QuestionType::FillBlank)) {
                // Per-slot correct option labels (reuse correctChunks chip UI).
                correct_options.clone()
            } else if matches!(question.r#type.as_ref(), Some(QuestionType::Matching)) {
                correct_matches.clone()
            } else {
                None
            };
            let correct_answer = format_correct_answer(&question);
            let correct_token_pos = format_correct_token_pos(&question);

            // Sequencing: reveal the authored item order and items (mirrors SentenceBuilder chunks)
            let correct_order: Option<Vec<String>> =
                if matches!(question.r#type.as_ref(), Some(QuestionType::Sequencing)) {
                    question.correct_order.clone()
                } else {
                    None
                };
            let items: Option<Vec<SequencingItem>> =
                if matches!(question.r#type.as_ref(), Some(QuestionType::Sequencing)) {
                    question.items.clone()
                } else {
                    None
                };
            let wire_id = |id: &str| {
                crate::http::solo::sequencing_wire_id(
                    &game_id,
                    game.engine.current_question_index,
                    id,
                )
            };
            let opaque_order = correct_order
                .as_ref()
                .map(|order| order.iter().map(|id| wire_id(id)).collect());
            let opaque_items = items.as_ref().map(|items| {
                items
                    .iter()
                    .map(|item| SequencingItem {
                        id: wire_id(&item.id),
                        label: item.label.clone(),
                    })
                    .collect()
            });

            // Aggregate text responses for word-cloud and brainstorm questions
            let is_word_cloud = matches!(question.r#type.as_ref(), Some(QuestionType::WordCloud));
            let is_brainstorm = matches!(question.r#type.as_ref(), Some(QuestionType::Brainstorm));
            let text_responses: Option<HashMap<String, i32>> =
                if is_unscored && (is_word_cloud || is_brainstorm) {
                    let responses = public_text_responses(&game.engine);
                    if responses.is_empty() {
                        None
                    } else {
                        let mut ranked: Vec<_> = responses.into_iter().collect();
                        ranked.sort_unstable_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
                        Some(ranked.into_iter().take(50).collect())
                    }
                } else {
                    None
                };

            // Get sorted leaderboard for ranking
            let sorted_players: Vec<(String, i32)> = game
                .engine
                .players
                .iter()
                .map(|p| (p.client_id.clone(), p.points))
                .collect();
            let mut sorted_by_points = sorted_players.clone();
            sorted_by_points.sort_by(|a, b| b.1.cmp(&a.1));

            let ranks = competition_ranks(sorted_by_points.iter().map(|(_, points)| *points));
            let rank_map = sorted_by_points
                .iter()
                .zip(ranks)
                .map(|((client_id, _), rank)| (client_id.clone(), rank))
                .collect::<HashMap<_, _>>();

            // Build results map for O(1) lookup instead of O(n) result_for call per player
            let results_map: HashMap<String, razzoozle_engine::state::RoundResult> = game
                .engine
                .last_round_results
                .iter()
                .map(|r| (r.client_id.clone(), r.clone()))
                .collect();

            // STEP 2: Build RoundRecapRow for all players (for round recap awards)
            let recap_rows: Vec<RoundRecapRow> = game
                .engine
                .players
                .iter()
                .filter_map(|player| {
                    let result = results_map.get(&player.client_id)?;
                    Some(RoundRecapRow {
                        client_id: player.client_id.clone(),
                        username: player.username.clone(),
                        avatar: player.avatar.clone(),
                        is_bot: player.is_bot.unwrap_or(false),
                        correct: result.correct,
                        response_time_ms: if result.answered
                            && game.selected_modes.time_limit_enabled()
                        {
                            Some(result.response_time_ms)
                        } else {
                            None
                        },
                        streak_after: result.streak,
                        last_points: result.points,
                    })
                })
                .collect();

            // Find first_correct player
            let first_correct_id = game
                .engine
                .last_round_results
                .iter()
                .find(|r| r.first_correct)
                .map(|r| r.client_id.as_str());

            // Check if there's a prior round (current_question_index > 0)
            let has_prior_round = game.engine.current_question_index > 0;

            // Compute round recap awards (game-wide, same for all players)
            // Exclude practice rounds from roundRecap (poll rounds DO carry recap — verified against live Node 2026-07-11)
            let round_recap = if is_practice {
                vec![]
            } else {
                compute_round_recap(
                    &recap_rows,
                    &rank_map,
                    &game.engine.last_round_rank_before,
                    first_correct_id,
                    has_prior_round,
                )
            };
            let round_recap_opt = (!round_recap.is_empty()).then_some(round_recap);
            let player_round_recap = if matches!(
                game.selected_modes.experience_mode,
                None | Some(ExperienceMode::Classic)
            ) && game.selected_modes.round_recap == Some(true)
            {
                super::status_emit::projector_round_recap(Some(
                    round_recap_opt.as_deref().unwrap_or_default(),
                ))
            } else {
                None
            };

            game.last_show_result_data.clear();

            let players: Vec<_> = game.engine.players.clone();

            // Send SHOW_RESULT to each player
            for player in &players {
                if let Some(result) = results_map.get(&player.client_id) {
                    let rank = rank_map.get(&player.client_id).copied().unwrap_or(1);
                    let mut show_result_data = result.to_show_result_data(player, total_players);
                    show_result_data.rank = rank;

                    // STEP 1 parity fields
                    show_result_data.correct_answer = correct_answer.clone();
                    show_result_data.correct_indices = correct_indices.clone();
                    show_result_data.responses = responses.clone();
                    show_result_data.correct_chunks = correct_chunks.clone();
                    show_result_data.correct_options = correct_options.clone();
                    show_result_data.correct_matches = correct_matches.clone();
                    show_result_data.correct_match_pairs = correct_match_pairs.clone();
                    show_result_data.correct_hotspot_index = correct_hotspot_index;
                    show_result_data.drop_pin = drop_pin.clone().map(|mut reveal| {
                        reveal.player_pin = game
                            .engine
                            .current_answers
                            .get(&player.client_id)
                            .and_then(|answer| answer.answer_input.answer_text.as_deref())
                            .and_then(|text| serde_json::from_str::<DropPinPoint>(text).ok())
                            .filter(|pin| {
                                (0.0..=1.0).contains(&pin.x) && (0.0..=1.0).contains(&pin.y)
                            });
                        reveal
                    });
                    // Only an old phone that answered with stored IDs still knows them.
                    let opaque = game
                        .engine
                        .current_answers
                        .get(&player.client_id)
                        .is_none_or(|answer| answer.opaque_item_ids);
                    show_result_data.correct_order = if opaque {
                        opaque_order.clone()
                    } else {
                        correct_order.clone()
                    };
                    show_result_data.items = if opaque {
                        opaque_items.clone()
                    } else {
                        items.clone()
                    };
                    show_result_data.correct_token_pos = correct_token_pos.clone();
                    show_result_data.poll = Some(is_unscored);
                    show_result_data.bonus = Some(bonus_flag && result.correct && !is_practice);
                    show_result_data.round_recap = player_round_recap.clone();
                    show_result_data.streak_bonus =
                        Some(result.correct && result.streak > 1 && !is_practice);
                    show_result_data.practice = question.practice;
                    show_result_data.scoring_mode = None; // parity: Node omits it
                    show_result_data.message = (if is_unscored {
                        match (question.r#type.as_ref(), result.answered) {
                            (Some(QuestionType::Poll), true) => "game:pollThanks",
                            (Some(QuestionType::Poll), false) => "game:pollNoVote",
                            (Some(QuestionType::MicroLesson), true) => "game:microLesson.done",
                            (Some(QuestionType::MicroLesson), false) => {
                                "game:microLesson.notCompleted"
                            }
                            (Some(QuestionType::Brainstorm), true) => "game:brainstorm.thanks",
                            (Some(QuestionType::Brainstorm), false) => "game:brainstorm.noIdea",
                            (Some(QuestionType::WordCloud), true) => "game:wordCloud.thanks",
                            (Some(QuestionType::WordCloud), false) => "game:wordCloud.noAnswer",
                            (Some(QuestionType::Confidence), true) => "game:confidence.thanks",
                            (Some(QuestionType::Confidence), false) => "game:confidence.noAnswer",
                            _ => "game:waitingToContinue",
                        }
                    } else if !result.answered {
                        "game:reveal.noAnswer"
                    } else if result.correct {
                        "game:correct"
                    } else {
                        "game:wrong"
                    })
                    .to_string();

                    // FIX 9: When auto-mode is active at reveal time, carry autoAdvanceMs so the
                    // client can render a local countdown for the result screen (mirrors Node logic).
                    if game.auto_mode {
                        show_result_data.auto_advance_ms = Some(AUTO_RESULT_MS);
                    }

                    // The row before this shared place has strictly more points.
                    show_result_data.ahead_of_me = if rank > 1 {
                        sorted_by_points
                            .get((rank as usize) - 2)
                            .and_then(|(cid, _)| {
                                game.engine
                                    .players
                                    .iter()
                                    .find(|p| p.client_id == *cid)
                                    .map(|p| p.username.clone())
                            })
                    } else {
                        None
                    };

                    show_result_data.text_responses = text_responses.clone();

                    game.last_show_result_data
                        .insert(player.id.clone(), show_result_data.clone());

                    let status = GameStatus::ShowResult(show_result_data);

                    // Send to this player's socket
                    if let Ok(sid) = player.id.parse() {
                        if let Some(player_socket) = io_handle.get_socket(sid) {
                            player_socket.emit(constants::game::STATUS, &status).ok();
                        }
                    }
                }
            }
            // Stash the round recap for the lifecycle loop to emit via SHOW_ROUND_RECAP phase
            game.temp_round_recap = round_recap_opt;
        }
        emit_plugin_lifecycle(&io_handle, &game_id, "onResult", "SHOW_RESULT");

        // Manager SHOW_RESPONSES + content-free answers_locked display.
        // Works without a connected manager socket (display room still gets
        // game:experience). Resolution is owned by the lifecycle after this lock.
        send_locked_status_to_manager(&io_handle, &mut game, &game_id, &manager_status);

        match game.selected_modes.experience_mode {
            Some(ExperienceMode::FlowerBattle) => {
                flower_battle_tick::apply_reveal_tick(&io_handle, &mut game, &game_id);
            }
            Some(ExperienceMode::PyramidClimb) => {
                pyramid_confidence::resolve_pyramid_confidence(&mut game);
                let grants = pyramid_items::evaluate_pyramid_item_grants(&mut game);
                if !grants.is_empty() {
                    emit_pyramid_item_grants(&io_handle, &game_id, &game, &grants);
                }
            }
            _ => {}
        }
        game.touch();
    }
    abort_result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::Game;
    use razzoozle_protocol::quizz::Quizz;
    use razzoozle_protocol::status::ScoringMode;

    fn game_with_quiz(quiz_json: &str) -> Game {
        let quiz: Quizz = serde_json::from_str(quiz_json).expect("quiz json");
        let mut game = Game::new(
            "game-rh".to_string(),
            "RH01".to_string(),
            "manager-socket".to_string(),
            "test-quiz".to_string(),
            quiz,
        );
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game
    }

    #[tokio::test]
    async fn w0_extra_round_fields_wire_and_snapshot() {
        use serde_json::json;
        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        let quiz = json!({"subject":"S","questions":[
            {"question":"Q","type":"multiple-select","answers":["A","B","B","A"],"solutions":[1,3],"bonus":true,"practice":false,"time":20,"cooldown":5},
            {"question":"Q","answers":["A","A"],"solutions":[1],"time":20,"cooldown":5},
            {"question":"Q","type":"poll","answers":["A","B","C","D"],"time":20,"cooldown":5},
            {"question":"Q","type":"confidence","time":20,"cooldown":5},
            {"question":"Q","type":"slider","min":0,"max":3,"correct":2,"time":20,"cooldown":5},
            {"question":"Q","type":"boolean","answers":["Y","N"],"solutions":[0],"time":20,"cooldown":5}
        ]});
        for (index, indices, counts) in [
            (0, Some(json!([1, 3])), None),
            (1, Some(json!([1])), None),
            (2, None, Some(json!([2, 0, 1, 0]))),
            (3, None, Some(json!([2, 0, 1]))),
            (4, None, None),
            (5, Some(json!([0])), None),
        ] {
            let mut game = game_with_quiz(&quiz.to_string());
            for id in ["Bob", "Eve"] {
                game.add_player(id.into(), id.into(), id.into(), None)
                    .unwrap();
            }
            assert_eq!(json!(game.start().unwrap())["questionCount"], 6);
            game.engine.show_question(index).unwrap();
            if index == 0 {
                game.engine.current_display_order = Some(vec![2, 3, 1, 0]);
            }
            let read = json!(game.engine.current_show_question_data());
            if index == 0 {
                assert_eq!(read["bonus"], true);
                assert_eq!(read["practice"], false);
                assert_eq!(read["displayOrder"], json!([2, 3, 1, 0]));
            }
            let open = json!(crate::socket::lifecycle::build_select_answer_data(
                game.engine.current_question(),
                3,
                0,
                0,
                20_000,
                None,
                game.engine.current_display_order.clone(),
                None,
                None,
            ));
            for key in ["solutions", "correctIndices", "responses"] {
                assert!(read.get(key).is_none());
                assert!(open.get(key).is_none());
            }
            game.engine.open_answers().unwrap();
            if counts.is_some() {
                for (id, key) in [("client-1", 0), ("Bob", 0), ("Eve", 2)] {
                    game.engine
                        .record_answer(id, Some(key), None, None)
                        .unwrap();
                }
            }
            let game = Arc::new(Mutex::new(game));
            perform_reveal_and_broadcast(game.clone(), "game-rh".into(), io.clone(), false).await;
            let game = game.lock().unwrap();
            let result = json!(game.last_show_result_data["player-socket"]);
            assert_eq!(result.get("correctIndices"), indices.as_ref());
            assert_eq!(result.get("responses"), counts.as_ref());
            assert_eq!(game.player_reconnect_status_for("player-socket").1, result);
            if counts.is_some() {
                assert_eq!(
                    game.manager_reconnect_status().1["responses"],
                    json!({"0":2,"2":1})
                );
            }
        }
    }

    #[tokio::test]
    async fn reveal_does_not_single_out_slow_or_wrong_players() {
        for kind in ["poll", "confidence", "choice"] {
            let quiz = serde_json::json!({
                "subject": "Recap",
                "questions": [{
                    "question": "Choose",
                    "type": kind,
                    "answers": ["A", "B"],
                    "solutions": [1],
                    "time": 20,
                    "cooldown": 5
                }]
            });
            let mut game = game_with_quiz(&quiz.to_string());
            game.selected_modes.round_recap = Some(true);
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.engine
                .record_answer("client-1", Some(0), None, None)
                .unwrap();

            let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));
            let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
            io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
            perform_reveal_and_broadcast(game_ref.clone(), "game-rh".into(), io, false).await;

            let game = game_ref.lock().unwrap();
            let GameStatus::ShowResponses(manager) = build_manager_show_responses(&game) else {
                panic!("expected ShowResponses");
            };
            for awards in [&game.temp_round_recap, &manager.round_recap] {
                let awards = awards.as_deref().unwrap_or_default();
                use razzoozle_protocol::status::RoundRecapKey;
                assert!(
                    !awards.iter().any(|award| matches!(
                        award.key,
                        RoundRecapKey::MostWrong | RoundRecapKey::SlowestPlayer
                    )),
                    "{kind}: {awards:?}"
                );
            }
        }
    }

    #[tokio::test]
    async fn reveal_sends_the_actual_first_correct_bonus() {
        let mut game = game_with_quiz(
            r#"{"subject":"Bonus","questions":[{"question":"Estimate","type":"slider","min":0,"max":100,"correct":50,"step":5,"time":20,"cooldown":5}]}"#,
        );
        game.add_player("other-socket".into(), "client-2".into(), "Bob".into(), None)
            .unwrap();
        game.engine.set_scoring_mode(ScoringMode::Accuracy);
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        for client in ["client-1", "client-2"] {
            game.engine
                .record_answer(client, Some(55), None, None)
                .unwrap();
        }

        let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".into(), io, false).await;

        let game = game_ref.lock().unwrap();
        let first = serde_json::to_value(&game.last_show_result_data["player-socket"]).unwrap();
        let other = serde_json::to_value(&game.last_show_result_data["other-socket"]).unwrap();
        assert_eq!(first["points"], 1045);
        assert_eq!(other["points"], 950);
        assert_eq!(first["firstCorrectBonus"], 95);
        assert!(other.get("firstCorrectBonus").is_none());
    }

    #[test]
    fn saved_result_matches_same_name_players_after_reconnect_and_snapshot() {
        let mut game = game_with_quiz(
            r#"{"subject":"Scores","questions":[{"question":"1+1","type":"choice","answers":["2","3"],"solutions":[0],"time":20,"cooldown":5}]}"#,
        );
        game.add_player(
            "other-socket".into(),
            "client-2".into(),
            "Alice".into(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("client-1", Some(1), None, None)
            .unwrap();
        game.engine
            .record_answer("client-2", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Accuracy).unwrap();
        game.players[1].identifier_hash = Some("2".into());
        game.players[1].connected = false;
        game.resume_student_slot(2, "new-client", "new-socket")
            .unwrap();

        let snapshot = crate::state::snapshot::game_to_snapshot(&game);
        let restored = crate::state::snapshot::game_from_snapshot(&snapshot).unwrap();
        let saved = super::super::lifecycle::PendingGameResult::from_game(&restored, None);
        let saved = serde_json::to_value(saved).unwrap();
        let answers = &saved["questions"][0]["playerAnswers"];
        let players = &saved["players"];
        assert_eq!(players[0]["points"], 1100);
        assert_eq!(players[1]["points"], 0);
        assert!(players[0]["playerId"].is_string());
        assert_ne!(players[0]["playerId"], players[1]["playerId"]);
        assert_ne!(players[0]["playerId"], "new-client");
        assert_eq!(players[0]["playerId"], answers[1]["playerId"]);
        assert_eq!(players[1]["playerId"], answers[0]["playerId"]);
    }

    #[tokio::test]
    async fn drop_pin_reveal_caches_zones_and_only_the_recipients_pin() {
        use serde_json::{json, to_value};

        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"Pin","type":"drop-pin","media":{"type":"image","url":"/map.png"},"hotspotSpace":"image","hotspots":[{"x":0.1,"y":0.2,"w":0.3,"h":0.4},{"x":0.65,"y":0.7,"w":0.2,"h":0.1}],"time":30,"cooldown":5}]}"#,
        );
        game.add_player("other-socket".into(), "client-2".into(), "Bob".into(), None)
            .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        let open = to_value(crate::socket::lifecycle::build_select_answer_data(
            game.engine.current_question(),
            2,
            0,
            0,
            30_000,
            None,
            None,
            None,
            None,
        ))
        .unwrap();
        assert!(open.get("hotspots").is_none(), "{open}");
        assert!(open.get("dropPin").is_none(), "{open}");
        game.engine
            .record_answer(
                "client-1",
                Some(-1),
                None,
                Some(r#"{"x":0.75,"y":0.75}"#.into()),
            )
            .unwrap();

        let game_ref = Arc::new(Mutex::new(game));
        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".into(), io, false).await;

        let game = game_ref.lock().unwrap();
        let player = to_value(&game.last_show_result_data["player-socket"]).unwrap();
        let other = to_value(&game.last_show_result_data["other-socket"]).unwrap();
        let (_, manager) = game.last_manager_status.as_ref().unwrap();
        let (_, display) = game.display_join_status();
        assert_eq!(player["correct"], true);
        for payload in [&player, &other, manager, &display] {
            assert_eq!(payload["dropPin"]["imageUrl"], "/map.png", "{payload}");
            assert_eq!(payload["dropPin"]["hotspotSpace"], "image");
            assert_eq!(payload["dropPin"]["hotspots"].as_array().unwrap().len(), 2);
            assert!(payload.get("correctAnswer").is_none(), "{payload}");
        }
        assert_eq!(
            player["dropPin"]["playerPin"],
            json!({"x": 0.75, "y": 0.75})
        );
        for payload in [&other, manager, &display] {
            assert!(payload["dropPin"].get("playerPin").is_none(), "{payload}");
        }
    }

    /// WP-H gap 4 regression: SHOW_RESPONSES must carry cooldown/time always,
    /// and min/max for slider questions — Node spreads the full Question
    /// object onto the payload (results-broadcast.ts:201-226); reveal_helpers
    /// used to build ShowResponsesData without these fields at all.
    #[test]
    fn manager_show_responses_carries_cooldown_time_and_slider_min_max() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"How many?","type":"slider","min":0,"max":10,"correct":5,"cooldown":7,"time":22}]}"#,
        );
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let status = build_manager_show_responses(&game);
        let GameStatus::ShowResponses(data) = status else {
            panic!("expected ShowResponses");
        };
        assert_eq!(
            data.cooldown, 7,
            "cooldown must always ride along (Node parity)"
        );
        assert_eq!(data.time, 22, "time must always ride along (Node parity)");
        assert_eq!(data.min, Some(0.0), "slider min must be present");
        assert_eq!(data.max, Some(10.0), "slider max must be present");
    }

    #[test]
    fn manager_show_responses_keeps_decimal_slider_values() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"How much?","type":"slider","min":0.5,"max":5.5,"step":0.5,"correct":2.5,"cooldown":7,"time":22}]}"#,
        );
        game.add_player(
            "player-socket-2".to_string(),
            "client-2".to_string(),
            "Bob".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        for (client_id, value) in [("client-1", 2.5), ("client-2", 3.0)] {
            game.engine
                .record_answer_input(
                    client_id,
                    razzoozle_engine::eval::AnswerInput {
                        answer_key: Some(value),
                        answer_keys: None,
                        answer_text: None,
                    },
                )
                .unwrap();
        }
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let GameStatus::ShowResponses(data) = build_manager_show_responses(&game) else {
            panic!("expected ShowResponses");
        };
        assert_eq!(
            (data.min, data.max, data.step, data.correct),
            (Some(0.5), Some(5.5), Some(0.5), Some(2.5))
        );
        assert_eq!(data.average_guess, Some(2.8));
        assert_eq!(data.responses.get("2.5"), Some(&1));
        assert_eq!(data.responses.get("3"), Some(&1));
        assert_eq!(
            game.engine.questions_history[0].player_answers[0].answer_id,
            Some(2.5)
        );
    }

    #[test]
    fn manager_show_responses_rounds_average_without_explicit_step() {
        for (min, max, values, expected) in [
            (0.0, 100.0, [33.0, 33.0, 34.0], 33.0),
            (0.0, 0.5, [0.37, 0.37, 0.4], 0.38),
            (0.25, 100.25, [33.25, 33.25, 34.25], 33.58),
        ] {
            let mut game = game_with_quiz(
                r#"{"subject":"S","questions":[{"question":"How much?","type":"slider","cooldown":7,"time":22}]}"#,
            );
            let question = &mut game.engine.quiz.questions[0];
            question.min = Some(min);
            question.max = Some(max);
            question.correct = Some(values[0]);
            for client_id in ["client-2", "client-3"] {
                game.add_player(
                    format!("socket-{client_id}"),
                    client_id.into(),
                    client_id.into(),
                    None,
                )
                .unwrap();
            }
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            for (client_id, value) in ["client-1", "client-2", "client-3"].into_iter().zip(values) {
                game.engine
                    .record_answer_input(
                        client_id,
                        razzoozle_engine::eval::AnswerInput {
                            answer_key: Some(value),
                            answer_keys: None,
                            answer_text: None,
                        },
                    )
                    .unwrap();
            }
            game.engine.reveal(ScoringMode::Speed).unwrap();

            let GameStatus::ShowResponses(data) = build_manager_show_responses(&game) else {
                panic!("expected ShowResponses");
            };
            assert_eq!(data.average_guess, Some(expected), "range {min}..{max}");
        }
    }

    #[tokio::test]
    async fn live_question_payloads_report_bonus_and_practice() {
        for (bonus, practice) in [(None, None), (Some(true), None), (Some(true), Some(true))] {
            let mut game = game_with_quiz(
                r#"{"subject":"S","questions":[{"question":"2+2?","answers":["4","5"],"solutions":[0],"cooldown":5,"time":20}]}"#,
            );
            game.engine.quiz.questions[0].bonus = bonus;
            game.engine.quiz.questions[0].practice = practice;
            game.engine.start().unwrap();
            game.engine.players[0].streak = 2;
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            let open = serde_json::to_value(crate::socket::lifecycle::build_select_answer_data(
                game.engine.current_question(),
                1,
                0,
                0,
                20_000,
                None,
                None,
                None,
                None,
            ))
            .unwrap();
            assert_eq!(open.get("bonus").and_then(|value| value.as_bool()), bonus);
            assert_eq!(
                open.get("practice").and_then(|value| value.as_bool()),
                practice
            );
            game.engine
                .record_answer("client-1", Some(0), None, None)
                .unwrap();

            let game_ref = Arc::new(Mutex::new(game));
            let (_layer, io) = SocketIo::builder().build_layer();
            io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
            perform_reveal_and_broadcast(game_ref.clone(), "game-rh".into(), io, false).await;

            let game = game_ref.lock().unwrap();
            let result =
                serde_json::to_value(&game.last_show_result_data["player-socket"]).unwrap();
            assert_eq!(result["correct"], true);
            assert_eq!(
                result.get("practice").and_then(|value| value.as_bool()),
                practice
            );
            assert_eq!(result["points"] == 0, practice == Some(true));
            assert_eq!(result["streakBonus"], practice != Some(true));
        }
    }

    /// WP-H gap 2 regression: sentence-builder SHOW_RESULT must reveal the
    /// AUTHORED chunk order to the player (Node parity:
    /// results-broadcast.ts:172-174) — `RoundResult::to_show_result_data`
    /// hardcoded `correct_chunks: None` and reveal_helpers never overrode it.
    #[tokio::test]
    async fn sentence_builder_show_result_carries_correct_chunks_for_player() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"Order it","type":"sentence-builder","chunks":["the","quick","fox"],"cooldown":5,"time":20}]}"#,
        );
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        let game_ref = Arc::new(Mutex::new(game));

        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

        let game = game_ref.lock().unwrap();
        let show_result = game
            .last_show_result_data
            .get("player-socket")
            .expect("SHOW_RESULT cached for player");
        assert_eq!(
            show_result.correct_chunks,
            Some(vec![
                "the".to_string(),
                "quick".to_string(),
                "fox".to_string()
            ]),
            "sentence-builder SHOW_RESULT must reveal the authored chunk order"
        );
    }

    /// Older tabs show `message` as it is and do not know "partly correct": they
    /// keep "wrong", the flag tells the current client. Practice earns no points.
    #[tokio::test]
    async fn partial_matching_is_flagged_with_and_without_points() {
        for (practice, answer, partial) in [
            (false, "[0,0]", true),
            (true, "[0,0]", true),
            (true, "[1,0]", false),
            (true, "[0,1]", false),
        ] {
            let mut quiz = serde_json::json!({"subject":"S","questions":[{"question":"Match","type":"matching","leftItems":[{"label":"Genf","options":["CH","IT"],"correctIndex":0},{"label":"Rom","options":["CH","IT"],"correctIndex":1}],"time":30,"cooldown":5}]});
            quiz["questions"][0]["practice"] = practice.into();
            let mut game = game_with_quiz(&quiz.to_string());
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.engine
                .record_answer("client-1", None, None, Some(answer.into()))
                .unwrap();
            let game_ref = Arc::new(Mutex::new(game));
            let (_layer, io) = SocketIo::builder().build_layer();
            io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
            perform_reveal_and_broadcast(game_ref.clone(), "game-rh".into(), io, false).await;

            let game = game_ref.lock().unwrap();
            let result =
                serde_json::to_value(&game.last_show_result_data["player-socket"]).unwrap();
            let correct = answer == "[0,1]";
            let message = if correct {
                "game:correct"
            } else {
                "game:wrong"
            };
            assert_eq!(result["correct"], correct);
            assert_eq!(result["points"] == 0, practice);
            assert_eq!(result["message"], message);
            assert_eq!(result.get("partial"), partial.then_some(&true.into()));
        }
    }

    #[tokio::test]
    async fn matching_reveal_preserves_separators_in_both_payloads() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"Match","type":"matching","leftItems":[{"label":"Genf · Schweiz","options":["Schweiz"],"correctIndex":0},{"label":"Rom","options":["Italien · Europa"],"correctIndex":0}],"time":30,"cooldown":5}]}"#,
        );
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        let game_ref = Arc::new(Mutex::new(game));
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

        let game = game_ref.lock().unwrap();
        let GameStatus::ShowResponses(responses) = build_manager_show_responses(&game) else {
            panic!("expected ShowResponses");
        };
        let expected =
            serde_json::json!([["Genf · Schweiz", "Schweiz"], ["Rom", "Italien · Europa"]]);
        let manager = serde_json::to_value(responses).unwrap();
        let player = serde_json::to_value(&game.last_show_result_data["player-socket"]).unwrap();
        for payload in [manager, player] {
            assert_eq!(payload["correctMatchPairs"], expected);
            assert_eq!(
                payload["correctMatches"],
                serde_json::json!(["Schweiz", "Italien · Europa"])
            );
        }
    }

    /// WP-B1: format_correct_answer helper test
    /// Tests mathematik decimals, slider with unit, and wortarten formatting
    #[test]
    fn format_correct_answer_handles_mathematik_decimals_and_units() {
        // Mathematik with decimals (constructed via serde like the other tests
        // in this module — Question has no Default impl)
        let mut q: razzoozle_protocol::quizz::Question = serde_json::from_str(
            r#"{"question":"2+2?","type":"mathematik","correct":3.14159,"decimals":2,"unit":"cm","time":30,"cooldown":5}"#,
        )
        .expect("question json");
        let result = format_correct_answer(&q);
        assert_eq!(
            result,
            Some("3.14 cm".to_string()),
            "mathematik with decimals and unit"
        );

        // Slider with unit
        q.r#type = Some(QuestionType::Slider);
        q.correct = Some(42.0);
        q.decimals = None;
        let result = format_correct_answer(&q);
        assert_eq!(result, Some("42 cm".to_string()), "slider with unit");

        // Poll returns None
        q.r#type = Some(QuestionType::Poll);
        let result = format_correct_answer(&q);
        assert_eq!(result, None, "poll returns None");
    }

    #[test]
    fn exact_slider_reveal_shows_an_accepted_selectable_value() {
        let game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"?","type":"slider","min":0,"max":10,"step":3,"correct":10,"precision":"exact","unit":"cm","time":30,"cooldown":5}]}"#,
        );
        let GameStatus::ShowResponses(data) = build_manager_show_responses(&game) else {
            panic!("expected ShowResponses");
        };
        let question = game.engine.current_question();
        let solution = format_correct_answer(question).unwrap();
        assert_eq!(solution, "9 cm");
        assert_eq!(data.correct_answer.as_deref(), Some("9 cm"));
        assert_eq!(data.correct, Some(9.0));
        let answer = razzoozle_engine::eval::AnswerInput {
            answer_key: data.correct,
            answer_keys: None,
            answer_text: None,
        };
        assert!(razzoozle_engine::eval::evaluate_answer(question, &answer).correct);
    }

    #[test]
    fn shown_mathematik_solution_is_one_the_server_accepts() {
        for (correct, tolerance, decimals, shown) in [
            (1.24, 0.0, Some(1), "1.24"),
            (1.234, 0.0, None, "1.234"),
            (1.24, 0.05, Some(1), "1.2"),
            (1.5, 0.0, Some(2), "1.5"),
            (144.0, 0.0, None, "144"),
            (120.0, 0.0, Some(0), "120"),
            (4.0, 0.0, Some(-1), "4"),
        ] {
            let question: razzoozle_protocol::quizz::Question =
                serde_json::from_value(serde_json::json!({
                    "question": "?", "type": "mathematik", "correct": correct,
                    "tolerance": tolerance, "decimals": decimals, "time": 30, "cooldown": 5
                }))
                .unwrap();
            let solution = format_correct_answer(&question).unwrap();
            assert_eq!(solution, shown);
            let answer = razzoozle_engine::eval::AnswerInput {
                answer_key: None,
                answer_keys: None,
                answer_text: Some(solution),
            };
            assert!(razzoozle_engine::eval::evaluate_answer(&question, &answer).correct);
        }
    }

    #[test]
    fn format_correct_options_returns_fill_blank_labels() {
        let q: Question = serde_json::from_str(
            r#"{"question":"Complete","type":"fill-blank","slots":[{"options":["is","are"],"correctIndex":0},{"options":["blue","green"],"correctIndex":1}],"time":30,"cooldown":5}"#,
        )
        .expect("question json");

        assert_eq!(
            format_correct_options(&q),
            Some(vec!["is".to_string(), "green".to_string()])
        );
    }

    #[test]
    fn stage_fill_blank_reveal_keeps_authored_segments() {
        use serde_json::json;

        let game = game_with_quiz(
            r#"{"subject":"Gaps","questions":[{"question":"Complete","type":"fill-blank","segments":[""," is ","."],"slots":[{"options":["Bern","Paris"],"correctIndex":0},{"options":["here","there"],"correctIndex":1}],"time":30,"cooldown":5}]}"#,
        );
        let GameStatus::ShowResponses(reveal) = build_manager_show_responses(&game) else {
            panic!("expected ShowResponses");
        };
        let wire = json!(reveal);
        assert_eq!(wire["segments"], json!(["", " is ", "."]));
        assert_eq!(wire["correctOptions"], json!(["Bern", "there"]));
    }

    #[test]
    fn format_correct_matches_returns_matching_labels() {
        let q: Question = serde_json::from_str(
            r#"{"question":"Match","type":"matching","leftItems":[{"label":"France","options":["Paris","Lyon"],"correctIndex":0},{"label":"Italy","options":["Milan","Rome"],"correctIndex":1}],"time":30,"cooldown":5}"#,
        )
        .expect("question json");

        assert_eq!(
            format_correct_matches(&q),
            Some(vec!["Paris".to_string(), "Rome".to_string()])
        );
    }

    #[test]
    fn format_correct_hotspot_index_tracks_hotspot_presence() {
        let with_hotspot: Question = serde_json::from_str(
            r#"{"question":"Pin","type":"drop-pin","hotspots":[{"x":0.1,"y":0.2,"w":0.3,"h":0.4}],"time":30,"cooldown":5}"#,
        )
        .expect("question json");
        let without_hotspots: Question = serde_json::from_str(
            r#"{"question":"Pin","type":"drop-pin","hotspots":[],"time":30,"cooldown":5}"#,
        )
        .expect("question json");

        assert_eq!(format_correct_hotspot_index(&with_hotspot), Some(0));
        assert_eq!(format_correct_hotspot_index(&without_hotspots), None);
    }

    #[test]
    fn correctness_helpers_return_none_for_non_target_type() {
        let q: Question = serde_json::from_str(
            r#"{"question":"Pick","type":"choice","answers":["A","B"],"solutions":[0],"time":30,"cooldown":5}"#,
        )
        .expect("question json");

        assert_eq!(format_correct_options(&q), None);
        assert_eq!(format_correct_matches(&q), None);
        assert_eq!(format_correct_hotspot_index(&q), None);
    }

    /// WP-4b: format_correct_token_pos test
    /// Tests wortarten token/POS pairs with disabled token exclusion
    #[test]
    fn format_correct_token_pos_wortarten_with_disabled_tokens() {
        let q: razzoozle_protocol::quizz::Question = serde_json::from_str(
            r#"{"question":"Satz","type":"wortarten","tokens":["Der","Hund","schläft"],"solutions":[0,1,2],"posSet":["Artikel","Noun","Verb"],"disabledTokens":[1],"time":30,"cooldown":5}"#,
        )
        .expect("question json");
        let result = format_correct_token_pos(&q);
        let expected = Some(vec![
            TokenPos {
                token: "Der".to_string(),
                pos: "Artikel".to_string(),
            },
            TokenPos {
                token: "schläft".to_string(),
                pos: "Verb".to_string(),
            },
        ]);
        assert_eq!(
            result, expected,
            "wortarten must exclude disabled token (Hund)"
        );
    }

    /// WP-4b: format_correct_token_pos for non-wortarten returns None
    #[test]
    fn format_correct_token_pos_returns_none_for_non_wortarten() {
        let q: razzoozle_protocol::quizz::Question = serde_json::from_str(
            r#"{"question":"2+2?","type":"choice","answers":["4","5"],"solutions":[0],"time":30,"cooldown":5}"#,
        )
        .expect("question json");
        let result = format_correct_token_pos(&q);
        assert_eq!(result, None, "non-wortarten must return None");
    }

    /// WP-540-1: word-cloud reveals set the unscored flag and give neutral feedback.
    #[tokio::test]
    async fn unanswered_word_cloud_reveal_sets_poll_flag_and_no_answer_message() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"What words come to mind?","type":"word-cloud","cooldown":5,"time":20}]}"#,
        );
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));

        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

        let game = game_ref.lock().unwrap();
        let show_result = game
            .last_show_result_data
            .get("player-socket")
            .expect("SHOW_RESULT cached for player");

        // word-cloud is unscored, so poll flag must be true (historically named flag)
        assert_eq!(
            show_result.poll,
            Some(true),
            "word-cloud is unscored and must set poll flag"
        );

        assert_eq!(
            show_result.message, "game:wordCloud.noAnswer",
            "an unanswered word cloud must use its own neutral message"
        );

        // word-cloud should have no correct_answer (unscored types don't display answers)
        assert_eq!(
            show_result.correct_answer, None,
            "word-cloud is unscored and must not display correct_answer"
        );
    }

    #[test]
    fn exact_type_answer_keeps_case_and_accent_variants_separate_on_stage() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"Welche Stadt?","type":"type-answer","acceptedAnswers":["Zürich"],"matchMode":"exact","cooldown":5,"time":20}]}"#,
        );
        game.add_player("other-socket".into(), "client-2".into(), "Bob".into(), None)
            .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        for (client_id, answer) in [("client-1", "Zürich"), ("client-2", "zurich")] {
            game.engine
                .record_answer(client_id, None, None, Some(answer.into()))
                .unwrap();
        }
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let GameStatus::ShowResponses(data) = build_manager_show_responses(&game) else {
            panic!("expected ShowResponses");
        };
        assert_eq!(
            data.text_responses.unwrap(),
            HashMap::from([("Zürich".into(), 1), ("zurich".into(), 1)])
        );
    }

    #[test]
    fn text_reveal_keeps_answers_from_snapshots_without_submission_order() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"Quelle boisson ?","type":"type-answer","acceptedAnswers":["l'eau"],"cooldown":5,"time":20}]}"#,
        );
        game.add_player("other-socket".into(), "client-2".into(), "Bob".into(), None)
            .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        for (client_id, answer) in [("client-1", "l’eau"), ("client-2", "l'eau")] {
            game.engine
                .record_answer(client_id, None, None, Some(answer.into()))
                .unwrap();
        }
        let mut snapshot = crate::state::snapshot::game_to_snapshot(&game);
        snapshot.as_object_mut().unwrap().remove("answerOrder");
        let mut game = crate::state::snapshot::game_from_snapshot(&snapshot).unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let GameStatus::ShowResponses(data) = build_manager_show_responses(&game) else {
            panic!("expected ShowResponses");
        };
        assert_eq!(
            data.text_responses.unwrap(),
            HashMap::from([("l'eau".into(), 2)])
        );
    }

    /// Word-cloud SHOW_RESPONSES aggregates free-text answers with normalize_text
    /// and displays the most common spelling.
    #[test]
    fn word_cloud_aggregates_text_responses_with_normalization() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"What words come to mind?","type":"word-cloud","cooldown":5,"time":20}]}"#,
        );
        game.add_player(
            "player-socket-2".to_string(),
            "client-2".to_string(),
            "Bob".to_string(),
            None,
        )
        .unwrap();
        game.add_player(
            "player-socket-3".to_string(),
            "client-3".to_string(),
            "Carol".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("client-1", None, None, Some("apfel-birnen".to_string()))
            .unwrap();
        game.engine
            .record_answer("client-2", None, None, Some("Äpfel–Birnen".to_string()))
            .unwrap();
        game.engine
            .record_answer("client-3", None, None, Some("Äpfel–Birnen".to_string()))
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let status = build_manager_show_responses(&game);
        let GameStatus::ShowResponses(data) = status else {
            panic!("expected ShowResponses");
        };
        let text_responses = data
            .text_responses
            .expect("word-cloud must collect text_responses");
        assert_eq!(
            text_responses.get("Äpfel–Birnen"),
            Some(&3),
            "the most common spelling wins"
        );
        assert_eq!(text_responses.len(), 1);
    }

    /// Brainstorm SHOW_RESPONSES aggregates free-text answers with normalize_text.
    #[test]
    fn brainstorm_aggregates_text_responses_with_normalization() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"Share an idea","type":"brainstorm","cooldown":5,"time":20}]}"#,
        );
        game.add_player(
            "player-socket-2".to_string(),
            "client-2".to_string(),
            "Bob".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        for (client_id, answer) in [
            ("client-1", "Kürbissuppe mit\u{00a0}Öl"),
            ("client-2", "kurbissuppe mit öl"),
        ] {
            game.engine
                .record_answer(client_id, None, None, Some(answer.into()))
                .unwrap();
        }
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let status = build_manager_show_responses(&game);
        let GameStatus::ShowResponses(data) = status else {
            panic!("expected ShowResponses");
        };
        let text_responses = data
            .text_responses
            .expect("brainstorm must collect text_responses");
        assert_eq!(
            text_responses.get("Kürbissuppe mit\u{00a0}Öl"),
            Some(&2),
            "first spelling wins on equal counts"
        );
        assert_eq!(text_responses.len(), 1);
    }

    #[tokio::test]
    async fn word_cloud_player_result_keeps_the_first_spelling_on_a_tie() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"Obst?","type":"word-cloud","cooldown":5,"time":20}]}"#,
        );
        game.add_player(
            "player-socket-2".to_string(),
            "client-2".to_string(),
            "Bob".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("client-1", None, None, Some("Öl".to_string()))
            .unwrap();
        game.engine
            .record_answer("client-2", None, None, Some("ol".to_string()))
            .unwrap();

        let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

        let game = game_ref.lock().unwrap();
        let show_result = game
            .last_show_result_data
            .get("player-socket")
            .expect("SHOW_RESULT cached for player");
        let text_responses = show_result
            .text_responses
            .as_ref()
            .expect("player word cloud");
        assert_eq!(text_responses.get("Öl"), Some(&2));
        assert_eq!(text_responses.len(), 1);
    }

    /// Tied points share a place. The next child keeps the skipped number.
    #[tokio::test]
    async fn show_result_rank_ties_share_one_place() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[{"question":"2+2","type":"choice","answers":["3","4"],"solutions":[1],"time":20,"cooldown":5}]}"#,
        );
        game.add_player(
            "player-socket-2".to_string(),
            "client-2".to_string(),
            "Bea".to_string(),
            None,
        )
        .unwrap();
        game.add_player(
            "player-socket-3".to_string(),
            "client-3".to_string(),
            "Cal".to_string(),
            None,
        )
        .unwrap();
        // Nobody answers, so reveal leaves these totals in place.
        for player in [&mut game.engine.players[0], &mut game.players[0]] {
            player.points = 10;
        }
        for player in [&mut game.engine.players[1], &mut game.players[1]] {
            player.points = 10;
        }
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();

        let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

        let game = game_ref.lock().unwrap();
        let rank_of = |socket: &str| {
            game.last_show_result_data
                .get(socket)
                .expect("SHOW_RESULT cached")
                .rank
        };
        assert_eq!(rank_of("player-socket"), 1);
        assert_eq!(rank_of("player-socket-2"), 1);
        assert_eq!(rank_of("player-socket-3"), 3);
        assert_eq!(
            game.last_show_result_data["player-socket"].message,
            "game:reveal.noAnswer"
        );
    }

    /// WP #1357: Round recap awards must be non-empty for a scored round with answered players.
    /// This test verifies that temp_round_recap is populated after reveal() with at least
    /// one award (e.g., fastest_finger, first_correct, streak, etc.).
    #[tokio::test]
    async fn round_recap_awards_populated_after_reveal_with_player_answers() {
        let mut game = game_with_quiz(
            r#"{"subject":"Awards Test","questions":[{"question":"2+2=?","type":"choice","answers":["3","4"],"solutions":[1],"time":30,"cooldown":5}]}"#,
        );
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();

        // Player answers correctly
        game.engine
            .record_answer("client-1", Some(1), None, None)
            .unwrap();

        let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));

        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

        let game = game_ref.lock().unwrap();

        // Check that temp_round_recap is Some and non-empty
        assert!(
            game.temp_round_recap.is_some(),
            "temp_round_recap must be Some after reveal"
        );

        let recap = game.temp_round_recap.as_ref().unwrap();
        assert!(
            !recap.is_empty(),
            "temp_round_recap must contain at least one award (total != 0)"
        );
        let player = serde_json::to_value(&game.last_show_result_data["player-socket"]).unwrap();
        assert!(player.get("roundRecap").is_none(), "{player}");
        let (_, manager) = game.last_manager_status.as_ref().unwrap();
        assert!(!manager["roundRecap"].as_array().unwrap().is_empty());
        let (_, display) = game.display_join_status();
        assert_eq!(display["roundRecap"], manager["roundRecap"]);
    }

    #[tokio::test]
    async fn players_receive_only_the_fifty_most_common_public_text_responses() {
        use crate::socket::status_emit::tests::PollingSocketClient;

        for kind in ["word-cloud", "brainstorm"] {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
            let player_socket_id = sockets[0].id.to_string();
            let quiz = serde_json::json!({
                "subject": "S",
                "questions": [{"question": "Share an idea", "type": kind, "cooldown": 5, "time": 20}]
            });
            let mut game = game_with_quiz(&quiz.to_string());
            game.players[0].id.clone_from(&player_socket_id);
            game.engine.players[0].id.clone_from(&player_socket_id);
            game.manager_socket_id = sockets[1].id.to_string();
            sockets[2].join("display:game-rh".to_string());
            for index in 2..=52 {
                game.add_player(
                    format!("socket-{index}"),
                    format!("client-{index}"),
                    format!("Player {index}"),
                    None,
                )
                .unwrap();
            }
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            for index in 1..=52 {
                let answer = if index >= 51 {
                    "popular".to_string()
                } else {
                    format!("word-{index:02}")
                };
                game.engine
                    .record_answer(&format!("client-{index}"), None, None, Some(answer))
                    .unwrap();
            }

            let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));
            perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

            for (index, client) in clients.iter().enumerate() {
                let (_, status) = client
                    .poll_events()
                    .await
                    .into_iter()
                    .find(|(event, _)| event == constants::game::STATUS)
                    .unwrap();
                let responses = status["data"]["textResponses"].as_object().unwrap();
                if index == 0 {
                    assert_eq!(status["name"], "SHOW_RESULT");
                    assert_eq!(responses.len(), 50, "{kind}");
                    assert_eq!(responses["popular"], 2);
                    let game = game_ref.lock().unwrap();
                    assert_eq!(
                        status["data"],
                        serde_json::to_value(&game.last_show_result_data[&player_socket_id])
                            .unwrap()
                    );
                } else {
                    assert_eq!(status["name"], "SHOW_RESPONSES");
                    assert_eq!(responses.len(), 51, "{kind}");
                }
            }
            server.abort();
        }
    }

    #[tokio::test]
    async fn poll_thanks_only_when_voted_and_micro_lesson_uses_lesson_message() {
        let mut game = game_with_quiz(
            r#"{"subject":"S","questions":[
                {"question":"Lieblingsfarbe?","type":"poll","answers":["Rot","Blau"],"cooldown":5,"time":20},
                {"question":"Merksatz","type":"micro-lesson","answers":["Wasser kocht bei 100 Grad."],"cooldown":5,"time":20}
            ]}"#,
        );
        game.add_player(
            "player-socket-2".to_string(),
            "client-2".to_string(),
            "Bob".to_string(),
            None,
        )
        .unwrap();

        // Round 0: Poll — client-1 votes, client-2 does not vote
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("client-1", Some(0), None, None)
            .unwrap();

        let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io.clone(), false)
            .await;

        {
            let game = game_ref.lock().unwrap();
            assert_eq!(
                game.last_show_result_data["player-socket"].message,
                "game:pollThanks"
            );
            assert_eq!(
                game.last_show_result_data["player-socket-2"].message,
                "game:pollNoVote"
            );
        }

        // Round 1: Micro-lesson — client-1 completes lesson, client-2 does not
        {
            let mut game = game_ref.lock().unwrap();
            game.engine.leaderboard_view().unwrap();
            game.engine.show_question(1).unwrap();
            game.engine.open_answers().unwrap();
            game.engine
                .record_answer("client-1", Some(0), None, None)
                .unwrap();
        }
        perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

        let game = game_ref.lock().unwrap();
        assert_eq!(
            game.last_show_result_data["player-socket"].message,
            "game:microLesson.done"
        );
        assert_eq!(
            game.last_show_result_data["player-socket-2"].message,
            "game:microLesson.notCompleted"
        );
    }

    #[tokio::test]
    async fn unscored_reveal_distinguishes_submitted_and_missing_responses() {
        let cases = [
            (
                r#"{"subject":"S","questions":[{"question":"Idee?","type":"brainstorm","cooldown":5,"time":20}]}"#,
                Some("Antwort"),
                "game:brainstorm.thanks",
                "game:brainstorm.noIdea",
            ),
            (
                r#"{"subject":"S","questions":[{"question":"Wort?","type":"word-cloud","cooldown":5,"time":20}]}"#,
                Some("Antwort"),
                "game:wordCloud.thanks",
                "game:wordCloud.noAnswer",
            ),
            (
                r#"{"subject":"S","questions":[{"question":"Sicher?","type":"confidence","cooldown":5,"time":20}]}"#,
                None,
                "game:confidence.thanks",
                "game:confidence.noAnswer",
            ),
        ];

        for (quiz, text, thanks, skipped) in cases {
            let mut game = game_with_quiz(quiz);
            game.add_player(
                "player-socket-2".to_string(),
                "client-2".to_string(),
                "Bob".to_string(),
                None,
            )
            .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            let key = if text.is_some() { -1 } else { 0 };
            game.engine
                .record_answer("client-1", Some(key), None, text.map(str::to_string))
                .unwrap();

            let game_ref = std::sync::Arc::new(std::sync::Mutex::new(game));
            let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
            io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
            perform_reveal_and_broadcast(game_ref.clone(), "game-rh".to_string(), io, false).await;

            let game = game_ref.lock().unwrap();
            assert_eq!(
                game.last_show_result_data["player-socket"].message, thanks,
                "{quiz}"
            );
            assert_eq!(
                game.last_show_result_data["player-socket-2"].message, skipped,
                "{quiz}"
            );
        }
    }
}
