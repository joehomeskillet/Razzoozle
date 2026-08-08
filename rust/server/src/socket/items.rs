//! `player:item:apply` — NO-OP server stub (WP p0-add-items-skeleton).
//!
//! Wire contract (R23):
//!   - Event name: `razzoozle_protocol::constants::player::ITEM_APPLY`
//!   - Payload: `razzoozle_protocol::player::PlayerItemApply`
//!     { game_id, item_id, target_team_id?, player_token }
//!
//! Why a stub:
//!   - Skeleton milestone: the Pyramid player HUD now emits
//!     `player:item:apply` on tap; we MUST accept the event so the
//!     socketioxide runtime does not flag a missing handler
//!     (silent-hang gotcha — see LESSONS R8 / "Client-emitted vs.
//!     Rust-handled events must be cross-checked every time").
//!   - We deliberately do NOT touch engine state here: the engine
//!     state for skip / push-down lands in a follow-up WP that
//!     reuses the existing `pyramid_confidence_votes` flow as the
//!     architectural template.
//!
//! Auth gate (SEC-01): `player_token` is required on the wire
//! (deserializer rejects missing — see `PlayerItemApply` derive).
//! Token↔player match is NOT enforced here because the engine has
//! no per-player item ledger yet; the registry lives client-side and
//! the server is trusted to be permissive until the engine-side
//! state lands. The stub logs a `warn!` on every accepted event for
//! observability — once the engine takes over, this becomes the
//! audit-log entry point.
use super::HandlerCtx;
use razzoozle_protocol::constants;
use razzoozle_protocol::player::PlayerItemApply;
use socketioxide::extract::{Data, SocketRef};

/// Register the `player:item:apply` socket handler.
///
/// Top-level `socket/items.rs` because items are an experience-mode
/// concern that will grow alongside future `pyramid:*` engine state
/// (not a sub-module of `socket/player/`). Kept as a sibling of
/// `game.rs` / `manager.rs` for now — when the engine lands, this
/// will move to `socket/experience/items.rs` (R5: no speculative
/// sub-folders).
pub fn register(socket: &SocketRef, _ctx: HandlerCtx) {
    socket.on(constants::player::ITEM_APPLY, {
        move |socket: SocketRef, Data::<PlayerItemApply>(payload)| {
            let game_id = payload.game_id.clone();
            let item_id = payload.item_id;
            let target_team_id = payload.target_team_id.clone();
            let player_token = payload.player_token.clone();

            // NO-OP: accept the event, log it, drop it. Engine-side
            // skip / push-down will replace this body. The log
            // statement is intentionally always-on (not gated by
            // log-level): we want to see the volume of item emits
            // during the next iteration so we can size the engine
            // state correctly.
            tracing::info!(
                target: "items::stub",
                "player:item:apply accepted (NO-OP): item_id={:?} target_team_id={:?} game_id={}",
                item_id,
                target_team_id,
                game_id,
            );

            // SEC-01: surface the token in the trace at debug level so
            // future per-player audits can correlate without breaking
            // the log format above.
            tracing::debug!(
                target: "items::stub",
                "player:item:apply token tail={}",
                player_token.chars().rev().take(4).collect::<String>().chars().rev().collect::<String>(),
            );

            // Touch the socket so socketioxide does not flag an
            // unhandled event. We do NOT emit anything back — a stub
            // ack would be a wire format the client does not know
            // about yet (R23).
            let _ = socket;
        }
    });
}

/// Pure formatter helper — exposed for unit tests so we can verify
/// the log format without spinning up a tokio runtime. Mirrors the
/// tracing! body above verbatim.
#[allow(dead_code)] // only referenced from #[cfg(test)] below
pub fn describe_event(payload: &PlayerItemApply) -> String {
    format!(
        "player:item:apply accepted (NO-OP): item_id={:?} target_team_id={:?} game_id={}",
        payload.item_id, payload.target_team_id, payload.game_id,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::player::ItemTypeId;

    fn sample_payload() -> PlayerItemApply {
        PlayerItemApply {
            game_id: "g1".to_string(),
            item_id: ItemTypeId::Skip,
            target_team_id: None,
            player_token: "tok".to_string(),
        }
    }

    #[test]
    fn describe_event_includes_item_id_and_game_id() {
        let s = describe_event(&sample_payload());
        assert!(s.contains("item_id=Skip"), "got: {s}");
        assert!(s.contains("game_id=g1"), "got: {s}");
        assert!(s.contains("NO-OP"), "got: {s}");
    }

    #[test]
    fn describe_event_mentions_target_team_id_when_present() {
        let mut p = sample_payload();
        p.item_id = ItemTypeId::PushDown;
        p.target_team_id = Some("blue".to_string());
        let s = describe_event(&p);
        assert!(s.contains("item_id=PushDown"));
        assert!(s.contains("target_team_id=Some(\"blue\")"));
    }
}
