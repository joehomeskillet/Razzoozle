//! Pyramid team-step projection and reveal-window detection.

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
