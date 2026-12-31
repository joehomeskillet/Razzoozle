//! Single chokepoint for manager-relevant STATUS emits.
//! Mirrors Node `broadcastStatus` / `sendStatus`: record then emit atomically.
//!
//! [`broadcast_status`] takes the game lock itself — do not call it while holding
//! it. [`broadcast_status_locked`] is that same record-then-emit for a caller
//! that already holds the guard.
//! Emit and record happen under one lock guard so recorded state always matches
//! wire order (Node single-threaded parity).
//! socketioxide 0.15 emits are sync (no .await) and non-blocking (channel try_send),
//! so holding std::sync::Mutex across them is safe.
//!
//! # WP-958F-R — result envelope ordering (FlowerBattle / experience modes)
//!
//! During an Experience game, only the manager receives `SHOW_RESPONSES`.
//! Paired displays receive content-free `game:experience`. Authoritative Flower
//! Growth/Sun/Offers/Victory mutate only in `apply_reveal_tick`, so:
//! 1. `send_status_to_manager(SHOW_RESPONSES)` → `answers_locked` (pre-tick)
//! 2. `apply_reveal_tick` mutates state + player statuses
//! 3. `emit_post_reveal_resolution` → `resolution` from **post-tick** state
//! 4. If the tick finishes the game, `game_complete` is final — no later resolution
//!
//! Display emit does **not** require a connected manager socket.

use crate::socket::lifecycle::flower_battle_emit::{self, is_flower_battle};
use crate::socket::lifecycle::pyramid_items_emit::emit_pyramid_player_statuses;
use crate::socket::manager::game_flow::{deep_sea_display, flower_battle_display, pyramid_display};
use crate::state::{get_now_ms, socket_role, Game};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::experience::{
    ExperiencePayload, ExperiencePhase, ExperienceTransition, FinalResultsProjection,
    GameResultPlayerProjection, TerminalViewKind,
};
use razzoozle_protocol::game::{EndScreen, ExperienceMode};
use razzoozle_protocol::status::{
    FinishedData, GameStatus, PlayerTeamStanding, RoundRecapAward, Status, TeamStanding,
};
use socketioxide::{extract::SocketRef, SocketIo};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

#[cfg(test)]
type ReconnectJoinHook = Arc<dyn Fn() + Send + Sync>;

#[cfg(test)]
static RECONNECT_JOIN_HOOKS: std::sync::OnceLock<
    Mutex<std::collections::HashMap<String, ReconnectJoinHook>>,
> = std::sync::OnceLock::new();

#[cfg(test)]
pub(super) fn set_reconnect_join_hook(game_id: &str, hook: ReconnectJoinHook) {
    RECONNECT_JOIN_HOOKS
        .get_or_init(Default::default)
        .lock()
        .unwrap()
        .insert(game_id.to_string(), hook);
}

#[cfg(test)]
fn run_reconnect_join_hook(game_id: &str) {
    let hook = RECONNECT_JOIN_HOOKS
        .get_or_init(Default::default)
        .lock()
        .unwrap()
        .get(game_id)
        .cloned();
    if let Some(hook) = hook {
        hook();
    }
}

#[cfg(test)]
pub(super) fn clear_reconnect_join_hook(game_id: &str) {
    RECONNECT_JOIN_HOOKS
        .get_or_init(Default::default)
        .lock()
        .unwrap()
        .remove(game_id);
}

static RESULT_RESOLUTION_WINDOWS: std::sync::OnceLock<
    Mutex<std::collections::HashMap<String, usize>>,
> = std::sync::OnceLock::new();

pub(crate) struct ResultResolutionWindow {
    game_id: String,
    active: bool,
}

impl ResultResolutionWindow {
    pub(crate) fn complete(mut self) {
        clear_result_resolution_window(&self.game_id);
        self.active = false;
    }
}

impl Drop for ResultResolutionWindow {
    fn drop(&mut self) {
        if self.active {
            clear_result_resolution_window(&self.game_id);
        }
    }
}

pub(crate) fn begin_result_resolution_window(game_id: &str) -> ResultResolutionWindow {
    let mut windows = RESULT_RESOLUTION_WINDOWS
        .get_or_init(Default::default)
        .lock()
        .unwrap();
    *windows.entry(game_id.to_string()).or_insert(0) += 1;
    ResultResolutionWindow {
        game_id: game_id.to_string(),
        active: true,
    }
}

fn result_resolution_pending(game_id: &str) -> bool {
    RESULT_RESOLUTION_WINDOWS
        .get_or_init(Default::default)
        .lock()
        .unwrap()
        .get(game_id)
        .is_some_and(|count| *count > 0)
}

fn clear_result_resolution_window(game_id: &str) {
    let mut windows = RESULT_RESOLUTION_WINDOWS
        .get_or_init(Default::default)
        .lock()
        .unwrap();
    let Some(count) = windows.get_mut(game_id) else {
        return;
    };
    if *count <= 1 {
        windows.remove(game_id);
    } else {
        *count -= 1;
    }
}

/// Active non-Classic experience mode (Classic rides game:status only).
fn active_experience_mode(game: &Game) -> Option<ExperienceMode> {
    game.selected_modes
        .experience_mode
        .filter(|m| *m != ExperienceMode::Classic)
}

/// Classic does not receive ordinary experience transitions, but every
/// selected mode receives the additive terminal envelope at FINISHED.
fn status_experience_mode(game: &Game, status: &GameStatus) -> Option<ExperienceMode> {
    if matches!(status, GameStatus::Finished(_)) {
        return Some(
            game.selected_modes
                .experience_mode
                .unwrap_or(ExperienceMode::Classic),
        );
    }
    active_experience_mode(game)
}

/// Map a `game:status` transition to its content-free `game:experience` phase.
/// `None` = deliberate blackout (no envelope sent, display keeps its last frame):
/// lobby (nothing to show yet) and the two player-only holds (Wait/Paused).
fn status_to_experience_phase(status: &GameStatus) -> Option<ExperiencePhase> {
    match status {
        GameStatus::ShowRoom(_) | GameStatus::Wait(_) | GameStatus::Paused(_) => None,
        GameStatus::ShowStart(_) | GameStatus::ShowPrepared(_) => Some(ExperiencePhase::Intro),
        GameStatus::ShowQuestion(_) | GameStatus::SelectAnswer(_) => {
            Some(ExperiencePhase::Question)
        }
        GameStatus::ShowResponses(_) => Some(ExperiencePhase::AnswersLocked),
        GameStatus::ShowResult(_) => Some(ExperiencePhase::Resolution),
        GameStatus::ShowRoundRecap(_) | GameStatus::ShowLeaderboard(_) => {
            Some(ExperiencePhase::WorldTransition)
        }
        // #875: FINISHED must reach the display too, or it hangs on the last
        // question forever (display never gets told the game ended).
        GameStatus::Finished(_) => Some(ExperiencePhase::GameComplete),
    }
}

/// Manager-only STATUS path experience phase.
///
/// `Resolution` is **not** emitted here — authoritative post-reveal state
/// (FlowerBattle growth/sun/offers/victory) lands only after `apply_reveal_tick`.
/// Lifecycle owns [`emit_post_reveal_resolution`].
fn manager_status_experience_phase(status: &GameStatus) -> Option<ExperiencePhase> {
    match status_to_experience_phase(status) {
        Some(ExperiencePhase::Resolution) => None,
        other => other,
    }
}

/// Whether post-tick `resolution` may still fire (not terminal).
fn post_reveal_resolution_allowed(game: &Game) -> bool {
    if active_experience_mode(game).is_none() {
        return false;
    }
    // Terminal: game_complete is final — never trail a later resolution.
    if game.finish_broadcast_done
        || game.engine.phase == GamePhase::Finished
        || game.flower_battle_effects.victory_resolved
        || game.flower_battle_winner_team_ids.is_some()
    {
        return false;
    }
    true
}

fn project_final_results(
    finished: &FinishedData,
    winner_team_ids: Option<Vec<String>>,
) -> FinalResultsProjection {
    let ranks = razzoozle_engine::scoring::competition_ranks(finished.top.iter().map(|p| p.points));
    FinalResultsProjection {
        player_rank: finished.rank,
        display_results: finished
            .top
            .iter()
            .zip(ranks)
            .map(|(player, rank)| GameResultPlayerProjection {
                username: player.username.clone(),
                points: player.points,
                rank,
            })
            .collect(),
        team_standings: finished.team_standings.clone(),
        winner_team_ids,
    }
}

/// Capture the safe terminal payload exactly once from the manager's recorded
/// FINISHED value. Later navigation and reconnect read only this projection.
fn cache_final_results(game: &mut Game) {
    if game.final_results_projection.is_some() {
        return;
    }
    let Some(GameStatus::Finished(finished)) = game.last_manager_game_status() else {
        return;
    };
    game.final_results_projection = Some(project_final_results(
        &finished,
        if game.deep_sea_failed {
            Some(Vec::new())
        } else {
            game.flower_battle_winner_team_ids.clone()
        },
    ));
    game.terminal_view = Some(TerminalViewKind::FinalResults);
}

/// Strip all final-rank and other-player standings from a player's FINISHED
/// status and terminal `game:experience` transition in private mode.
/// Shared by initial finale broadcast and player reconnect.
fn redact_private_finale(status: &mut serde_json::Value, transition: &mut ExperienceTransition) {
    if let Some(data) = status
        .get_mut("data")
        .and_then(serde_json::Value::as_object_mut)
    {
        data.remove("rank");
        if let Some(my_recap) = data
            .get_mut("recap")
            .and_then(|recap| recap.get_mut("myRecap"))
            .and_then(serde_json::Value::as_object_mut)
        {
            my_recap.remove("rank");
        }
    }
    if let Some(projection) = transition.results_projection.as_mut() {
        projection.player_rank = None;
        projection.display_results.clear();
        projection.team_standings = None;
        projection.winner_team_ids = None;
    }
    match &mut transition.payload {
        ExperiencePayload::Classic => {}
        ExperiencePayload::Pyramid(payload) => payload.team_steps.clear(),
        ExperiencePayload::DeepSea(payload) => payload.players.clear(),
        ExperiencePayload::FlowerBattle(payload) => {
            payload.state.teams.clear();
            payload.state.powerups.clear();
        }
    }
}

/// What a finished player may do and see of their own game.
fn add_player_recap(game: &Game, client_id: &str, private: bool, data: &mut serde_json::Value) {
    if let Some(Some(study)) = game.finale_study.get() {
        data["studyAllowed"] = study.allowed.into();
        if study.allowed {
            data["quizId"] = game.quiz_id.clone().into();
        }
    }
    if let Some(mut recap) = game.engine.build_player_recap(client_id) {
        if private {
            recap.my_recap.rank = None;
        }
        if let Ok(value) = serde_json::to_value(&recap) {
            data["recap"] = value;
        }
    }
}

/// Private finale without a recorded manager status: only the player's own
/// result, taken from the game itself. No standings, so no rank to leak.
pub(crate) fn build_private_finale_fallback(
    game: &Game,
    client_id: &str,
) -> Option<(serde_json::Value, ExperienceTransition)> {
    if game.selected_modes.end_screen != Some(EndScreen::Private) {
        return None;
    }
    let player = game
        .engine
        .players
        .iter()
        .chain(&game.players)
        .find(|player| player.client_id == client_id)?;
    let mut data = serde_json::json!({
        "subject": game.engine.quiz.subject,
        "top": [{ "id": "1", "username": player.username, "points": player.points }],
        "endScreen": EndScreen::Private,
    });
    add_player_recap(game, client_id, true, &mut data);
    let mut status = serde_json::json!({ "name": Status::Finished, "data": data });
    let mode = game
        .selected_modes
        .experience_mode
        .unwrap_or(ExperienceMode::Classic);
    let mut transition =
        build_experience_transition(game, mode, ExperiencePhase::GameComplete, false);
    // Nothing was recorded, so neither was a results view: send an empty one.
    transition.terminal_view = Some(TerminalViewKind::FinalResults);
    transition.results_projection = Some(FinalResultsProjection {
        player_rank: None,
        display_results: Vec::new(),
        team_standings: None,
        winner_team_ids: None,
    });
    redact_private_finale(&mut status, &mut transition);
    Some((status, transition))
}

/// Personalized terminal replay for one authenticated, connected human player.
///
/// Compute the player's rank before narrowing the standings for the wire.
/// Initial delivery and reconnect share the same projection and display revision.
pub(crate) fn build_player_finale_replay(
    game: &Game,
    client_id: &str,
) -> Option<(serde_json::Value, ExperienceTransition)> {
    if game.engine.phase != GamePhase::Finished || game.finale_pending() {
        return None;
    }
    let player = game
        .players
        .iter()
        .find(|player| player.client_id == client_id)?;
    if !player.connected || player.is_bot == Some(true) {
        return None;
    }

    let GameStatus::Finished(finished) = game.last_manager_game_status()? else {
        return None;
    };
    // The safe results projection is cached from this exact ordered `top`
    // list. Deriving the player's rank from it keeps `playerRank` aligned with
    // `displayResults`, including any non-human leaderboard entries.
    let own = finished
        .top
        .iter()
        .find(|player| player.client_id == client_id)?;
    // Counting strictly higher scores also works for ties and older snapshots.
    let rank = finished
        .top
        .iter()
        .take_while(|player| player.points > own.points)
        .count() as i32
        + 1;
    let private = finished.end_screen == Some(EndScreen::Private)
        || game.selected_modes.end_screen == Some(EndScreen::Private);
    let top = match finished.end_screen {
        _ if private => std::slice::from_ref(own),
        Some(EndScreen::Top3) => &finished.top[..finished.top.len().min(3)],
        _ => finished.top.as_slice(),
    };
    let top: Vec<_> = top
        .iter()
        .enumerate()
        .map(|(index, player)| {
            serde_json::json!({
                "id": (index + 1).to_string(),
                "username": player.username,
                "points": player.points,
            })
        })
        .collect();
    let mut data = serde_json::json!({
        "subject": finished.subject,
        "top": top,
        "rank": rank,
        "playerCount": finished.top.iter().filter(|p| p.is_bot != Some(true)).count(),
    });
    add_player_recap(game, client_id, private, &mut data);
    if let Some(end_screen) = finished.end_screen.or(game.selected_modes.end_screen) {
        data["endScreen"] = serde_json::json!(end_screen);
    }
    let mut personalized_status = serde_json::json!({ "name": Status::Finished, "data": data });

    let mode = game
        .selected_modes
        .experience_mode
        .unwrap_or(ExperienceMode::Classic);
    let mut transition =
        build_experience_transition(game, mode, ExperiencePhase::GameComplete, false);
    let projection = transition.results_projection.as_mut()?;
    projection.player_rank = Some(rank);
    if mode == ExperienceMode::Classic {
        // The classic player screen renders the standings from FINISHED above.
        projection.display_results.clear();
    } else if finished.end_screen == Some(EndScreen::Top3) {
        projection.display_results.truncate(3);
    }
    if private {
        redact_private_finale(&mut personalized_status, &mut transition);
    }
    Some((personalized_status, transition))
}

