//! lifecycle.rs — the game-lifecycle driver (R3/R4/R5): one long-lived task per
//! game that owns every question's cooldown ticker, reveal, leaderboard and
//! auto-advance to the next question, all the way to FINISHED.
//!
//! Node reference: `round-manager.ts` `start()` / `newQuestion()` /
//! `showResults()` / `showLeaderboard()` + `cooldown-timer.ts`.
//!
//! Why one task instead of per-handler emits (the previous, flaky shape):
//! `manager:startGame` used to spawn a one-shot task that opened Q1 and then
//! did NOTHING — no timer ever drove the game forward, and
//! `manager:skipQuestion` / `manager:nextQuestion` each independently
//! re-implemented "open next question", racing on the same engine phase guard.
//! Here every phase transition happens in exactly ONE place (this loop); the
//! manager handlers (`game_flow.rs`, `game_state.rs`) and the all-answered
//! path (`player.rs`) merely *signal* the abort handle to cut the current wait
//! short — the loop itself performs the transition exactly once, using the
//! engine's phase guards (see `razzoozle_engine::state::GameState`) as the
//! race-safety net for "timer elapsed vs. skip vs. all-answered".

use crate::db;
use crate::question_type_wire;
use crate::state::{Game, GameRegistry};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::game::GameUpdateQuestion;
use razzoozle_protocol::quizz::Question;
use razzoozle_protocol::status::{
    FinishedData, GameStatus, SelectAnswerData, ShowPreparedData, ShowRoundRecapData,
};
use socketioxide::SocketIo;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::{Notify, RwLock};
use tracing::{info, warn};

use super::cooldown::{run_cooldown, run_cooldown_with_deadline};
use super::reveal_helpers::perform_reveal_and_broadcast;
use super::status_emit::emit_plugin_lifecycle;
use super::status_emit::{
    begin_result_resolution_window, broadcast_status, build_player_finale_replay,
    emit_post_reveal_resolution, send_locked_status_to_manager, send_status_to_manager,
};

pub(crate) mod deep_sea_tick;
pub(crate) mod flower_battle_emit;
pub(crate) mod flower_battle_tick;
pub(crate) mod flower_battle_votes_tick;
pub(crate) mod payloads;
pub(crate) use payloads::{broadcast_open_question, build_select_answer_data};
pub(crate) mod offer_timing_test;
pub(crate) mod pyramid_items_emit;
pub(crate) mod timing;
use pyramid_items_emit::{emit_pyramid_item_grants, emit_pyramid_player_statuses};
pub(crate) use timing::dwell_auto_or_manual;
#[cfg(test)]
pub use timing::request_abort;

/// 3-2-1 intro before Q1 (node: `io.emit(START_COOLDOWN)` + `cooldown.start(3)`).
const INTRO_COOLDOWN_SECS: i32 = 3;
/// Dwell on the reveal (SHOW_RESULT/SHOW_RESPONSES) screen before the leaderboard.
const RESULT_DWELL_SECS: i32 = 6;
/// Dwell on SHOW_LEADERBOARD before auto-advancing to the next question.
const LEADERBOARD_DWELL_SECS: i32 = 5;
/// Brief "Question N of M" screen shown after SHOW_PREPARED, before SHOW_QUESTION
/// (node: `await sleep(2)` in `newQuestion()`).
const PREPARED_DWELL_SECS: u64 = 2;
/// Least time for a question a restart interrupted, and the wait before the
/// reveal if its time was already up. A device waits up to 7.5 s between two
/// attempts to reconnect.
const RECONNECT_GRACE: Duration = Duration::from_secs(10);
/// WP #1366 (2026-08-10): Per-round recap phase disabled — recap only shown at game end.
/// Code path preserved for future re-enablement. Set to `true` to restore.
const PER_ROUND_RECAP_ENABLED: bool = false;

/// END_GAME removes the game without waking its timers. Keep the original
/// deadline and abort notification across checks, including a manual dwell.
async fn wait_in_game<T>(
    registry: &RwLock<GameRegistry>,
    game_id: &str,
    wait: impl std::future::Future<Output = T>,
) -> Option<T> {
    tokio::pin!(wait);
    loop {
        if let Ok(result) = tokio::time::timeout(Duration::from_secs(1), &mut wait).await {
            return Some(result);
        }
        if registry.read().await.get_game_by_id(game_id).is_none() {
            return None;
        }
    }
}

/// Check the registry and the round again after a wait, under the same locks
/// as the transition. END_GAME removes the entry without changing the phase.
async fn active_round<'a>(
    registry: &'a RwLock<GameRegistry>,
    game_ref: &'a Arc<Mutex<Game>>,
    game_id: &str,
    index: usize,
    phase: GamePhase,
) -> Option<(
    tokio::sync::RwLockReadGuard<'a, GameRegistry>,
    std::sync::MutexGuard<'a, Game>,
)> {
    let resumed = game_ref.lock().unwrap().pause_resume.clone();
    loop {
        let wake = resumed.notified();
        {
            let registry = registry.read().await;
            if !Arc::ptr_eq(&registry.get_game_by_id(game_id)?, game_ref) {
                return None;
            }
            let game = game_ref.lock().unwrap();
            if game.engine.phase != phase || game.engine.current_question_index != index {
                return None;
            }
            if !game.paused {
                return Some((registry, game));
            }
        }
        wait_in_game(registry, game_id, wake).await?;
    }
}

