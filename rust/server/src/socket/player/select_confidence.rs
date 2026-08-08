use super::answer::answer_token_gate;
use super::HandlerCtx;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::PlayerSelectConfidence;
use socketioxide::extract::{Data, SocketRef};
use std::time::{SystemTime, UNIX_EPOCH};

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn emit_denied(socket: &SocketRef, reason_key: &str) {
    socket.emit(constants::game::ERROR_MESSAGE, reason_key).ok();
}

/// Registers `player:selectConfidence` — pyramid confidence wager during
/// answer lock-in (gate: `GamePhase::SelectAnswer` only).
///
/// The player UI mounts on SELECT_ANSWER after the regular answer is locked
/// (see `PyramidConfidenceSelector` + `Answers.tsx`). Votes are stored until
/// the result dwell ends; resolution is applied once via
/// [`crate::socket::manager::game_flow::pyramid_confidence::resolve_pyramid_confidence`]
/// so the stake lands before the climb re-projects (scene-quality §7.2).
pub(super) fn register_select_confidence(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::SELECT_CONFIDENCE, {
        let registry = ctx.registry.clone();
        let client_id = ctx.client_id.clone();

        move |socket: SocketRef, Data::<PlayerSelectConfidence>(payload)| {
            let registry = registry.clone();
            let client_id = client_id.clone();
            let game_id = payload.game_id.clone();
            let confidence = payload.confidence;
            let player_token = payload.player_token.clone();

            tokio::spawn(async move {
                handle_select_confidence(
                    socket,
                    registry,
                    client_id,
                    game_id,
                    confidence,
                    player_token,
                )
                .await;
            });
        }
    });
}

async fn handle_select_confidence(
    socket: SocketRef,
    registry: std::sync::Arc<tokio::sync::RwLock<crate::state::GameRegistry>>,
    client_id: String,
    game_id: String,
    confidence: razzoozle_protocol::player::PyramidConfidenceLevel,
    player_token: String,
) {
    let game_opt = {
        let registry = registry.read().await;
        registry.get_game_by_id(&game_id)
    };

    let Some(game_ref) = game_opt else {
        tracing::warn!(
            "selectConfidence denied: game not found (game={}, client_id={})",
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    };

    let now = now_ms();
    let mut game = game_ref.lock().unwrap();

    if game.selected_modes.experience_mode != Some(ExperienceMode::PyramidClimb) {
        tracing::warn!(
            "selectConfidence denied: not PyramidClimb (game={}, client_id={})",
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    }

    // Wager is cast before reveal (client mounts on SELECT_ANSWER).
    // ShowResult is post-reveal — votes there would race resolve and be dropped.
    if game.engine.phase != GamePhase::SelectAnswer {
        tracing::warn!(
            "selectConfidence denied: invalid phase {:?} (game={}, client_id={})",
            game.engine.phase,
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    }

    if game.pyramid_confidence_resolved {
        tracing::warn!(
            "selectConfidence denied: already resolved (game={}, client_id={})",
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    }

    let Some(player) = game.players.iter().find(|p| p.client_id == client_id) else {
        tracing::warn!(
            "selectConfidence denied: player not in game (game={}, client_id={})",
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    };

    // SEC-01: token↔player match (mirrors powerup_vote / answer).
    if !answer_token_gate(player.player_token.as_deref(), Some(player_token.as_str())) {
        tracing::warn!(
            "selectConfidence denied: playerToken mismatch/missing (game={}, client_id={})",
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    }

    if player.is_bot == Some(true) || !player.connected {
        tracing::warn!(
            "selectConfidence denied: ineligible voter (game={}, client_id={})",
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    }

    if player
        .team_id
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .is_none()
    {
        tracing::warn!(
            "selectConfidence denied: no team (game={}, client_id={})",
            game_id,
            client_id
        );
        emit_denied(&socket, "errors:game.invalidAnswer");
        return;
    }

    // Store / overwrite with latest cast timestamp (timestamp-sorted at resolve).
    game.pyramid_confidence_votes
        .insert(client_id.clone(), (confidence, now));

    tracing::debug!(
        "selectConfidence accepted: game={}, client_id={}, confidence={:?}, votes={}",
        game_id,
        client_id,
        confidence,
        game.pyramid_confidence_votes.len()
    );
}