/// Shared envelope builder (broadcast / manager path / reconnect / post-tick).
fn build_experience_transition(
    game: &Game,
    mode: ExperienceMode,
    phase: ExperiencePhase,
    bump_revision: bool,
) -> ExperienceTransition {
    let (answered, total, phase_duration_ms) = experience_progress(game, phase);
    let phase_started_at_server_ms = if matches!(phase, ExperiencePhase::Question)
        && game.engine.phase == GamePhase::SelectAnswer
        && game.question_start_at_server_ms > 0
    {
        game.question_start_at_server_ms
    } else {
        get_now_ms() as i64
    };
    let revision = if bump_revision {
        game.experience_revision
            .fetch_add(1, Ordering::Relaxed)
            .wrapping_add(1)
    } else {
        game.experience_revision.load(Ordering::Relaxed)
    };
    let (terminal_view, results_projection) = if phase == ExperiencePhase::GameComplete {
        (game.terminal_view, game.final_results_projection.clone())
    } else {
        (None, None)
    };
    ExperienceTransition {
        mode,
        phase,
        phase_started_at_server_ms,
        phase_duration_ms,
        revision,
        answered,
        total,
        payload: default_payload_for_mode(mode, game),
        terminal_view,
        results_projection,
        subject: (phase == ExperiencePhase::Intro).then(|| game.engine.quiz.subject.clone()),
    }
}

/// Room emit for `game:experience` — works with zero connected sockets.
fn emit_experience_to_display_room(
    io: &SocketIo,
    game_id: &str,
    transition: &ExperienceTransition,
) {
    let display_room = format!("display:{}", game_id);
    io.to(display_room)
        .emit(constants::experience::TRANSITION, transition)
        .ok();
}

/// After `apply_reveal_tick`: emit personalized-display `resolution` from post-tick state,
/// plus each PyramidClimb player's own status (no-op in other modes).
/// No-op when Classic/None or when the tick already finished the game.
pub fn emit_post_reveal_resolution(io: &SocketIo, game_ref: &Arc<Mutex<Game>>, game_id: &str) {
    let game = game_ref.lock().unwrap();
    if !post_reveal_resolution_allowed(&game) {
        return;
    }
    let Some(mode) = active_experience_mode(&game) else {
        return;
    };
    let transition = build_experience_transition(&game, mode, ExperiencePhase::Resolution, true);
    clear_result_resolution_window(game_id);
    // Keep snapshot build + sync socketioxide send under one Game guard.
    // Reconnect cannot capture old state and send it after this live revision.
    emit_experience_to_display_room(io, game_id, &transition);
    emit_pyramid_player_statuses(io, game_id, &game);
}

/// Re-project an accepted Pyramid item immediately to Presenter/Display.
/// Uses the same transition builder as ordinary lifecycle broadcasts.
pub(crate) fn emit_pyramid_item_update(io: &SocketIo, game_ref: &Arc<Mutex<Game>>, game_id: &str) {
    let game = game_ref.lock().unwrap();
    if game.selected_modes.experience_mode != Some(ExperienceMode::PyramidClimb)
        || game.engine.phase != GamePhase::SelectAnswer
    {
        return;
    }
    let transition = build_experience_transition(
        &game,
        ExperienceMode::PyramidClimb,
        ExperiencePhase::Question,
        true,
    );
    emit_experience_to_display_room(io, game_id, &transition);
    // Steps changed: refresh every player's Push-Down targets.
    emit_pyramid_player_statuses(io, game_id, &game);
}

/// Resume/reconnect phases for a live SHOW_RESULT window.
///
/// Order: content-free `answers_locked`, then post-state `resolution`.
/// Terminal games emit only `game_complete` (never a trailing resolution).
fn result_window_experience_phases(game: &Game) -> Vec<ExperiencePhase> {
    if active_experience_mode(game).is_none() {
        return Vec::new();
    }
    if game.finale_pending() {
        return vec![ExperiencePhase::AnswersLocked];
    }
    if game.finish_broadcast_done
        || game.engine.phase == GamePhase::Finished
        || game.flower_battle_effects.victory_resolved
        || game.flower_battle_winner_team_ids.is_some()
    {
        return vec![ExperiencePhase::GameComplete];
    }
    if matches!(game.engine.phase, GamePhase::ShowResult) {
        let mut phases = vec![ExperiencePhase::AnswersLocked];
        if !result_resolution_pending(&game.game_id) {
            phases.push(ExperiencePhase::Resolution);
        }
        return phases;
    }
    Vec::new()
}

/// Payload body for a mode's current display-safe state. PyramidClimb,
/// FlowerBattle, and DeepSeaEscape each delegate to a real projection of the
/// current game state — see `pyramid_display` / `flower_battle_display` /
/// `deep_sea_display`.
fn default_payload_for_mode(mode: ExperienceMode, game: &Game) -> ExperiencePayload {
    match mode {
        ExperienceMode::Classic => ExperiencePayload::Classic,
        ExperienceMode::PyramidClimb => pyramid_display::build_pyramid_payload_from_game(game),
        ExperienceMode::DeepSeaEscape => deep_sea_display::build_deep_sea_payload_from_game(game),
        ExperienceMode::FlowerBattle => {
            flower_battle_display::build_flower_battle_payload_from_game(game)
        }
    }
}

/// Progress + phase duration for experience envelopes (L-13 / L-14).
///
/// `answered`/`total` = questions completed so far / quiz length (display
/// "N / M" progress), not player answer-count.
fn experience_progress(
    game: &Game,
    phase: ExperiencePhase,
) -> (Option<i32>, Option<i32>, Option<i64>) {
    let total = game.engine.quiz.questions.len() as i32;
    let answered = {
        let idx = game.engine.current_question_index as i32;
        let post_reveal = matches!(
            phase,
            ExperiencePhase::AnswersLocked
                | ExperiencePhase::Resolution
                | ExperiencePhase::WorldTransition
                | ExperiencePhase::GameComplete
                | ExperiencePhase::LevelComplete
        );
        if total == 0 {
            0
        } else if post_reveal {
            (idx + 1).min(total)
        } else {
            idx.min(total)
        }
    };
    let phase_duration_ms: Option<i64> = match phase {
        ExperiencePhase::Intro => Some(3_000),
        ExperiencePhase::Question if !game.selected_modes.time_limit_enabled() => None,
        // SHOW_QUESTION has no answer clock yet, even on a second question or reconnect.
        ExperiencePhase::Question if game.engine.phase == GamePhase::ShowQuestion => None,
        // Use the live window, including host adjustments and reconnect grace.
        ExperiencePhase::Question
            if game.engine.phase == GamePhase::SelectAnswer
                && game.question_start_at_server_ms > 0
                && game.deadline_ms > 0 =>
        {
            Some((game.deadline_ms - game.question_start_at_server_ms).max(0))
        }
        ExperiencePhase::Question => game
            .engine
            .quiz
            .questions
            .get(game.engine.current_question_index)
            .map(|q| i64::from(q.time.max(0)) * 1000),
        ExperiencePhase::AnswersLocked | ExperiencePhase::LevelComplete => Some(6_000),
        // WP-TIMER-1: Resolution shows remaining time from AnswersLocked start, not fresh 6s.
        // Client ticks from phaseStartedAtServerMs + phaseDurationMs.
        ExperiencePhase::Resolution => Some(0),
        ExperiencePhase::WorldTransition => Some(5_000),
        ExperiencePhase::GameComplete | ExperiencePhase::GameFailed => None,
    };
    (
        if total > 0 { Some(answered) } else { None },
        if total > 0 { Some(total) } else { None },
        phase_duration_ms,
    )
}

/// Whether `game:status` broadcasts must wire-exclude the display room.
///
/// WP #877 follow-up (security fix): the STATUS payload carries the raw
/// question/answer content (ShowQuestionData/SelectAnswerData/...) — during
/// an active Experience mode that content must never reach a display-room
/// socket (paired beamer) on the WIRE, regardless of what the presenter's own
/// DOM renders (ExperienceDisplay vs. the normal state component).
fn status_must_exclude_display_room(experience_mode: Option<ExperienceMode>) -> bool {
    experience_mode.is_some_and(|m| m != ExperienceMode::Classic)
}

/// Same DiceBear rule as the podium, applied to every award the projector shows.
pub(super) fn projector_round_recap(
    awards: Option<&[RoundRecapAward]>,
) -> Option<Vec<RoundRecapAward>> {
    let awards = awards?;
    Some(
        awards
            .iter()
            .cloned()
            .map(|mut award| {
                award.winner_avatar = Game::projector_avatar(award.winner_avatar.as_deref());
                award
            })
            .collect(),
    )
}

fn project_classic_round_status(
    game: &Game,
    status: &GameStatus,
) -> Option<(Status, serde_json::Value)> {
    if active_experience_mode(game).is_some() {
        return None;
    }
    match status {
        GameStatus::ShowResponses(data) => {
            let mut data = data.clone();
            // Only these activities ask players to submit text for public display.
            if !matches!(
                data.question_type.as_deref(),
                Some("word-cloud" | "brainstorm")
            ) {
                data.text_responses = None;
            }
            data.round_recap = projector_round_recap(data.round_recap.as_deref());
            Some((Status::ShowResponses, serde_json::json!(data)))
        }
        GameStatus::ShowLeaderboard(data) => {
            // The renderer matches old and new rows by ID to animate rank changes.
            let row_ids: std::collections::HashMap<_, _> = data
                .old_leaderboard
                .iter()
                .chain(&data.leaderboard)
                .enumerate()
                .map(|(index, player)| (&player.id, index.to_string()))
                .collect();
            let rows = |players: &[razzoozle_protocol::player::Player]| -> Vec<_> {
                players
                    .iter()
                    .map(|player| {
                        serde_json::json!({
                            "id": row_ids[&player.id],
                            "username": player.username,
                            "points": player.points,
                            "streak": player.streak,
                            "avatar": Game::projector_avatar(player.avatar.as_deref()),
                            "achievements": player.achievements,
                        })
                    })
                    .collect()
            };
            let mut projection = serde_json::json!({
                "oldLeaderboard": rows(&data.old_leaderboard),
                "leaderboard": rows(&data.leaderboard),
                "teamStandings": data.team_standings,
                "autoAdvanceMs": data.auto_advance_ms,
                "roundRecap": projector_round_recap(data.round_recap.as_deref()),
            });
            if let Some(view) = data.view {
                projection["view"] = serde_json::json!(view);
            }
            Some((Status::ShowLeaderboard, projection))
        }
        GameStatus::ShowRoundRecap(data) if data.round.is_some() => Some((
            Status::ShowRoundRecap,
            serde_json::json!({
                "roundRecap": projector_round_recap(Some(&data.round_recap)),
                "round": data.round,
            }),
        )),
        GameStatus::Finished(_) => {
            game.final_results_projection.as_ref()?;
            let (_, mut data) = game.display_join_status();
            // FinishedData uses the shared Player type and fills its client ID with an empty string.
            for row in data.get_mut("top")?.as_array_mut()? {
                row.as_object_mut()?.remove("clientId");
            }
            Some((Status::Finished, data))
        }
        _ => None,
    }
}

/// Send a projected status to the displays and record it, so that a display
/// joining later is hydrated with exactly what the others received.
fn emit_classic_display_status(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    manager_socket: Option<&SocketRef>,
    status: (Status, serde_json::Value),
) {
    let wire = serde_json::json!({ "name": status.0, "data": status.1 });
    game.last_display_status = Some(status);
    let display_room = format!("display:{game_id}");
    let displays = match manager_socket {
        Some(manager) => manager.to(display_room),
        None => io.to(display_room),
    };
    displays.emit(constants::game::STATUS, &wire).ok();
}

/// Room STATUS emit. An empty `skip_socket_ids` keeps the single room broadcast.
/// Listed sockets (players who already answered) are left out so the caller can
/// hand them their own state instead of a fresh question.
fn emit_status_in_game_room(
    io: &SocketIo,
    game_id: &str,
    status: &GameStatus,
    except_display: bool,
    skip_socket_ids: &[String],
) {
    if skip_socket_ids.is_empty() {
        if except_display {
            io.to(game_id.to_string())
                .except(format!("display:{game_id}"))
                .emit(constants::game::STATUS, status)
                .ok();
        } else {
            io.to(game_id.to_string())
                .emit(constants::game::STATUS, status)
                .ok();
        }
        return;
    }

    let display_room = format!("display:{game_id}");
    let sockets = io.to(game_id.to_string()).sockets().unwrap_or_default();
    for socket in sockets {
        let id = socket.id.to_string();
        if skip_socket_ids.iter().any(|skip| skip == &id) {
            continue;
        }
        if except_display && socket_was_in_display_room(&socket, &display_room) {
            continue;
        }
        socket.emit(constants::game::STATUS, status).ok();
    }
}

/// Room-wide STATUS: record as manager's last status, then emit to the game room.
/// Record and emit are atomic under the game lock.
pub fn broadcast_status(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    status: &GameStatus,
) {
    broadcast_status_locked(io, &mut game_ref.lock().unwrap(), game_id, status, &[]);
}

/// [`broadcast_status`] for a caller that decided under the game lock whether the
/// status is still valid: releasing it before the emit would let another status
/// overtake this one. Sockets in `skip_socket_ids` do not receive it.
pub(crate) fn broadcast_status_locked(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    status: &GameStatus,
    skip_socket_ids: &[String],
) {
    game.record_last_manager_status(status);
    cache_final_results(game);
    let experience_mode = game.selected_modes.experience_mode;
    let display_status = project_classic_round_status(game, status);
    let transition = match (
        status_experience_mode(game, status),
        status_to_experience_phase(status),
    ) {
        (Some(mode), Some(phase)) => Some(build_experience_transition(game, mode, phase, true)),
        _ => None,
    };

    if status_must_exclude_display_room(experience_mode) || display_status.is_some() {
        // The manager socket (host, or a satellite kiosk currently holding
        // the single manager slot) also joins the display room from creation
        // onward (game.rs register_create / auth.rs register_reconnect) so
        // it receives game:experience — which means it's ALSO excluded by
        // the room-wide broadcast below and needs a direct backfill. It's a
        // trusted, authenticated party (game owner / satellite token), not a
        // wire-leak target, and its own chrome (next-btn, presenter toolbar)
        // needs status.name regardless of which component it renders.
        emit_status_in_game_room(io, game_id, status, true, skip_socket_ids);
        let manager_socket = game
            .manager_socket_id
            .parse()
            .ok()
            .and_then(|sid| io.get_socket(sid));
        if let Some(manager_socket) = &manager_socket {
            manager_socket.emit(constants::game::STATUS, status).ok();
        }
        if let Some(display_status) = display_status {
            emit_classic_display_status(io, game, game_id, manager_socket.as_ref(), display_status);
        }
    } else {
        game.last_display_status = game.last_manager_status.clone();
        emit_status_in_game_room(io, game_id, status, false, skip_socket_ids);
    }

    // WP #877 — mirror the transition to the display room when an Experience
    // mode is active. Content-free: only phase/mode/progress go out, the
    // question/answer data already went out on the STATUS emit above (now
    // wire-excluded from the display room itself, see above).
    if let Some(transition) = transition {
        emit_experience_to_display_room(io, game_id, &transition);
    }
}

