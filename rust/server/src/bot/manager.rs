//! BotManager — per-question answer scheduler for sim-mode bots.
//! Ported from packages/socket/src/services/game/bot-manager.ts.

use crate::socket::items::maybe_advance_pyramid;
use crate::socket::lifecycle::pyramid_items_emit::emit_pyramid_player_statuses;
use crate::state::Game;
use rand::{seq::IteratorRandom, Rng};
use razzoozle_engine::eval::{slider_selectable_value, slider_tolerance, AnswerInput};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants::Bot;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::Player;
use razzoozle_protocol::quizz::{Question, QuestionType};
use socketioxide::SocketIo;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub struct BotManager {
    pending: Arc<Mutex<HashMap<String, tokio::task::JoinHandle<()>>>>,
    speed: Arc<Mutex<HashMap<String, f32>>>,
}

impl BotManager {
    pub fn new() -> Self {
        Self {
            pending: Arc::new(Mutex::new(HashMap::new())),
            speed: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Assign a stable per-bot speed trait in [0, 1) for delay variation.
    pub fn add_bot_speed(&self, client_id: String) {
        let mut rng = rand::thread_rng();
        let trait_speed: f32 = rng.gen();
        self.speed.lock().unwrap().insert(client_id, trait_speed);
    }

    /// Schedule one answer per bot for the current question (fire-and-forget tasks).
    pub async fn schedule_answers(
        &self,
        game_id: String,
        bots: Vec<Player>,
        question: Question,
        game_ref: Arc<Mutex<Game>>,
        io: SocketIo,
    ) {
        self.cancel_pending(None).await;

        for bot in bots.into_iter().filter(|p| p.is_bot == Some(true)) {
            let delay_ms = self.compute_delay(&question, &bot.client_id);
            let (answer_key, answer_keys, answer_text) = pick_answer(&question);
            let client_id = bot.client_id.clone();
            let game_ref_task = game_ref.clone();
            let io_task = io.clone();
            let game_id_task = game_id.clone();

            let pending = Arc::clone(&self.pending);
            let client_id_cleanup = bot.client_id.clone();
            let handle = tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                submit_bot_answer(
                    game_ref_task,
                    io_task,
                    game_id_task,
                    client_id,
                    answer_key,
                    answer_keys,
                    answer_text,
                )
                .await;
                pending.lock().unwrap().remove(&client_id_cleanup);
            });

            self.pending.lock().unwrap().insert(bot.client_id, handle);
        }
    }

    /// Abort outstanding bot answer tasks. Idempotent — safe to call repeatedly.
    pub async fn cancel_pending(&self, client_id: Option<&str>) {
        let mut pending = self.pending.lock().unwrap();
        match client_id {
            Some(id) => {
                if let Some(handle) = pending.remove(id) {
                    handle.abort();
                }
            }
            None => {
                for (_, handle) in pending.drain() {
                    handle.abort();
                }
            }
        }
    }

    fn compute_delay(&self, question: &Question, client_id: &str) -> u64 {
        let cap = (question.time as f64 * 1000.0 * 0.85) as u64;
        let cap = cap.min(Bot::MAX_DELAY_MS);
        let upper = Bot::MIN_DELAY_MS.max(cap);
        let trait_speed = self
            .speed
            .lock()
            .unwrap()
            .get(client_id)
            .copied()
            .unwrap_or_else(|| rand::thread_rng().gen());
        let span = upper.saturating_sub(Bot::MIN_DELAY_MS) as f32;
        let delay = Bot::MIN_DELAY_MS as f32 + trait_speed * span;
        delay.round() as u64
    }
}

