use super::answer::answer_token_gate;
use super::HandlerCtx;
use crate::socket::items::{can_cast_pyramid_wager, maybe_advance_pyramid};
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::PlayerSelectConfidence;
use socketioxide::extract::{AckSender, Data, SocketRef};
use std::time::{SystemTime, UNIX_EPOCH};

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// Registers `player:selectConfidence` — pyramid confidence wager during
/// answer lock-in while the answer window is open.
///
/// The player UI mounts on the party route after the regular answer is locked.
/// Votes are stored until
/// the result dwell ends; resolution is applied once via
/// [`crate::socket::manager::game_flow::pyramid_confidence::resolve_pyramid_confidence`]
/// so the stake lands before the climb re-projects (scene-quality §7.2).
pub(super) fn register_select_confidence(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::SELECT_CONFIDENCE, {
        let registry = ctx.registry.clone();
        let client_id = ctx.client_id.clone();

        move |socket: SocketRef, ack: AckSender, Data::<PlayerSelectConfidence>(payload)| {
            let registry = registry.clone();
            let client_id = client_id.clone();
            let game_id = payload.game_id.clone();
            let confidence = payload.confidence;
            let player_token = payload.player_token.clone();

            tokio::spawn(async move {
                let accepted = handle_select_confidence(
                    registry,
                    client_id,
                    game_id,
                    confidence,
                    player_token,
                )
                .await;
                if !accepted {
                    // Cached clients still listen for the original denial event.
                    socket
                        .emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer")
                        .ok();
                }
                ack.send(&accepted).ok();
            });
        }
    });
}

async fn handle_select_confidence(
    registry: std::sync::Arc<tokio::sync::RwLock<crate::state::GameRegistry>>,
    client_id: String,
    game_id: String,
    confidence: razzoozle_protocol::player::PyramidConfidenceLevel,
    player_token: String,
) -> bool {
    let device = crate::http::logs::log_device_ref(&client_id);
    let game_opt = {
        let registry = registry.read().await;
        registry.get_game_by_id(&game_id)
    };

    let Some(game_ref) = game_opt else {
        tracing::warn!("selectConfidence denied: reason=game_not_found");
        return false;
    };

    let mut game = game_ref.lock().unwrap();

    if game.selected_modes.experience_mode != Some(ExperienceMode::PyramidClimb) {
        tracing::warn!(
            "selectConfidence denied: not PyramidClimb (game={}, client_id={})",
            game_id,
            device
        );
        return false;
    }

    // Wager is cast before reveal (the client usually shows WAIT).
    // ShowResult is post-reveal — votes there would race resolve and be dropped.
    if !game.answer_window_open() {
        tracing::warn!(
            "selectConfidence denied: answer window closed in phase {:?} (game={}, client_id={})",
            game.engine.phase,
            game_id,
            device
        );
        return false;
    }

    if game.pyramid_confidence_resolved {
        tracing::warn!(
            "selectConfidence denied: already resolved (game={}, client_id={})",
            game_id,
            device
        );
        return false;
    }

    let Some(player) = game.players.iter().find(|p| p.client_id == client_id) else {
        tracing::warn!(
            "selectConfidence denied: player not in game (game={}, client_id={})",
            game_id,
            device
        );
        return false;
    };

    // SEC-01: token↔player match (mirrors powerup_vote / answer).
    if !answer_token_gate(player.player_token.as_deref(), Some(player_token.as_str())) {
        tracing::warn!(
            "selectConfidence denied: playerToken mismatch/missing (game={}, client_id={})",
            game_id,
            device
        );
        return false;
    }

    if !can_cast_pyramid_wager(player) {
        tracing::warn!(
            "selectConfidence denied: ineligible voter (game={}, client_id={})",
            game_id,
            device
        );
        return false;
    }

    // Store / overwrite with latest cast timestamp (timestamp-sorted at resolve).
    game.pyramid_confidence_votes
        .insert(client_id.clone(), (confidence, now_ms()));

    tracing::debug!(
        "selectConfidence accepted: game={}, client_id={}, confidence={:?}, votes={}",
        game_id,
        device,
        confidence,
        game.pyramid_confidence_votes.len()
    );
    maybe_advance_pyramid(&game);
    true
}

#[cfg(test)]
mod tests {
    use super::{register_select_confidence, HandlerCtx};
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::socket::test_support::{capture_logs, captured_logs};
    use crate::state::{GameRegistry, QuizFixture};
    use razzoozle_protocol::constants;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    #[tokio::test]
    async fn unknown_game_id_is_logged_as_a_fixed_reason() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().unwrap();
        let registry = GameRegistry::new(&None, quiz).await;
        register_select_confidence(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "tablet".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        capture_logs();
        client
            .emit_with_ack(
                constants::player::SELECT_CONFIDENCE,
                Some(serde_json::json!({
                    "gameId": "Zebrafink 482913",
                    "confidence": "low",
                    "playerToken": "token",
                })),
            )
            .await;
        let mut packets = client.poll_packets().await;
        if !packets.contains("431[") {
            packets.push('\u{1e}');
            packets.push_str(&client.poll_packets().await);
        }
        assert!(packets.contains(constants::game::ERROR_MESSAGE));
        assert!(packets.split('\u{1e}').any(|packet| packet == "431[false]"));
        let logs = captured_logs();
        let expected = "selectConfidence denied: reason=game_not_found";
        assert!(logs.lines().any(|line| line.ends_with(expected)), "{logs}");
        assert!(!logs.contains("Zebrafink"), "{logs}");
        assert!(!logs.contains("482913"), "{logs}");
        server.abort();
    }
}
