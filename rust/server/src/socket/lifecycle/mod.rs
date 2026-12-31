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
use razzoozle_engine::chunks::shuffle_chunks_with_guard;
use razzoozle_engine::flower_battle::VoteKind;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::{EndScreen, ExperienceMode, GameUpdateQuestion};
use razzoozle_protocol::quizz::Question;
use razzoozle_protocol::status::{
    FinishedData, GameStatus, SelectAnswerData, ShowPreparedData, ShowRoundRecapData,
};
use socketioxide::SocketIo;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::{Notify, RwLock, RwLockReadGuard};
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
use pyramid_items_emit::emit_pyramid_player_statuses;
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
// Keep the same open/closed marker across snapshots, without a client deadline.
const UNTIMED_WINDOW_SECS: i64 = 315_360_000;

fn vote_time_left(game: &Game, kind: VoteKind) -> Option<Duration> {
    let end = game
        .flower_battle_votes
        .values()
        .filter(|vote| vote.kind == kind)
        .map(|vote| vote.deadline_ms)
        .max()?;
    Some(Duration::from_millis(
        end.saturating_sub(timing::now_ms()).max(0) as u64,
    ))
}

/// Removal closes the channel and wakes any countdown, dwell or vote.
async fn wait_in_game<T>(
    game_ref: &Arc<Mutex<Game>>,
    wait: impl std::future::Future<Output = T>,
) -> Option<T> {
    let mut removed = game_ref
        .lock()
        .unwrap()
        .removal_signal
        .as_ref()?
        .subscribe();
    tokio::select! {
        biased;
        _ = removed.changed() => None,
        result = wait => Some(result),
    }
}

/// Keep this guard through the transition and its emits. Removal takes the
/// registry write lock before the game lock.
async fn registered_game<'a>(
    registry: &'a RwLock<GameRegistry>,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
) -> Option<RwLockReadGuard<'a, GameRegistry>> {
    let registry = registry.read().await;
    Arc::ptr_eq(&registry.get_game_by_id(game_id)?, game_ref).then_some(registry)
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
            let registry = registered_game(registry, game_ref, game_id).await?;
            let game = game_ref.lock().unwrap();
            if game.engine.phase != phase || game.engine.current_question_index != index {
                return None;
            }
            if !game.paused {
                return Some((registry, game));
            }
        }
        wait_in_game(game_ref, wake).await?;
    }
}