fn pick_answer(question: &Question) -> (Option<f64>, Option<Vec<i32>>, Option<String>) {
    match question.r#type.as_ref() {
        Some(QuestionType::Choice | QuestionType::Boolean) => {
            (Some(pick_choice(question).into()), None, None)
        }
        Some(QuestionType::Slider) => {
            let want_correct = rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE;
            (Some(pick_slider(question, want_correct)), None, None)
        }
        Some(QuestionType::Poll) => (Some(pick_poll(question).into()), None, None),
        Some(QuestionType::MultipleSelect) => (None, Some(pick_multiple_select(question)), None),
        Some(QuestionType::TypeAnswer) => (None, None, Some(pick_type_answer(question))),
        Some(QuestionType::SentenceBuilder) => (None, None, Some(pick_sentence_builder(question))),
        Some(QuestionType::Sequencing) => (None, None, Some(pick_sequencing(question))),
        Some(QuestionType::FillBlank) | Some(QuestionType::Matching) => {
            (None, None, Some(pick_slots(question)))
        }
        Some(QuestionType::DropPin) => (None, None, Some(pick_drop_pin(question))),
        Some(QuestionType::Mathematik) => (None, None, Some(pick_mathematik(question))),
        Some(QuestionType::Wortarten) => (None, None, Some(pick_wortarten(question))),
        Some(QuestionType::WordCloud) => (None, None, None),
        Some(QuestionType::Brainstorm) => (None, None, None),
        Some(QuestionType::Confidence) => (None, None, None),
        Some(QuestionType::MicroLesson) => (None, None, None),
        None => (None, None, None),
    }
}

fn pick_poll(question: &Question) -> i32 {
    let total = question.answers.as_ref().map(|a| a.len()).unwrap_or(0);
    if total == 0 {
        return 0;
    }
    rand::thread_rng().gen_range(0..total) as i32
}

fn pick_choice(question: &Question) -> i32 {
    let total = question.answers.as_ref().map(|a| a.len()).unwrap_or(0);
    if total == 0 {
        return 0;
    }
    let solutions = question.solutions.clone().unwrap_or_default();
    let want_correct = rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE;

    if want_correct && !solutions.is_empty() {
        let idx = rand::thread_rng().gen_range(0..solutions.len());
        return solutions[idx];
    }

    let wrong: Vec<i32> = (0..total as i32)
        .filter(|i| !solutions.contains(i))
        .collect();
    if wrong.is_empty() {
        return rand::thread_rng().gen_range(0..total) as i32;
    }
    wrong[rand::thread_rng().gen_range(0..wrong.len())]
}

fn pick_multiple_select(question: &Question) -> Vec<i32> {
    let total = question.answers.as_ref().map(|a| a.len()).unwrap_or(0);
    if total == 0 {
        return vec![0];
    }
    let solutions = question.solutions.clone().unwrap_or_default();
    let want_correct = rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE;

    if want_correct && !solutions.is_empty() {
        return solutions;
    }

    let wrong: Vec<i32> = (0..total as i32)
        .filter(|i| !solutions.contains(i))
        .collect();
    if wrong.is_empty() {
        let idx = rand::thread_rng().gen_range(0..total);
        return vec![idx as i32];
    }
    let pick = wrong[rand::thread_rng().gen_range(0..wrong.len())];
    vec![pick]
}

fn pick_slider(question: &Question, want_correct: bool) -> f64 {
    let min = question.min.unwrap_or(0.0);
    let max = question.max.unwrap_or(0.0);
    let correct = question.correct.unwrap_or(min);
    let range = if question.precision.is_some() {
        max - min
    } else {
        (max - min).abs().max(1.0)
    };
    let tolerance = slider_tolerance(question).unwrap_or(0.0);
    let selectable = |value: f64| {
        if question.precision.is_some() {
            slider_selectable_value(question, value.clamp(min, max)).unwrap_or(value)
        } else {
            f64::from(value.round() as i32)
        }
    };

    if want_correct {
        if question.precision.is_some() {
            return selectable(correct);
        }
        let jitter = (rand::thread_rng().gen::<f64>() * 2.0 - 1.0) * tolerance;
        return selectable((correct + jitter).clamp(min, max));
    }

    for _ in 0..8 {
        let value = selectable(min + rand::thread_rng().gen::<f64>() * range);
        if (value - correct).abs() > tolerance {
            return value;
        }
    }

    if correct - min > max - correct {
        selectable(min)
    } else {
        selectable(max)
    }
}

fn pick_type_answer(question: &Question) -> String {
    let accepted = question.accepted_answers.clone().unwrap_or_default();
    let want_correct = rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE;

    if want_correct && !accepted.is_empty() {
        let idx = rand::thread_rng().gen_range(0..accepted.len());
        return accepted[idx].clone();
    }

    format!("bot-guess-{}", rand::thread_rng().gen::<u32>())
}