/// Keep the phase and auto mode under the same lock as the transition.
async fn dwell_in_round<'a>(
    registry: &'a RwLock<GameRegistry>,
    game_ref: &'a Arc<Mutex<Game>>,
    game_id: &str,
    index: usize,
    phase: GamePhase,
    abort: Arc<Notify>,
    auto_secs: i32,
) -> Option<(
    tokio::sync::RwLockReadGuard<'a, GameRegistry>,
    std::sync::MutexGuard<'a, Game>,
)> {
    loop {
        let manual = wait_in_game(
            registry,
            game_id,
            dwell_auto_or_manual(game_ref, auto_secs, abort.clone()),
        )
        .await?;
        let (active, game) = active_round(registry, game_ref, game_id, index, phase).await?;
        if manual || game.auto_mode {
            return Some((active, game));
        }
    }
}

/// Open question `index`: transitions the engine ShowStart/ShowLeaderboard ->
/// ShowQuestion -> SelectAnswer, emitting UPDATE_QUESTION, SHOW_PREPARED,
/// SHOW_QUESTION and SELECT_ANSWER in that order (node `newQuestion()`).
/// A question that a restart interrupted keeps its confirmed answers and
/// continues with the time that was left.
/// Returns the countdown's abort signal, or `None` if the engine rejected the
/// transition (index out of range, or the game already moved on via a different
/// path) — the caller should stop.
async fn open_question(
    io: &SocketIo,
    registry: &RwLock<GameRegistry>,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    index: usize,
) -> Option<Arc<Notify>> {
    let reading_was_announced = {
        let game = game_ref.lock().unwrap();
        game.engine.phase == GamePhase::ShowQuestion
            && (game.paused || game.deadline_instant.is_some())
    };
    if reading_was_announced {
        return open_answer_window(io, registry, game_ref, game_id, index).await;
    }
    let show_data = {
        let mut game = game_ref.lock().unwrap();
        // Fresh question → clear per-round confidence votes/outcomes (WP conf-1).
        // Cumulative pyramid_confidence_points persist for the session.
        crate::socket::manager::game_flow::pyramid_confidence::begin_confidence_round(&mut game);
        // `next_or_finish()` (engine/state.rs) already performs the exact
        // ShowLeaderboard -> ShowQuestion transition for `index` when advancing
        // past a question's leaderboard, BEFORE the driver loop gets back here.
        // Calling `show_question(index)` again in that case is rejected by its
        // own phase guard (it only accepts ShowStart/ShowLeaderboard) — that Err
        // used to be swallowed silently, killing the whole lifecycle task right
        // as it tried to open the SECOND question (the reported "dies after
        // reveal, SHOW_LEADERBOARD/next question never arrives" bug). If the
        // engine is already sitting on this exact question, just read its data
        // instead of re-transitioning.
        if game.engine.phase == GamePhase::ShowQuestion
            && game.engine.current_question_index == index
        {
            game.engine.current_show_question_data()
        } else {
            let confirmed = game.interrupted_question.map(|_| {
                (
                    game.engine.current_answers.clone(),
                    game.engine.answer_order.clone(),
                )
            });
            match game.engine.show_question(index) {
                Ok(d) => {
                    if let Some((answers, order)) = confirmed {
                        game.engine.current_answers = answers;
                        game.engine.answer_order = order;
                    }
                    d
                }
                Err(e) => {
                    warn!(
                        "Lifecycle stopping: show_question({}) rejected for gameId={}: {}",
                        index, game_id, e
                    );
                    return None;
                }
            }
        }
    };

    let (current, total, total_answers, question_type) = {
        let game = game_ref.lock().unwrap();
        let question = game.engine.current_question();
        (
            game.engine.current_question_index as i32 + 1,
            game.engine.quiz.questions.len() as i32,
            question.answers.as_ref().map(|a| a.len()).unwrap_or(0) as i32,
            question
                .r#type
                .as_ref()
                .map(|t| question_type_wire(t).to_string()),
        )
    };

    io.to(game_id.to_string())
        .emit(
            constants::game::UPDATE_QUESTION,
            &GameUpdateQuestion { current, total },
        )
        .ok();
    let prepared_status = GameStatus::ShowPrepared(ShowPreparedData {
        total_answers,
        question_number: current,
        question_type,
    });
    broadcast_status(io, game_ref, game_id, &prepared_status);

    tokio::time::sleep(Duration::from_secs(PREPARED_DWELL_SECS)).await;

    {
        let (_active, mut game) =
            active_round(registry, game_ref, game_id, index, GamePhase::ShowQuestion).await?;
        let mut show_data = show_data;
        show_data.cooldown = if game.interrupted_question.is_some() {
            0
        } else {
            show_data.cooldown.max(0)
        };
        game.deadline_instant =
            Some(tokio::time::Instant::now() + Duration::from_secs(show_data.cooldown as u64));
        super::status_emit::broadcast_status_locked(
            io,
            &mut game,
            game_id,
            &GameStatus::ShowQuestion(show_data),
            &[],
        );
        emit_plugin_lifecycle(io, game_id, "onQuestionShown", "SHOW_QUESTION");
    }

    open_answer_window(io, registry, game_ref, game_id, index).await
}