/// Keep the phase and auto mode under the same lock as the transition.
async fn dwell_in_round<'a>(
    io: &SocketIo,
    registry: &'a RwLock<GameRegistry>,
    game_ref: &'a Arc<Mutex<Game>>,
    game_id: &str,
    index: usize,
    (phase, auto_secs): (GamePhase, i32),
    abort: Arc<Notify>,
) -> Option<(
    tokio::sync::RwLockReadGuard<'a, GameRegistry>,
    std::sync::MutexGuard<'a, Game>,
)> {
    loop {
        let manual = wait_in_game(
            game_ref,
            dwell_auto_or_manual(io, game_ref, auto_secs, abort.clone()),
        )
        .await?;
        let (active, mut game) = active_round(registry, game_ref, game_id, index, phase).await?;
        if manual
            || (game.auto_mode
                && game
                    .auto_deadline
                    .is_some_and(|end| end <= tokio::time::Instant::now()))
        {
            game.auto_deadline = None;
            game.auto_wait = None;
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
    let active = registered_game(registry, game_ref, game_id).await?;
    let show_data = {
        let mut game = game_ref.lock().unwrap();
        // Fresh question → clear per-round confidence votes/outcomes (WP conf-1).
        // Cumulative pyramid_confidence_points persist for the session.
        if game.interrupted_question.is_none() {
            crate::socket::manager::game_flow::pyramid_confidence::begin_confidence_round(
                &mut game,
            );
        }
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
    drop(active);

    wait_in_game(
        game_ref,
        tokio::time::sleep(Duration::from_secs(PREPARED_DWELL_SECS)),
    )
    .await?;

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
            wait_in_game(game_ref, tokio::time::sleep_until(deadline)).await?;
        };
        let server_now_ms = timing::now_ms();
        game.engine.set_clock_ms(server_now_ms);
        let question = game.engine.current_question().clone();
        let question_ms = i64::from(question.time.max(0)) * 1000;
        if game.interrupted_question.is_none() {
            game.engine.answer_time_adjustment_secs = 0;
        }
        let (elapsed_ms, left_ms, extra_ms) = game
            .interrupted_question
            .take()
            .map_or((0, question_ms, 0), |window| {
                (window.elapsed_ms, window.remaining_ms, window.extra_ms)
            });
        let (remaining_ms, extra_ms) = if game.selected_modes.time_limit_enabled() {
            let remaining = left_ms.max(question_ms.min(RECONNECT_GRACE.as_millis() as i64));
            (remaining, extra_ms + remaining - left_ms)
        } else {
            (UNTIMED_WINDOW_SECS * 1000, 0)
        };
        game.engine.reopen_answers(elapsed_ms, extra_ms).ok()?;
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
                let shuffled = shuffle_chunks_with_guard(chunks, &mut rand::thread_rng());
                game.shuffled_chunks = Some(shuffled.clone());
                Some(shuffled)
            } else {
                None
            }
        } else {
            game.shuffled_chunks = None;
            None
        };
        let shuffled_items_opt =
            if question.r#type == Some(razzoozle_protocol::quizz::QuestionType::Sequencing) {
                question.items.as_deref().map(|items| {
                    crate::http::solo::shuffled_sequencing_items(game_id, index, items)
                })
            } else {
                None
            };
        game.shuffled_items = shuffled_items_opt.clone();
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

    let _active = registered_game(registry, game_ref, game_id).await?;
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
    let emit_cooldown = |count| {
        let game = game_ref.lock().unwrap();
        if game.removal_signal.is_some() {
            io.to(game_id.clone())
                .emit(constants::game::COOLDOWN, &count)
                .ok();
        }
    };

    if run_intro {
        // SHOW_START was broadcast by manager:startGame before this lifecycle
        // was spawned. Personalized FlowerBattle status is the next domain
        // event, before START_COOLDOWN opens the question flow.
        let intro_abort = {
            let Some(_active) = registered_game(&registry, &game_ref, &game_id).await else {
                return;
            };
            let mut game = game_ref.lock().unwrap();
            flower_battle_emit::emit_player_statuses(&io, &game_id, &mut game);

            // Pre-Q1 3-2-1 intro (node: game:startCooldown then cooldown.start(3)).
            io.to(game_id.clone())
                .emit(constants::game::START_COOLDOWN, &())
                .ok();
            game.arm_abort()
        };
        if wait_in_game(
            &game_ref,
            run_cooldown(INTRO_COOLDOWN_SECS, intro_abort, emit_cooldown),
        )
        .await
        .is_none()
        {
            return;
        }
    }

    let mut index = start_index;

    loop {
        // A restart found the time already up: no new answers, straight to the
        // reveal. Give the devices time to come back and see it.
        let (time_was_up, restored) = {
            let Some(_active) = registered_game(&registry, &game_ref, &game_id).await else {
                return;
            };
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
            let (abort, wait) = {
                let mut game = game_ref.lock().unwrap();
                // A restored target vote keeps its own deadline. If it ran out
                // before the restart, the devices still get time to reconnect.
                let wait = vote_time_left(&game, VoteKind::Target)
                    .filter(|left| !left.is_zero())
                    .unwrap_or(RECONNECT_GRACE);
                (game.arm_abort(), wait)
            };
            if wait_in_game(&game_ref, tokio::time::timeout(wait, abort.notified()))
                .await
                .is_none()
            {
                return;
            }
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
        let (seconds, timed) = {
            let game = game_ref.lock().unwrap();
            (
                game.engine.current_question().time,
                game.selected_modes.time_limit_enabled(),
            )
        };
        let reconnect_until = tokio::time::Instant::now() + RECONNECT_GRACE;
        let cooldown = run_cooldown_with_deadline(seconds, abort.clone(), emit_cooldown, || {
            // Drive the tick loop off tokio's clock (`Game::remaining_answer_secs`),
            // NOT wall-clock `SystemTime`/`deadline_ms`: under `tokio::time::pause()`
            // (the whole test suite) `SystemTime::now()` never advances even as
            // virtual time does, so a wall-clock remaining-time computation here
            // would desync from the tick interval and the loop would spin/hang.
            // `deadline_ms` stays wall-clock — it's only for the client-facing
            // `answer_deadline_at_server_ms` payload field.
            let mut game = game_ref.lock().unwrap();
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
        });
        let wait = async {
            if timed {
                cooldown.await;
            } else if !time_was_up {
                // A closed snapshot has already waited for reconnects above.
                abort.notified().await;
            }
        };
        if wait_in_game(&game_ref, wait).await.is_none() {
            return;
        }

        let bot_manager = {
            let Some(_active) = registered_game(&registry, &game_ref, &game_id).await else {
                return;
            };
            let mut game = game_ref.lock().unwrap();
            game.close_answer_window();
            game.bot_manager.clone()
        };
        if let Some(bm) = bot_manager {
            bm.cancel_pending(None).await;
        }

        // FlowerBattle: evaluate open power-up/target votes BEFORE reveal
        // (L-04: after vote-loop wait, before reveal). Non-FLB is a no-op.
        flower_battle_tick::resolve_votes_before_reveal(&io, &game_ref, &game_id).await;

        let Some(active) = registered_game(&registry, &game_ref, &game_id).await else {
            return;
        };
        // For either kind of restart, growth uses the roster at window close.
        if !restored {
            // Without a restart, whoever is connected at the reveal counts.
            game_ref.lock().unwrap().window_participants = None;
        }
        // Reveal now — safe to call regardless of WHY the wait ended (timeout,
        // skip, revealAnswer, all-answered): engine.reveal() is phase-guarded,
        // so a reveal already performed by a racing path is a silent no-op.
        // Reconnects that join from here through the mode scoring receive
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

        let game_mode = game_ref.lock().unwrap().selected_modes.experience_mode;
        drop(active);

        if game_mode == Some(ExperienceMode::DeepSeaEscape)
            && deep_sea_tick::after_reveal_tick(&io, &game_ref, &game_id, Some(&registry)).await
        {
            result_resolution_window.complete();
            return;
        }
        // The first resolution already includes the wager and item grants.
        {
            let Some(_active) = registered_game(&registry, &game_ref, &game_id).await else {
                return;
            };
            emit_post_reveal_resolution(&io, &game_ref, &game_id);
        }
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
    let should_show_recap = {
        let game = game_ref.lock().unwrap();
        classic && game.selected_modes.round_recap == Some(true)
    };

    if should_show_recap {
        let (abort_recap, recap_secs) = {
            let (_active, mut game) = dwell_in_round(
                io,
                registry,
                game_ref,
                game_id,
                index,
                (GamePhase::ShowResult, RESULT_DWELL_SECS),
                abort_result.clone(),
            )
            .await?;
            let abort = game.arm_abort();
            game.engine.phase = GamePhase::ShowRoundRecap;
            game.display_recap = None;
            let recap_data = game.temp_round_recap.clone().unwrap_or_default();
            // Four seconds per card and two for the cue, plus time for the host's command.
            let recap_secs = recap_data.len().min(3) as i32 * 4 + 3;
            send_locked_status_to_manager(
                io,
                &mut game,
                game_id,
                &GameStatus::ShowRoundRecap(ShowRoundRecapData {
                    round_recap: recap_data,
                    round: Some(index + 1),
                }),
            );
            (abort, recap_secs)
        };

        // WP-H gap 5: do NOT clear temp_round_recap here. Node's showLeaderboard()
        // still reads ctx.tempRoundRecap on the SECOND call (after the round-recap
        // diversion) to attach it to SHOW_LEADERBOARD (leaderboard-flow.ts:249-251),
        // only clearing it AFTER that emit (line 256). Clearing it here made it
        // None by the time the SHOW_LEADERBOARD block below reads it, so the
        // manager's leaderboard screen never carried roundRecap.
        {
            let (_active, mut game) = dwell_in_round(
                io,
                registry,
                game_ref,
                game_id,
                index,
                (GamePhase::ShowRoundRecap, recap_secs),
                abort_recap,
            )
            .await?;
            // Transition phase back to ShowResult so leaderboard_view() can proceed normally
            game.engine.phase = GamePhase::ShowResult;
            game.display_recap = None;
        }
    }

    // Leaderboard-Notify unter demselben Lock wie den phase-flip armen (L105-Race:
    // ein request_abort der phase==ShowLeaderboard sieht, landet garantiert auf DIESEM
    // Notify, ein verspaeteter Klick auf den Ergebnisbildschirm nie).
    let (active, abort_leaderboard, leaderboard_result, phase_after_leaderboard) = {
        let (active, mut game) = if should_show_recap {
            active_round(registry, game_ref, game_id, index, GamePhase::ShowResult).await?
        } else {
            dwell_in_round(
                io,
                registry,
                game_ref,
                game_id,
                index,
                (GamePhase::ShowResult, RESULT_DWELL_SECS),
                abort_result,
            )
            .await?
        };
        let abort = game.arm_abort();
        let result = game.engine.leaderboard_view();
        let phase = game.engine.phase;
        (active, abort, result, phase)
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
        drop(active);
        finish_and_broadcast(io, game_ref, game_id, Some(registry)).await;
        return None;
    }

    // Emit SHOW_LEADERBOARD to manager socket only
    // Augment payload with auto_advance_ms, round_recap and view from Game state
    let (auto_advance_ms, round_recap_opt, team_standings, view) = {
        let game = game_ref.lock().unwrap();
        let auto_ms = if classic && game.auto_mode {
            Some(LEADERBOARD_DWELL_SECS * 1000)
        } else {
            None
        };
        let recap = game.temp_round_recap.clone();
        (
            auto_ms,
            recap,
            payloads::team_standings(&game),
            game.selected_modes.leaderboard_mode(),
        )
    };

    let augmented_leaderboard_data = razzoozle_protocol::status::ShowLeaderboardData {
        old_leaderboard: leaderboard_data.old_leaderboard,
        leaderboard: leaderboard_data.leaderboard,
        view: Some(view),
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
                io,
                registry,
                game_ref,
                game_id,
                index,
                (GamePhase::ShowLeaderboard, LEADERBOARD_DWELL_SECS),
                abort,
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
            finish_and_broadcast(io, game_ref, game_id, Some(registry)).await;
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
    pub(crate) result_id: uuid::Uuid,
    quiz_id: String,
    subject: String,
    date: chrono::DateTime<chrono::Utc>,
    players: serde_json::Value,
    questions: serde_json::Value,
    recap: Option<serde_json::Value>,
    pub(crate) owner_user_id: Option<i64>,
}

impl PendingGameResult {
    pub(crate) fn from_game(game: &Game, end_reason: Option<&str>) -> Self {
        let standings = payloads::final_standings(game);
        let ranks =
            razzoozle_engine::scoring::competition_ranks(standings.iter().map(|p| p.points));
        let players: Vec<_> = standings
            .iter()
            .zip(ranks)
            .map(
                |(player, rank)| razzoozle_protocol::results_display::GameResultPlayer {
                    username: player.username.clone(),
                    player_id: game
                        .engine
                        .result_player_ids
                        .get(&player.client_id)
                        .cloned(),
                    points: player.points,
                    rank,
                },
            )
            .collect();
        let (mut recap, questions) = payloads::build_recap_and_questions(&game.engine, true);
        if let Some(reason) = end_reason {
            recap.get_or_insert_with(|| serde_json::json!({"superlatives": []}))["endReason"] =
                reason.into();
        }
        let mut result = Self {
            game_id: game.game_id.clone(),
            result_id: uuid::Uuid::new_v4(),
            quiz_id: game.quiz_id.clone(),
            subject: game.engine.quiz.subject.clone(),
            date: chrono::Utc::now(),
            players: serde_json::json!(players),
            questions,
            recap,
            owner_user_id: game.owner_user_id,
        };
        result.fill_flower_battle_standings(game);
        result
    }

    pub(crate) fn fill_flower_battle_standings(&mut self, game: &Game) {
        if flower_battle_emit::is_flower_battle(game)
            && self
                .recap
                .as_ref()
                .is_none_or(|recap| recap.get("flowerBattleStandings").is_none())
        {
            self.recap
                .get_or_insert_with(|| serde_json::json!({"superlatives": []}))
                ["flowerBattleStandings"] =
                serde_json::json!(flower_battle_tick::final_team_standings(game));
        }
    }

    pub(crate) fn visible_to(&self, me: Option<i64>) -> bool {
        me.is_none() || self.owner_user_id == me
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
/// `resume_game_lifecycle` when a restart landed after the final question was scored
/// or while the finale was pending.
/// The leaderboard order is already settled in `engine.players`.
///
/// The broadcast guard also covers a double reveal or a retry.
pub(crate) async fn finish_and_broadcast(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    registry: Option<&RwLock<GameRegistry>>,
) {
    finish_with(io, game_ref, game_id, registry, false, || {}).await;
}

async fn finish_with(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    registry: Option<&RwLock<GameRegistry>>,
    deep_sea_failed: bool,
    before_broadcast: impl FnOnce(),
) {
    let (study, quiz_id) = {
        let mut game = game_ref.lock().unwrap();
        if game.finish_broadcast_done {
            return;
        }
        game.deep_sea_failed |= deep_sea_failed;
        if flower_battle_emit::is_flower_battle(&game)
            && game.flower_battle_winner_team_ids.is_none()
        {
            let standings = flower_battle_tick::final_team_standings(&game);
            flower_battle_tick::resolve_winners(&mut game, &standings);
        }
        game.engine.phase = GamePhase::Finished;
        (game.finale_study.clone(), game.quiz_id.clone())
    };
    // Saved while the broadcast is still pending, so a restart repeats it. The
    // snapshot worker moves the saved result to the database.
    if let Some(registry) = registry {
        study
            .get_or_init(|| crate::http::solo::FinaleStudy::load(registry, &quiz_id))
            .await;
        save_finished_result(registry, game_id).await;
        // Removal and RESET hold the registry write guard. Keep the read guard
        // through the synchronous emit so RESET cannot overtake the finale.
        if let Some(_active) = registered_game(registry, game_ref, game_id).await {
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
        if game.selected_modes.end_screen == Some(EndScreen::Private) {
            let display_room = format!("display:{game_id}");
            io.to(display_room.clone())
                .emit(constants::flower_battle::GAME_COMPLETED, &completed)
                .ok();
            if let Ok(sid) = game.manager_socket_id.parse() {
                if let Some(mgr) = io.get_socket(sid) {
                    if !super::status_emit::socket_was_in_display_room(&mgr, &display_room) {
                        mgr.emit(constants::flower_battle::GAME_COMPLETED, &completed)
                            .ok();
                    }
                }
            }
        } else {
            io.to(game_id.to_string())
                .emit(constants::flower_battle::GAME_COMPLETED, &completed)
                .ok();
            flower_battle_emit::emit_flb_snapshot(io, game_id, &game);
            flower_battle_emit::emit_player_statuses(io, game_id, &mut game);
        }
    }

    info!("Game finished: gameId={}", game_id);
    let (recap, _) = payloads::build_recap_and_questions(&game.engine, false);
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
        info!(
            "Resuming restored game straight to FINISHED: gameId={}",
            plan.game_id
        );
        finish_and_broadcast(&io, &game_ref, &plan.game_id, Some(&registry)).await;
        return;
    }

    let (phase, abort, classic, powerup_left) = {
        let game = game_ref.lock().unwrap();
        (
            game.engine.phase,
            game.cooldown_abort.clone(),
            matches!(
                game.selected_modes.experience_mode,
                None | Some(ExperienceMode::Classic)
            ),
            if game.engine.current_question_index < plan.start_index
                || matches!(
                    game.last_manager_status,
                    Some((razzoozle_protocol::status::Status::ShowPrepared, _))
                )
            {
                vote_time_left(&game, VoteKind::Powerup)
            } else {
                None
            },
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
    } else if let Some(left) = powerup_left {
        // A post-reveal restart skips the result dwell. SHOW_PREPARED still
        // allows voting, but SHOW_QUESTION closes the dialog on every device.
        let prepared = Duration::from_secs(PREPARED_DWELL_SECS);
        if left > prepared {
            tokio::time::sleep(left - prepared).await;
        }
    }

    info!(
        "Resuming restored game lifecycle: gameId={}, startIndex={}",
        plan.game_id, index
    );
    run_lifecycle_from(io, registry, plan.game_id, index, false).await;
}

#[cfg(test)]
mod tests;