fn pick_mathematik(question: &Question) -> String {
    let correct = question.correct.unwrap_or(0.0);
    if rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE {
        return correct.to_string();
    }

    let tolerance = question.tolerance.unwrap_or(0.0);
    // Step outside the tolerance, with room for floating-point rounding.
    let offset = tolerance
        + (tolerance * 0.01)
            .max(correct.abs() * f64::EPSILON)
            .max(1.0);
    let guess = correct + offset.copysign(-correct);
    guess.clamp(-f64::MAX, f64::MAX).to_string()
}

fn pick_wortarten(question: &Question) -> String {
    let solutions = question.solutions.as_deref().unwrap_or_default();
    let labels = question.pos_set.as_deref().unwrap_or_default();
    let disabled = question.disabled_tokens.as_deref().unwrap_or_default();
    let mut rng = rand::thread_rng();
    let want_correct = rng.gen::<f64>() < Bot::CORRECT_RATE;
    let tags: Vec<_> = solutions
        .iter()
        .enumerate()
        .map(|(index, &solution)| {
            if disabled.contains(&(index as i32)) {
                return "";
            }
            let correct = labels
                .get(solution as usize)
                .map(String::as_str)
                .unwrap_or("");
            if want_correct {
                correct
            } else {
                labels
                    .iter()
                    .map(String::as_str)
                    .filter(|&label| label != correct)
                    .choose(&mut rng)
                    .unwrap_or(correct)
            }
        })
        .collect();
    serde_json::json!(tags).to_string()
}

fn pick_sentence_builder(question: &Question) -> String {
    let chunks = question.chunks.clone().unwrap_or_default();
    if chunks.is_empty() {
        return String::new();
    }
    let mut shuffled = chunks;
    let mut rng = rand::thread_rng();
    for i in (1..shuffled.len()).rev() {
        let j = rng.gen_range(0..=i);
        shuffled.swap(i, j);
    }
    shuffled.join(" ")
}

fn pick_sequencing(question: &Question) -> String {
    let items = question.items.clone().unwrap_or_default();
    if items.is_empty() {
        return String::new();
    }

    let want_correct = rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE;

    let order: Vec<String> = if want_correct {
        question
            .correct_order
            .clone()
            .unwrap_or_else(|| items.iter().map(|item| item.id.clone()).collect())
    } else {
        let mut shuffled: Vec<String> = items.iter().map(|item| item.id.clone()).collect();
        let mut rng = rand::thread_rng();
        for i in (1..shuffled.len()).rev() {
            let j = rng.gen_range(0..=i);
            shuffled.swap(i, j);
        }
        shuffled
    };

    serde_json::to_string(&order).unwrap_or_default()
}

/// Shared slot picker for fill-blank + matching (JSON selectedIndices).
fn pick_slots(question: &Question) -> String {
    let want_correct = rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE;
    let indices: Vec<i32> = if let Some(slots) = &question.slots {
        slots
            .iter()
            .map(|s| {
                if want_correct || s.options.is_empty() {
                    s.correct_index
                } else {
                    let n = s.options.len() as i32;
                    let wrong = (0..n).filter(|&i| i != s.correct_index).collect::<Vec<_>>();
                    if wrong.is_empty() {
                        s.correct_index
                    } else {
                        wrong[rand::thread_rng().gen_range(0..wrong.len())]
                    }
                }
            })
            .collect()
    } else if let Some(items) = &question.left_items {
        items
            .iter()
            .map(|s| {
                if want_correct || s.options.is_empty() {
                    s.correct_index
                } else {
                    let n = s.options.len() as i32;
                    let wrong = (0..n).filter(|&i| i != s.correct_index).collect::<Vec<_>>();
                    if wrong.is_empty() {
                        s.correct_index
                    } else {
                        wrong[rand::thread_rng().gen_range(0..wrong.len())]
                    }
                }
            })
            .collect()
    } else {
        vec![]
    };
    serde_json::to_string(&indices).unwrap_or_else(|_| "[]".into())
}

