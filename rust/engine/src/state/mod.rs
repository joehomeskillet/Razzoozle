//! state.rs — IO-free game phase state machine.

use crate::eval::{self, AnswerInput};
use crate::scoring::{calculate_points, competition_ranks, first_correct_bonus};
use razzoozle_protocol::player::Player;
use razzoozle_protocol::quizz::{Question, QuestionType, Quizz};
use razzoozle_protocol::status::{
    ScoringMode, ShowLeaderboardData, ShowQuestionData, ShowStartData,
};
use std::collections::HashMap;

mod results;
pub use results::RoundResult;
mod accum;
pub use accum::*;
mod achievement_awards;
mod recap;
pub use achievement_awards::*;

pub fn is_scored_question(question: &Question) -> bool {
    question.practice != Some(true)
        && !question
            .r#type
            .as_ref()
            .is_some_and(QuestionType::is_unscored)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GamePhase {
    ShowRoom,
    ShowStart,
    ShowQuestion,
    SelectAnswer,
    ShowResult,
    ShowRoundRecap,
    ShowLeaderboard,
    Finished,
}

/// Generic experience-mode terminal outcome (not flower-battle-specific).
/// Shared hook contract for #884 Pyramid / #892 DeepSea / #933 FlowerBattle early finish.
/// Lifecycle checks this **after** reveal (and mode-specific apply), **before** result dwell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ModeOutcome {
    /// Mode still running — continue normal lifecycle.
    Ongoing,
    /// Mode completed early or at end; `winner_team_ids` may be empty (solo/draw) or multi on ties.
    Completed { winner_team_ids: Vec<String> },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GameError {
    InvalidTransition {
        from: GamePhase,
        action: &'static str,
    },
    NoPlayers,
    InvalidQuestionIndex {
        index: usize,
        total: usize,
    },
    UnknownPlayer {
        client_id: String,
    },
    DuplicateAnswer {
        client_id: String,
    },
    InvalidAnswerShape {
        client_id: String,
    },
}

impl std::fmt::Display for GameError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidTransition { from, action } => {
                write!(f, "cannot {action} while in {from:?}")
            }
            Self::NoPlayers => write!(f, "at least one player is required"),
            Self::InvalidQuestionIndex { index, total } => {
                write!(f, "question index {index} out of range (total {total})")
            }
            Self::UnknownPlayer { client_id } => {
                write!(f, "unknown player {client_id}")
            }
            Self::DuplicateAnswer { client_id } => {
                write!(f, "player {client_id} already answered")
            }
            Self::InvalidAnswerShape { client_id } => {
                write!(f, "player {client_id} sent an answer payload shape invalid for this question type")
            }
        }
    }
}

impl std::error::Error for GameError {}

#[derive(Debug, Clone, PartialEq)]
pub struct Answer {
    pub answer_input: AnswerInput,
    pub response_time_ms: i64,
    /// Host timer adjustment when this answer was accepted, excluding restart grace.
    pub time_adjustment_secs: i64,
    pub opaque_item_ids: bool,
}

#[derive(Debug, Clone)]
pub struct GameState {
    pub phase: GamePhase,
    pub quiz: Quizz,
    pub players: Vec<Player>,
    pub current_question_index: usize,
    pub current_answers: HashMap<String, Answer>,
    pub answer_order: Vec<String>,
    pub old_leaderboard: Vec<Player>,
    pub last_round_results: Vec<RoundResult>,
    pub scoring_mode: ScoringMode,
    time_limit: bool,
    pub clock_ms: i64,
    question_opened_at_ms: i64,
    /// Least response time of a new answer, see [`Self::reopen_answers`].
    response_floor_ms: i64,
    /// Signed host timer changes for this round, excluding restart grace.
    pub answer_time_adjustment_secs: i64,
    pub last_round_rank_before: HashMap<String, i32>,
    pub game_counters: HashMap<String, GameCounter>,
    pub recap_stats: HashMap<String, RecapStat>,
    pub question_stats: HashMap<i32, QuestionStat>,
    pub questions_history: Vec<razzoozle_protocol::results_display::QuestionResult>,
    /// Game-scoped result IDs keyed by the current client ID.
    pub result_player_ids: HashMap<String, String>,
    pub achievements_config: HashMap<String, crate::achievements::MergedAchievement>,
    pub randomize_answers: bool,
    pub current_display_order: Option<Vec<i32>>,
}

