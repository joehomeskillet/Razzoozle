//! FlowerBattle power-up vote handlers (WP #931 / SEC-01).
//!
//! C2S:
//! - `player:flowerBattle:submitPowerupVote`
//! - `player:flowerBattle:submitPowerupTargetVote`
//!
//! Votes are stored in-memory on [`Game::flower_battle_votes`] (keyed by team).
//! Evaluation is lifecycle-driven (`VoteState::evaluate_at`, WP #933) — no
//! timer threads here. Denied paths always log `warn!` and emit a visible
//! client error event (never silent).
//!
//! SEC-01: every vote is gated on `playerToken` (same semantics as answer
//! SEC-04 / `answer_token_gate`). clientId alone is not auth.

use super::answer::answer_token_gate;
use super::HandlerCtx;
use crate::socket::lifecycle::flower_battle_votes_tick::validate_target;
use razzoozle_engine::flower_battle::{is_eligible_voter, VoteChoice, VoteError, VoteKind};
use razzoozle_protocol::constants;
use razzoozle_protocol::experience::{PowerupVoteAck, PowerupVotePayload, TargetVotePayload};
use socketioxide::extract::{Data, SocketRef};
use std::time::{SystemTime, UNIX_EPOCH};

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// `PowerupVoteAck.reason` when no vote of this kind is open (any more). The
/// client ends its dialog on this one; every other reason allows a new try.
const VOTE_CLOSED: &str = "vote_closed";

/// A frame that names an offer must match the vote held under the game lock.
/// `None` is a tab opened before the field existed: it still counts.
fn offer_is_current(running: &str, claimed: Option<&str>) -> bool {
    match claimed {
        None => true,
        Some(id) => id == running,
    }
}

fn denied_reason(error: &VoteError) -> &'static str {
    match error {
        VoteError::Late | VoteError::AlreadyEvaluated => VOTE_CLOSED,
        _ => "invalid_choice",
    }
}

/// Answers one vote command. A client that sent a `clientMessageId` gets the
/// typed ack; one without still gets the generic error event on denial.
struct VoteReply {
    socket: SocketRef,
    client_message_id: Option<String>,
    battle_revision: u64,
}

impl VoteReply {
    fn accepted(&self) {
        self.ack(true, None);
    }

    fn denied(&self, reason: &str) {
        if !self.ack(false, Some(reason)) {
            self.socket
                .emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer")
                .ok();
        }
    }

    /// False when the client did not ask for an ack.
    fn ack(&self, accepted: bool, reason: Option<&str>) -> bool {
        let Some(client_message_id) = self.client_message_id.clone() else {
            return false;
        };
        let ack = PowerupVoteAck {
            client_message_id,
            accepted,
            reason: reason.map(str::to_owned),
            battle_revision: self.battle_revision.to_string(),
            vote_id: None,
        };
        self.socket
            .emit(constants::flower_battle::POWERUP_VOTE_ACK, &ack)
            .ok();
        true
    }
}

/// Register both FlowerBattle power-up vote socket handlers.
pub(super) fn register_powerup_vote(socket: &SocketRef, ctx: HandlerCtx) {
    register_submit_powerup_vote(socket, ctx.clone());
    register_submit_powerup_target_vote(socket, ctx);
}

fn register_submit_powerup_vote(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::flower_battle::SUBMIT_POWERUP_VOTE, {
        let registry = ctx.registry.clone();
        let client_id = ctx.client_id.clone();

        move |socket: SocketRef, Data::<PowerupVotePayload>(payload)| {
            let registry = registry.clone();
            let client_id = client_id.clone();
            let game_id = payload.game_id.clone();
            let option_index = payload.option_index;
            let player_token = payload.player_token.clone();
            let offer_id = payload.offer_id;
            let reply = VoteReply {
                socket,
                client_message_id: payload.client_message_id,
                battle_revision: 0,
            };

            tokio::spawn(async move {
                handle_powerup_vote_inner(
                    reply,
                    registry,
                    client_id,
                    game_id,
                    option_index,
                    player_token,
                    offer_id,
                )
                .await;
            });
        }
    });
}

