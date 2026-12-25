//! CLOCK.PING — connection probe and wall-clock sample.
use razzoozle_protocol::constants;
use socketioxide::extract::{Data, SocketRef};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn register(socket: &SocketRef) {
    socket.on(
        constants::clock::PING,
        |socket: SocketRef, Data(data): Data<serde_json::Value>| {
            let Some(client_send_mono_ms) = data.get("clientSendMonoMs").and_then(|v| v.as_f64())
            else {
                return;
            };
            let server_now_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            socket
                .emit(
                    constants::clock::PONG,
                    &serde_json::json!({
                        "clientSendMonoMs": client_send_mono_ms,
                        "serverNowMs": server_now_ms,
                    }),
                )
                .ok();
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};

    #[tokio::test]
    async fn pong_is_available_without_a_game_and_in_a_normal_lobby() {
        let registry = empty_registry().await;
        let (client, socket, ctx, server) = connect_with_role(1, "user", "host", registry).await;
        let _server = AbortOnDrop(server);
        register(&socket);

        for in_lobby in [false, true] {
            if in_lobby {
                let mut registry = ctx.registry.write().await;
                registry
                    .quizzes
                    .insert("quiz".into(), crate::state::QuizFixture::load().unwrap());
                registry
                    .create_game(
                        socket.id.to_string(),
                        Some("quiz".into()),
                        "host".into(),
                        Some(1),
                        false,
                        serde_json::json!({"clockSync": false}),
                        None,
                    )
                    .unwrap();
            }
            client
                .emit(
                    constants::clock::PING,
                    serde_json::json!({"clientSendMonoMs": 1.5}),
                )
                .await;
            let events = client.poll_events().await;
            assert!(
                events.iter().any(|(event, payload)| {
                    event == constants::clock::PONG
                        && payload["clientSendMonoMs"] == 1.5
                        && payload["serverNowMs"].as_u64().is_some_and(|now| now > 0)
                }),
                "{events:?}"
            );
        }
    }
}