impl GameState {
    pub fn new(quiz: Quizz, players: Vec<Player>) -> Self {
        Self {
            phase: GamePhase::ShowRoom,
            quiz,
            players,
            current_question_index: 0,
            current_answers: HashMap::new(),
            answer_order: Vec::new(),
            old_leaderboard: Vec::new(),
            last_round_results: Vec::new(),
            scoring_mode: ScoringMode::Speed,
            time_limit: true,
            clock_ms: 0,
            question_opened_at_ms: 0,
            response_floor_ms: 0,
            answer_time_adjustment_secs: 0,
            last_round_rank_before: HashMap::new(),
            game_counters: HashMap::new(),
            recap_stats: HashMap::new(),
            question_stats: HashMap::new(),
            questions_history: Vec::new(),
            result_player_ids: HashMap::new(),
            achievements_config: crate::achievements::default_config(),
            randomize_answers: false,
            current_display_order: None,
        }
    }

    /// Test helper: advance the internal server clock.
    pub fn set_clock_ms(&mut self, ms: i64) {
        self.clock_ms = ms;
    }

    /// Set the achievements configuration (typically injected from DB by server).
    pub fn set_achievements_config(
        &mut self,
        cfg: HashMap<String, crate::achievements::MergedAchievement>,
    ) {
        self.achievements_config = cfg;
    }

    pub fn set_randomize_answers(&mut self, v: bool) {
        self.randomize_answers = v;
    }

    pub fn set_scoring_mode(&mut self, mode: ScoringMode) {
        self.scoring_mode = mode;
    }

    pub fn set_time_limit(&mut self, on: bool) {
        self.time_limit = on;
    }

    pub fn set_team_mode(&mut self, _v: bool) {
        // W1-M2: team_mode gating happens via per-game Game.selected_modes
        // This setter is reserved for future use if needed.
    }

    pub fn set_klassen_mode(&mut self, _v: bool) {
        // W1-M2: klassen gating happens via per-game Game.selected_modes
        // This setter is reserved for future use if needed.
    }
    pub fn start(&mut self) -> Result<ShowStartData, GameError> {
        if self.phase != GamePhase::ShowRoom {
            return Err(GameError::InvalidTransition {
                from: self.phase,
                action: "start",
            });
        }
        if self.players.is_empty() {
            return Err(GameError::NoPlayers);
        }

        self.phase = GamePhase::ShowStart;
        Ok(ShowStartData {
            question_count: Some(self.quiz.questions.len() as u32),
            // Seconds, not ms — matches Node's `{time: 3, subject}` broadcast
            // (round-manager.ts start(), which then `sleep(3)`s before the
            // real 3s START_COOLDOWN).
            time: 3,
            subject: self.quiz.subject.clone(),
        })
    }