fn register_submit_powerup_target_vote(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::flower_battle::SUBMIT_POWERUP_TARGET_VOTE, {
        let registry = ctx.registry.clone();
        let client_id = ctx.client_id.clone();

        move |socket: SocketRef, Data::<TargetVotePayload>(payload)| {
            let registry = registry.clone();
            let client_id = client_id.clone();
            let game_id = payload.game_id.clone();
            let target_team_id = payload.target_team_id.clone();
            let player_token = payload.player_token.clone();
            let offer_id = payload.offer_id;
            let reply = VoteReply {
                socket,
                client_message_id: payload.client_message_id,
                battle_revision: 0,
            };

            tokio::spawn(async move {
                handle_powerup_target_vote_inner(
                    reply,
                    registry,
                    client_id,
                    game_id,
                    target_team_id,
                    player_token,
                    offer_id,
                )
                .await;
            });
        }
    });
}

async fn handle_powerup_vote_inner(
    mut reply: VoteReply,
    registry: std::sync::Arc<tokio::sync::RwLock<crate::state::GameRegistry>>,
    client_id: String,
    game_id: String,
    option_index: usize,
    player_token: String,
    offer_id: Option<String>,
) {
    let device = crate::http::logs::log_device_ref(&client_id);
    let game_opt = {
        let registry = registry.read().await;
        registry.get_game_by_id(&game_id)
    };

    let Some(game_ref) = game_opt else {
        tracing::warn!("submitPowerupVote denied: reason=game_not_found");
        reply.denied("game_not_found");
        return;
    };

    let now = now_ms();
    let mut game = game_ref.lock().unwrap();
    reply.battle_revision = game.flower_battle_player_status_revision;

    let Some(player) = game.players.iter().find(|p| p.client_id == client_id) else {
        tracing::warn!(
            "submitPowerupVote denied: player not in game (game={}, client_id={})",
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    };

    // SEC-01: token↔player match. clientId is client-controlled and alone is
    // not auth. Pattern mirrors answer.rs:107-119.
    if !answer_token_gate(player.player_token.as_deref(), Some(player_token.as_str())) {
        drop(game);
        tracing::warn!(
            "submitPowerupVote denied: playerToken mismatch/missing (game={}, client_id={})",
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    }

    let is_bot = player.is_bot.unwrap_or(false);
    let connected = player.connected;
    if !is_eligible_voter(is_bot, connected) {
        tracing::warn!(
            "submitPowerupVote denied: ineligible voter is_bot={} connected={} (game={}, client_id={})",
            is_bot,
            connected,
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    }

    let Some(team_id) = player.team_id.clone() else {
        tracing::warn!(
            "submitPowerupVote denied: no team (game={}, client_id={})",
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    };

    let Some(vote_state) = game.flower_battle_votes.get_mut(&team_id) else {
        tracing::warn!(
            "submitPowerupVote denied: no active power-up offer (game={}, team={}, client_id={})",
            game_id,
            team_id,
            device
        );
        reply.denied(VOTE_CLOSED);
        return;
    };

    if vote_state.kind != VoteKind::Powerup {
        tracing::warn!(
            "submitPowerupVote denied: wrong vote phase {:?} (game={}, team={}, client_id={})",
            vote_state.kind,
            game_id,
            team_id,
            device
        );
        reply.denied(VOTE_CLOSED);
        return;
    }

    if !offer_is_current(&vote_state.offer_id, offer_id.as_deref()) {
        tracing::warn!(
            "submitPowerupVote denied: stale offer (game={}, team={}, client_id={})",
            game_id,
            team_id,
            device
        );
        reply.denied(VOTE_CLOSED);
        return;
    }

    match vote_state.vote(
        client_id.clone(),
        VoteChoice::PowerupOption(option_index),
        now,
    ) {
        Ok(()) => {
            let vote_count = vote_state.votes.len();
            tracing::info!(
                "submitPowerupVote accepted: game={}, team={}, client_id={}, option_index={}, votes_received={}",
                game_id,
                team_id,
                device,
                option_index,
                vote_count
            );
            reply.accepted();
        }
        Err(e) => {
            tracing::warn!(
                "submitPowerupVote denied: {} (game={}, team={}, client_id={}, option_index={})",
                e,
                game_id,
                team_id,
                device,
                option_index
            );
            reply.denied(denied_reason(&e));
        }
    }
}

async fn handle_powerup_target_vote_inner(
    mut reply: VoteReply,
    registry: std::sync::Arc<tokio::sync::RwLock<crate::state::GameRegistry>>,
    client_id: String,
    game_id: String,
    target_team_id: String,
    player_token: String,
    offer_id: Option<String>,
) {
    let device = crate::http::logs::log_device_ref(&client_id);
    let game_opt = {
        let registry = registry.read().await;
        registry.get_game_by_id(&game_id)
    };

    let Some(game_ref) = game_opt else {
        tracing::warn!("submitPowerupTargetVote denied: reason=game_not_found");
        reply.denied("game_not_found");
        return;
    };

    let now = now_ms();
    let mut game = game_ref.lock().unwrap();
    reply.battle_revision = game.flower_battle_player_status_revision;

    let Some(player) = game.players.iter().find(|p| p.client_id == client_id) else {
        tracing::warn!(
            "submitPowerupTargetVote denied: player not in game (game={}, client_id={})",
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    };

    // SEC-01: token↔player match (same as submitPowerupVote / answer SEC-04).
    if !answer_token_gate(player.player_token.as_deref(), Some(player_token.as_str())) {
        drop(game);
        tracing::warn!(
            "submitPowerupTargetVote denied: playerToken mismatch/missing (game={}, client_id={})",
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    }

    let is_bot = player.is_bot.unwrap_or(false);
    let connected = player.connected;
    if !is_eligible_voter(is_bot, connected) {
        tracing::warn!(
            "submitPowerupTargetVote denied: ineligible voter is_bot={} connected={} (game={}, client_id={})",
            is_bot,
            connected,
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    }

    let Some(attacker_team_id) = player.team_id.clone() else {
        tracing::warn!(
            "submitPowerupTargetVote denied: no team (game={}, client_id={})",
            game_id,
            device
        );
        reply.denied("not_eligible");
        return;
    };

    // Trust-boundary: never rely on the client for a legal target — always re-check.
    // Reported below: a vote that is over ends the dialog, whatever the target.
    let target_check = validate_target(&game, &attacker_team_id, &target_team_id);

    // Clone before mut-borrow of flower_battle_votes (disjoint-field NLL is not always free).
    let previous_snapshot = game.flower_battle_previous_attacker.clone();

    let Some(vote_state) = game.flower_battle_votes.get_mut(&attacker_team_id) else {
        tracing::warn!(
            "submitPowerupTargetVote denied: no active target vote (game={}, team={}, client_id={})",
            game_id,
            attacker_team_id,
            device
        );
        reply.denied(VOTE_CLOSED);
        return;
    };

    if vote_state.kind != VoteKind::Target {
        tracing::warn!(
            "submitPowerupTargetVote denied: wrong vote phase {:?} (game={}, team={}, client_id={})",
            vote_state.kind,
            game_id,
            attacker_team_id,
            device
        );
        reply.denied(VOTE_CLOSED);
        return;
    }

    if !offer_is_current(&vote_state.offer_id, offer_id.as_deref()) {
        tracing::warn!(
            "submitPowerupTargetVote denied: stale offer (game={}, team={}, client_id={})",
            game_id,
            attacker_team_id,
            device
        );
        reply.denied(VOTE_CLOSED);
        return;
    }

    // Keep VoteState's previous_attacker map in sync with game map before vote.
    vote_state.previous_attacker_by_team = previous_snapshot;

    let choice = VoteChoice::TargetTeam(target_team_id.clone());
    match target_check.and_then(|()| vote_state.vote(client_id.clone(), choice, now)) {
        Ok(()) => {
            let vote_count = vote_state.votes.len();
            tracing::info!(
                "submitPowerupTargetVote accepted: game={}, team={}, target={}, client_id={}, votes_received={}",
                game_id,
                attacker_team_id,
                target_team_id,
                device,
                vote_count
            );
            reply.accepted();
        }
        Err(e) => {
            tracing::warn!(
                "submitPowerupTargetVote denied: {} (game={}, team={}, target={}, client_id={})",
                e,
                game_id,
                attacker_team_id,
                target_team_id,
                device
            );
            reply.denied(denied_reason(&e));
        }
    }
}

// ---------------------------------------------------------------------------
// SEC-01 pure gate tests (socket-free; mirrors answer.rs token gate)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::state::{GameRegistry, QuizFixture};
    use razzoozle_engine::flower_battle::VoteState;
    use razzoozle_protocol::experience::FlowerBattleEffect;
    use serde_json::json;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    /// SEC-01 decision for a power-up vote: whether the supplied token may vote
    /// for the player identified by `client_id` (looked up → stored token).
    ///
    /// Same predicate as the live handlers (`answer_token_gate`); Result form is
    /// only for assert-friendly unit tests.
    fn powerup_vote_token_check(
        stored_token: Option<&str>,
        supplied_token: &str,
    ) -> Result<(), &'static str> {
        if answer_token_gate(stored_token, Some(supplied_token)) {
            Ok(())
        } else {
            Err("playerToken mismatch/missing")
        }
    }

    /// SEC-01 Negativ: team of 2 players with valid tokens.
    /// Vote with Player-A clientId but Player-B token → REJECT.
    /// Vote with Player-A clientId and Player-A token → ACCEPT (and VoteState records).
    #[test]
    fn token_mismatch_rejects_foreign_token_accepts_own() {
        // Setup: Team with 2 players, both with valid tokens.
        let token_a = "token-player-a";
        let token_b = "token-player-b";
        // Stored token for the player who owns client_id "client-a".
        let stored_for_a = Some(token_a);

        // Vote-1: client A, payload player_token = B → REJECT
        let r1 = powerup_vote_token_check(stored_for_a, token_b);
        assert_eq!(r1, Err("playerToken mismatch/missing"));

        // Vote-2: client A, payload player_token = A → ACCEPT
        let r2 = powerup_vote_token_check(stored_for_a, token_a);
        assert_eq!(r2, Ok(()));

        // On accept, VoteState records the vote under client-a (engine path).
        let mut state = VoteState::new_powerup(
            10_000,
            42,
            vec!["sunbeam".into(), "fertilizer".into(), "acid_rain".into()],
            "red",
        );
        assert!(state
            .vote(
                String::from("client-a"),
                VoteChoice::PowerupOption(0),
                1_000
            )
            .is_ok());
        assert_eq!(
            state.votes.get("client-a"),
            Some(&VoteChoice::PowerupOption(0))
        );
        // Foreign-token path never reaches vote(): votes map stays size 1.
        assert_eq!(state.votes.len(), 1);
    }

    /// The client shows "target confirmed" only on this ack, so a vote after the
    /// deadline must be answered with a denial and must not be recorded.
    #[tokio::test]
    async fn target_vote_is_acked_only_while_the_window_is_open() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([("test-quiz".to_string(), quiz)].into());
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = {
            let mut game = game_ref.lock().unwrap();
            game.add_player("s-red".into(), "client-red".into(), "Red".into(), None)
                .unwrap();
            game.players[0].team_id = Some("red".into());
            game.flower_battle_votes.insert(
                "red".into(),
                VoteState::new_target(
                    now_ms() + 60_000,
                    1,
                    vec!["blue".into()],
                    "red",
                    Default::default(),
                    "acid_rain",
                ),
            );
            game.players[0].player_token.clone().unwrap()
        };
        register_powerup_vote(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "client-red".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        let submit = |message_id: Option<&str>| {
            let mut payload =
                json!({"gameId": game_id, "targetTeamId": "blue", "playerToken": token});
            if let Some(id) = message_id {
                payload["clientMessageId"] = json!(id);
            }
            client.emit(
                constants::flower_battle::SUBMIT_POWERUP_TARGET_VOTE,
                payload,
            )
        };

        submit(Some("in-time")).await;
        let events = client.poll_events().await;
        assert_eq!(events[0].0, constants::flower_battle::POWERUP_VOTE_ACK);
        assert_eq!(events[0].1["clientMessageId"], "in-time");
        assert_eq!(events[0].1["accepted"], true);

        {
            let mut game = game_ref.lock().unwrap();
            let vote = game.flower_battle_votes.get_mut("red").unwrap();
            assert_eq!(vote.votes.len(), 1);
            vote.votes.clear();
            vote.deadline_ms = now_ms() - 1;
        }
        submit(Some("late")).await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["clientMessageId"], "late");
        assert_eq!(events[0].1["accepted"], false);
        assert_eq!(events[0].1["reason"], VOTE_CLOSED);
        assert!(game_ref.lock().unwrap().flower_battle_votes["red"]
            .votes
            .is_empty());

        // An attack reached blue since the dialog opened: the phone may pick again.
        {
            let mut game = game_ref.lock().unwrap();
            game.flower_battle_effects
                .push_effect("blue", FlowerBattleEffect::acid_rain("green", 0));
            let vote = game.flower_battle_votes.get_mut("red").unwrap();
            vote.deadline_ms = now_ms() + 60_000;
        }
        submit(Some("under-attack")).await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], false);
        assert_eq!(events[0].1["reason"], "invalid_choice");
        assert!(game_ref
            .lock()
            .unwrap()
            .flower_battle_votes
            .remove("red")
            .unwrap()
            .votes
            .is_empty());

        // Once the vote is resolved, the same target ends the dialog.
        submit(Some("resolved")).await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["reason"], VOTE_CLOSED);

        // Clients without a message id keep the generic error event.
        submit(None).await;
        let events = client.poll_events().await;
        assert_eq!(events[0].0, constants::game::ERROR_MESSAGE);
        server.abort();
    }

    /// A vote buffered on offer A must not count once offer B is the open vote.
    /// A client that omits the id (tab opened before the field) still votes.
    #[tokio::test]
    async fn buffered_offer_does_not_count_on_the_next_vote() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([("test-quiz".to_string(), quiz)].into());
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = {
            let mut game = game_ref.lock().unwrap();
            game.add_player("s-red".into(), "client-red".into(), "Red".into(), None)
                .unwrap();
            game.players[0].team_id = Some("red".into());
            let mut powerup = VoteState::new_powerup(
                now_ms() + 60_000,
                1,
                vec!["sunbeam".into(), "fertilizer".into(), "acid_rain".into()],
                "red",
            );
            powerup.offer_id = "offer-b".into();
            game.flower_battle_votes.insert("red".into(), powerup);
            game.players[0].player_token.clone().unwrap()
        };
        register_powerup_vote(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "client-red".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        let emit_powerup = |offer_id: Option<&str>, message_id: &str| {
            let mut payload = json!({
                "gameId": game_id,
                "optionIndex": 0,
                "playerToken": token,
                "clientMessageId": message_id,
            });
            if let Some(id) = offer_id {
                payload["offerId"] = json!(id);
            }
            client.emit(constants::flower_battle::SUBMIT_POWERUP_VOTE, payload)
        };
        let emit_target = |offer_id: Option<&str>, message_id: &str| {
            let mut payload = json!({
                "gameId": game_id,
                "targetTeamId": "blue",
                "playerToken": token,
                "clientMessageId": message_id,
            });
            if let Some(id) = offer_id {
                payload["offerId"] = json!(id);
            }
            client.emit(
                constants::flower_battle::SUBMIT_POWERUP_TARGET_VOTE,
                payload,
            )
        };

        emit_powerup(Some("offer-a"), "stale-powerup").await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], false);
        assert_eq!(events[0].1["reason"], VOTE_CLOSED);
        assert!(game_ref.lock().unwrap().flower_battle_votes["red"]
            .votes
            .is_empty());

        emit_powerup(Some("offer-b"), "current-powerup").await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], true);
        {
            let mut game = game_ref.lock().unwrap();
            assert_eq!(game.flower_battle_votes["red"].votes.len(), 1);
            game.flower_battle_votes
                .get_mut("red")
                .unwrap()
                .votes
                .clear();
        }

        emit_powerup(None, "legacy-powerup").await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], true, "client without offer id");
        {
            let mut game = game_ref.lock().unwrap();
            game.flower_battle_votes.insert("red".into(), {
                let mut target = VoteState::new_target(
                    now_ms() + 60_000,
                    1,
                    vec!["blue".into()],
                    "red",
                    Default::default(),
                    "acid_rain",
                );
                target.offer_id = "offer-b".into();
                target
            });
        }

        emit_target(Some("offer-a"), "stale-target").await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], false);
        assert_eq!(events[0].1["reason"], VOTE_CLOSED);
        assert!(game_ref.lock().unwrap().flower_battle_votes["red"]
            .votes
            .is_empty());

        emit_target(Some("offer-b"), "current-target").await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], true);

        {
            let mut game = game_ref.lock().unwrap();
            game.flower_battle_votes
                .get_mut("red")
                .unwrap()
                .votes
                .clear();
        }
        emit_target(None, "legacy-target").await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], true, "client without offer id");
        assert_eq!(
            game_ref.lock().unwrap().flower_battle_votes["red"]
                .votes
                .len(),
            1
        );
        server.abort();
    }

    #[test]
    fn token_gate_denies_empty_supplied_when_stored() {
        assert_eq!(
            powerup_vote_token_check(Some("tok"), ""),
            Err("playerToken mismatch/missing")
        );
    }

    #[test]
    fn token_gate_allows_legacy_player_without_stored_token() {
        // Snapshot-restore pre-token era: stored None → allow any supplied.
        assert_eq!(powerup_vote_token_check(None, "anything"), Ok(()));
    }

    #[tokio::test]
    async fn unknown_game_id_is_logged_as_a_fixed_reason() {
        use crate::socket::test_support::{capture_logs, captured_logs};

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let registry = GameRegistry::new(&None, quiz).await;
        register_powerup_vote(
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
            .emit(
                constants::flower_battle::SUBMIT_POWERUP_VOTE,
                json!({
                    "gameId": "Zebrafink 482913",
                    "optionIndex": 0,
                    "playerToken": "token",
                    "clientMessageId": "unknown-powerup",
                }),
            )
            .await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["reason"], "game_not_found");
        let logs = captured_logs();
        assert!(
            logs.lines()
                .any(|line| line.ends_with("submitPowerupVote denied: reason=game_not_found")),
            "{logs}"
        );
        assert!(!logs.contains("Zebrafink"), "{logs}");
        assert!(!logs.contains("482913"), "{logs}");

        capture_logs();
        client
            .emit(
                constants::flower_battle::SUBMIT_POWERUP_TARGET_VOTE,
                json!({
                    "gameId": "synthetic-token",
                    "targetTeamId": "blue",
                    "playerToken": "token",
                    "clientMessageId": "unknown-target",
                }),
            )
            .await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["reason"], "game_not_found");
        let logs = captured_logs();
        assert!(
            logs.lines().any(|line| line
                .ends_with("submitPowerupTargetVote denied: reason=game_not_found")),
            "{logs}"
        );
        assert!(!logs.contains("synthetic-token"), "{logs}");
        server.abort();
    }

    /// An accepted FlowerBattle vote is an INFO line. The raw client id would
    /// let a log reader take over that seat, so the line keeps only the device ref.
    #[tokio::test]
    async fn accepted_vote_log_keeps_the_device_ref() {
        use crate::socket::test_support::{capture_logs, captured_logs};

        let raw = "Zebrafink takeover-slot";
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([("test-quiz".to_string(), quiz)].into());
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = {
            let mut game = game_ref.lock().unwrap();
            game.add_player("s-red".into(), raw.into(), "Red".into(), None)
                .unwrap();
            game.players[0].team_id = Some("red".into());
            game.flower_battle_votes.insert(
                "red".into(),
                VoteState::new_powerup(
                    now_ms() + 60_000,
                    1,
                    vec!["sunbeam".into(), "fertilizer".into(), "acid_rain".into()],
                    "red",
                ),
            );
            game.players[0].player_token.clone().unwrap()
        };
        register_powerup_vote(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: raw.into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        capture_logs();
        client
            .emit(
                constants::flower_battle::SUBMIT_POWERUP_VOTE,
                json!({
                    "gameId": game_id,
                    "optionIndex": 0,
                    "playerToken": token,
                    "clientMessageId": "accepted-log",
                }),
            )
            .await;
        let events = client.poll_events().await;
        assert_eq!(events[0].1["accepted"], true);
        assert!(game_ref.lock().unwrap().flower_battle_votes["red"]
            .votes
            .contains_key(raw));
        let logs = captured_logs();
        let device = crate::http::logs::log_device_ref(raw);
        assert!(logs.contains(&format!("client_id={device}")), "{logs}");
        assert!(logs.contains("submitPowerupVote accepted:"), "{logs}");
        assert!(!logs.contains(raw), "{logs}");
        server.abort();
    }
}
