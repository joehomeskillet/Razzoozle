use super::*;
use crate::socket::HandlerCtx;
use crate::state::{snapshot::game_to_snapshot, GameRegistry};
use axum::Router;
use razzoozle_engine::scoring::MAX_POINTS;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::experience::ExperiencePayload;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::quizz::{Question, Quizz};
use socketioxide::SocketIo;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::RwLock;

thread_local! {
    static BEFORE_WAIT: std::cell::RefCell<Option<Box<dyn FnOnce()>>> =
        const { std::cell::RefCell::new(None) };
}

/// Runs what a test stored in `BEFORE_WAIT`, on the skip handler's thread right before it
/// sends WAIT. `#[tokio::test]` runs handlers on the test thread, so tests stay separate.
pub(super) fn run_before_wait() {
    if let Some(hook) = BEFORE_WAIT.take() {
        hook();
    }
}

struct PollingSocketClient {
    http: reqwest::Client,
    endpoint: String,
    sid: String,
}

impl PollingSocketClient {
    async fn connect() -> (Self, SocketIo, SocketRef, tokio::task::JoinHandle<()>) {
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
            serde_json::from_str(open.strip_prefix('0').expect("engine.io open packet")).unwrap();
        let sid = open["sid"].as_str().unwrap().to_string();
        let session_endpoint = format!("{endpoint}&sid={sid}");
        let response = http
            .post(&session_endpoint)
            .header("content-type", "text/plain;charset=UTF-8")
            .body("40")
            .send()
            .await
            .unwrap();
        assert!(response.status().is_success());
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

    async fn emit(&self, event: &str, payload: serde_json::Value) {
        self.send_event(event, payload).await;
        tokio::time::sleep(Duration::from_millis(75)).await;
    }

    async fn send_event(&self, event: &str, payload: serde_json::Value) {
        let packet = serde_json::json!([event, payload]);
        let response = self
            .http
            .post(format!("{}&sid={}", self.endpoint, self.sid))
            .header("content-type", "text/plain;charset=UTF-8")
            .body(format!("42{packet}"))
            .send()
            .await
            .unwrap();
        assert!(response.status().is_success());
    }

    async fn poll_events(&self) -> Vec<(String, serde_json::Value)> {
        let response = tokio::time::timeout(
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
        .unwrap();
        response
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
}

fn quiz() -> Quizz {
    let question: Question = serde_json::from_value(serde_json::json!({
        "question": "One?",
        "type": "choice",
        "answers": ["A", "B"],
        "solutions": [0],
        "cooldown": 0,
        "time": 20
    }))
    .unwrap();
    Quizz {
        subject: "Items".into(),
        questions: vec![question],
        archived: None,
        theme_id: None,
        cover: None,
    }
}

async fn setup_game(
    client_id: &str,
) -> (
    Arc<RwLock<GameRegistry>>,
    Arc<Mutex<crate::state::Game>>,
    String,
    String,
) {
    let mut registry = GameRegistry::new(&None, quiz()).await;
    registry.quizzes.insert("items-q".into(), quiz());
    let (game_id, _, _) = registry
        .create_game(
            "manager-socket".into(),
            Some("items-q".into()),
            "manager-client".into(),
            None,
            false,
            serde_json::json!({"enabled": false}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let token = {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        game.engine.phase = GamePhase::SelectAnswer;
        game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(20));
        let player = game
            .add_player(
                "player-socket".into(),
                client_id.into(),
                "Alice".into(),
                None,
            )
            .unwrap();
        game.players[0].team_id = Some("red".into());
        game.engine.players[0].team_id = Some("red".into());
        player.player_token.unwrap()
    };
    let registry = Arc::new(RwLock::new(registry));
    (registry, game_ref, game_id, token)
}

mod authz;
mod item_result;
mod push_down;
mod skip;
mod slider_answer;