    pub fn show_question(&mut self, question_index: usize) -> Result<ShowQuestionData, GameError> {
        let allowed = matches!(
            self.phase,
            GamePhase::ShowStart | GamePhase::ShowLeaderboard
        );
        if !allowed {
            return Err(GameError::InvalidTransition {
                from: self.phase,
                action: "show_question",
            });
        }
        if question_index >= self.quiz.questions.len() {
            return Err(GameError::InvalidQuestionIndex {
                index: question_index,
                total: self.quiz.questions.len(),
            });
        }

        self.current_question_index = question_index;
        self.current_answers.clear();
        self.answer_order.clear();
        self.last_round_results.clear();
        self.phase = GamePhase::ShowQuestion;

        // Compute display_order if randomizeAnswers is enabled
        let n = self
            .current_question()
            .answers
            .as_ref()
            .map(|a| a.len())
            .unwrap_or(0);
        let is_slider = self.current_question().r#type == Some(QuestionType::Slider);
        self.current_display_order = if self.randomize_answers && !is_slider && n > 1 {
            use rand::Rng;
            let mut order: Vec<i32> = (0..n as i32).collect();
            let mut rng = rand::thread_rng();
            for i in (1..order.len()).rev() {
                let j = rng.gen_range(0..=i);
                order.swap(i, j);
            }
            Some(order)
        } else {
            None
        };

        Ok(self.build_show_question_data())
    }

    pub fn open_answers(&mut self) -> Result<(), GameError> {
        self.reopen_answers(0, 0)
    }

    /// Continue an answer window a restart interrupted after `elapsed_ms`.
    /// During `extra_ms`, time on top of what was left, the response time stands
    /// still: a new answer is neither faster than an earlier one nor too late to
    /// score.
    pub fn reopen_answers(&mut self, elapsed_ms: i64, extra_ms: i64) -> Result<(), GameError> {
        if self.phase != GamePhase::ShowQuestion {
            return Err(GameError::InvalidTransition {
                from: self.phase,
                action: "open_answers",
            });
        }

        self.question_opened_at_ms = self.clock_ms - elapsed_ms + extra_ms;
        self.response_floor_ms = elapsed_ms;
        self.phase = GamePhase::SelectAnswer;
        Ok(())
    }

    /// Response time of an answer to the open question that arrives at `now_ms`.
    pub fn response_time_at(&self, now_ms: i64) -> i64 {
        (now_ms - self.question_opened_at_ms).max(self.response_floor_ms)
    }

    /// Extra time left at `now_ms`, during which the response time stands still.
    pub fn extra_time_left_at(&self, now_ms: i64) -> i64 {
        (self.question_opened_at_ms + self.response_floor_ms - now_ms).max(0)
    }

    pub fn record_answer(
        &mut self,
        client_id: &str,
        answer_key: Option<i32>,
        answer_keys: Option<Vec<i32>>,
        answer_text: Option<String>,
    ) -> Result<(), GameError> {
        self.record_answer_input(
            client_id,
            AnswerInput {
                answer_key: answer_key.map(f64::from),
                answer_keys,
                answer_text,
            },
        )
    }

    /// Records an answer as submitted. Only sliders keep a fractional
    /// `answer_key`; for every other type it is an option index.
    pub fn record_answer_input(
        &mut self,
        client_id: &str,
        mut answer_input: AnswerInput,
    ) -> Result<(), GameError> {
        if self.phase != GamePhase::SelectAnswer {
            return Err(GameError::InvalidTransition {
                from: self.phase,
                action: "record_answer",
            });
        }
        if !self.players.iter().any(|p| p.client_id == *client_id) {
            return Err(GameError::UnknownPlayer {
                client_id: client_id.to_string(),
            });
        }
        if self.current_answers.contains_key(client_id) {
            return Err(GameError::DuplicateAnswer {
                client_id: client_id.to_string(),
            });
        }

        // Per-question-type payload guards (parity with round-manager.ts
        // selectAnswer() ANTI-CHEAT checks, lines ~1147-1192) — unconditional,
        // independent of low-latency mode: multiple-select MUST carry an
        // answer_keys array, any other type must NOT, and type-answer /
        // sentence-builder require non-empty trimmed text.
        let question_type = self.current_question().r#type.clone();
        let is_multi_select = question_type == Some(QuestionType::MultipleSelect);
        let is_text_answer = matches!(
            question_type,
            Some(QuestionType::TypeAnswer) | Some(QuestionType::SentenceBuilder)
        );
        let trimmed_text_is_empty = answer_input
            .answer_text
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty();

        if is_multi_select && answer_input.answer_keys.is_none() {
            return Err(GameError::InvalidAnswerShape {
                client_id: client_id.to_string(),
            });
        }
        if !is_multi_select && answer_input.answer_keys.is_some() {
            return Err(GameError::InvalidAnswerShape {
                client_id: client_id.to_string(),
            });
        }
        if is_text_answer && trimmed_text_is_empty {
            return Err(GameError::InvalidAnswerShape {
                client_id: client_id.to_string(),
            });
        }

        if question_type != Some(QuestionType::Slider) {
            answer_input.answer_key = answer_input.answer_index().map(f64::from);
        }

        let response_time_ms = self.response_time_at(self.clock_ms);
        self.current_answers.insert(
            client_id.to_string(),
            Answer {
                answer_input,
                response_time_ms,
                time_adjustment_secs: self.answer_time_adjustment_secs,
                opaque_item_ids: false,
            },
        );
        self.answer_order.push(client_id.to_string());
        Ok(())
    }