fn pick_drop_pin(question: &Question) -> String {
    let want_correct = rand::thread_rng().gen::<f64>() < Bot::CORRECT_RATE;
    if want_correct {
        if let Some(hs) = question.hotspots.as_ref().and_then(|h| h.first()) {
            let x = hs.x + hs.w * 0.5;
            let y = hs.y + hs.h * 0.5;
            return serde_json::json!({"x": x, "y": y}).to_string();
        }
    }
    serde_json::json!({"x": rand::thread_rng().gen::<f64>(), "y": rand::thread_rng().gen::<f64>()})
        .to_string()
}

async fn submit_bot_answer(
    game_ref: Arc<Mutex<Game>>,
    io: SocketIo,
    game_id: String,
    client_id: String,
    answer_key: Option<f64>,
    answer_keys: Option<Vec<i32>>,
    answer_text: Option<String>,
) {
    let server_now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);

    let mut game = game_ref.lock().unwrap();
    if !game.answer_window_open() {
        return;
    }
    game.engine.set_clock_ms(server_now_ms);
    if game
        .engine
        .record_answer_input(
            &client_id,
            AnswerInput {
                answer_key,
                answer_keys,
                answer_text,
            },
        )
        .is_err()
    {
        return;
    }

    let answer_count = game.completed_player_count() as i32;
    io.to(game_id.clone())
        .emit(
            razzoozle_protocol::constants::game::PLAYER_ANSWER,
            &answer_count,
        )
        .ok();
    emit_pyramid_player_statuses(&io, &game_id, &game);

    if game.selected_modes.experience_mode == Some(ExperienceMode::PyramidClimb) {
        maybe_advance_pyramid(&game);
    } else if game.selected_modes.time_limit_enabled()
        && game.engine.phase == GamePhase::SelectAnswer
        && !game.players.is_empty()
        && game.engine.current_answers.len() >= game.players.len()
    {
        game.signal_abort();
    }
}

impl Default for BotManager {
    fn default() -> Self {
        Self::new()
    }
}

impl std::fmt::Debug for BotManager {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BotManager").finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::player::PyramidConfidenceLevel;
    use razzoozle_protocol::quizz::{Hotspot, Slot};

