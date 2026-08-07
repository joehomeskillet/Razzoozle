//! Pyramid team-step projection and reveal-window detection.

use crate::state::Game;
use razzoozle_engine::flower_battle::is_finale_night;
use razzoozle_engine::scoring::FINALE_SCORE_MULTIPLIER;
use razzoozle_engine::state::GamePhase;

/// Post-reveal window: the only phases in which the reveal data (correct
/// answers, etc.) may be broadcasted (reveal discipline, design §2 + §5.3).
pub(crate) fn in_post_reveal_window(phase: &GamePhase) -> bool {
    matches!(
        phase,
        GamePhase::ShowResult
            | GamePhase::ShowRoundRecap
            | GamePhase::ShowLeaderboard
            | GamePhase::Finished
    )
}

/// Points multiplier for the CURRENT question (owner decision 2026-08-07,
/// "Schlussrunden zählen doppelt", WP tens-1): [`FINALE_SCORE_MULTIPLIER`]
/// inside the finale window (last two questions — `is_finale_night`), `1.0`
/// outside it. Single place `pyramid_display`/`deep_sea_display` read from
/// for the wire badge, so it can never drift from what
/// `socket::reveal_helpers::finale_bonus_active_for` actually scored (same
/// `is_finale_night` call, same `current_question_index`/`quiz.questions.len()`
/// inputs).
pub(crate) fn finale_score_multiplier(game: &Game) -> f64 {
    let idx = game.engine.current_question_index as u32;
    let total = game.engine.quiz.questions.len() as u32;
    if is_finale_night(idx, total) {
        FINALE_SCORE_MULTIPLIER
    } else {
        1.0
    }
}