    /// Whether this very answer already counts for the current question, as with
    /// a repeated delivery. `record_answer_input` stores option keys as indices.
    pub fn is_recorded_answer(&self, client_id: &str, input: &AnswerInput) -> bool {
        self.current_answers.get(client_id).is_some_and(|answer| {
            let recorded = &answer.answer_input;
            recorded.answer_keys == input.answer_keys
                && recorded.answer_text == input.answer_text
                && (recorded.answer_key == input.answer_key
                    || recorded.answer_key == input.answer_index().map(f64::from))
        })
    }

    /// Shortening the timer must not penalize an answer already accepted.
    pub fn scoring_seconds(&self, question_time: i32) -> i32 {
        if !self.time_limit {
            return i32::MAX;
        }
        let (adjustment_secs, last_answer_ms) = self.current_answers.values().fold(
            (self.answer_time_adjustment_secs, 0),
            |(adjustment, latest), answer| {
                (
                    adjustment.max(answer.time_adjustment_secs),
                    latest.max(answer.response_time_ms),
                )
            },
        );
        let last_answer_secs = last_answer_ms / 1000 + i64::from(last_answer_ms % 1000 != 0);
        i64::from(question_time)
            .saturating_add(adjustment_secs.max(0))
            .max(last_answer_secs)
            .clamp(1, i64::from(i32::MAX)) as i32
    }