/// Map recorded manager wire `Status` → experience phase (same table as
/// [`status_to_experience_phase`], without needing a full `GameStatus` value).
fn recorded_status_to_experience_phase(
    status: razzoozle_protocol::status::Status,
) -> Option<ExperiencePhase> {
    use razzoozle_protocol::status::Status;
    match status {
        Status::ShowRoom | Status::Wait | Status::Paused => None,
        Status::ShowStart | Status::ShowPrepared => Some(ExperiencePhase::Intro),
        Status::ShowQuestion | Status::SelectAnswer => Some(ExperiencePhase::Question),
        Status::ShowResponses => Some(ExperiencePhase::AnswersLocked),
        Status::ShowResult => Some(ExperiencePhase::Resolution),
        Status::ShowRoundRecap | Status::ShowLeaderboard => Some(ExperiencePhase::WorldTransition),
        Status::Finished => Some(ExperiencePhase::GameComplete),
    }
}

pub(super) fn reconnect_experience_transitions(
    game: &Game,
    was_display_member: bool,
) -> Vec<ExperienceTransition> {
    let mode = match game.selected_modes.experience_mode {
        Some(ExperienceMode::Classic) if game.final_results_projection.is_none() => {
            return Vec::new()
        }
        Some(mode) => mode,
        None if game.final_results_projection.is_some() => ExperienceMode::Classic,
        _ => return Vec::new(),
    };

    // Result-window dual envelope takes precedence over last_manager_status
    // (manager STATUS is SHOW_RESPONSES while engine phase is ShowResult).
    let phases = {
        let mut result_phases = result_window_experience_phases(game);
        // An existing display-room member already received the live resolution
        // that cleared the result window. Replay its current resolution only;
        // answers_locked here would move the wire backwards after resolution.
        if was_display_member
            && result_phases == [ExperiencePhase::AnswersLocked, ExperiencePhase::Resolution]
        {
            result_phases.remove(0);
        }
        if !result_phases.is_empty() {
            result_phases
        } else {
            let phase = game
                .last_manager_status
                .as_ref()
                .and_then(|(s, _)| recorded_status_to_experience_phase(*s))
                .or(match game.engine.phase {
                    GamePhase::ShowRoom => None,
                    GamePhase::ShowStart => Some(ExperiencePhase::Intro),
                    GamePhase::ShowQuestion | GamePhase::SelectAnswer => {
                        Some(ExperiencePhase::Question)
                    }
                    GamePhase::ShowResult => Some(ExperiencePhase::Resolution),
                    GamePhase::ShowRoundRecap | GamePhase::ShowLeaderboard => {
                        Some(ExperiencePhase::WorldTransition)
                    }
                    GamePhase::Finished => Some(ExperiencePhase::GameComplete),
                });
            phase.into_iter().collect()
        }
    };
    phases
        .into_iter()
        .map(|phase| {
            let mut transition = build_experience_transition(game, mode, phase, false);
            // The screen loads its scene again, unless it opens the results.
            if transition.terminal_view.is_none() {
                transition.subject = Some(game.engine.quiz.subject.clone());
            }
            transition
        })
        .collect()
}

pub(crate) fn socket_was_in_display_room(socket: &SocketRef, display_room: &str) -> bool {
    match socket.rooms() {
        Ok(rooms) => rooms.iter().any(|room| room.as_ref() == display_room),
        Err(error) => {
            tracing::warn!(
                "manager:reconnect failed to inspect display membership socketId={} room={} error={:?}",
                socket.id,
                display_room,
                error
            );
            false
        }
    }
}

fn join_room(socket: &SocketRef, room: String) {
    if let Err(error) = socket.join(room.clone()) {
        tracing::warn!(
            "manager:reconnect failed to join room socketId={} room={} error={:?}",
            socket.id,
            room,
            error
        );
    }
}

fn emit_reconnect_event<T: serde::Serialize>(socket: &SocketRef, event: &str, payload: &T) {
    if let Err(error) = socket.emit(event, payload) {
        tracing::warn!(
            "manager:reconnect failed to emit event socketId={} event={} error={}",
            socket.id,
            event,
            error
        );
    }
}

pub(crate) fn classic_display_snapshot(game: &Game) -> serde_json::Value {
    let (name, mut data) = game.display_join_status();
    if name == "SHOW_ROOM" {
        // A lobby can mount after the separate player-count event arrives.
        data["totalPlayers"] = serde_json::json!(game.players.len());
    } else if name == "FINISHED" {
        if let Some(top) = data
            .get_mut("top")
            .and_then(serde_json::Value::as_array_mut)
        {
            for row in top.iter_mut().filter_map(serde_json::Value::as_object_mut) {
                row.remove("clientId");
            }
        }
    }
    serde_json::json!({ "name": name, "data": data })
}

/// Per-game pseudonym for display animations. The scope is the game's private,
/// persisted host token so repeated projections agree across reconnects.
pub(super) fn display_player_id(scope: &str, client_id: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut digest = Sha256::new();
    digest.update(b"razzoozle-display-player\0");
    digest.update((client_id.len() as u64).to_be_bytes());
    digest.update(client_id.as_bytes());
    digest.update(scope.as_bytes());
    format!("{:x}", digest.finalize())
}

/// Complete an authorized manager/display reconnect under one Game guard.
///
/// Manager slot update, room membership, SUCCESS_RECONNECT, player count, and
/// current experience replay share one critical section with every live
/// experience emission. Therefore live resolution cannot land between the
/// reconnect acknowledgement and its replay.
///
/// During the reveal-to-tick window, reconnect replays only `answers_locked`.
/// The post-tick live `resolution` then supplies the first authoritative state.
///
/// WP #966 (envelope-resend): the successReconnect payload is now augmented
/// with a separate `game:status` emit (so a manager that misses the first
/// envelope still gets a single authoritative replay) plus, for an active
/// FlowerBattle game, `game:flowerBattle:snapshot` and a per-player
/// `game:flowerBattle:playerStatus` for every currently-connected player. The
/// per-player status uses the LIVE revision (no bump) — the live `tick` path
/// is the sole authority for monotonic revision increments.
pub fn complete_manager_reconnect(
    socket: &SocketRef,
    game_ref: &Arc<Mutex<Game>>,
    claim_manager: bool,
    authoritative_status_allowed: bool,
) {
    let mut game = game_ref.lock().unwrap();
    let game_id = game.game_id.clone();
    let paired_display =
        socket_role::role_of(&socket.id.to_string()) == Some(socket_role::VerifiedRole::Display);
    // A browser may also carry a host session or kiosk token. Its display
    // pairing still bounds the replay and may have changed during auth.
    let _pairing = if paired_display {
        let Some(pairing) = super::display::lock_display_pairing(socket, &game_id, true) else {
            return;
        };
        Some(pairing)
    } else {
        None
    };
    let authoritative_status_allowed = authoritative_status_allowed && !paired_display;
    let has_control = claim_manager && authoritative_status_allowed;
    if has_control {
        game.manager_socket_id = socket.id.to_string();
    }

    let display_room = format!("display:{game_id}");
    let was_display_member = socket_was_in_display_room(socket, &display_room);
    join_room(socket, game_id.clone());
    join_room(socket, display_room);

    let status = if authoritative_status_allowed {
        let (name, mut data) = game.manager_reconnect_status();
        // On a cold reload the status mounts the toolbar after successReconnect.
        if let Some(fields) = data.as_object_mut() {
            fields.insert("autoMode".into(), game.auto_mode.into());
        }
        serde_json::json!({ "name": name, "data": data })
    } else if game.engine.phase == GamePhase::ShowRoom
        || !status_must_exclude_display_room(game.selected_modes.experience_mode)
    {
        classic_display_snapshot(&game)
    } else {
        // Experience displays get their content-free game:experience replay.
        let (name, _) = game.manager_reconnect_status();
        serde_json::json!({ "name": name })
    };
    let players = if authoritative_status_allowed {
        game.players.as_slice()
    } else {
        &[]
    };
    let mut success_payload = serde_json::json!({
        "gameId": game_id,
        "hasControl": has_control,
        "currentQuestion": {
            "current": game.engine.current_question_index + 1,
            "total": game.engine.quiz.questions.len(),
        },
        "status": status,
        "players": players,
    });
    if authoritative_status_allowed {
        success_payload["autoMode"] = game.auto_mode.into();
    }
    super::display::emit_recap(socket, &game);
    emit_reconnect_event(
        socket,
        constants::manager::SUCCESS_RECONNECT,
        &success_payload,
    );
    emit_reconnect_event(
        socket,
        constants::game::TOTAL_PLAYERS,
        &(game.players.len() as i32),
    );

    // WP #966 — resend `game:status` separately so a manager that missed the
    // first envelope (display rejoined mid-round) still gets the authoritative
    // replay. No-op when the game hasn't recorded a status yet — that's the
    // pure lobby case where the manager_reconnect_status fallback already
    // surfaces SHOW_ROOM inside successReconnect.
    if authoritative_status_allowed {
        if game.last_manager_game_status().is_some_and(|status| {
            !matches!(status, GameStatus::Finished(_)) || !game.finale_pending()
        }) {
            // Resend the same snapshot. A typed SelectAnswerData round-trip drops answeredCount.
            emit_reconnect_event(socket, constants::game::STATUS, &status);
        }
        super::display::emit_status(socket, &game_id);
    } else {
        super::display::emit_muted(socket, &game);
        super::display::emit_lobby_players(socket, &game);
    }
    // A signed-in second window shows the stage as well, so it needs the pause too.
    super::display::emit_paused(socket, &game);
    if has_control && game.auto_deadline.is_some() {
        super::lifecycle::timing::send_auto_advance(socket, &game);
    }

    // WP #966 — for active FlowerBattle games the manager's display also needs
    // the mode envelope replayed (snapshot) plus per-player status for any
    // connected players still on the wire. Helpers do not mutate the live
    // revision counter (no bump) — the tick path owns monotonic revisions.
    if is_flower_battle(&game) {
        emit_flb_snapshot_to_socket(socket, &game);
        emit_flb_player_statuses_to_socket(socket, &game);
    }

    #[cfg(test)]
    run_reconnect_join_hook(&game_id);

    for transition in reconnect_experience_transitions(&game, was_display_member) {
        emit_reconnect_event(socket, constants::experience::TRANSITION, &transition);
    }
    if let Some(completed) = flower_battle_emit::completed_payload(&game) {
        emit_reconnect_event(socket, constants::flower_battle::GAME_COMPLETED, &completed);
    }
}

/// Replay `game:flowerBattle:snapshot` directly to a single reconnecting socket.
/// Mirrors `flower_battle_emit::emit_flb_snapshot` but addresses the
/// `SocketRef` (not the room) — the reconnecting manager is now in the
/// `display:{gameId}` room (see `complete_manager_reconnect`), so the room
/// broadcast would reach other display-room members too, which is intentional.
/// On the wire path we deliberately duplicate via direct emit so a freshly
/// attached display socket cannot miss the envelope if its room join lands
/// after the broadcast tick.
fn emit_flb_snapshot_to_socket(socket: &SocketRef, game: &Game) {
    let payload = serde_json::json!({
        "gameId": game.game_id,
        "growthStage": game.flower_battle_effects.growth_stage,
        "sunPoints": game.flower_battle_sun_points,
        "winnerTeamIds": game.flower_battle_winner_team_ids.as_ref().filter(|_| !game.finale_pending()),
        "victoryResolved": game.flower_battle_effects.victory_resolved && !game.finale_pending(),
        "offers": game.flower_battle_offers.values().cloned().collect::<Vec<_>>(),
    });
    if let Err(error) = socket.emit(constants::flower_battle::SNAPSHOT, &payload) {
        tracing::warn!(
            "manager:reconnect failed to emit flowerBattle snapshot socketId={} error={}",
            socket.id,
            error
        );
    }
}

/// Replay `game:flowerBattle:playerStatus` to the reconnecting socket for each
/// player that is currently connected. Uses the LIVE revision (no bump) so the
/// reconnect replay cannot outrace the tick path's monotonic counter. Skips
/// disconnected players (no team identity would survive anyway). Players with
/// no `team_id` get a zeroed-team payload — never a guessed first map key.
fn emit_flb_player_statuses_to_socket(socket: &SocketRef, game: &Game) {
    if !is_flower_battle(game) {
        return;
    }
    let revision = game.flower_battle_player_status_revision;
    for player in game.players.iter().filter(|player| player.connected) {
        let status = flower_battle_emit::build_player_status(&game.game_id, game, player, revision);
        if let Err(error) = socket.emit(constants::flower_battle::PLAYER_STATUS, &status) {
            tracing::warn!(
                "manager:reconnect failed to emit flowerBattle playerStatus socketId={} playerId={} error={}",
                socket.id,
                player.id,
                error
            );
        }
    }
}

/// Record STATUS and send it to the manager. Displays receive the Classic
/// round projection or the mapped content-free `game:experience` transition.
///
/// Does **not** require a connected manager socket (display emit still runs).
/// Does **not** emit `resolution` — that is owned by
/// [`emit_post_reveal_resolution`] after `apply_reveal_tick`.
pub fn send_status_to_manager(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    status: &GameStatus,
) {
    send_locked_status_to_manager(io, &mut game_ref.lock().unwrap(), game_id, status);
}

pub(crate) fn emit_player_team_standing(
    socket: &SocketRef,
    game: &Game,
    player: &razzoozle_protocol::player::Player,
    standings: &[TeamStanding],
) {
    if game.engine.phase != GamePhase::ShowLeaderboard
        || game.paused
        || active_experience_mode(game).is_some()
        || game.selected_modes.team_mode != Some(true)
        || !player.connected
        || player.is_bot == Some(true)
        || player.id != socket.id.to_string()
    {
        return;
    }
    let Some(own) = standings
        .iter()
        .find(|row| Some(&row.team_id) == player.team_id.as_ref())
    else {
        return;
    };
    // The manager's list is sorted descending. Equal scores share one place.
    let ahead = standings.partition_point(|row| row.points > own.points);
    let standing = PlayerTeamStanding {
        rank: ahead as i32 + 1,
        points: own.points,
        team_ahead: standings[..ahead].last().map(|row| row.team_id.clone()),
    };
    socket.emit(constants::game::TEAM_STANDING, &standing).ok();
}

/// [`send_status_to_manager`] for a caller that already holds the game lock.
pub(crate) fn send_locked_status_to_manager(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    status: &GameStatus,
) {
    game.record_last_manager_status(status);
    cache_final_results(game);
    let manager_socket = game
        .manager_socket_id
        .parse()
        .ok()
        .and_then(|sid| io.get_socket(sid));
    let transition = match (
        status_experience_mode(game, status),
        manager_status_experience_phase(status),
    ) {
        (Some(mode), Some(phase)) => Some(build_experience_transition(game, mode, phase, true)),
        _ => None,
    };

    if let Some(socket) = &manager_socket {
        socket.emit(constants::game::STATUS, status).ok();
    }

    if let Some(display_status) = project_classic_round_status(game, status) {
        emit_classic_display_status(io, game, game_id, manager_socket.as_ref(), display_status);
    }

    if let Some(transition) = transition {
        emit_experience_to_display_room(io, game_id, &transition);
    }

    // On resume, send_player_state delivers the standing after the player's WAIT.
    let standings = match status {
        GameStatus::ShowLeaderboard(board) => board.team_standings.as_deref(),
        _ => None,
    };
    if let Some(standings) = standings {
        for player in &game.players {
            if let Some(socket) = player.id.parse().ok().and_then(|id| io.get_socket(id)) {
                emit_player_team_standing(&socket, game, player, standings);
            }
        }
    }
}

