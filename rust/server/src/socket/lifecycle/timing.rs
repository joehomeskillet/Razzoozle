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

/// Return true for a manual advance. An elapsed auto deadline remains due
/// through a pause, but only while auto mode is enabled.
pub(crate) async fn dwell_auto_or_manual(
    game_ref: &Arc<Mutex<Game>>,
    auto_secs: i32,
    abort: Arc<Notify>,
) -> bool {
    use tokio::time::Instant;

    let changed = game_ref.lock().unwrap().pause_resume.clone();
    let mut deadline = None;
    loop {
        let wake = changed.notified();
        let (paused, auto) = {
            let game = game_ref.lock().unwrap();
            (game.paused, game.auto_mode)
        };
        if !auto {
            deadline = None;
        }
        if !paused && auto {
            let now = Instant::now();
            deadline.get_or_insert(now + Duration::from_secs(auto_secs.max(0) as u64));
            if deadline.is_some_and(|deadline| deadline <= now) {
                return false;
            }
        }
        tokio::select! {
            _ = abort.notified() => return true,
            _ = wake => {}
            _ = async {
                match deadline.filter(|_| !paused) {
                    Some(deadline) => tokio::time::sleep_until(deadline).await,
                    None => std::future::pending().await,
                }
            } => {}
        }
    }
}