    pub fn reveal(&mut self, scoring_mode: ScoringMode) -> Result<Vec<RoundResult>, GameError> {
        if self.phase != GamePhase::SelectAnswer {
            return Err(GameError::InvalidTransition {
                from: self.phase,
                action: "reveal",
            });
        }

        self.scoring_mode = if self.time_limit {
            scoring_mode
        } else {
            ScoringMode::Accuracy
        };
        let question = self.current_question().clone();
        let scoring_secs = self.scoring_seconds(question.time);

        let scored = is_scored_question(&question);

        let first_correct_id = if scored && self.time_limit {
            self.answer_order
                .iter()
                .find(|client_id| {
                    self.current_answers.get(*client_id).is_some_and(|answer| {
                        eval::evaluate_answer(&question, &answer.answer_input).correct
                    })
                })
                .cloned()
        } else {
            None
        };

        // STEP 2: Snapshot ranks before scoring.
        self.last_round_rank_before = self.ranks_by_client();
        if self.current_question_index > 0 {
            // The client derives shared places from the scores on each board.
            self.old_leaderboard = self.sorted_leaderboard();
        }

        let mut results = Vec::new();

        for player in &mut self.players {
            let answer = self.current_answers.get(&player.client_id);
            let eval_result = answer
                .as_ref()
                .map(|a| eval::evaluate_answer(&question, &a.answer_input));
            let correct = eval_result.as_ref().is_some_and(|r| r.correct);
            let base_factor = eval_result.as_ref().map(|r| r.base).unwrap_or(0.0);
            let response_time_ms = answer.map(|a| a.response_time_ms).unwrap_or(0);
            let answered = answer.is_some();
            let streak_before = player.streak;

            let mut points = if let Some(answer) = answer.filter(|_| scored) {
                calculate_points(
                    correct,
                    base_factor,
                    answer.response_time_ms,
                    scoring_secs,
                    streak_before,
                    &question,
                    self.scoring_mode,
                )
            } else {
                0
            };

            let first_correct = first_correct_id.as_deref() == Some(player.client_id.as_str());
            let first_correct_bonus =
                (first_correct && correct).then(|| first_correct_bonus(base_factor));
            points += first_correct_bonus.unwrap_or(0);

            if scored {
                player.points += points;
                player.streak = if correct { streak_before + 1 } else { 0 };
            }

            results.push(RoundResult {
                client_id: player.client_id.clone(),
                correct,
                partial: !correct && base_factor > 0.0,
                points,
                streak: player.streak,
                first_correct,
                first_correct_bonus,
                response_time_ms,
                answered,
                achievements: Vec::new(),
                bonus_points: 0,
            });
        }

        // WP-S: append this question + all player answers to whole-game history
        // (Node parity: round-manager/results-broadcast.ts:228). Non-bot players
        // only. Once per question — reveal() is phase-guarded, sole caller
        // reveal_helpers.rs:33.
        let player_answers: Vec<razzoozle_protocol::results_display::PlayerAnswerRecord> = self
            .players
            .iter()
            .zip(&results)
            .filter(|(p, _)| p.is_bot != Some(true))
            .map(|(p, result)| {
                let a = self.current_answers.get(&p.client_id);
                let player_id = self
                    .result_player_ids
                    .entry(p.client_id.clone())
                    .or_insert_with(|| format!("{:032x}", rand::random::<u128>()));
                razzoozle_protocol::results_display::PlayerAnswerRecord {
                    player_name: p.username.clone(),
                    player_id: Some(player_id.clone()),
                    answer_id: a.and_then(|ans| ans.answer_input.answer_key),
                    answer_ids: a.and_then(|ans| ans.answer_input.answer_keys.clone()),
                    answer_text: a.and_then(|ans| ans.answer_input.answer_text.clone()),
                    response_ms: a.map(|ans| ans.response_time_ms as i32),
                    correct: result.answered.then_some(result.correct),
                }
            })
            .collect();
        self.questions_history
            .push(razzoozle_protocol::results_display::QuestionResult {
                question: serde_json::to_value(&question).unwrap_or_else(|_| serde_json::json!({})),
                time_limit: (!self.time_limit).then_some(false),
                player_answers,
            });

        // === N4 recap/question fold (begin) ===
        // Only fold for scored rounds (Node parity:
        // achievement-awards.ts gates this fold on `row.aScored`, WP-H gap 3).
        if scored {
            // Compute rank_after map (from PRE-bonus points — N3 bonus fold runs after)
            let rank_after_map = self.ranks_by_client();

            // Fold per-player recap_stats + question_stats
            for (i, player) in self.players.iter().enumerate() {
                // Skip bots
                if player.is_bot == Some(true) {
                    continue;
                }

                let result = &results[i];
                let rank_before = self
                    .last_round_rank_before
                    .get(&player.client_id)
                    .copied()
                    .unwrap_or(0);
                let rank_after = rank_after_map.get(&player.client_id).copied().unwrap_or(0);

                let stat = self
                    .recap_stats
                    .entry(player.client_id.clone())
                    .or_insert_with(|| crate::state::RecapStat {
                        username: player.username.clone(),
                        ..Default::default()
                    });

                // Update recap_stats
                if result.answered {
                    stat.answered += 1;
                    // fastest_ms: fastest ANSWERED response (Node parity, not correct-only)
                    if self.time_limit
                        && stat
                            .fastest_ms
                            .is_none_or(|ms| result.response_time_ms < ms)
                    {
                        stat.fastest_ms = Some(result.response_time_ms);
                    }
                    if result.correct {
                        stat.correct += 1;
                    } else if result.partial {
                        stat.partial += 1;
                    } else {
                        stat.wrong += 1;
                    }
                } else {
                    stat.missed += 1;
                }
                // lucky_guess: a correct answer landing in the last ~10% of the timer.
                if result.answered
                    && result.correct
                    && (result.response_time_ms as f64) >= 0.9 * f64::from(scoring_secs) * 1000.0
                {
                    stat.lucky_guess = true;
                }

                // peak_streak: track highest streak reached
                if result.streak > stat.peak_streak {
                    stat.peak_streak = result.streak;
                }

                // best_climb: max rank improvement in single round
                let climb = rank_before - rank_after;
                if climb > stat.best_climb {
                    stat.best_climb = climb;
                }

                // worst_rank_ever: max rank (worst position) ever reached
                if rank_after > stat.worst_rank_ever {
                    stat.worst_rank_ever = rank_after;
                }

                // question_stats: per-question total and correct counts
                let q_stat = self
                    .question_stats
                    .entry(self.current_question_index as i32)
                    .or_insert_with(|| crate::state::QuestionStat {
                        correct: 0,
                        total: 0,
                    });
                if result.answered {
                    q_stat.total += 1;
                    if result.correct {
                        q_stat.correct += 1;
                    }
                }
            }
        }
        // === N4 recap/question fold (end) ===

        // === N3 achievements fold (begin) ===
        // Runs AFTER the N4 recap fold so recap rank_after stays pre-bonus (Node
        // parity: achievement bonus mutates points here, the final leaderboard
        // reflects it, but the recap's internal rank_after does not).
        // Build AwardRow structs for each player, sorted DESC by points_after (results order)
        let mut award_rows: Vec<AwardRow> = Vec::new();
        for result in results.iter() {
            if let Some(player) = self
                .players
                .iter()
                .find(|p| p.client_id == result.client_id)
            {
                award_rows.push(AwardRow {
                    client_id: result.client_id.clone(),
                    is_bot: player.is_bot == Some(true),
                    scored,
                    is_correct: result.correct,
                    base_factor: {
                        self.current_answers
                            .get(&result.client_id)
                            .and_then(|a| {
                                eval::evaluate_answer(&question, &a.answer_input)
                                    .base
                                    .into()
                            })
                            .unwrap_or(0.0)
                    },
                    streak_after: result.streak,
                    answered: result.answered,
                    response_time_ms: (result.answered && self.time_limit)
                        .then_some(result.response_time_ms),
                    points_before: self
                        .last_round_rank_before
                        .get(&result.client_id)
                        .and_then(|_rank_before| {
                            // Infer points_before from rank_before (rough — ideally from snapshot)
                            // For now, use the player's previous points state
                            self.old_leaderboard
                                .iter()
                                .find(|p| p.client_id == result.client_id)
                                .map(|p| p.points)
                        })
                        .unwrap_or(0),
                    points_after: self
                        .players
                        .iter()
                        .find(|p| p.client_id == result.client_id)
                        .map(|p| p.points)
                        .unwrap_or(0),
                });
            }
        }

        // Stable sort DESC by points_after (they should already be in this order, but ensure it)
        award_rows.sort_by(|a, b| b.points_after.cmp(&a.points_after));

        // Trailing unscored rounds must not suppress final-round achievements.
        let questions = &self.quiz.questions;
        let total_scored = questions.iter().filter(|q| is_scored_question(q)).count() as i32;
        let is_last_scored =
            questions.iter().rposition(is_scored_question) == Some(self.current_question_index);
        let has_prior = questions[..self.current_question_index]
            .iter()
            .any(is_scored_question);

        // Compute achievements (Pass A: unlocks, Pass B: bonus)
        let (unlocked_by_client, bonus_by_client) = compute_achievement_awards(
            &self.achievements_config,
            &mut self.game_counters,
            &award_rows,
            &self.last_round_rank_before,
            has_prior,
            first_correct_id.as_deref(),
            is_last_scored,
            total_scored,
            &question,
            scoring_secs,
        );

        // Fold bonus into player.points and results
        for (client_id, bonus) in bonus_by_client.iter() {
            if *bonus > 0 {
                // Update live player points
                if let Some(player) = self.players.iter_mut().find(|p| p.client_id == *client_id) {
                    player.points += bonus;
                }

                // Update result points and set achievements/bonus
                if let Some(result) = results.iter_mut().find(|r| r.client_id == *client_id) {
                    result.points += bonus;
                    if let Some(unlocked) = unlocked_by_client.get(client_id) {
                        result.achievements = unlocked.clone();
                    }
                    result.bonus_points = *bonus;
                }
            } else if let Some(unlocked) = unlocked_by_client.get(client_id) {
                if !unlocked.is_empty() {
                    if let Some(result) = results.iter_mut().find(|r| r.client_id == *client_id) {
                        result.achievements = unlocked.clone();
                    }
                }
            }
        }

        // Handle unlocked badges with no bonus
        for (client_id, unlocked) in unlocked_by_client.iter() {
            if !bonus_by_client.contains_key(client_id) && !unlocked.is_empty() {
                if let Some(result) = results.iter_mut().find(|r| r.client_id == *client_id) {
                    result.achievements = unlocked.clone();
                }
            }
        }
        // Enrich recap_stats with unlocked achievement ids (Node achievement-awards.ts:335;
        // feeds the most_achievements superlative). Entries created by the N4 recap fold above.
        for (cid, ids) in unlocked_by_client.iter() {
            if let Some(stat) = self.recap_stats.get_mut(cid) {
                for id in ids {
                    if !stat.achievement_ids.contains(id) {
                        stat.achievement_ids.push(id.clone());
                    }
                }
                if stat.achievement_ids.len() > 50 {
                    stat.achievement_ids.truncate(50);
                }
            }
        }

        // === N3 achievements fold (end) ===

        self.last_round_results = results.clone();
        self.phase = GamePhase::ShowResult;
        Ok(results)
    }

