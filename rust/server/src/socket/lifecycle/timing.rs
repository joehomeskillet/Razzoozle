use super::*;

pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Host live-control: interrupt whatever abortable wait the lifecycle loop is
/// currently in, but ONLY when the game is actually in `expected_phase` — e.g.
/// skip/revealAnswer only act during a live SELECT_ANSWER window, matching
/// node's `if (!this.answerWindowOpen) return`. Returns whether it fired.
#[cfg(test)]
pub fn request_abort(game_ref: &Arc<Mutex<Game>>, expected_phase: GamePhase) -> bool {
    game_ref.lock().unwrap().abort_phase(expected_phase)
}

/// Only the controlling socket sees this event. Existing status payloads also
/// go to older clients and, in some phases, the projector.
pub(crate) fn send_auto_advance(socket: &socketioxide::extract::SocketRef, game: &Game) {
    let Some((screen, _)) = &game.last_manager_status else {
        return;
    };
    let left = game
        .auto_deadline
        .filter(|_| game.auto_mode && !game.paused && !recap_paused(game))
        .map(|end| end.saturating_duration_since(tokio::time::Instant::now()))
        .unwrap_or_default()
        .as_millis() as i64;
    socket
        .emit(
            constants::manager::AUTO_ADVANCE_STATUS,
            &serde_json::json!({
                "gameId": game.game_id,
                "screen": screen,
                "remainingMs": left,
                "deadlineAtServerMs": now_ms() + left,
            }),
        )
        .ok();
}

pub(crate) fn recap_paused(game: &Game) -> bool {
    game.engine.phase == GamePhase::ShowRoundRecap
        && game.display_recap.is_some_and(|(_, paused)| paused)
}

/// Return true for a manual advance. A pause stops the auto deadline, so the
/// class sees the rest of the screen time after it.
pub(crate) async fn dwell_auto_or_manual(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    auto_secs: i32,
    abort: Arc<Notify>,
) -> bool {
    use tokio::time::Instant;

    let wait = Duration::from_secs(auto_secs.max(0) as u64);
    let changed = {
        let mut game = game_ref.lock().unwrap();
        game.auto_wait = Some(wait);
        game.pause_resume.clone()
    };
    let mut sent = None;
    let mut paused_since = None;
    loop {
        let wake = changed.notified();
        let deadline = {
            let mut game = game_ref.lock().unwrap();
            let now = Instant::now();
            let paused = game.paused || recap_paused(&game);
            if !game.auto_mode {
                game.auto_deadline = None;
                paused_since = None;
            } else if paused {
                // The pause handler saves the balance in paused_state. A recap
                // instead pauses just its cards and leaves the deadline here.
                if game.auto_deadline.is_some() {
                    paused_since.get_or_insert(now);
                }
            } else {
                if let Some(since) = paused_since.take() {
                    game.auto_deadline = game.auto_deadline.map(|end| end + (now - since));
                }
                game.auto_deadline.get_or_insert(now + wait);
            }
            let deadline = game.auto_deadline.filter(|_| !paused);
            if deadline != sent {
                if let Some(socket) = game
                    .manager_socket_id
                    .parse()
                    .ok()
                    .and_then(|id| io.get_socket(id))
                {
                    send_auto_advance(&socket, &game);
                }
                sent = deadline;
            }
            deadline
        };
        if deadline.is_some_and(|end| end <= Instant::now()) {
            return false;
        }
        tokio::select! {
            _ = abort.notified() => return true,
            _ = wake => {}
            _ = async {
                match deadline {
                    Some(deadline) => tokio::time::sleep_until(deadline).await,
                    None => std::future::pending().await,
                }
            } => {}
        }
    }
}