async fn open_answer_window(
    io: &SocketIo,
    registry: &RwLock<GameRegistry>,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    index: usize,
) -> Option<Arc<Notify>> {
    // One lock from opening to sending: manager:adjustTimer moves the deadline of an
    // open question, and the one sent here must not replace its new one.
    let (question, abort) = {
        let (_active, mut game) = loop {
            let deadline = {
                let (active, game) =
                    active_round(registry, game_ref, game_id, index, GamePhase::ShowQuestion)
                        .await?;
                match game.deadline_instant {
                    Some(deadline) if deadline > tokio::time::Instant::now() => deadline,
                    _ => break (active, game),
                }
            };
            wait_in_game(registry, game_id, tokio::time::sleep_until(deadline)).await?;
        };
        let server_now_ms = timing::now_ms();
        game.engine.set_clock_ms(server_now_ms);
        let question = game.engine.current_question().clone();
        let question_ms = i64::from(question.time.max(0)) * 1000;
        let (elapsed_ms, left_ms, extra_ms) = game
            .interrupted_question
            .take()
            .map_or((0, question_ms, 0), |window| {
                (window.elapsed_ms, window.remaining_ms, window.extra_ms)
            });
        let remaining_ms = left_ms.max(question_ms.min(RECONNECT_GRACE.as_millis() as i64));
        game.engine
            .reopen_answers(elapsed_ms, extra_ms + remaining_ms - left_ms)
            .ok()?;
        // A host can skip as soon as this lock is released, before the first tick.
        let abort = game.arm_abort();
        let total_players = game.players.len() as i32;
        let question_start_ms = server_now_ms - elapsed_ms;
        let deadline_ms = server_now_ms + remaining_ms;
        game.deadline_ms = deadline_ms;
        game.question_start_at_server_ms = question_start_ms;
        // Internal tick-loop deadline on tokio's clock (see field doc on
        // `Game::deadline_instant`) — kept in lockstep with `deadline_ms` but
        // computed independently so it tracks tokio's (possibly virtual/paused)
        // time instead of wall-clock `SystemTime`.
        game.deadline_instant =
            Some(tokio::time::Instant::now() + Duration::from_millis(remaining_ms as u64));
        game.last_show_result_data.clear();
        let server_seq = if game.low_latency {
            game.server_seq += 1;
            Some(game.server_seq)
        } else {
            None
        };
        // Shuffle chunks for sentence-builder questions
        let shuffled = if question.r#type.as_ref().map(|t| question_type_wire(t))
            == Some("sentence-builder")
        {
            if let Some(chunks) = &question.chunks {
                let shuffled = payloads::shuffle_chunks_with_guard(chunks.clone());
                game.shuffled_chunks = Some(shuffled.clone());
                Some(shuffled)
            } else {
                None
            }
        } else {
            game.shuffled_chunks = None;
            None
        };
        // Shuffle items for sequencing questions
        let shuffled_items_opt =
            if question.r#type.as_ref().map(|t| question_type_wire(t)) == Some("sequencing") {
                if let Some(items) = &question.items {
                    // Extract item IDs for shuffling
                    let item_ids: Vec<String> = items.iter().map(|item| item.id.clone()).collect();
                    if !item_ids.is_empty() {
                        let shuffled_ids = payloads::shuffle_chunks_with_guard(item_ids);
                        // Map shuffled IDs back to original items
                        let id_to_item: std::collections::HashMap<_, _> = items
                            .iter()
                            .map(|item| (item.id.clone(), item.clone()))
                            .collect();
                        let shuffled: Vec<_> = shuffled_ids
                            .iter()
                            .filter_map(|id| id_to_item.get(id).cloned())
                            .collect();
                        game.shuffled_items = Some(shuffled.clone());
                        Some(shuffled)
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                game.shuffled_items = None;
                None
            };
        let select_data = build_select_answer_data(
            &question,
            total_players,
            server_now_ms,
            question_start_ms,
            deadline_ms,
            server_seq,
            game.engine.current_display_order.clone(),
            shuffled,
            shuffled_items_opt,
        );
        // Before SELECT_ANSWER, so the item buttons are there when answering opens.
        emit_pyramid_player_statuses(io, game_id, &game);
        #[cfg(test)]
        tests::before_open_status(deadline_ms);
        broadcast_open_question(io, &mut game, game_id, select_data);
        #[cfg(test)]
        let _hold = crate::socket::manager::game_flow::HoldAfterRelease::new(game);
        (question, abort)
    };

    let (bot_manager, bots) = {
        let game = game_ref.lock().unwrap();
        let bots: Vec<_> = game
            .players
            .iter()
            .filter(|p| p.is_bot == Some(true))
            .cloned()
            .collect();
        (game.bot_manager.clone(), bots)
    };
    if let Some(bm) = bot_manager {
        if !bots.is_empty() {
            let bm_clone = bm.clone();
            let game_arc = game_ref.clone();
            let io_clone = io.clone();
            let gid = game_id.to_string();
            let question_clone = question.clone();
            tokio::spawn(async move {
                bm_clone
                    .schedule_answers(gid, bots, question_clone, game_arc, io_clone)
                    .await;
            });
        }
    }

    Some(abort)
}

/// Entry point, spawned once by `manager:startGame` after SHOW_START. Runs the
/// pre-Q1 3-2-1 intro, then loops: open question -> per-question cooldown ->
/// reveal -> result dwell -> leaderboard -> leaderboard dwell -> next question
/// (or FINISHED). Every abortable wait here can be cut short by a manager
/// live-control or the all-answered path signalling `Game::signal_abort`.
pub async fn run_game_lifecycle(
    io: SocketIo,
    registry: Arc<RwLock<GameRegistry>>,
    game_id: String,
) {
    // Fresh start: run the 3-2-1 intro, then play from question 0.
    run_lifecycle_from(io, registry, game_id, 0, true).await;
}

/// Shared driver behind BOTH the fresh start (`run_game_lifecycle`: 3-2-1 intro,
/// index 0) and crash-recovery resume (`resume_game_lifecycle`: no intro,
/// restored index). `run_intro` gates the pre-Q1 cooldown; `start_index` is the
/// question the loop opens first. Everything from `open_question` onward is
/// identical for both paths.
async fn run_lifecycle_from(
    io: SocketIo,
    registry: Arc<RwLock<GameRegistry>>,
    game_id: String,
    start_index: usize,
    run_intro: bool,
) {
    let game_ref = {
        let reg = registry.read().await;
        match reg.get_game_by_id(&game_id) {
            Some(g) => g,
            None => return,
        }
    };

    if run_intro {
        // SHOW_START was broadcast by manager:startGame before this lifecycle
        // was spawned. Personalized FlowerBattle status is the next domain
        // event, before START_COOLDOWN opens the question flow.
        {
            let mut game = game_ref.lock().unwrap();
            flower_battle_emit::emit_player_statuses(&io, &game_id, &mut game);
        }

        // Pre-Q1 3-2-1 intro (node: game:startCooldown then cooldown.start(3)).
        io.to(game_id.clone())
            .emit(constants::game::START_COOLDOWN, &())
            .ok();
        let intro_abort = { game_ref.lock().unwrap().arm_abort() };
        let io_intro = io.clone();
        let gid_intro = game_id.clone();
        run_cooldown(INTRO_COOLDOWN_SECS, intro_abort, move |count| {
            io_intro
                .to(gid_intro.clone())
                .emit(constants::game::COOLDOWN, &count)
                .ok();
        })
        .await;
    }

    let mut index = start_index;

    loop {
        // A restart found the time already up: no new answers, straight to the
        // reveal. Give the devices time to come back and see it.
        let (time_was_up, restored) = {
            let mut game = game_ref.lock().unwrap();
            let time_was_up = game.engine.phase == GamePhase::SelectAnswer;
            let restored = time_was_up || game.interrupted_question.is_some();
            // Only a reopened question inherits pending players from the snapshot.
            if !restored {
                game.window_participants = None;
            }
            (time_was_up, restored)
        };
        let abort = if time_was_up {
            let abort = game_ref.lock().unwrap().arm_abort();
            let _ = tokio::time::timeout(RECONNECT_GRACE, abort.notified()).await;
            abort
        } else if let Some(abort) = open_question(&io, &registry, &game_ref, &game_id, index).await
        {
            abort
        } else {
            return;
        };

        // Per-question SELECT_ANSWER cooldown — the server clock driving the
        // countdown UI. Resolves at 0 (timeout) OR early via signal_abort
        // (manager:skipQuestion / manager:revealAnswer / all-answered).
        // FIX L105: use the signal armed with the answer window, including any pending click.
        let seconds = { game_ref.lock().unwrap().engine.current_question().time };
        let game_ref_cooldown = game_ref.clone();
        let reconnect_until = tokio::time::Instant::now() + RECONNECT_GRACE;
        let io_tick = io.clone();
        let gid_tick = game_id.clone();
        run_cooldown_with_deadline(
            seconds,
            abort,
            move |count| {
                io_tick
                    .to(gid_tick.clone())
                    .emit(constants::game::COOLDOWN, &count)
                    .ok();
            },
            move || {
                // Drive the tick loop off tokio's clock (`Game::remaining_answer_secs`),
                // NOT wall-clock `SystemTime`/`deadline_ms`: under `tokio::time::pause()`
                // (the whole test suite) `SystemTime::now()` never advances even as
                // virtual time does, so a wall-clock remaining-time computation here
                // would desync from the tick interval and the loop would spin/hang.
                // `deadline_ms` stays wall-clock — it's only for the client-facing
                // `answer_deadline_at_server_ms` payload field.
                let mut game = game_ref_cooldown.lock().unwrap();
                // Recheck once even if a missing device never sends another event.
                if game.window_participants.is_some()
                    && game.selected_modes.experience_mode
                        == Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb)
                    && tokio::time::Instant::now() >= reconnect_until
                {
                    game.window_participants = None;
                    super::items::maybe_advance_pyramid(&game);
                }
                game.remaining_answer_secs()
            },
        )
        .await;

        game_ref.lock().unwrap().close_answer_window();

        {
            let bm = game_ref.lock().unwrap().bot_manager.clone();
            if let Some(bm) = bm {
                bm.cancel_pending(None).await;
            }
        }

        // FlowerBattle: evaluate open power-up/target votes BEFORE reveal
        // (L-04: after vote-loop wait, before reveal). Non-FLB is a no-op.
        flower_battle_tick::resolve_votes_before_reveal(&io, &game_ref, &game_id).await;
        // For either kind of restart, growth uses the roster at window close.
        if !restored {
            // Without a restart, whoever is connected at the reveal counts.
            game_ref.lock().unwrap().window_participants = None;
        }

        // Reveal now — safe to call regardless of WHY the wait ended (timeout,
        // skip, revealAnswer, all-answered): engine.reveal() is phase-guarded,
        // so a reveal already performed by a racing path is a silent no-op.
        // Reconnects that join from here through `after_reveal_tick` receive
        // answers_locked first and wait for the authoritative post-tick room
        // resolution instead of projecting the pre-growth ShowResult state.
        let result_resolution_window = begin_result_resolution_window(&game_id);
        info!("Question cooldown resolved: gameId={}, revealing", game_id);
        // FIX #9 (last-question showLeaderboard race): the RESULT-dwell abort is
        // armed under the same lock that flips the phase to ShowResult. The
        // broadcast of SHOW_RESULT/SHOW_RESPONSES follows. A manager:showLeaderboard
        // firing anywhere in that window calls `request_abort(ShowResult)` — which
        // now matches the phase — and its `signal_abort()` must land on THIS Notify.
        // Arming AFTER the reveal left `cooldown_abort` pointing at the
        // already-resolved SELECT_ANSWER Notify (no waiter), so the `notify_one`
        // was swallowed and the fresh dwell Notify never got it — the (manual-mode,
        // 3600s) result dwell then hung forever on the last question. Notify buffers
        // one permit, so a click landing before the dwell awaits still wakes it.
        // Arming BEFORE it is wrong too: skip, revealAnswer and a last answer
        // still see SelectAnswer then, and their permit would end the result at once.
        let abort_result =
            perform_reveal_and_broadcast(game_ref.clone(), game_id.clone(), io.clone(), true).await;

        // Touch activity on reveal (phase transition)
        {
            game_ref.lock().unwrap().touch();
        }

        // Early-finish hook (generic ModeOutcome — coordination for #884 Pyramid
        // and #892 DeepSea; flower-specific growth/win lives in flower_battle_tick).
        // AFTER perform_reveal_and_broadcast, BEFORE result dwell / leaderboard.
        // Order (WP-958F-R): player SHOW_RESULT + manager SHOW_RESPONSES/answers_locked
        // already emitted; tick mutates Growth/Sun/Offers/Victory + player status;
        // then resolution from post-tick state. If tick finishes, game_complete is
        // final (finish path) — do not emit resolution after.
        // Early-finish hook: mode-specific outcome check
        // FlowerBattle returns true = already finished; DeepSea/others return false = continue normal flow
        let game_mode = {
            let g = game_ref.lock().unwrap();
            g.selected_modes.experience_mode
        };

        let should_finish = match game_mode {
            Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle) => {
                flower_battle_tick::after_reveal_tick(&io, &game_ref, &game_id, Some(&registry))
                    .await
            }
            Some(razzoozle_protocol::game::ExperienceMode::DeepSeaEscape) => {
                deep_sea_tick::after_reveal_tick(&io, &game_ref, &game_id, Some(&registry)).await
            }
            _ => false,
        };

        if should_finish {
            result_resolution_window.complete();
            return;
        }
        // Resolve confidence wagers (WP conf-1). Votes collected during SELECT_ANSWER phase.
        // Confidence delta applied to pyramid_confidence_points; step recalc includes it.
        if game_mode == Some(ExperienceMode::PyramidClimb) {
            let mut game = game_ref.lock().unwrap();
            crate::socket::manager::game_flow::pyramid_confidence::resolve_pyramid_confidence(
                &mut game,
            );
            // Evaluate pyramid item grants and respawn (WP W2-A/W2-B, R-1 through R-7).
            let grant_events =
                crate::socket::manager::game_flow::pyramid_items::evaluate_pyramid_item_grants(
                    &mut game,
                );
            if !grant_events.is_empty() {
                emit_pyramid_item_grants(&io, &game_id, &game, &grant_events);
            }
        }

        // The first resolution already includes the wager and item grants.
        emit_post_reveal_resolution(&io, &game_ref, &game_id);
        result_resolution_window.complete();

        let classic = matches!(game_mode, None | Some(ExperienceMode::Classic));
        let Some(abort) = show_round_leaderboard(
            &io,
            &registry,
            &game_ref,
            &game_id,
            index,
            classic,
            abort_result,
        )
        .await
        else {
            return;
        };
        let Some(next) = advance_from_leaderboard(
            &io,
            &registry,
            &game_ref,
            &game_id,
            index,
            classic.then_some(abort),
        )
        .await
        else {
            return;
        };
        index = next;
    }
}