    pub fn leaderboard_view(&mut self) -> Result<ShowLeaderboardData, GameError> {
        if self.phase != GamePhase::ShowResult {
            return Err(GameError::InvalidTransition {
                from: self.phase,
                action: "leaderboard_view",
            });
        }

        let mut leaderboard = self.sorted_leaderboard();
        // First leaderboard has no prior ranking — everyone started tied — so use
        // the current order as `old` to avoid spurious rank arrows on round 1
        // (matches the Node twin). Round 2+ keeps the previous round's sorted order.
        if self.current_question_index == 0 {
            self.old_leaderboard = leaderboard.clone();
        }
        self.players = leaderboard.clone();
        // Only the shown rows name the trophies of this round. On the players they
        // would come back in the finale and as the old ranking of the next round.
        for row in &mut leaderboard {
            row.achievements = self
                .result_for(&row.client_id)
                .filter(|result| !result.achievements.is_empty())
                .map(|result| result.achievements.clone());
        }

        // Last round: Node's showLeaderboard() (round-manager.ts:1778-1882)
        // skips the intermediate SHOW_LEADERBOARD screen entirely and jumps
        // straight to FINISHED/podium. Result persistence for that finish
        // path is a separate, later WP — this only fixes the phase
        // transition so callers don't get a spurious extra leaderboard hop
        // on the last question.
        let is_last_round = self.current_question_index + 1 == self.quiz.questions.len();
        self.phase = if is_last_round {
            GamePhase::Finished
        } else {
            GamePhase::ShowLeaderboard
        };

        Ok(ShowLeaderboardData {
            old_leaderboard: self.old_leaderboard.clone(),
            leaderboard,
            view: None,
            round_recap: None,
            team_standings: None,
            auto_advance_ms: None,
        })
    }