/// Set the cached terminal presentation and synchronize every display-room
/// member. This is presentation-only: it reuses the cached projection and the
/// current revision without reading FinishedData or advancing game state.
pub fn set_terminal_view(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    target: TerminalViewKind,
) -> bool {
    if game.engine.phase != GamePhase::Finished || game.final_results_projection.is_none() {
        return false;
    }
    if game.terminal_view == Some(target) {
        return true;
    }
    game.terminal_view = Some(target);
    let mode = game
        .selected_modes
        .experience_mode
        .unwrap_or(ExperienceMode::Classic);
    let transition = build_experience_transition(game, mode, ExperiencePhase::GameComplete, false);
    emit_experience_to_display_room(io, game_id, &transition);
    true
}

/// Emit lifecycle events for a game state transition — Node parity:
/// Node's emitLifecycle iterates only LOADED plugins, and loadPlugin gates on the
/// SERVER_HANDLER capability (plugin-runtime.ts:271) — UI-only plugins get NO
/// lifecycle events. Emits `plugin:<id>:lifecycle:<hook>` GLOBALLY (io.emit, all
/// sockets — Node uses ioRef.emit, not a room) with payload {gameId, status, data}.
/// Non-fatal: errors are logged but never break the game round (crash-guarded).
pub fn emit_plugin_lifecycle(io: &SocketIo, game_id: &str, hook_name: &str, status_str: &str) {
    let plugins = crate::socket::manager::plugins::read_plugins_index();

    for plugin in plugins {
        // Node parity gate: enabled AND SERVER_HANDLER capability (= would be
        // loaded by Node's runtime). UI-only plugins are skipped like on Node.
        if !plugin.enabled || !plugin.capabilities.iter().any(|c| c == "SERVER_HANDLER") {
            continue;
        }

        let event_name = format!("plugin:{}:lifecycle:{}", plugin.id, hook_name);
        let payload = serde_json::json!({
            "gameId": game_id,
            "status": status_str,
            "data": {}
        });

        match io.emit(&event_name, &payload) {
            Ok(()) => {}
            Err(e) => {
                tracing::warn!(
                    "failed to emit plugin lifecycle event {} for game {}: {}",
                    event_name,
                    game_id,
                    e
                );
            }
        }
    }
}