async fn show_round_leaderboard(
    io: &SocketIo,
    registry: &RwLock<GameRegistry>,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    index: usize,
    classic: bool,
    abort_result: Arc<Notify>,
) -> Option<Arc<Notify>> {
    // SHOW_ROUND_RECAP: per-round awards screen (manager-only), one per round except the last.
    // Inserted between RESULT dwell and SHOW_LEADERBOARD, executed only if temp_round_recap
    // is populated (done by reveal_helpers). After recap dwell, temp_round_recap is cleared.
    let should_show_recap = {
        let game = game_ref.lock().unwrap();
        let is_last_round =
            game.engine.current_question_index + 1 == game.engine.quiz.questions.len();
        PER_ROUND_RECAP_ENABLED
            && !is_last_round
            && game.temp_round_recap.is_some()
            && !game.temp_round_recap.as_ref().unwrap().is_empty()
    };

    if should_show_recap {
        // Set phase to ShowRoundRecap and emit to manager (+ experience mirror).
        // The abort for the recap dwell is armed under the same lock: a late
        // click on the result screen would otherwise end the recap unseen.
        let abort_recap = {
            let (_active, mut game) = dwell_in_round(
                registry,
                game_ref,
                game_id,
                index,
                GamePhase::ShowResult,
                abort_result.clone(),
                RESULT_DWELL_SECS,
            )
            .await?;
            let abort = game.arm_abort();
            game.engine.phase = GamePhase::ShowRoundRecap;
            game.last_show_result_data.clear();
            game.last_show_result_data.clear();
            let recap_data = game.temp_round_recap.clone().unwrap_or_default();
            drop(game);

            send_status_to_manager(
                io,
                game_ref,
                game_id,
                &GameStatus::ShowRoundRecap(ShowRoundRecapData {
                    round_recap: recap_data,
                }),
            );
            abort
        };

        // WP-H gap 5: do NOT clear temp_round_recap here. Node's showLeaderboard()
        // still reads ctx.tempRoundRecap on the SECOND call (after the round-recap
        // diversion) to attach it to SHOW_LEADERBOARD (leaderboard-flow.ts:249-251),
        // only clearing it AFTER that emit (line 256). Clearing it here made it
        // None by the time the SHOW_LEADERBOARD block below reads it, so the
        // manager's leaderboard screen never carried roundRecap.
        {
            let (_active, mut game) = dwell_in_round(
                registry,
                game_ref,
                game_id,
                index,
                GamePhase::ShowRoundRecap,
                abort_recap,
                RESULT_DWELL_SECS,
            )
            .await?;
            // Transition phase back to ShowResult so leaderboard_view() can proceed normally
            game.engine.phase = GamePhase::ShowResult;
        }
    }

    // Leaderboard-Notify unter demselben Lock wie den phase-flip armen (L105-Race:
    // ein request_abort der phase==ShowLeaderboard sieht, landet garantiert auf DIESEM
    // Notify, ein verspaeteter Klick auf den Ergebnisbildschirm nie).
    let (abort_leaderboard, leaderboard_result, phase_after_leaderboard) = {
        let (_active, mut game) = if should_show_recap {
            active_round(registry, game_ref, game_id, index, GamePhase::ShowResult).await?
        } else {
            dwell_in_round(
                registry,
                game_ref,
                game_id,
                index,
                GamePhase::ShowResult,
                abort_result,
                RESULT_DWELL_SECS,
            )
            .await?
        };
        let abort = game.arm_abort();
        let result = game.engine.leaderboard_view();
        let phase = game.engine.phase;
        (abort, result, phase)
    };
    let leaderboard_data = match leaderboard_result {
        Ok(data) => data,
        Err(e) => {
            // Already advanced/finished via another path (e.g. manager:abortQuiz) — stop,
            // but LOUDLY: a silent return here is exactly what made past driver deaths
            // invisible in the logs.
            warn!(
                "Lifecycle stopping before leaderboard: gameId={}, err={}",
                game_id, e
            );
            return None;
        }
    };

    // Last round: leaderboard_view() (engine/state.rs) already transitioned
    // straight to FINISHED (mirrors round-manager.ts showLeaderboard()
    // skipping the intermediate SHOW_LEADERBOARD screen on the last
    // question). Persist result and stop — no leaderboard dwell,
    // no next_or_finish() call (which would reject: phase is no longer
    // ShowLeaderboard).
    if phase_after_leaderboard == GamePhase::Finished {
        flower_battle_tick::finish_once(io, game_ref, game_id, Some(registry)).await;
        return None;
    }

    // Emit SHOW_LEADERBOARD to manager socket only
    // Augment payload with auto_advance_ms and round_recap from Game state
    let (auto_advance_ms, round_recap_opt, team_standings) = {
        let game = game_ref.lock().unwrap();
        let auto_ms = if classic && game.auto_mode {
            Some(LEADERBOARD_DWELL_SECS * 1000)
        } else {
            None
        };
        let recap = game.temp_round_recap.clone();
        (auto_ms, recap, payloads::team_standings(&game))
    };

    let augmented_leaderboard_data = razzoozle_protocol::status::ShowLeaderboardData {
        old_leaderboard: leaderboard_data.old_leaderboard,
        leaderboard: leaderboard_data.leaderboard,
        team_standings,
        auto_advance_ms,
        round_recap: round_recap_opt,
    };

    send_status_to_manager(
        io,
        game_ref,
        game_id,
        &GameStatus::ShowLeaderboard(augmented_leaderboard_data),
    );
    emit_plugin_lifecycle(io, game_id, "onLeaderboard", "SHOW_LEADERBOARD");
    // Node parity (leaderboard-flow.ts:256): tempRoundRecap is cleared only
    // AFTER SHOW_LEADERBOARD has consumed it, so the round-recap dwell above
    // (which runs BEFORE this point) never sees it stale.
    game_ref.lock().unwrap().temp_round_recap = None;
    Some(abort_leaderboard)
}

