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

/// Return true for a manual advance. A pause stops the auto deadline, so the
/// class sees the rest of the screen time after it.
pub(crate) async fn dwell_auto_or_manual(
    game_ref: &Arc<Mutex<Game>>,
    auto_secs: i32,
    abort: Arc<Notify>,
) -> bool {
    use tokio::time::Instant;

    let changed = game_ref.lock().unwrap().pause_resume.clone();
    let mut local_deadline: Option<Instant> = None;
    let mut paused_since = None;
    loop {
        let wake = changed.notified();
        let deadline = {
            let mut game = game_ref.lock().unwrap();
            let recap_paused = game.engine.phase
                == razzoozle_engine::state::GamePhase::ShowRoundRecap
                && game.display_recap.is_some_and(|(_, paused)| paused);
            let now = Instant::now();
            let paused = game.paused || recap_paused;
            let auto = game.auto_mode;
            let deadline = if game.engine.phase == GamePhase::ShowLeaderboard {
                // The pause handler freezes and restores this clock under the game lock.
                &mut game.leaderboard_deadline
            } else {
                if paused {
                    paused_since.get_or_insert(now);
                } else if let Some(since) = paused_since.take() {
                    local_deadline = local_deadline.map(|end| end + (now - since));
                }
                &mut local_deadline
            };
            if !auto {
                *deadline = None;
            } else if !paused {
                deadline.get_or_insert(now + Duration::from_secs(auto_secs.max(0) as u64));
            }
            deadline.filter(|_| !paused)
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