    pub fn next_or_finish(&mut self) -> Result<GamePhase, GameError> {
        if self.phase != GamePhase::ShowLeaderboard {
            return Err(GameError::InvalidTransition {
                from: self.phase,
                action: "next_or_finish",
            });
        }

        let next_index = self.current_question_index + 1;
        if next_index >= self.quiz.questions.len() {
            self.phase = GamePhase::Finished;
            return Ok(GamePhase::Finished);
        }

        self.show_question(next_index)?;
        Ok(GamePhase::ShowQuestion)
    }

    pub fn current_question(&self) -> &Question {
        &self.quiz.questions[self.current_question_index]
    }

    /// Read-only ShowQuestionData for the CURRENT question, without attempting
    /// the ShowStart/ShowLeaderboard -> ShowQuestion transition. Callers use this
    /// when the engine has ALREADY moved into ShowQuestion for this question
    /// (e.g. via `next_or_finish()`, which performs that transition itself) and
    /// merely need the announcement payload again — re-calling `show_question()`
    /// in that situation would be rejected by its own phase guard.
    pub fn current_show_question_data(&self) -> ShowQuestionData {
        self.build_show_question_data()
    }

    /// Move everything keyed by one player's client id to another id, so the
    /// player keeps score, answers and statistics after changing the browser.
    pub fn rename_client(&mut self, old: &str, new: &str) {
        fn rekey<V>(map: &mut HashMap<String, V>, old: &str, new: &str) {
            if let Some(value) = map.remove(old) {
                map.insert(new.to_string(), value);
            }
        }
        rekey(&mut self.current_answers, old, new);
        rekey(&mut self.last_round_rank_before, old, new);
        rekey(&mut self.game_counters, old, new);
        rekey(&mut self.recap_stats, old, new);
        rekey(&mut self.result_player_ids, old, new);
        let ids = self
            .players
            .iter_mut()
            .chain(&mut self.old_leaderboard)
            .map(|player| &mut player.client_id)
            .chain(
                self.last_round_results
                    .iter_mut()
                    .map(|result| &mut result.client_id),
            )
            .chain(&mut self.answer_order);
        for id in ids.filter(|id| id.as_str() == old) {
            *id = new.to_string();
        }
    }