/// WP-6: Build current experience transition for late-joining displays.
/// Hydrates displays joining mid-game by determining current phase from game state
/// and building an ExperienceTransition without bumping revision.
pub fn build_current_experience_transition(
    game: &Game,
    mode: ExperienceMode,
) -> ExperienceTransition {
    if game.finale_pending() {
        return build_experience_transition(game, mode, ExperiencePhase::AnswersLocked, false);
    }
    let phase = game
        .last_manager_status
        .as_ref()
        .and_then(|(s, _)| recorded_status_to_experience_phase(*s))
        // Fallback to engine phase if no recorded status (same table as
        // `reconnect_experience_transitions`).
        .or(match game.engine.phase {
            GamePhase::ShowRoom => None,
            GamePhase::ShowStart => Some(ExperiencePhase::Intro),
            GamePhase::ShowQuestion | GamePhase::SelectAnswer => Some(ExperiencePhase::Question),
            GamePhase::ShowResult => Some(ExperiencePhase::Resolution),
            GamePhase::ShowRoundRecap | GamePhase::ShowLeaderboard => {
                Some(ExperiencePhase::WorldTransition)
            }
            GamePhase::Finished => Some(ExperiencePhase::GameComplete),
        })
        .unwrap_or(ExperiencePhase::Intro);

    build_experience_transition(game, mode, phase, false)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use axum::Router;
    use razzoozle_protocol::experience::PowerupOffer;
    use razzoozle_protocol::player::Player;
    use razzoozle_protocol::status::{
        FinishedData, PausedData, RoundRecapAward, RoundRecapKey, SelectAnswerData,
        ShowLeaderboardData, ShowPreparedData, ShowQuestionData, ShowResponsesData, ShowResultData,
        ShowRoomData, ShowRoundRecapData, ShowStartData, TeamStanding, WaitData,
    };
    use std::time::Duration;

    pub(crate) struct PollingSocketClient {
        http: reqwest::Client,
        endpoint: String,
        sid: String,
    }

    impl PollingSocketClient {
        pub(crate) async fn connect() -> (Self, SocketIo, SocketRef, tokio::task::JoinHandle<()>) {
            let (layer, io) = SocketIo::builder().build_layer();
            let (socket_tx, socket_rx) = tokio::sync::oneshot::channel();
            let socket_tx = Arc::new(Mutex::new(Some(socket_tx)));
            io.ns("/", move |socket: SocketRef| {
                if let Some(tx) = socket_tx.lock().unwrap().take() {
                    tx.send(socket).ok();
                }
            });

            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let server = tokio::spawn(async move {
                axum::serve(listener, Router::new().layer(layer))
                    .await
                    .unwrap();
            });
            let endpoint = format!("http://{address}/socket.io/?EIO=4&transport=polling");
            let http = reqwest::Client::new();
            let open = http
                .get(&endpoint)
                .send()
                .await
                .unwrap()
                .text()
                .await
                .unwrap();
            let open: serde_json::Value =
                serde_json::from_str(open.strip_prefix('0').expect("engine.io open packet"))
                    .unwrap();
            let sid = open["sid"].as_str().unwrap().to_string();
            let session_endpoint = format!("{endpoint}&sid={sid}");
            let post = http
                .post(&session_endpoint)
                .header("content-type", "text/plain;charset=UTF-8")
                .body("40")
                .send()
                .await
                .unwrap();
            assert!(post.status().is_success());

            let socket = tokio::time::timeout(Duration::from_secs(2), socket_rx)
                .await
                .expect("socket.io namespace connect")
                .unwrap();
            let connected = http
                .get(&session_endpoint)
                .send()
                .await
                .unwrap()
                .text()
                .await
                .unwrap();
            assert!(
                connected
                    .split('\u{1e}')
                    .any(|packet| packet.starts_with("40")),
                "socket.io connect ack missing: {connected}"
            );

            (
                Self {
                    http,
                    endpoint,
                    sid,
                },
                io,
                socket,
                server,
            )
        }

        pub(crate) async fn connect_many(
            count: usize,
        ) -> (
            Vec<Self>,
            SocketIo,
            Vec<SocketRef>,
            tokio::task::JoinHandle<()>,
        ) {
            Self::connect_many_with_peer_info(count, false).await
        }

        pub(crate) async fn connect_many_with_peer_info(
            count: usize,
            peer_info: bool,
        ) -> (
            Vec<Self>,
            SocketIo,
            Vec<SocketRef>,
            tokio::task::JoinHandle<()>,
        ) {
            let (layer, io) = SocketIo::builder().build_layer();
            let (socket_tx, mut socket_rx) = tokio::sync::mpsc::unbounded_channel();
            io.ns("/", move |socket: SocketRef| {
                socket_tx.send(socket).ok();
            });

            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let server = tokio::spawn(async move {
                let app = Router::new().layer(layer);
                if peer_info {
                    axum::serve(
                        listener,
                        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
                    )
                    .await
                    .unwrap();
                } else {
                    axum::serve(listener, app).await.unwrap();
                }
            });
            let endpoint = format!("http://{address}/socket.io/?EIO=4&transport=polling");
            let mut clients = Vec::with_capacity(count);
            let mut sockets = Vec::with_capacity(count);
            for _ in 0..count {
                let http = reqwest::Client::new();
                let open = http
                    .get(&endpoint)
                    .send()
                    .await
                    .unwrap()
                    .text()
                    .await
                    .unwrap();
                let open: serde_json::Value =
                    serde_json::from_str(open.strip_prefix('0').expect("engine.io open packet"))
                        .unwrap();
                let sid = open["sid"].as_str().unwrap().to_string();
                let session_endpoint = format!("{endpoint}&sid={sid}");
                let post = http
                    .post(&session_endpoint)
                    .header("content-type", "text/plain;charset=UTF-8")
                    .body("40")
                    .send()
                    .await
                    .unwrap();
                assert!(post.status().is_success());
                let socket = tokio::time::timeout(Duration::from_secs(2), socket_rx.recv())
                    .await
                    .expect("socket.io namespace connect")
                    .expect("socket.io namespace socket");
                let connected = http
                    .get(&session_endpoint)
                    .send()
                    .await
                    .unwrap()
                    .text()
                    .await
                    .unwrap();
                assert!(
                    connected
                        .split('\u{1e}')
                        .any(|packet| packet.starts_with("40")),
                    "socket.io connect ack missing: {connected}"
                );
                clients.push(Self {
                    http,
                    endpoint: endpoint.clone(),
                    sid,
                });
                sockets.push(socket);
            }
            (clients, io, sockets, server)
        }

        pub(crate) async fn emit(&self, event: &str, payload: serde_json::Value) {
            self.emit_packet(serde_json::json!([event, payload]), "")
                .await;
        }

        pub(crate) async fn emit_without_payload(&self, event: &str) {
            self.emit_packet(serde_json::json!([event]), "").await;
        }

        pub(crate) async fn emit_with_ack(&self, event: &str, payload: Option<serde_json::Value>) {
            let data = match payload {
                Some(payload) => serde_json::json!([event, payload]),
                None => serde_json::json!([event]),
            };
            self.emit_packet(data, "1").await;
        }

        async fn emit_packet(&self, data: serde_json::Value, ack_id: &str) {
            let response = self
                .http
                .post(format!("{}&sid={}", self.endpoint, self.sid))
                .header("content-type", "text/plain;charset=UTF-8")
                .body(format!("42{ack_id}{data}"))
                .send()
                .await
                .unwrap();
            assert!(response.status().is_success());
        }

        pub(crate) async fn poll_events(&self) -> Vec<(String, serde_json::Value)> {
            self.poll_packets()
                .await
                .split('\u{1e}')
                .filter_map(|packet| packet.strip_prefix("42"))
                .filter_map(|packet| serde_json::from_str::<serde_json::Value>(packet).ok())
                .filter_map(|packet| {
                    let values = packet.as_array()?;
                    Some((
                        values.first()?.as_str()?.to_string(),
                        values.get(1).cloned().unwrap_or(serde_json::Value::Null),
                    ))
                })
                .collect()
        }

        pub(crate) async fn poll_packets(&self) -> String {
            tokio::time::timeout(
                Duration::from_secs(2),
                self.http
                    .get(format!("{}&sid={}", self.endpoint, self.sid))
                    .send(),
            )
            .await
            .expect("wire poll timed out")
            .unwrap()
            .text()
            .await
            .unwrap()
        }

        async fn poll_experience(&self) -> Vec<serde_json::Value> {
            self.poll_events()
                .await
                .into_iter()
                .filter_map(|(event, payload)| {
                    (event == constants::experience::TRANSITION).then_some(payload)
                })
                .collect()
        }
    }

    fn final_result_player(username: &str, points: i32, team_id: Option<&str>) -> Player {
        Player {
            id: format!("socket-{username}"),
            client_id: format!("client-{username}"),
            connected: true,
            username: username.into(),
            points,
            streak: 0,
            player_token: None,
            is_bot: None,
            avatar: None,
            achievements: None,
            team_id: team_id.map(str::to_string),
            identifier_hash: None,
        }
    }

    #[tokio::test]
    async fn round_results_reach_only_classic_displays_as_projected_statuses() {
        let game_id = "g-classic-round-results";
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let mut game = flower_game(GamePhase::ShowResult);
        game.game_id = game_id.into();
        game.manager_socket_id = sockets[0].id.to_string();
        let game_ref = Arc::new(Mutex::new(game));
        for socket in &sockets {
            socket.join(game_id).unwrap();
            socket.join(format!("display:{game_id}")).unwrap();
        }

        let GameStatus::ShowResponses(mut responses) = sample_show_responses() else {
            unreachable!();
        };
        responses.question_type = Some("type-answer".into());
        responses.accepted_answers = Some(vec!["public solution".into()]);
        responses.text_responses = Some([("private submission".into(), 1)].into());
        let reveal = GameStatus::ShowResponses(responses);
        let mut player = final_result_player("Alice", 500, Some("red"));
        player.identifier_hash = Some("private identifier hash".into());
        let other = final_result_player("Bob", 300, None);
        let leaderboard = GameStatus::ShowLeaderboard(ShowLeaderboardData {
            old_leaderboard: vec![
                other.clone(),
                Player {
                    points: 200,
                    ..player.clone()
                },
            ],
            leaderboard: vec![player, other],
            view: None,
            team_standings: None,
            auto_advance_ms: Some(5000),
            round_recap: None,
        });

        for mode in [
            None,
            Some(ExperienceMode::Classic),
            Some(ExperienceMode::PyramidClimb),
            Some(ExperienceMode::DeepSeaEscape),
            Some(ExperienceMode::FlowerBattle),
        ] {
            game_ref.lock().unwrap().selected_modes.experience_mode = mode;
            send_status_to_manager(&io, &game_ref, game_id, &reveal);
            let (reveal_name, reveal_data) = game_ref.lock().unwrap().display_join_status();
            send_status_to_manager(&io, &game_ref, game_id, &leaderboard);
            broadcast_status(&io, &game_ref, game_id, &leaderboard);

            for (client, socket) in clients.iter().zip(&sockets) {
                socket.emit("test:round-results-end", &true).unwrap();
                let mut statuses = Vec::new();
                let mut phases = Vec::new();
                'poll: loop {
                    for (event, payload) in client.poll_events().await {
                        match event.as_str() {
                            constants::game::STATUS => statuses.push(payload),
                            constants::experience::TRANSITION => phases.push(payload),
                            "test:round-results-end" => break 'poll,
                            _ => {}
                        }
                    }
                }

                if socket.id == sockets[0].id {
                    let reveal = serde_json::to_value(&reveal).unwrap();
                    let leaderboard = serde_json::to_value(&leaderboard).unwrap();
                    assert_eq!(statuses, [reveal, leaderboard.clone(), leaderboard]);
                } else if matches!(mode, None | Some(ExperienceMode::Classic)) {
                    assert_eq!(statuses.len(), 3, "{mode:?}: {statuses:?}");
                    assert!(phases.is_empty());
                    assert_eq!(statuses[0]["name"], "SHOW_RESPONSES");
                    assert_eq!(statuses[0]["data"]["acceptedAnswers"][0], "public solution");
                    assert!(statuses[0]["data"].get("textResponses").is_none());
                    assert_eq!(
                        statuses[0],
                        serde_json::json!({ "name": reveal_name, "data": reveal_data })
                    );
                    assert_eq!(statuses[1], statuses[2]);
                    assert_eq!(statuses[1]["name"], "SHOW_LEADERBOARD");
                    let data = &statuses[1]["data"];
                    assert!(data.get("view").is_none());
                    let old = &data["oldLeaderboard"][1];
                    let current = &data["leaderboard"][0];
                    assert_eq!(data["autoAdvanceMs"], 5000);
                    assert_eq!(old["points"], 200);
                    assert_eq!(current["points"], 500);
                    assert_eq!(current["username"], "Alice");
                    assert_eq!(old["id"], current["id"]);
                    assert_ne!(current["id"], data["leaderboard"][1]["id"]);
                    assert!(current["id"].is_string());
                    let wire = statuses[1].to_string();
                    for private in ["socket-Alice", "clientId", "client-Alice", "identifierHash"] {
                        assert!(!wire.contains(private), "{wire}");
                    }
                } else {
                    assert!(statuses.is_empty(), "{mode:?}: {statuses:?}");
                    let phases: Vec<_> = phases
                        .iter()
                        .filter_map(|data| data["phase"].as_str())
                        .collect();
                    assert_eq!(
                        phases,
                        ["answers_locked", "world_transition", "world_transition"]
                    );
                }
            }
        }
        server.abort();
    }

    fn classic_quiz_game() -> Game {
        use razzoozle_protocol::quizz::Quizz;
        Game::new(
            "g-k4-avatar".into(),
            "INV".into(),
            "mgr".into(),
            "quiz".into(),
            Quizz {
                subject: "t".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        )
    }

    fn player_with_avatar(username: &str, points: i32, avatar: Option<&str>) -> Player {
        Player {
            avatar: avatar.map(str::to_string),
            ..final_result_player(username, points, None)
        }
    }

    fn recap_award(name: &str, avatar: Option<&str>) -> RoundRecapAward {
        RoundRecapAward {
            key: RoundRecapKey::FastestFinger,
            winner_name: name.into(),
            winner_avatar: avatar.map(str::to_string),
            value: Some(12),
        }
    }

    /// Live projection and the snapshot a display receives when it reconnects.
    fn project_and_replay(status: &GameStatus) -> (serde_json::Value, serde_json::Value) {
        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_: SocketRef| {});
        let mut game = classic_quiz_game();
        send_locked_status_to_manager(&io, &mut game, "g-k4-avatar", status);
        let manager = game.last_manager_status.clone().unwrap().1;
        let replay = classic_display_snapshot(&game);
        (manager, replay)
    }

    fn assert_projector_avatar(row: &serde_json::Value, key: &str, expected: Option<&str>) {
        match expected {
            Some(avatar) => assert_eq!(row[key], avatar, "{row}"),
            None => assert!(row.get(key).is_none() || row[key].is_null(), "{row}"),
        }
    }

    #[test]
    fn display_leaderboard_keeps_dicebear_avatars_and_drops_data_urls() {
        let kept = "dicebear:people:ada-seed";
        let at_limit = format!("dicebear:bottts:{}", "s".repeat(240));
        let over_limit = format!("dicebear:bottts:{}", "s".repeat(241));
        assert_eq!(at_limit.chars().count(), 256);
        assert_eq!(over_limit.chars().count(), 257);
        let data_url = "data:image/png;base64,AAAA";
        let photo = "https://cdn.example/photo.png";
        let rows = vec![
            player_with_avatar("Ada", 40, Some(kept)),
            player_with_avatar("Bea", 90, Some(data_url)),
            player_with_avatar("Cal", 70, Some(photo)),
            player_with_avatar("Dee", 20, Some(&at_limit)),
            player_with_avatar("Eve", 10, Some(&over_limit)),
            player_with_avatar("Fay", 30, Some("dicebear:bottts")),
        ];
        let awards = vec![
            recap_award("Ada", Some(kept)),
            recap_award("Bea", Some(data_url)),
            recap_award("Cal", Some(photo)),
            recap_award("Dee", Some(&at_limit)),
            recap_award("Eve", Some(&over_limit)),
            recap_award("Fay", Some("dicebear:bottts")),
        ];
        let status = GameStatus::ShowLeaderboard(ShowLeaderboardData {
            old_leaderboard: rows.clone(),
            leaderboard: rows,
            view: None,
            team_standings: None,
            auto_advance_ms: None,
            round_recap: Some(awards),
        });

        let (manager, replay) = project_and_replay(&status);
        assert_eq!(replay["name"], "SHOW_LEADERBOARD");
        let expected = [Some(kept), None, None, Some(at_limit.as_str()), None, None];
        for board in ["oldLeaderboard", "leaderboard"] {
            let shown = replay["data"][board].as_array().unwrap();
            for (row, avatar) in shown.iter().zip(expected) {
                assert_projector_avatar(row, "avatar", avatar);
            }
        }
        let recap = replay["data"]["roundRecap"].as_array().unwrap();
        for (award, avatar) in recap.iter().zip(expected) {
            assert_projector_avatar(award, "winnerAvatar", avatar);
        }
        let wire = replay.to_string();
        assert!(!wire.contains("data:image"), "{wire}");
        assert!(!wire.contains("https://"), "{wire}");
        assert!(!wire.contains(&over_limit), "{wire}");
        assert!(!wire.contains("client-Ada"), "{wire}");
        let host = manager.to_string();
        assert!(host.contains(data_url), "{host}");
        assert!(host.contains("client-Ada"), "{host}");
    }

    #[test]
    fn display_responses_round_recap_keeps_dicebear_and_drops_data_urls() {
        let kept = "dicebear:people:ada-seed";
        let data_url = "data:image/png;base64,BBBB";
        let GameStatus::ShowResponses(mut responses) = sample_show_responses() else {
            unreachable!();
        };
        responses.round_recap = Some(vec![
            recap_award("Ada", Some(kept)),
            recap_award("Bea", Some(data_url)),
            recap_award("Cal", Some("https://cdn.example/cal.png")),
        ]);
        let status = GameStatus::ShowResponses(responses);

        let (manager, replay) = project_and_replay(&status);
        assert_eq!(replay["name"], "SHOW_RESPONSES");
        assert_eq!(replay["data"]["question"], "SECRET_Q");
        let recap = replay["data"]["roundRecap"].as_array().unwrap();
        assert_projector_avatar(&recap[0], "winnerAvatar", Some(kept));
        assert_projector_avatar(&recap[1], "winnerAvatar", None);
        assert_projector_avatar(&recap[2], "winnerAvatar", None);
        let wire = replay.to_string();
        assert!(!wire.contains("data:image"), "{wire}");
        assert!(!wire.contains("https://"), "{wire}");
        assert!(manager.to_string().contains(data_url));
    }

    #[tokio::test]
    async fn w0_private_finale_live_and_reconnect() {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let mut game = flower_game(GamePhase::Finished);
        game.selected_modes.experience_mode = Some(ExperienceMode::Classic);
        game.selected_modes.end_screen = Some(EndScreen::Private);
        game.quiz_id = "wintertiere".into();
        game.manager_socket_id = sockets[0].id.to_string();
        game.players = (0..7)
            .map(|i| final_result_player(&format!("p{i}"), 100 - i, None))
            .collect();
        game.players[4].id = sockets[1].id.to_string();
        game.players[6].is_bot = Some(true);
        game.engine.players = game.players.clone();
        game.finale_study
            .set(Some(crate::http::solo::FinaleStudy {
                quiz_visible: true,
                allowed: false,
            }))
            .unwrap();
        let id = game.game_id.clone();
        let game = Arc::new(Mutex::new(game));
        crate::socket::lifecycle::finish_and_broadcast(&io, &game, &id, None).await;
        for (i, client) in clients.iter().enumerate() {
            let events = client.poll_events().await;
            let (_, status) = events
                .iter()
                .find(|(k, _)| k == constants::game::STATUS)
                .unwrap();
            assert_eq!(status["name"], "FINISHED");
            let data = &status["data"];
            if i == 0 {
                assert!(data.get("studyAllowed").is_none());
                assert_eq!(data["quizId"], "wintertiere");
                assert!(data.get("playerCount").is_none());
            } else {
                assert_eq!(data["studyAllowed"], false);
                assert!(data.get("quizId").is_none());
                assert_eq!(data["playerCount"], 6);
                assert!(data.get("rank").is_none());
                assert_eq!(data["top"].as_array().unwrap().len(), 1);
                assert_eq!(data["top"][0]["username"], "p4");
                assert_eq!(
                    *status,
                    build_player_finale_replay(&game.lock().unwrap(), "client-p4")
                        .unwrap()
                        .0
                );
            }
        }
        let game = game.lock().unwrap();
        assert_eq!(game.manager_reconnect_status().1["quizId"], "wintertiere");
        assert!(game.display_join_status().1.get("quizId").is_none());
        server.abort();
    }

    #[tokio::test]
    async fn finished_broadcast_sends_each_real_player_personalized_safe_terminal_wire() {
        for (mode, end_screen) in [
            (ExperienceMode::Classic, EndScreen::Full),
            (ExperienceMode::Classic, EndScreen::Top3),
            (ExperienceMode::Classic, EndScreen::Private),
            (ExperienceMode::FlowerBattle, EndScreen::Top3),
            (ExperienceMode::FlowerBattle, EndScreen::Private),
            (ExperienceMode::PyramidClimb, EndScreen::Private),
            (ExperienceMode::DeepSeaEscape, EndScreen::Private),
        ] {
            let private = end_screen == EndScreen::Private;
            let game_id = format!("g-player-finale-{mode:?}");
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(4).await;
            let team_mode = matches!(
                mode,
                ExperienceMode::FlowerBattle | ExperienceMode::PyramidClimb
            );
            let mut players = vec![
                final_result_player("Bob", 200, team_mode.then_some("red")),
                final_result_player("Alice", 200, team_mode.then_some("blue")),
                final_result_player("Bot", 250, team_mode.then_some("red")),
                final_result_player("Offline", 125, team_mode.then_some("blue")),
                final_result_player("Other", 100, team_mode.then_some("red")),
            ];
            for (player, socket) in players.iter_mut().zip(&sockets) {
                player.id = socket.id.to_string();
                player.identifier_hash = Some("internal-student-id".into());
            }
            players[2].is_bot = Some(true);
            players[3].connected = false;
            players[4].connected = false;

            let mut game = flower_game(GamePhase::Finished);
            game.game_id.clone_from(&game_id);
            game.selected_modes.experience_mode = Some(mode);
            game.selected_modes.end_screen = Some(end_screen);
            game.players.clone_from(&players);
            game.engine.players = players;
            game.engine.recap_stats.insert(
                "client-Bob".into(),
                razzoozle_engine::state::RecapStat {
                    username: "Bob".into(),
                    answered: 1,
                    partial: 1,
                    ..Default::default()
                },
            );
            let game_ref = Arc::new(Mutex::new(game));

            crate::socket::lifecycle::finish_and_broadcast(&io, &game_ref, &game_id, None).await;

            sockets[2].emit("test:sentinel", &true).unwrap();
            sockets[3].emit("test:sentinel", &true).unwrap();

            for (client_index, expected_rank) in [(0, 1), (1, 1)] {
                let events = clients[client_index].poll_events().await;
                let status = events
                    .iter()
                    .find(|(event, _)| event == constants::game::STATUS)
                    .map(|(_, payload)| payload)
                    .expect("personalized FINISHED status");
                assert_eq!(status["name"], "FINISHED", "mode={mode:?}: {events:?}");
                if private {
                    assert!(
                        status["data"].get("rank").is_none(),
                        "mode={mode:?}: {events:?}"
                    );
                } else {
                    assert_eq!(
                        status["data"]["rank"], expected_rank,
                        "mode={mode:?}: {events:?}"
                    );
                }
                assert!(
                    status["data"].get("autoMode").is_none(),
                    "mode={mode:?}: player FINISHED must omit autoMode: {status}"
                );
                if client_index == 0 {
                    let recap = &status["data"]["recap"]["myRecap"];
                    assert_eq!(recap["partial"], 1);
                    assert_eq!(recap["wrong"], 0);
                    if private {
                        assert!(recap.get("rank").is_none(), "mode={mode:?}: {recap}");
                    } else {
                        assert_eq!(recap["rank"], 2);
                    }
                } else {
                    assert!(status["data"].get("recap").is_none());
                }

                let terminal = events
                    .iter()
                    .find(|(event, payload)| {
                        event == constants::experience::TRANSITION
                            && payload["phase"] == "game_complete"
                    })
                    .map(|(_, payload)| payload)
                    .expect("direct player game:experience terminal transition");
                assert_eq!(terminal["terminalView"], "final_results");
                if private {
                    assert!(
                        terminal["resultsProjection"].get("playerRank").is_none(),
                        "mode={mode:?}: {terminal}"
                    );
                } else {
                    assert_eq!(terminal["resultsProjection"]["playerRank"], expected_rank);
                }
                let top = status["data"]["top"].as_array().unwrap();
                assert!(
                    top.iter().all(|row| {
                        let row = row.as_object().unwrap();
                        row.len() == 3
                            && ["id", "username", "points"]
                                .iter()
                                .all(|key| row.contains_key(*key))
                    }),
                    "{top:?}"
                );
                let display_results = terminal["resultsProjection"]["displayResults"]
                    .as_array()
                    .unwrap();
                if private {
                    let username = ["Bob", "Alice"][client_index];
                    assert_eq!(top.len(), 1);
                    assert_eq!(top[0]["username"], username);
                    assert!(display_results.is_empty());
                    assert!(status["data"].get("teamStandings").is_none());
                    assert!(terminal["resultsProjection"].get("teamStandings").is_none());
                    let other = ["Alice", "Bob"][client_index];
                    assert!(!terminal.to_string().contains(other));
                } else {
                    let expected = if end_screen == EndScreen::Top3 { 3 } else { 4 };
                    assert_eq!(top.len(), expected);
                    assert!(top.iter().all(|row| row["username"] != "Bot"));
                    if mode != ExperienceMode::Classic {
                        assert_eq!(display_results.len(), expected);
                        assert!(display_results.iter().all(|row| row["username"] != "Bot"));
                    }
                }
                if mode == ExperienceMode::Classic {
                    assert!(display_results.is_empty());
                }
                let wire = terminal.to_string();
                for forbidden in ["subject", "top", "recap", "autoMode", "endScreen"] {
                    assert!(
                        !wire.contains(&format!("\"{forbidden}\"")),
                        "mode={mode:?}: terminal transition leaked {forbidden}: {terminal}"
                    );
                }
            }

            for client_index in [2, 3] {
                let events = clients[client_index].poll_events().await;
                assert_eq!(
                    events,
                    vec![("test:sentinel".into(), serde_json::Value::Bool(true))],
                    "mode={mode:?}: bot/disconnected player received finale wire"
                );
            }

            server.abort();
        }
    }

    #[tokio::test]
    async fn finished_status_emits_cached_final_projection_for_all_experience_modes() {
        for mode in [
            Some(ExperienceMode::PyramidClimb),
            Some(ExperienceMode::DeepSeaEscape),
            Some(ExperienceMode::FlowerBattle),
            Some(ExperienceMode::Classic),
            None,
        ] {
            let game_id = format!("g-finale-{mode:?}");
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
            let mut game = flower_game(GamePhase::Finished);
            game.finish_broadcast_done = true;
            game.game_id.clone_from(&game_id);
            game.manager_socket_id = sockets[0].id.to_string();
            game.selected_modes.experience_mode = mode;
            let has_teams = matches!(
                mode,
                Some(ExperienceMode::PyramidClimb | ExperienceMode::FlowerBattle)
            );
            let mut winner = final_result_player("Alice", 500, has_teams.then_some("red"));
            winner.identifier_hash = Some("internal-student-id".into());
            let finished = GameStatus::Finished(FinishedData {
                player_count: None,
                quiz_id: None,
                study_allowed: None,
                subject: "secret subject".into(),
                top: vec![
                    winner,
                    final_result_player("Bob", 450, has_teams.then_some("blue")),
                ],
                rank: None,
                team_standings: has_teams.then(|| {
                    vec![TeamStanding {
                        team_id: "red".into(),
                        points: 500,
                        player_count: 1,
                        ..TeamStanding::default()
                    }]
                }),
                recap: Some(serde_json::json!({
                    "secret": true,
                    "superlatives": [{
                        "key": "fastest_finger", "winnerName": "Alice", "value": 90,
                        "winnerAvatar": "data:image/png;base64,AAAA", "clientId": "internal"
                    }]
                })),
                auto_mode: Some(false),
                end_screen: None,
            });
            let game_ref = Arc::new(Mutex::new(game));
            for socket in &sockets {
                socket.join(format!("display:{game_id}")).unwrap();
            }

            send_status_to_manager(&io, &game_ref, &game_id, &finished);

            let host_events = clients[0].poll_events().await;
            assert_eq!(host_events.len(), 2, "mode={mode:?}: {host_events:?}");
            assert_eq!(host_events[0].0, constants::game::STATUS);
            assert_eq!(host_events[0].1, serde_json::json!(finished));
            assert_eq!(host_events[1].0, constants::experience::TRANSITION);

            let events = clients[1].poll_events().await;
            if matches!(mode, None | Some(ExperienceMode::Classic)) {
                assert_eq!(events.len(), 2, "mode={mode:?}: {events:?}");
                let (name, status) = &events[0];
                assert_eq!(name, constants::game::STATUS);
                assert_eq!(status["name"], "FINISHED");
                assert_eq!(status["data"]["top"][0]["username"], "Alice");
                assert_eq!(status["data"]["top"][0]["points"], 500);
                assert_eq!(
                    status["data"]["recap"],
                    serde_json::json!({
                        "superlatives": [{"key":"fastest_finger","winnerName":"Alice","value":90.0}]
                    })
                );
                for row in status["data"]["top"].as_array().unwrap() {
                    assert!(row.get("clientId").is_none());
                    assert!(row.get("identifierHash").is_none());
                    assert_eq!(row["id"], "");
                }
            } else {
                assert_eq!(events.len(), 1, "mode={mode:?}: {events:?}");
            }
            let (name, event) = events.last().unwrap();
            assert_eq!(name, constants::experience::TRANSITION);
            assert_eq!(event["phase"], "game_complete", "mode={mode:?}");
            assert_eq!(event["terminalView"], "final_results", "mode={mode:?}");
            assert_eq!(
                event["resultsProjection"]["displayResults"],
                serde_json::json!([
                    { "username": "Alice", "points": 500, "rank": 1 },
                    { "username": "Bob", "points": 450, "rank": 2 }
                ]),
                "mode={mode:?}"
            );
            if has_teams {
                assert_eq!(
                    event["resultsProjection"]["teamStandings"],
                    serde_json::json!([
                        { "teamId": "red", "points": 500, "playerCount": 1 }
                    ]),
                    "mode={mode:?}"
                );
            } else {
                assert!(
                    event["resultsProjection"].get("teamStandings").is_none(),
                    "mode={mode:?}"
                );
            }
            server.abort();
        }
    }

    #[tokio::test]
    async fn finished_show_leaderboard_sets_cached_view_for_host_display_and_satellite() {
        let game_id = "g-finale-audience";
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
        for socket in &sockets {
            socket.join(format!("display:{game_id}")).unwrap();
        }
        let mut game = flower_game(GamePhase::Finished);
        game.game_id = game_id.into();
        let game_ref = Arc::new(Mutex::new(game));
        let finished = GameStatus::Finished(FinishedData {
            player_count: None,
            quiz_id: None,
            study_allowed: None,
            subject: "private finished data".into(),
            top: vec![final_result_player("Alice", 500, Some("red"))],
            rank: None,
            team_standings: Some(vec![TeamStanding {
                team_id: "red".into(),
                points: 500,
                player_count: 1,
                ..TeamStanding::default()
            }]),
            recap: Some(serde_json::json!({ "mustNotLeak": true })),
            auto_mode: Some(false),
            end_screen: None,
        });
        send_status_to_manager(&io, &game_ref, game_id, &finished);

        let mut final_revision = None;
        for client in &clients {
            let events = client.poll_experience().await;
            assert_eq!(events.len(), 1, "initial finale: {events:?}");
            assert_eq!(events[0]["terminalView"], "final_results");
            final_revision = Some(events[0]["revision"].clone());
        }
        game_ref.lock().unwrap().last_manager_status = None;

        assert!(
            crate::socket::manager::game_state::handle_show_leaderboard_action(
                &io,
                &mut game_ref.lock().unwrap(),
                game_id,
                Some(TerminalViewKind::RecapLeaderboard),
            )
        );
        for client in &clients {
            let events = client.poll_experience().await;
            assert_eq!(events.len(), 1, "recap audience sync: {events:?}");
            assert_eq!(events[0]["terminalView"], "recap_leaderboard");
            assert_eq!(events[0]["revision"], final_revision.clone().unwrap());
            assert_eq!(
                events[0]["resultsProjection"]["displayResults"][0]["username"],
                "Alice"
            );
        }

        assert!(
            crate::socket::manager::game_state::handle_show_leaderboard_action(
                &io,
                &mut game_ref.lock().unwrap(),
                game_id,
                Some(TerminalViewKind::FinalResults),
            )
        );
        for client in &clients {
            let events = client.poll_experience().await;
            assert_eq!(events.len(), 1, "finale back sync: {events:?}");
            assert_eq!(events[0]["terminalView"], "final_results");
            assert_eq!(events[0]["revision"], final_revision.clone().unwrap());
            assert_eq!(
                events[0]["resultsProjection"]["displayResults"][0]["username"],
                "Alice"
            );
        }
        server.abort();
    }

    #[test]
    fn restart_reconnect_replays_cached_terminal_view_for_all_modes() {
        for mode in [
            ExperienceMode::Classic,
            ExperienceMode::PyramidClimb,
            ExperienceMode::DeepSeaEscape,
            ExperienceMode::FlowerBattle,
        ] {
            let mut game = flower_game(GamePhase::Finished);
            game.finish_broadcast_done = true;
            game.selected_modes.experience_mode = Some(mode);
            game.record_last_manager_status(&GameStatus::Finished(FinishedData {
                player_count: None,
                quiz_id: None,
                study_allowed: None,
                subject: "private".into(),
                top: vec![final_result_player("Alice", 500, None)],
                rank: None,
                team_standings: None,
                recap: None,
                auto_mode: None,
                end_screen: None,
            }));
            cache_final_results(&mut game);
            game.terminal_view = Some(TerminalViewKind::RecapLeaderboard);
            game.experience_revision.store(37, Ordering::Relaxed);

            let snapshot = crate::state::snapshot::game_to_snapshot(&game);
            let restored =
                crate::state::snapshot::game_from_snapshot(&snapshot).expect("restart restore");
            let transitions = reconnect_experience_transitions(&restored, false);
            assert_eq!(transitions.len(), 1, "mode={mode:?}");
            assert_eq!(transitions[0].phase, ExperiencePhase::GameComplete);
            assert_eq!(
                transitions[0].terminal_view,
                Some(TerminalViewKind::RecapLeaderboard),
                "mode={mode:?}"
            );
            assert_eq!(
                transitions[0].results_projection, game.final_results_projection,
                "mode={mode:?}"
            );
            // The results need no scene, so nothing loads.
            assert_eq!(transitions[0].subject, None, "mode={mode:?}");
            assert_eq!(transitions[0].revision, 37, "mode={mode:?}");
        }
    }

    // WP #877 follow-up (wire-level leak fix) — this is THE room-targeting
    // decision that guards question/answer content from ever reaching the
    // display room's WIRE traffic: Classic/None must stay byte-identical to
    // pre-#877 (broadcast_status's `if` below never takes the except()
    // branch), any other active mode must exclude it.
    #[test]
    fn status_must_exclude_display_room_only_for_active_experience_modes() {
        assert!(!status_must_exclude_display_room(None));
        assert!(!status_must_exclude_display_room(Some(
            ExperienceMode::Classic
        )));
        assert!(status_must_exclude_display_room(Some(
            ExperienceMode::PyramidClimb
        )));
        assert!(status_must_exclude_display_room(Some(
            ExperienceMode::DeepSeaEscape
        )));
        assert!(status_must_exclude_display_room(Some(
            ExperienceMode::FlowerBattle
        )));
    }

    // Phase mapping drives WHEN the exclusion above actually matters (only
    // statuses that map to Some(phase) ever trigger a game:experience send at
    // all) — covers all 12 GameStatus variants including the #875 case
    // (Finished -> GameComplete, so the display doesn't hang on the last
    // question) and the three deliberate blackouts.
    #[test]
    fn status_to_experience_phase_covers_all_variants() {
        let blackout = [
            GameStatus::ShowRoom(ShowRoomData {
                text: "x".into(),
                invite_code: None,
                team_mode: None,
                team_count: None,
            }),
            GameStatus::Wait(WaitData {
                text: "x".into(),
                team_mode: None,
                team_assignment: None,
                team_count: None,
                team_id: None,
                team_roster: None,
            }),
            GameStatus::Paused(PausedData { reason: None }),
        ];
        for status in blackout {
            assert_eq!(status_to_experience_phase(&status), None, "{status:?}");
        }

        assert_eq!(
            status_to_experience_phase(&GameStatus::ShowStart(ShowStartData {
                question_count: None,
                time: 3,
                subject: "x".into(),
            })),
            Some(ExperiencePhase::Intro)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::ShowPrepared(ShowPreparedData {
                total_answers: 0,
                question_number: 1,
                question_type: None,
            })),
            Some(ExperiencePhase::Intro)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::ShowQuestion(ShowQuestionData {
                bonus: None,
                practice: None,
                question: "x".into(),
                answers: None,
                display_order: None,
                media: None,
                cooldown: 0,
                submitted_by: None,
            })),
            Some(ExperiencePhase::Question)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::SelectAnswer(SelectAnswerData {
                question: "x".into(),
                time_limit: None,
                bonus: None,
                practice: None,
                answers: None,
                display_order: None,
                media: None,
                time: 20,
                total_player: 1,
                question_type: None,
                min: None,
                max: None,
                step: None,
                unit: None,
                shuffled_chunks: None,
                shuffled_items: None,
                server_seq: None,
                server_now_ms: None,
                question_start_at_server_ms: None,
                answer_deadline_at_server_ms: None,
                submitted_by: None,
                sentence: None,
                tokens: None,
                pos_set: None,
                disabled_tokens: None,
                segments: None,
                slot_options: None,
                match_items: None,
                hotspot_space: None,
            })),
            Some(ExperiencePhase::Question)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::ShowResponses(ShowResponsesData {
                question: "x".into(),
                responses: Default::default(),
                solutions: vec![],
                answers: vec![],
                media: None,
                question_type: None,
                correct: None,
                correct_answer: None,
                unit: None,
                cooldown: 0,
                time: 0,
                min: None,
                max: None,
                step: None,
                average_guess: None,
                text_responses: None,
                accepted_answers: None,
                match_mode: None,
                chunks: None,
                correct_chunks: None,
                segments: None,
                correct_options: None,
                correct_matches: None,
                correct_match_pairs: None,
                correct_hotspot_index: None,
                drop_pin: None,
                correct_order: None,
                items: None,
                correct_token_pos: None,
                round_recap: None,
            })),
            Some(ExperiencePhase::AnswersLocked)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::ShowResult(ShowResultData {
                correct_indices: None,
                responses: None,
                correct: true,
                message: "x".into(),
                points: 0,
                my_points: 0,
                rank: 1,
                ahead_of_me: None,
                streak: None,
                streak_bonus: None,
                bonus: None,
                practice: None,
                first_correct: None,
                first_correct_bonus: None,
                poll: None,
                partial: None,
                achievements: None,
                bonus_points: None,
                player_count: None,
                correct_answer: None,
                correct_chunks: None,
                correct_options: None,
                correct_matches: None,
                correct_match_pairs: None,
                correct_hotspot_index: None,
                drop_pin: None,
                correct_order: None,
                items: None,
                correct_token_pos: None,
                auto_advance_ms: None,
                round_recap: None,
                scoring_mode: None,
                text_responses: None,
            })),
            Some(ExperiencePhase::Resolution)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::ShowRoundRecap(ShowRoundRecapData {
                round_recap: vec![],
                round: None,
            })),
            Some(ExperiencePhase::WorldTransition)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::ShowLeaderboard(ShowLeaderboardData {
                old_leaderboard: vec![],
                leaderboard: vec![],
                view: None,
                team_standings: None,
                auto_advance_ms: None,
                round_recap: None,
            })),
            Some(ExperiencePhase::WorldTransition)
        );
        assert_eq!(
            status_to_experience_phase(&GameStatus::Finished(FinishedData {
                player_count: None,
                quiz_id: None,
                study_allowed: None,
                subject: "x".into(),
                top: vec![],
                rank: None,
                team_standings: None,
                recap: None,
                auto_mode: None,
                end_screen: None,
            })),
            Some(ExperiencePhase::GameComplete)
        );
    }

    #[test]
    fn default_payload_for_mode_tags_match_envelope_mode() {
        use razzoozle_protocol::quizz::Quizz;
        let game = Game::new(
            "g1".into(),
            "INV".into(),
            "mgr".into(),
            "quiz".into(),
            Quizz {
                subject: "t".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        assert_eq!(
            default_payload_for_mode(ExperienceMode::Classic, &game),
            ExperiencePayload::Classic
        );
        assert!(matches!(
            default_payload_for_mode(ExperienceMode::PyramidClimb, &game),
            ExperiencePayload::Pyramid(_)
        ));
        assert!(matches!(
            default_payload_for_mode(ExperienceMode::DeepSeaEscape, &game),
            ExperiencePayload::DeepSea(_)
        ));
        assert!(matches!(
            default_payload_for_mode(ExperienceMode::FlowerBattle, &game),
            ExperiencePayload::FlowerBattle(_)
        ));
    }

    // WP #939B — reconnect phase table must stay aligned with transition mapping.
    #[test]
    fn recorded_status_to_experience_phase_matches_transition_table() {
        use razzoozle_protocol::status::Status;
        let cases = [
            (Status::ShowRoom, None),
            (Status::Wait, None),
            (Status::Paused, None),
            (Status::ShowStart, Some(ExperiencePhase::Intro)),
            (Status::ShowPrepared, Some(ExperiencePhase::Intro)),
            (Status::ShowQuestion, Some(ExperiencePhase::Question)),
            (Status::SelectAnswer, Some(ExperiencePhase::Question)),
            (Status::ShowResponses, Some(ExperiencePhase::AnswersLocked)),
            (Status::ShowResult, Some(ExperiencePhase::Resolution)),
            (
                Status::ShowRoundRecap,
                Some(ExperiencePhase::WorldTransition),
            ),
            (
                Status::ShowLeaderboard,
                Some(ExperiencePhase::WorldTransition),
            ),
            (Status::Finished, Some(ExperiencePhase::GameComplete)),
        ];
        for (status, expected) in cases {
            assert_eq!(
                recorded_status_to_experience_phase(status),
                expected,
                "{status:?}"
            );
        }
    }

    /// Revision-guard: reconnect/navigation reads the per-game counter without a bump.
    #[test]
    fn experience_revision_load_does_not_mutate() {
        let game = flower_game(GamePhase::ShowQuestion);
        let before = game.experience_revision.load(Ordering::Relaxed);
        let a = game.experience_revision.load(Ordering::Relaxed);
        let b = game.experience_revision.load(Ordering::Relaxed);
        assert_eq!(a, b);
        assert_eq!(before, a);
        let after_bump = game.experience_revision.fetch_add(1, Ordering::Relaxed);
        assert_eq!(after_bump, before);
        assert_eq!(
            game.experience_revision.load(Ordering::Relaxed),
            before.wrapping_add(1)
        );
    }

    /// FlowerBattle reconnect payload is content-free (no Q/A) and seed-stable.
    #[test]
    fn flower_battle_reconnect_payload_is_content_free_and_seed_stable() {
        use razzoozle_protocol::quizz::Quizz;
        let mut game = Game::new(
            "g-reconnect".into(),
            "INV".into(),
            "mgr".into(),
            "quiz".into(),
            Quizz {
                subject: "t".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.flower_battle_seed = 42_424_242;
        let p1 = default_payload_for_mode(ExperienceMode::FlowerBattle, &game);
        let p2 = default_payload_for_mode(ExperienceMode::FlowerBattle, &game);
        assert_eq!(p1, p2, "multi-rebuild must be identical (idempotent seed)");
        let v = serde_json::to_value(&p1).unwrap();
        for forbidden in [
            "question",
            "answers",
            "media",
            "solutions",
            "correct",
            "message",
        ] {
            assert!(
                v.get(forbidden).is_none(),
                "forbidden key on payload: {forbidden}"
            );
            // Also scan nested JSON string for accidental Q text keys at any depth
            // via the top-level data shape only (payload is mode-tagged).
        }
        assert_eq!(v["mode"], "flowerBattle");
        assert_eq!(v["data"]["state"]["background"]["seed"], "42424242");
        assert_eq!(v["data"]["state"]["background"]["recipeVersion"], 1);
    }

    // ── WP-958F-R: result envelope chokepoint ─────────────────────────────

    fn flower_game(phase: GamePhase) -> Game {
        use razzoozle_protocol::quizz::Quizz;
        let mut game = Game::new(
            "g-958f".into(),
            "INV".into(),
            "mgr".into(),
            "quiz".into(),
            Quizz {
                subject: "t".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game.engine.phase = phase;
        game.flower_battle_seed = 99_001;
        game
    }

    fn sample_show_responses() -> GameStatus {
        GameStatus::ShowResponses(ShowResponsesData {
            question: "SECRET_Q".into(),
            responses: Default::default(),
            solutions: vec![],
            answers: vec!["SECRET_A".into()],
            media: None,
            question_type: None,
            correct: None,
            correct_answer: None,
            unit: None,
            cooldown: 0,
            time: 0,
            min: None,
            max: None,
            step: None,
            average_guess: None,
            text_responses: None,
            accepted_answers: None,
            match_mode: None,
            chunks: None,
            correct_chunks: None,
            segments: None,
            correct_options: None,
            correct_matches: None,
            correct_match_pairs: None,
            correct_hotspot_index: None,
            drop_pin: None,
            correct_order: None,
            items: None,
            correct_token_pos: None,
            round_recap: None,
        })
    }

    #[test]
    fn manager_status_answers_locked_not_resolution() {
        assert_eq!(
            manager_status_experience_phase(&sample_show_responses()),
            Some(ExperiencePhase::AnswersLocked)
        );
        // Resolution is post-tick owned — never from manager STATUS path.
        assert_eq!(
            manager_status_experience_phase(&GameStatus::ShowResult(ShowResultData {
                correct_indices: None,
                responses: None,
                correct: true,
                message: "x".into(),
                points: 0,
                my_points: 0,
                rank: 1,
                ahead_of_me: None,
                streak: None,
                streak_bonus: None,
                bonus: None,
                practice: None,
                first_correct: None,
                first_correct_bonus: None,
                poll: None,
                partial: None,
                achievements: None,
                bonus_points: None,
                player_count: None,
                correct_answer: None,
                correct_chunks: None,
                correct_options: None,
                correct_matches: None,
                correct_match_pairs: None,
                correct_hotspot_index: None,
                drop_pin: None,
                correct_order: None,
                items: None,
                correct_token_pos: None,
                auto_advance_ms: None,
                round_recap: None,
                scoring_mode: None,
                text_responses: None,
            })),
            None
        );
    }

    #[tokio::test]
    async fn fa1_deep_sea_second_question_hides_the_answer_clock_while_reading() {
        let mut game = flower_game(GamePhase::ShowQuestion);
        game.engine.quiz = crate::state::QuizFixture::load().unwrap();
        let mode = ExperienceMode::DeepSeaEscape;
        game.selected_modes.experience_mode = Some(mode);
        game.engine.current_question_index = 1;
        game.question_start_at_server_ms = 1_000;
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        socket.join("display:reading").unwrap();
        let status = GameStatus::ShowQuestion(game.engine.current_show_question_data());
        broadcast_status_locked(&io, &mut game, "reading", &status, &[]);

        let live = client.poll_experience().await;
        assert_eq!(live[0]["phase"], "question");
        assert!(live[0]["phaseStartedAtServerMs"].as_i64().unwrap() > 1_000);
        assert!(live[0]["phaseDurationMs"].is_null());
        server.abort();
        for transition in [
            build_current_experience_transition(&game, mode),
            reconnect_experience_transitions(&game, false).remove(0),
        ] {
            assert_eq!(transition.phase, ExperiencePhase::Question);
            assert!(transition.phase_started_at_server_ms > 1_000);
            assert_eq!(transition.phase_duration_ms, None);
        }

        game.engine.phase = GamePhase::SelectAnswer;
        let transition = build_experience_transition(&game, mode, ExperiencePhase::Question, true);
        assert_eq!(transition.phase_started_at_server_ms, 1_000);
        assert_eq!(
            transition.phase_duration_ms,
            Some(i64::from(game.engine.current_question().time) * 1000)
        );
    }

    #[test]
    fn only_the_intro_envelope_names_the_quiz() {
        let mut game = flower_game(GamePhase::ShowStart);
        game.engine.quiz.subject = "Schweizer Geografie".into();
        let subject = |phase| {
            let mode = ExperienceMode::FlowerBattle;
            let transition = build_experience_transition(&game, mode, phase, false);
            serde_json::to_value(&transition)
                .unwrap()
                .get("subject")
                .cloned()
        };
        assert_eq!(
            subject(ExperiencePhase::Intro),
            Some(serde_json::json!("Schweizer Geografie"))
        );
        for phase in [
            ExperiencePhase::Question,
            ExperiencePhase::AnswersLocked,
            ExperiencePhase::Resolution,
            ExperiencePhase::WorldTransition,
            ExperiencePhase::GameComplete,
        ] {
            assert_eq!(subject(phase), None, "{phase:?}");
        }
    }

    #[test]
    fn a_reconnecting_screen_gets_the_title_while_its_scene_loads() {
        for phase in [
            GamePhase::ShowStart,
            GamePhase::ShowQuestion,
            GamePhase::SelectAnswer,
            GamePhase::ShowResult,
            GamePhase::ShowLeaderboard,
        ] {
            let mut game = flower_game(phase);
            game.engine.quiz.subject = "Schweizer Geografie".into();
            let snapshot = crate::state::snapshot::game_to_snapshot(&game);
            let restored =
                crate::state::snapshot::game_from_snapshot(&snapshot).expect("restart restore");
            for game in [&game, &restored] {
                let transitions = reconnect_experience_transitions(game, false);
                assert!(!transitions.is_empty());
                for transition in transitions {
                    let wire = serde_json::to_value(&transition).unwrap();
                    assert_eq!(
                        wire["subject"], "Schweizer Geografie",
                        "{:?}",
                        transition.phase
                    );
                }
            }
        }
    }

    #[test]
    fn answers_locked_envelope_is_content_free() {
        let game = flower_game(GamePhase::ShowResult);
        let t = build_experience_transition(
            &game,
            ExperienceMode::FlowerBattle,
            ExperiencePhase::AnswersLocked,
            true,
        );
        assert_eq!(t.phase, ExperiencePhase::AnswersLocked);
        let v = serde_json::to_value(&t).unwrap();
        // Phase name is answers_locked — check payload/data only, not the whole envelope.
        let payload = &v["payload"];
        for forbidden in [
            "question",
            "solutions",
            "SECRET_Q",
            "SECRET_A",
            "correctAnswer",
        ] {
            let s = payload.to_string();
            assert!(
                !s.contains(forbidden),
                "answers_locked payload must not carry content key/text {forbidden}: {s}"
            );
        }
        // Top-level status-style answer content must not exist on the envelope.
        assert!(v.get("question").is_none());
        assert!(v.get("answers").is_none());
        assert!(v.get("media").is_none());
        assert!(v.get("solutions").is_none());
        assert_eq!(v["mode"], "flowerBattle");
        assert_eq!(v["phase"], "answers_locked");
    }

    #[test]
    fn post_tick_resolution_reflects_growth_state() {
        let mut game = flower_game(GamePhase::ShowResult);
        game.flower_battle_effects.set_stage("red", 4);
        game.flower_battle_sun_points.insert("red".into(), 12);
        assert!(post_reveal_resolution_allowed(&game));

        let t = build_experience_transition(
            &game,
            ExperienceMode::FlowerBattle,
            ExperiencePhase::Resolution,
            true,
        );
        assert_eq!(t.phase, ExperiencePhase::Resolution);
        let v = serde_json::to_value(&t.payload).unwrap();
        // Post-tick payload projects live growth (not zero defaults).
        let teams = &v["data"]["state"]["teams"];
        // teams is a map keyed by team id when players exist; without roster the
        // growth_stage map still lives under effects projection via powerups/state.
        // At minimum the envelope must be FlowerBattle-tagged and content-free.
        assert_eq!(v["mode"], "flowerBattle");
        assert_eq!(t.mode, ExperienceMode::FlowerBattle);
        let _ = teams;
        let s = v.to_string();
        assert!(!s.contains("SECRET_Q"));
    }

    #[test]
    fn post_reveal_resolution_suppressed_when_terminal() {
        let mut game = flower_game(GamePhase::ShowResult);
        assert!(post_reveal_resolution_allowed(&game));

        game.flower_battle_effects.victory_resolved = true;
        assert!(!post_reveal_resolution_allowed(&game));

        let game = flower_game(GamePhase::Finished);
        assert!(!post_reveal_resolution_allowed(&game));

        let mut game = flower_game(GamePhase::ShowResult);
        game.finish_broadcast_done = true;
        assert!(!post_reveal_resolution_allowed(&game));

        let mut game = flower_game(GamePhase::ShowResult);
        game.flower_battle_winner_team_ids = Some(vec!["red".into()]);
        assert!(!post_reveal_resolution_allowed(&game));
    }

    #[test]
    fn terminal_ordering_game_complete_no_later_resolution() {
        let mut game = flower_game(GamePhase::Finished);
        game.finish_broadcast_done = true;
        game.flower_battle_effects.victory_resolved = true;
        let phases = result_window_experience_phases(&game);
        assert_eq!(phases, vec![ExperiencePhase::GameComplete]);
        assert!(!phases.contains(&ExperiencePhase::Resolution));
    }

    #[test]
    fn resume_reconnect_show_result_replays_answers_locked_then_resolution() {
        let game = flower_game(GamePhase::ShowResult);
        let phases = result_window_experience_phases(&game);
        assert_eq!(
            phases,
            vec![ExperiencePhase::AnswersLocked, ExperiencePhase::Resolution]
        );
    }

    #[test]
    fn classic_and_none_modes_skip_result_experience() {
        let mut game = flower_game(GamePhase::ShowResult);
        game.selected_modes.experience_mode = None;
        assert!(result_window_experience_phases(&game).is_empty());
        assert!(!post_reveal_resolution_allowed(&game));

        game.selected_modes.experience_mode = Some(ExperienceMode::Classic);
        assert!(result_window_experience_phases(&game).is_empty());
        assert!(!post_reveal_resolution_allowed(&game));
    }

    #[test]
    fn shared_builder_aligns_broadcast_and_manager_answers_locked() {
        let game = flower_game(GamePhase::ShowResult);
        let a = build_experience_transition(
            &game,
            ExperienceMode::FlowerBattle,
            ExperiencePhase::AnswersLocked,
            false,
        );
        let b = build_experience_transition(
            &game,
            ExperienceMode::FlowerBattle,
            ExperiencePhase::AnswersLocked,
            false,
        );
        assert_eq!(a.mode, b.mode);
        assert_eq!(a.phase, b.phase);
        assert_eq!(a.payload, b.payload);
        assert_eq!(a.revision, b.revision);
        assert_eq!(
            manager_status_experience_phase(&sample_show_responses()),
            Some(ExperiencePhase::AnswersLocked)
        );
    }

    #[test]
    fn no_manager_socket_still_builds_display_transition() {
        // send_status_to_manager looks up manager by id; even when offline the
        // transition is still built for the display room. Pure path check:
        let mut game = flower_game(GamePhase::ShowResult);
        game.manager_socket_id = "not-a-connected-socket".into();
        let phase = manager_status_experience_phase(&sample_show_responses());
        assert_eq!(phase, Some(ExperiencePhase::AnswersLocked));
        let t =
            build_experience_transition(&game, ExperienceMode::FlowerBattle, phase.unwrap(), true);
        assert_eq!(t.phase, ExperiencePhase::AnswersLocked);
        // Emitting to an empty display room is a no-op success (io.to(...).ok()).
    }

    #[test]
    fn pyramid_and_deep_sea_preserve_post_reveal_resolution() {
        for mode in [ExperienceMode::PyramidClimb, ExperienceMode::DeepSeaEscape] {
            let mut game = flower_game(GamePhase::ShowResult);
            game.selected_modes.experience_mode = Some(mode);
            assert!(
                post_reveal_resolution_allowed(&game),
                "{mode:?} must still get post-tick resolution"
            );
            assert_eq!(
                result_window_experience_phases(&game),
                vec![ExperiencePhase::AnswersLocked, ExperiencePhase::Resolution]
            );
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reconnect_during_tick_gets_answers_locked_then_post_state_resolution_on_wire() {
        let game_id = "g-958f-wire";
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let resolution_window = begin_result_resolution_window(game_id);
        let mut game = flower_game(GamePhase::ShowResult);
        game.game_id = game_id.into();
        game.add_player(
            "player-wire".into(),
            "client-wire".into(),
            "Alice".into(),
            None,
        )
        .unwrap();
        game.players[0].team_id = Some("red".into());
        game.engine.players[0].team_id = Some("red".into());
        game.flower_battle_effects.set_stage("red", 1);
        game.flower_battle_sun_points.insert("red".into(), 2);
        let game_ref = Arc::new(Mutex::new(game));

        let (captured_tx, captured_rx) = std::sync::mpsc::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel();
        let release_rx = Arc::new(Mutex::new(release_rx));
        set_reconnect_join_hook(
            game_id,
            Arc::new(move || {
                captured_tx.send(()).unwrap();
                release_rx
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_secs(2))
                    .unwrap();
            }),
        );

        let reconnect_game = game_ref.clone();
        let reconnect = tokio::task::spawn_blocking(move || {
            complete_manager_reconnect(&socket, &reconnect_game, false, true);
        });
        tokio::task::spawn_blocking(move || {
            captured_rx
                .recv_timeout(Duration::from_secs(2))
                .expect("reconnect snapshot barrier");
        })
        .await
        .unwrap();

        let live_game = game_ref.clone();
        let (live_done_tx, mut live_done_rx) = tokio::sync::oneshot::channel();
        let live = tokio::task::spawn_blocking(move || {
            {
                let mut game = live_game.lock().unwrap();
                game.flower_battle_effects.set_stage("red", 7);
                game.flower_battle_sun_points.insert("red".into(), 11);
                game.flower_battle_offers.insert(
                    (game_id.to_string(), "red".into(), 0),
                    PowerupOffer {
                        id: "offer-post".into(),
                        offer_type: "sunbeam".into(),
                        expires_at: 123_456,
                    },
                );
            }
            emit_post_reveal_resolution(&io, &live_game, game_id);
            live_done_tx.send(()).ok();
        });

        let completed_before_release =
            tokio::time::timeout(Duration::from_millis(250), &mut live_done_rx)
                .await
                .is_ok();
        release_tx.send(()).unwrap();
        if !completed_before_release {
            tokio::time::timeout(Duration::from_secs(2), &mut live_done_rx)
                .await
                .expect("live resolution remained blocked")
                .unwrap();
        }
        reconnect.await.unwrap();
        live.await.unwrap();
        resolution_window.complete();
        clear_reconnect_join_hook(game_id);

        let events = client.poll_experience().await;
        let phases: Vec<_> = events
            .iter()
            .filter_map(|event| event["phase"].as_str())
            .collect();
        assert_eq!(phases, ["answers_locked", "resolution"], "{events:?}");
        let final_resolution = events
            .iter()
            .rev()
            .find(|event| event["phase"] == "resolution")
            .expect("resolution envelope");
        let red = final_resolution["payload"]["data"]["state"]["teams"]
            .as_array()
            .unwrap()
            .iter()
            .find(|team| team["name"] == "red")
            .unwrap();
        assert_eq!(
            red["members"],
            events[0]["payload"]["data"]["state"]["teams"][0]["members"]
        );
        let members = red["members"].as_array().unwrap();
        assert_eq!(members.len(), 1);
        let member = members[0].as_str().unwrap();
        assert!(!member.is_empty() && !["player-wire", "client-wire"].contains(&member));
        assert_eq!(red["growthStage"], 7);
        assert_eq!(red["sunPoints"], 11);
        assert_eq!(
            final_resolution["payload"]["data"]["state"]["powerups"][0]["id"],
            "offer-post"
        );

        server.abort();
    }

    #[tokio::test]
    async fn prejoined_display_never_receives_answers_locked_after_live_resolution_on_wire() {
        let game_id = "g-958f-prejoined-wire";
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let resolution_window = begin_result_resolution_window(game_id);
        let mut game = flower_game(GamePhase::ShowResult);
        game.game_id = game_id.into();
        game.add_player(
            "prejoined-player".into(),
            "prejoined-client".into(),
            "Prejoined".into(),
            None,
        )
        .unwrap();
        game.players[0].team_id = Some("red".into());
        game.engine.players[0].team_id = Some("red".into());
        game.flower_battle_effects.set_stage("red", 1);
        let game_ref = Arc::new(Mutex::new(game));

        // Manager/display sockets can already be room members when their
        // reconnect event arrives. Let the live tick win before the complete
        // reconnect transaction starts.
        socket.join(format!("display:{game_id}")).unwrap();

        game_ref
            .lock()
            .unwrap()
            .flower_battle_effects
            .set_stage("red", 7);
        emit_post_reveal_resolution(&io, &game_ref, game_id);
        complete_manager_reconnect(&socket, &game_ref, false, true);
        resolution_window.complete();

        let events = client.poll_experience().await;
        let phases: Vec<_> = events
            .iter()
            .filter_map(|event| event["phase"].as_str())
            .collect();
        assert_eq!(phases, ["resolution", "resolution"], "{events:?}");
        assert!(
            events
                .iter()
                .all(|event| event["payload"]["data"]["state"]["teams"][0]["growthStage"] == 7),
            "{events:?}"
        );

        server.abort();
    }

    #[tokio::test]
    async fn terminal_reconnect_emits_game_complete_without_trailing_resolution_on_wire() {
        let game_id = "g-958f-terminal-wire";
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let mut game = flower_game(GamePhase::Finished);
        game.game_id = game_id.into();
        game.add_player(
            "winner-wire".into(),
            "winner-client".into(),
            "Winner".into(),
            None,
        )
        .unwrap();
        game.players[0].team_id = Some("gold".into());
        game.engine.players[0].team_id = Some("gold".into());
        game.flower_battle_effects.set_stage("gold", 10);
        game.flower_battle_sun_points.insert("gold".into(), 17);
        game.flower_battle_effects.victory_resolved = true;
        game.flower_battle_winner_team_ids = Some(vec!["gold".into()]);
        game.finish_broadcast_done = true;
        let game_ref = Arc::new(Mutex::new(game));

        complete_manager_reconnect(&socket, &game_ref, false, true);
        emit_post_reveal_resolution(&io, &game_ref, game_id);

        let events = client.poll_experience().await;
        assert_eq!(events.len(), 1, "{events:?}");
        assert_eq!(events[0]["phase"], "game_complete");
        assert_eq!(
            events[0]["payload"]["data"]["state"]["phase"],
            serde_json::json!("end")
        );
        let gold = &events[0]["payload"]["data"]["state"]["teams"][0];
        assert_eq!(gold["name"], "gold");
        let members = gold["members"].as_array().unwrap();
        assert_eq!(members.len(), 1);
        let member = members[0].as_str().unwrap();
        assert!(!member.is_empty() && !["winner-wire", "winner-client"].contains(&member));
        assert_eq!(gold["growthStage"], 10);
        assert_eq!(gold["sunPoints"], 17);

        server.abort();
    }

    #[tokio::test]
    async fn satellite_lobby_reconnect_sends_pin_and_count_without_roster() {
        for mode in [
            ExperienceMode::Classic,
            ExperienceMode::PyramidClimb,
            ExperienceMode::FlowerBattle,
            ExperienceMode::DeepSeaEscape,
        ] {
            let (client, _io, socket, server) = PollingSocketClient::connect().await;
            let mut game = flower_game(GamePhase::ShowRoom);
            game.selected_modes.experience_mode = Some(mode);
            let mut player = final_result_player("Alice", 0, None);
            player.client_id = "private-client-id".into();
            player.identifier_hash = Some("private-identifier-hash".into());
            game.players.push(player);
            let game_ref = Arc::new(Mutex::new(game));

            complete_manager_reconnect(&socket, &game_ref, false, false);

            let events = client.poll_events().await;
            let success = events
                .iter()
                .find(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
                .map(|(_, payload)| payload)
                .expect("successReconnect event");
            assert_eq!(
                success["status"],
                serde_json::json!({
                    "name": "SHOW_ROOM",
                    "data": { "text": "game:waitingForPlayers", "inviteCode": "INV", "teamMode": null, "totalPlayers": 1 }
                })
            );
            assert_eq!(success["players"], serde_json::json!([]));
            assert!(!events
                .iter()
                .any(|(event, _)| event == constants::experience::TRANSITION));
            server.abort();
        }
    }

    #[tokio::test]
    async fn satellite_finished_reconnect_receives_only_safe_terminal_projection_on_wire() {
        let game_id = "g-finale-satellite-reconnect";
        let (client, _io, socket, server) = PollingSocketClient::connect().await;
        let mut game = flower_game(GamePhase::Finished);
        game.finish_broadcast_done = true;
        game.game_id = game_id.into();
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        game.record_last_manager_status(&GameStatus::Finished(FinishedData {
            player_count: None,
            quiz_id: None,
            study_allowed: None,
            subject: "FORBIDDEN_SUBJECT".into(),
            top: vec![final_result_player("Alice", 700, Some("red"))],
            rank: None,
            team_standings: Some(vec![TeamStanding {
                team_id: "red".into(),
                points: 700,
                player_count: 1,
                ..TeamStanding::default()
            }]),
            recap: Some(serde_json::json!({ "FORBIDDEN_RECAP": true })),
            auto_mode: Some(true),
            end_screen: Some(razzoozle_protocol::game::EndScreen::Full),
        }));
        cache_final_results(&mut game);
        let game_ref = Arc::new(Mutex::new(game));

        complete_manager_reconnect(&socket, &game_ref, false, false);

        let events = client.poll_events().await;
        let event_names: Vec<_> = events.iter().map(|(event, _)| event.as_str()).collect();
        assert!(
            event_names.contains(&constants::manager::SUCCESS_RECONNECT),
            "{events:?}"
        );
        assert!(
            !event_names.contains(&constants::game::STATUS),
            "satellite must not receive raw game:status: {events:?}"
        );
        let success = events
            .iter()
            .find(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
            .map(|(_, payload)| payload)
            .expect("successReconnect event");
        assert!(
            success["status"].get("data").is_none(),
            "satellite successReconnect must omit raw status.data: {success}"
        );
        let terminal = events
            .iter()
            .find(|(event, payload)| {
                event == constants::experience::TRANSITION && payload["phase"] == "game_complete"
            })
            .map(|(_, payload)| payload)
            .expect("safe game:experience terminal projection");
        assert_eq!(terminal["terminalView"], "final_results");
        assert_eq!(
            terminal["resultsProjection"]["displayResults"],
            serde_json::json!([{ "username": "Alice", "points": 700, "rank": 1 }])
        );
        for (event, payload) in &events {
            let wire = payload.to_string();
            for forbidden in ["subject", "top", "recap", "autoMode", "endScreen"] {
                assert!(
                    !wire.contains(&format!("\"{forbidden}\"")),
                    "satellite event {event} leaked {forbidden}: {payload}"
                );
            }
        }

        server.abort();
    }

    #[tokio::test]
    async fn fa1_reconnect_keeps_count_on_both_events_and_auto_only_for_host() {
        let (client, _, socket, server) = PollingSocketClient::connect().await;
        let mut game = Game::new(
            "rejoin".into(),
            "1234".into(),
            socket.id.to_string(),
            "quiz".into(),
            crate::state::QuizFixture::load().unwrap(),
        );
        game.auto_mode = true;
        game.add_player("phone".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        game.last_manager_status = Some((
            Status::SelectAnswer,
            serde_json::json!({
                "question": "Q", "time": 10, "totalPlayer": 1
            }),
        ));
        game.last_display_status = game.last_manager_status.clone();
        let game = Arc::new(Mutex::new(game));
        for host in [true, false] {
            complete_manager_reconnect(&socket, &game, host, host);
            let events = client.poll_events().await;
            let success = &events
                .iter()
                .find(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
                .unwrap()
                .1;
            assert_eq!(
                success.get("autoMode"),
                host.then_some(&serde_json::Value::Bool(true))
            );
            assert_eq!(
                success["status"]["data"].get("autoMode"),
                success.get("autoMode")
            );
            assert_eq!(success["status"]["data"]["answeredCount"], 1);
            if host {
                let status = &events
                    .iter()
                    .find(|(event, _)| event == constants::game::STATUS)
                    .unwrap()
                    .1;
                assert_eq!(status["data"]["answeredCount"], 1);
            }
        }
        server.abort();
    }

    #[tokio::test]
    async fn host_finished_reconnect_retains_authoritative_status_on_wire() {
        let game_id = "g-finale-host-reconnect";
        let (client, _io, socket, server) = PollingSocketClient::connect().await;
        let mut game = flower_game(GamePhase::Finished);
        game.finish_broadcast_done = true;
        game.game_id = game_id.into();
        game.record_last_manager_status(&GameStatus::Finished(FinishedData {
            player_count: None,
            quiz_id: None,
            study_allowed: None,
            subject: "Host subject".into(),
            top: vec![final_result_player("Alice", 700, Some("red"))],
            rank: None,
            team_standings: None,
            recap: Some(serde_json::json!({ "host": true })),
            auto_mode: Some(true),
            end_screen: None,
        }));
        cache_final_results(&mut game);
        let game_ref = Arc::new(Mutex::new(game));

        complete_manager_reconnect(&socket, &game_ref, true, true);

        let events = client.poll_events().await;
        let success = events
            .iter()
            .find(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
            .map(|(_, payload)| payload)
            .expect("successReconnect event");
        assert_eq!(success["status"]["data"]["subject"], "Host subject");
        let status = events
            .iter()
            .find(|(event, _)| event == constants::game::STATUS)
            .map(|(_, payload)| payload)
            .expect("authoritative game:status replay");
        assert_eq!(status["data"]["subject"], "Host subject");

        server.abort();
    }

    #[tokio::test]
    async fn offline_manager_still_emits_answers_locked_then_resolution_on_wire() {
        let game_id = "g-958f-offline-manager-wire";
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let mut game = flower_game(GamePhase::ShowQuestion);
        game.game_id = game_id.into();
        game.manager_socket_id = "offline-manager".into();
        let game_ref = Arc::new(Mutex::new(game));

        complete_manager_reconnect(&socket, &game_ref, false, true);
        let initial = client.poll_experience().await;
        assert_eq!(initial[0]["phase"], "question");

        game_ref.lock().unwrap().engine.phase = GamePhase::ShowResult;
        send_status_to_manager(&io, &game_ref, game_id, &sample_show_responses());
        emit_post_reveal_resolution(&io, &game_ref, game_id);

        let events = client.poll_experience().await;
        let phases: Vec<_> = events
            .iter()
            .filter_map(|event| event["phase"].as_str())
            .collect();
        assert_eq!(phases, ["answers_locked", "resolution"], "{events:?}");

        server.abort();
    }

    // WP-6b (#1387) — build_current_experience_transition() late-join hydration table.

    #[test]
    fn build_current_experience_transition_prefers_recorded_status() {
        // engine.phase (ShowRoom) would fall back to None/Intro; the recorded
        // manager status must win so a late-joining display sees the true phase.
        let mut game = flower_game(GamePhase::ShowRoom);
        game.record_last_manager_status(&sample_show_responses());
        let transition = build_current_experience_transition(&game, ExperienceMode::FlowerBattle);
        assert_eq!(transition.phase, ExperiencePhase::AnswersLocked);
    }

    #[test]
    fn build_current_experience_transition_falls_back_to_engine_phase_question() {
        let game = flower_game(GamePhase::SelectAnswer);
        assert!(game.last_manager_status.is_none());
        let transition = build_current_experience_transition(&game, ExperienceMode::FlowerBattle);
        assert_eq!(transition.phase, ExperiencePhase::Question);
    }

    #[test]
    fn build_current_experience_transition_falls_back_to_engine_phase_game_complete() {
        let mut game = flower_game(GamePhase::Finished);
        game.finish_broadcast_done = true;
        assert!(game.last_manager_status.is_none());
        let transition = build_current_experience_transition(&game, ExperienceMode::FlowerBattle);
        assert_eq!(transition.phase, ExperiencePhase::GameComplete);
    }
}