    #[tokio::test]
    async fn pyramid_last_bot_answer_waits_for_the_human_wager() {
        for (mode, timed, human_voted, advances) in [
            (ExperienceMode::PyramidClimb, true, false, false),
            (ExperienceMode::PyramidClimb, true, true, true),
            (ExperienceMode::PyramidClimb, false, true, false),
            (ExperienceMode::Classic, false, false, false),
        ] {
            let mut game = Game::new(
                "game".into(),
                "ABCD".into(),
                "manager".into(),
                "quiz".into(),
                razzoozle_protocol::quizz::Quizz {
                    subject: "Simulation".into(),
                    questions: vec![test_question(QuestionType::Choice)],
                    archived: None,
                    theme_id: None,
                    cover: None,
                },
            );
            game.selected_modes.experience_mode = Some(mode);
            game.selected_modes.time_limit = Some(timed);
            game.add_player("ada-socket".into(), "ada".into(), "Ada".into(), None)
                .unwrap();
            game.add_player("bot-socket".into(), "bot".into(), "Bot".into(), None)
                .unwrap();
            for players in [&mut game.players, &mut game.engine.players] {
                players[0].team_id = Some("red".into());
                players[1].team_id = Some("red".into());
                players[1].is_bot = Some(true);
            }
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.engine
                .record_answer("ada", Some(0), None, None)
                .unwrap();
            if human_voted {
                game.pyramid_confidence_votes
                    .insert("ada".into(), (PyramidConfidenceLevel::High, 0));
            }
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(10));
            let abort = game.arm_abort();
            let game_ref = Arc::new(Mutex::new(game));
            let (_, io) = SocketIo::builder().build_layer();
            io.ns("/", |_: socketioxide::extract::SocketRef| {});
            submit_bot_answer(
                game_ref.clone(),
                io,
                "game".into(),
                "bot".into(),
                Some(0.0),
                None,
                None,
            )
            .await;
            assert_eq!(game_ref.lock().unwrap().completed_player_count(), 2);
            assert_eq!(
                tokio::time::timeout(Duration::ZERO, abort.notified())
                    .await
                    .is_ok(),
                advances
            );
        }
    }

    #[tokio::test]
    async fn bot_answer_after_the_window_closed_is_dropped() {
        for (closed, answers) in [(false, 1), (true, 0)] {
            let mut game = Game::new(
                "game".into(),
                "ABCD".into(),
                "manager".into(),
                "quiz".into(),
                razzoozle_protocol::quizz::Quizz {
                    subject: "Simulation".into(),
                    questions: vec![test_question(QuestionType::Choice)],
                    archived: None,
                    theme_id: None,
                    cover: None,
                },
            );
            game.add_player("bot-socket".into(), "bot".into(), "Bot".into(), None)
                .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            // The lifecycle clears the deadline; the phase stays SelectAnswer.
            game.deadline_instant =
                (!closed).then(|| tokio::time::Instant::now() + Duration::from_secs(10));
            let game_ref = Arc::new(Mutex::new(game));
            let (_, io) = SocketIo::builder().build_layer();
            io.ns("/", |_: socketioxide::extract::SocketRef| {});
            submit_bot_answer(
                game_ref.clone(),
                io,
                "game".into(),
                "bot".into(),
                Some(0.0),
                None,
                None,
            )
            .await;
            assert_eq!(
                game_ref.lock().unwrap().engine.current_answers.len(),
                answers
            );
        }
    }

    /// The team counter on the phones comes from the pyramid status only.
    #[tokio::test]
    async fn pyramid_bot_answer_updates_the_team_counter_on_the_phones() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use razzoozle_protocol::constants;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let mut game = Game::new(
            "game".into(),
            "ABCD".into(),
            "manager".into(),
            "quiz".into(),
            razzoozle_protocol::quizz::Quizz {
                subject: "Simulation".into(),
                questions: vec![test_question(QuestionType::Choice)],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        game.add_player(socket.id.to_string(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.add_player("bot-socket".into(), "bot".into(), "Bot".into(), None)
            .unwrap();
        for players in [&mut game.players, &mut game.engine.players] {
            players[0].team_id = Some("red".into());
            players[1].team_id = Some("red".into());
            players[1].is_bot = Some(true);
        }
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(10));
        socket.join("game");

        submit_bot_answer(
            Arc::new(Mutex::new(game)),
            io,
            "game".into(),
            "bot".into(),
            Some(0.0),
            None,
            None,
        )
        .await;
        socket.emit("test:done", &true).unwrap();

        let mut events = Vec::new();
        while !events.iter().any(|(name, _)| name == "test:done") {
            events.extend(client.poll_events().await);
        }
        let names: Vec<_> = events.iter().map(|(name, _)| name.as_str()).collect();
        assert_eq!(
            names,
            [
                constants::game::PLAYER_ANSWER,
                constants::player::PYRAMID_STATUS,
                "test:done"
            ]
        );
        assert_eq!(events[0].1, 1);
        assert_eq!(events[1].1["answeredCount"], 1);
        assert_eq!(events[1].1["memberCount"], 2);
        server.abort();
    }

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
    fn all_scored_question_types_get_evaluable_bot_answers() {
        use razzoozle_engine::eval::evaluate_answer;
        use razzoozle_protocol::quizz::Quizz;
        use std::{collections::HashSet, mem::discriminant};

        let quiz: Quizz =
            serde_json::from_str(include_str!("../../../../e2e/fixtures/all-types-quiz.json"))
                .unwrap();
        let mut seen = HashSet::new();
        for mut question in quiz.questions {
            let kind = question.r#type.clone().unwrap();
            seen.insert(discriminant(&kind));
            if kind == QuestionType::Wortarten {
                question.disabled_tokens = Some(vec![0]);
            }
            if kind == QuestionType::Mathematik {
                question.correct = Some(-42.5);
                question.tolerance = Some(2.0);
                question.decimals = Some(1);
            }
            if kind.is_unscored() {
                let (key, keys, text) = pick_answer(&question);
                assert_eq!(key.is_some(), kind == QuestionType::Poll);
                assert!(keys.is_none() && text.is_none(), "{kind:?}");
                continue;
            }
            let mut saw_correct = false;
            let mut saw_wrong = false;
            for _ in 0..128 {
                let (answer_key, answer_keys, answer_text) = pick_answer(&question);
                assert!(
                    answer_key.is_some()
                        || answer_keys.as_ref().is_some_and(|a| !a.is_empty())
                        || answer_text.as_ref().is_some_and(|a| !a.is_empty()),
                    "{kind:?} produced an empty answer"
                );
                match kind {
                    QuestionType::Mathematik => assert!(answer_text
                        .as_deref()
                        .unwrap()
                        .parse::<f64>()
                        .unwrap()
                        .is_finite()),
                    QuestionType::Wortarten => {
                        let tags: Vec<String> =
                            serde_json::from_str(answer_text.as_deref().unwrap()).unwrap();
                        assert_eq!(tags.len(), question.tokens.as_ref().unwrap().len());
                        assert!(tags[0].is_empty());
                        assert!(tags[1..].iter().all(|tag| question
                            .pos_set
                            .as_ref()
                            .unwrap()
                            .contains(tag)));
                    }
                    _ => {}
                }
                let answer = AnswerInput {
                    answer_key,
                    answer_keys,
                    answer_text,
                };
                let result = evaluate_answer(&question, &answer);
                saw_correct |= result.correct;
                saw_wrong |= !result.correct;
            }
            assert!(saw_correct, "{kind:?} never produced a correct answer");
            if matches!(kind, QuestionType::Mathematik | QuestionType::Wortarten) {
                assert!(saw_wrong, "{kind:?} never produced a wrong answer");
            }
        }
        assert_eq!(seen.len(), 17);
    }

    #[test]
    fn pick_slots_serializes_one_selection_per_slot() {
        let mut question = test_question(QuestionType::FillBlank);
        question.slots = Some(vec![
            Slot {
                options: vec!["only".into()],
                correct_index: 0,
            },
            Slot {
                options: vec!["also-only".into()],
                correct_index: 0,
            },
        ]);

        let selected: Vec<i32> = serde_json::from_str(&pick_slots(&question)).unwrap();

        assert_eq!(selected, vec![0, 0]);
    }

    #[test]
    fn slider_bot_can_pick_a_fractional_exact_answer() {
        let question: Question = serde_json::from_value(serde_json::json!({
            "question": "Guess", "type": "slider", "min": 0.25, "max": 0.35,
            "correct": 0.31, "step": 0.05, "precision": "exact",
            "cooldown": 5, "time": 20
        }))
        .unwrap();
        let value = pick_slider(&question, true);
        assert_eq!(value, 0.3);
        let result = razzoozle_engine::eval::evaluate_answer(
            &question,
            &AnswerInput {
                answer_key: Some(value),
                answer_keys: None,
                answer_text: None,
            },
        );
        assert!(result.correct);
    }

    #[test]
    fn pick_answer_routes_drop_pin_to_json_coordinates() {
        let mut question = test_question(QuestionType::DropPin);
        question.hotspots = Some(vec![Hotspot {
            x: 0.2,
            y: 0.3,
            w: 0.2,
            h: 0.2,
        }]);

        let (answer_key, answer_keys, answer_text) = pick_answer(&question);
        let answer: serde_json::Value =
            serde_json::from_str(answer_text.as_deref().unwrap()).unwrap();
        let x = answer["x"].as_f64().unwrap();
        let y = answer["y"].as_f64().unwrap();

        assert!(answer_key.is_none());
        assert!(answer_keys.is_none());
        assert!((0.0..=1.0).contains(&x));
        assert!((0.0..=1.0).contains(&y));
    }

    #[test]
    fn pick_answer_returns_none_for_unhandled_types() {
        let question = test_question(QuestionType::WordCloud);

        let (answer_key, answer_keys, answer_text) = pick_answer(&question);

        // Unhandled question types should not provide an answer
        // to avoid incorrect data in records and statistics
        assert!(
            answer_key.is_none(),
            "WordCloud should not provide answer_key"
        );
        assert!(
            answer_keys.is_none(),
            "WordCloud should not provide answer_keys"
        );
        assert!(
            answer_text.is_none(),
            "WordCloud should not provide answer_text"
        );
    }
}