    pub fn result_for(&self, client_id: &str) -> Option<&RoundResult> {
        self.last_round_results
            .iter()
            .find(|result| result.client_id == client_id)
    }

    /// Canonical standings order: points desc, tie-break username asc.
    /// This is THE ranking every wire consumer must use (leaderboard view,
    /// DeepSea race projection) — do not add parallel sorts with different
    /// tie-breaks (see docs/design/tiefsee-phase0-audit.md §1).
    pub fn sorted_leaderboard(&self) -> Vec<Player> {
        let mut ranked = self.players.clone();
        ranked.sort_by(|a, b| {
            b.points
                .cmp(&a.points)
                .then_with(|| a.username.cmp(&b.username))
        });
        ranked
    }

    pub fn ranks_by_client(&self) -> HashMap<String, i32> {
        let mut players: Vec<_> = self.players.iter().collect();
        players.sort_unstable_by_key(|p| std::cmp::Reverse(p.points));
        let ranks = competition_ranks(players.iter().map(|p| p.points));
        players
            .iter()
            .zip(ranks)
            .map(|(p, rank)| (p.client_id.clone(), rank))
            .collect()
    }

    fn build_show_question_data(&self) -> ShowQuestionData {
        let question = self.current_question();
        ShowQuestionData {
            question: question.question.clone(),
            bonus: question.bonus,
            practice: question.practice,
            answers: question.answers.clone(),
            display_order: self.current_display_order.clone(),
            media: question.media.clone(),
            cooldown: question.cooldown,
            submitted_by: question.submitted_by.clone(),
        }
    }
}

#[cfg(test)]
mod tests;