async fn advance_from_leaderboard(
    io: &SocketIo,
    registry: &RwLock<GameRegistry>,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    index: usize,
    abort: Option<Arc<Notify>>,
) -> Option<usize> {
    let next_phase = {
        let (_active, mut game) = if let Some(abort) = abort {
            dwell_in_round(
                registry,
                game_ref,
                game_id,
                index,
                GamePhase::ShowLeaderboard,
                abort,
                LEADERBOARD_DWELL_SECS,
            )
            .await?
        } else {
            active_round(
                registry,
                game_ref,
                game_id,
                index,
                GamePhase::ShowLeaderboard,
            )
            .await?
        };
        game.engine
            .next_or_finish()
            .map(|phase| (phase, game.engine.current_question_index))
    };
    match next_phase {
        Ok((GamePhase::Finished, _)) => {
            flower_battle_tick::finish_once(io, game_ref, game_id, Some(registry)).await;
            None
        }
        Ok((GamePhase::ShowQuestion, index)) => Some(index),
        Ok((phase, _)) => {
            warn!(
                "Lifecycle stopping: next_or_finish returned unexpected phase {:?} for gameId={}",
                phase, game_id
            );
            None
        }
        Err(error) => {
            warn!(
                "Lifecycle stopping: next_or_finish rejected for gameId={}: {}",
                game_id, error
            );
            None
        }
    }
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub(crate) struct PendingGameResult {
    pub(crate) game_id: String,
    // This UUID is also the share capability. The game ID is sent to players.
    #[serde(default = "uuid::Uuid::new_v4")]
    result_id: uuid::Uuid,
    quiz_id: String,
    subject: String,
    date: chrono::DateTime<chrono::Utc>,
    players: serde_json::Value,
    questions: serde_json::Value,
    recap: Option<serde_json::Value>,
    owner_user_id: Option<i64>,
}

impl PendingGameResult {
    pub(crate) fn from_game(game: &Game) -> Self {
        let standings = game.engine.sorted_leaderboard();
        let ranks =
            razzoozle_engine::scoring::competition_ranks(standings.iter().map(|p| p.points));
        let players: Vec<_> = standings
            .iter()
            .zip(ranks)
            .map(
                |(player, rank)| razzoozle_protocol::results_display::GameResultPlayer {
                    username: player.username.clone(),
                    points: player.points,
                    rank,
                },
            )
            .collect();
        let (recap, questions) = payloads::build_recap_and_questions(&game.engine);
        Self {
            game_id: game.game_id.clone(),
            result_id: uuid::Uuid::new_v4(),
            quiz_id: game.quiz_id.clone(),
            subject: game.engine.quiz.subject.clone(),
            date: chrono::Utc::now(),
            players: serde_json::json!(players),
            questions,
            recap,
            owner_user_id: game.owner_user_id,
        }
    }

    pub(crate) async fn persist(&self, pool: &Option<sqlx::PgPool>) -> Result<(), String> {
        let result_id = self.result_id.to_string();
        let result = db::insert_result(
            pool,
            &result_id,
            Some(&self.quiz_id),
            &self.subject,
            self.date,
            &self.players,
            Some(&self.questions),
            self.recap.as_ref(),
            self.owner_user_id,
        )
        .await;
        match result {
            Ok(_) => Ok(()),
            Err(error) => {
                // An earlier attempt can have committed before its snapshot was acknowledged.
                if db::get_result_by_id(pool, &result_id, None).await.is_some() {
                    Ok(())
                } else {
                    Err(error)
                }
            }
        }
    }
}

const RESULT_SAVE_RETRY: Duration = Duration::from_secs(1);
const RESULT_SAVE_DEADLINE: Duration = Duration::from_secs(5);

async fn save_finished_result(registry: &RwLock<GameRegistry>, game_id: &str) {
    let save = async {
        while let Err(error) = crate::state::snapshot::save_finale_snapshot(registry).await {
            warn!("Finale waits for the result to be saved: gameId={game_id}: {error}");
            if registry.read().await.get_game_by_id(game_id).is_none() {
                return;
            }
            tokio::time::sleep(RESULT_SAVE_RETRY).await;
        }
    };
    if tokio::time::timeout(RESULT_SAVE_DEADLINE, save)
        .await
        .is_err()
    {
        warn!(
            "Finale snapshot deadline exceeded; publishing with result still pending: gameId={game_id}"
        );
    }
}

/// Save the result, then broadcast the finale. Reached from both FINISHED sites in
/// the loop (leaderboard_view on the last round, and next_or_finish) and from
/// `resume_game_lifecycle` when a restart landed post-reveal on the last
/// question. Assumes `engine.phase == Finished` and the leaderboard order is
/// already settled in `engine.players`.
///
/// Callers should prefer [`flower_battle_tick::finish_once`] so double-reveal /
/// retry never re-broadcasts (WP #933 idempotency).
pub(crate) async fn finish_and_broadcast(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    registry: Option<&RwLock<GameRegistry>>,
) {
    finish_with(io, game_ref, game_id, registry, || {}).await;
}

async fn finish_with(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    registry: Option<&RwLock<GameRegistry>>,
    before_broadcast: impl FnOnce(),
) {
    {
        let mut game = game_ref.lock().unwrap();
        if game.finish_broadcast_done {
            return;
        }
        game.engine.phase = GamePhase::Finished;
    }
    // Saved while the broadcast is still pending, so a restart repeats it. The
    // snapshot worker moves the saved result to the database.
    if let Some(registry) = registry {
        save_finished_result(registry, game_id).await;
        let registry = registry.read().await;
        // Removal and RESET hold the registry write guard. Keep the read guard
        // through the synchronous emit so RESET cannot overtake the finale.
        if registry
            .get_game_by_id(game_id)
            .is_some_and(|current| Arc::ptr_eq(&current, game_ref))
        {
            broadcast_finale(io, game_ref, game_id, before_broadcast);
        }
    } else {
        broadcast_finale(io, game_ref, game_id, before_broadcast);
    }
}

/// Broadcast FINISHED to the manager and every player (personalized rank + own
/// recap), at most once per game. The caller has saved the result. One lock
/// covers the marker, FINISHED and the results projection, so a snapshot sees
/// either all of them or none.
fn broadcast_finale(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    before_broadcast: impl FnOnce(),
) {
    let mut game = game_ref.lock().unwrap();
    if game.finish_broadcast_done {
        warn!("Finale skipped (already done): gameId={}", game_id);
        return;
    }
    game.finish_broadcast_done = true;
    before_broadcast();
    if let Some(completed) = flower_battle_emit::completed_payload(&game) {
        io.to(game_id.to_string())
            .emit(constants::flower_battle::GAME_COMPLETED, &completed)
            .ok();
        flower_battle_emit::emit_flb_snapshot(io, game_id, &game);
        flower_battle_emit::emit_player_statuses(io, game_id, &mut game);
    }

    info!("Game finished: gameId={}", game_id);
    let (recap, _) = payloads::build_recap_and_questions(&game.engine);
    let finished = payloads::build_finished_data(&game, recap);

    // Personalized FINISHED: send to manager with rank: None, then per-player with personalized rank.
    // Also mirrors GameComplete experience to the display room (works without manager socket).
    send_locked_status_to_manager(io, &mut game, game_id, &GameStatus::Finished(finished));

    // Send each connected human player personalized FINISHED followed by the
    // same safe terminal projection the display received, with playerRank set.
    for player in &game.players {
        let Some((personalized_status, terminal_transition)) =
            build_player_finale_replay(&game, &player.client_id)
        else {
            continue;
        };
        if let Ok(sid) = player.id.parse() {
            if let Some(sock) = io.get_socket(sid) {
                sock.emit(constants::game::STATUS, &personalized_status)
                    .ok();
                sock.emit(constants::experience::TRANSITION, &terminal_transition)
                    .ok();
            }
        }
    }
    emit_plugin_lifecycle(io, game_id, "onGameEnd", "FINISHED");
}

/// Crash-recovery entry point (BLOCKER #12): re-spawn the per-game lifecycle for
/// a game restored from a snapshot mid-flight, so a mid-question restart (every
/// CD deploy) doesn't brick it. Unlike a naive `run_game_lifecycle` respawn
/// (which restarts from the 3-2-1 intro at question 0), this uses the
/// snapshot-derived `ResumePlan` to resume at the RIGHT question — see
/// `resume_plan_from_snapshot` for the pre-/post-reveal classification.
pub async fn resume_game_lifecycle(
    io: SocketIo,
    registry: Arc<RwLock<GameRegistry>>,
    plan: crate::state::snapshot::ResumePlan,
) {
    let Some(game_ref) = registry.read().await.get_game_by_id(&plan.game_id) else {
        return;
    };
    if plan.finish_now {
        // Post-reveal on the last question, or finished without a broadcast on
        // record: the game is effectively over — drive straight to FINISHED
        // instead of re-opening/double-counting it.
        {
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::Finished;
        }
        info!(
            "Resuming restored game straight to FINISHED (post-reveal on last question): gameId={}",
            plan.game_id
        );
        flower_battle_tick::finish_once(&io, &game_ref, &plan.game_id, Some(&registry)).await;
        return;
    }

    let (phase, abort, classic) = {
        let game = game_ref.lock().unwrap();
        (
            game.engine.phase,
            game.cooldown_abort.clone(),
            matches!(
                game.selected_modes.experience_mode,
                None | Some(ExperienceMode::Classic)
            ),
        )
    };
    let mut index = plan.start_index;
    if let Some(abort) = abort {
        let leaderboard_abort = match phase {
            GamePhase::ShowResult => {
                let Some(abort) = show_round_leaderboard(
                    &io,
                    &registry,
                    &game_ref,
                    &plan.game_id,
                    index,
                    classic,
                    abort,
                )
                .await
                else {
                    return;
                };
                classic.then_some(abort)
            }
            GamePhase::ShowLeaderboard => Some(abort),
            _ => return,
        };
        let Some(next) = advance_from_leaderboard(
            &io,
            &registry,
            &game_ref,
            &plan.game_id,
            index,
            leaderboard_abort,
        )
        .await
        else {
            return;
        };
        index = next;
    }

    info!(
        "Resuming restored game lifecycle: gameId={}, startIndex={}",
        plan.game_id, index
    );
    run_lifecycle_from(io, registry, plan.game_id, index, false).await;
}

#[cfg(test)]
mod tests;
