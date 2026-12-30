use crate::socket::lifecycle::PendingGameResult;
use rand::Rng;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::quizz::Quizz;
use socketioxide::SocketIo;
use sqlx::PgPool;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use tokio::sync::{Notify, RwLock};
use tracing::warn;
use uuid::Uuid;

use super::{Game, AVATAR_MAX_CHARS, MAX_ACTIVE_GAMES, USERNAME_MAX_LEN, USERNAME_MIN_LEN};

const RECENT_RESULT_LIMIT: usize = 500;

/// A game whose manager has left but may reconnect within the grace window.
pub struct EmptyGame {
    pub game_id: String,
    pub marked_at_ms: u64,
}

/// Registry managing all active games and available quizzes.
/// Not serde-serialized as a whole: crash recovery snapshots individual games
/// via snapshot.rs → registry-rust.json (Game fields only).
pub struct GameRegistry {
    pub(crate) db_pool: Option<PgPool>,
    pub(super) games_by_code: HashMap<String, Arc<Mutex<Game>>>,
    pub(super) games_by_id: HashMap<String, Arc<Mutex<Game>>>,
    pub quizzes: HashMap<String, Quizz>,
    // O(1) socket_id -> game_id lookup for the hot per-connection paths
    // (remove/mark-disconnected/select_team/set_player_avatar), which
    // used to scan every active game and lock its Mutex on every call.
    // Maintained at player join/reconnect/disconnect and game eviction; a
    // miss (e.g. an edge case that didn't update it) falls back to the old
    // full scan, so a stale/incomplete index degrades to the previous
    // behavior instead of losing correctness.
    pub(super) socket_to_game: HashMap<String, String>,
    pub(super) empty_games: Vec<EmptyGame>,
    // Pending results survive game removal. A None entry marks a completed write
    // for a game still in the registry, so later checkpoints cannot enqueue it again.
    pub(super) result_outbox: HashMap<String, Option<Arc<PendingGameResult>>>,
    // Confirmed results in write order. This lookup is deliberately absent from snapshots.
    recent_results: VecDeque<(String, Option<i64>, Uuid)>,
    pub(crate) finale_snapshot_saved: Arc<Notify>,
    result_persisted: Arc<Notify>,
}

impl GameRegistry {
    /// Load all quizzes from the database (if pool provided) or config/quizz directory or fall back to fixture.
    /// Prefers DB quizzes when available, then merges with file-based quizzes.
    async fn load_quizzes(pool: &Option<PgPool>) -> HashMap<String, Quizz> {
        let mut quizzes = HashMap::new();

        // First, try to load from database if pool available
        if pool.is_some() {
            quizzes = crate::db::get_quizzes(pool, None).await;
        }

        // Fall back to config/quizz files ONLY if the DB gave us nothing (no pool,
        // or an empty/failed read). When the shared DB is present it is authoritative
        // — do NOT supplement it with local disk quizzes (that would break parity).
        let config_path = Self::get_config_path();
        if quizzes.is_empty() && Path::new(&config_path).exists() {
            if let Ok(entries) = fs::read_dir(&config_path) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.extension().map(|e| e == "json").unwrap_or(false) {
                        if let Ok(contents) = fs::read_to_string(&path) {
                            if let Ok(quiz) = serde_json::from_str::<Quizz>(&contents) {
                                if let Some(filename) = path.file_stem() {
                                    let id = filename.to_string_lossy().to_string();
                                    // Insert if not already from DB (file-based acts as fallback/supplement)
                                    quizzes.entry(id).or_insert(quiz);
                                }
                            }
                        }
                    }
                }
            }
        }

        quizzes
    }

    /// Get the config path (resolves to config/quizz directory).
    fn get_config_path() -> String {
        if let Ok(config_path) = std::env::var("CONFIG_PATH") {
            format!("{}/quizz", config_path)
        } else {
            // Fallback: assume running from rust/server, config is at ../../config
            let cwd = std::env::current_dir().unwrap();
            cwd.parent()
                .and_then(|p| p.parent())
                .map(|p| p.join("config/quizz").to_string_lossy().to_string())
                .unwrap_or_else(|| "config/quizz".to_string())
        }
    }

    /// `quiz_fixture` is retained for call-site API stability; previously stored
    /// as `default_quiz` but never read after construction.
    pub async fn new(pool: &Option<PgPool>, _quiz_fixture: Quizz) -> Self {
        let quizzes = Self::load_quizzes(pool).await;
        Self {
            db_pool: pool.clone(),
            games_by_code: HashMap::new(),
            games_by_id: HashMap::new(),
            quizzes,
            socket_to_game: HashMap::new(),
            empty_games: Vec::new(),
            result_outbox: HashMap::new(),
            recent_results: VecDeque::new(),
            finale_snapshot_saved: Arc::new(Notify::new()),
            result_persisted: Arc::new(Notify::new()),
        }
    }

    /// Generate a 6-digit PIN code for the invite (matching Node.js validation).
    pub(super) fn generate_invite_code(&self, mut draw: impl FnMut() -> u32) -> String {
        loop {
            let code = draw().to_string();
            if !self.games_by_code.contains_key(&code) {
                return code;
            }
        }
    }

    /// Validate a player name after trim. Maximum stays `USERNAME_MAX_LEN`.
    pub fn validate_username(username: &str) -> Result<(), &'static str> {
        let len = username.trim().chars().count();
        if len < USERNAME_MIN_LEN {
            Err("errors:auth.usernameTooShort")
        } else if len > USERNAME_MAX_LEN {
            Err("errors:auth.usernameTooLong")
        } else {
            Ok(())
        }
    }

    /// Validate avatar (parity with Node)
    pub fn validate_avatar(avatar: &str) -> Result<(), &'static str> {
        if avatar.is_empty() {
            return Ok(()); // Avatar is optional
        }

        // Avatars are stored verbatim and broadcast to every player, so photos
        // have the same cap as SVGs.
        if avatar.len() > AVATAR_MAX_CHARS {
            return Err("errors:avatar.tooLarge");
        }

        Ok(())
    }

    /// Resolve a user by session token (thin wrapper over db::users::session_user).
    /// Returns None if token is invalid, expired, or if there's a DB error.
    pub async fn session_user(
        &self,
        token: &str,
        pool: &Option<PgPool>,
    ) -> Option<crate::db::users::AuthUser> {
        if let Some(ref p) = pool {
            crate::db::users::session_user(p, token)
                .await
                .ok()
                .flatten()
        } else {
            None
        }
    }

    /// Create a new game with the specified quiz ID. Mirrors Node's
    /// game:create (packages/socket/src/handlers/game.ts:118-143): the
    /// quizzId MUST resolve to a real, known quiz — a missing, empty, or
    /// unknown id is rejected with "errors:quizz.notFound" and creates NO
    /// game, never silently falling back to a default quiz.
    /// Returns Err if active-game cap exceeded (C3) or the quiz lookup fails.
    /// W0-A3: owner_user_id is the user_id of the authenticated game creator.
    pub fn create_game(
        &mut self,
        manager_socket_id: String,
        quiz_id: Option<String>,
        manager_client_id: String,
        owner_user_id: Option<i64>,
        low_latency: bool,
        low_latency_config: serde_json::Value,
        question_order_seed: Option<u64>,
    ) -> Result<(String, String, String), &'static str> {
        let quiz_id_str = match quiz_id {
            Some(id) if !id.is_empty() => id,
            _ => return Err("errors:quizz.notFound"),
        };

        let quiz = match self.quizzes.get(&quiz_id_str) {
            Some(q) => q.clone(),
            None => return Err("errors:quizz.notFound"),
        };

        // C3 — active-game cap: reject once N concurrent games exist
        if self.games_by_id.len() >= MAX_ACTIVE_GAMES {
            return Err("errors:game.serverBusy");
        }

        let game_id = Uuid::new_v4().to_string();
        let mut rng = rand::thread_rng();
        let invite_code = self.generate_invite_code(|| rng.gen_range(100_000..1_000_000));

        let mut game = Game::new(
            game_id.clone(),
            invite_code.clone(),
            manager_socket_id,
            quiz_id_str,
            quiz,
        );
        game.manager_client_id = Some(manager_client_id);
        game.owner_user_id = owner_user_id;
        game.low_latency = low_latency;
        game.low_latency_config = low_latency_config;
        if let Some(seed) = question_order_seed {
            let n = game.engine.quiz.questions.len();
            if n > 0 {
                game.question_order_seed = Some(seed);
                game.shuffled_question_indices =
                    Some(crate::state::Game::shuffle_questions(seed, n));
            }
        }
        let host_token = game.host_token.clone();
        let game = Arc::new(Mutex::new(game));

        self.games_by_code
            .insert(invite_code.clone(), Arc::clone(&game));
        self.games_by_id.insert(game_id.clone(), game);

        Ok((game_id, invite_code, host_token))
    }

    /// Find a game by invite code.
    pub fn get_game_by_code(&self, invite_code: &str) -> Option<Arc<Mutex<Game>>> {
        self.games_by_code.get(invite_code).cloned()
    }

    /// Find a game by game ID.
    pub fn get_game_by_id(&self, game_id: &str) -> Option<Arc<Mutex<Game>>> {
        self.games_by_id.get(game_id).cloned()
    }

    /// Find a game by manager client ID (fallback resolution for manager handlers
    /// when gameId is missing; mirrors Node getManagerGame logic). Scans active
    /// games for a match on manager_client_id. Used as a fallback in SET_AUTO and
    /// other manager handlers when the payload gameId is absent/unknown.
    pub fn get_game_by_manager_client_id(
        &self,
        manager_client_id: &str,
    ) -> Option<Arc<Mutex<Game>>> {
        self.games_by_id
            .values()
            .find(|game_ref| {
                if let Ok(game) = game_ref.lock() {
                    game.manager_client_id.as_deref() == Some(manager_client_id)
                } else {
                    false
                }
            })
            .cloned()
    }

    /// Token hashes of the login sessions that host a game: first those whose
    /// host is connected and leads it, then those whose host is away.
    pub fn hosting_sessions(&self, io: &SocketIo) -> (Vec<String>, Vec<String>) {
        let (mut leading, mut away) = (Vec::new(), Vec::new());
        for game_ref in self.games_by_id.values() {
            let game = Self::lock_game_recover(game_ref);
            let Some(session) = game.manager_session.clone() else {
                continue;
            };
            let connected = game
                .manager_socket_id
                .parse()
                .is_ok_and(|sid| io.get_socket(sid).is_some());
            if connected { &mut leading } else { &mut away }.push(session);
        }
        (leading, away)
    }

    /// Resolve a game by socket ID (clock_ping gate): uses the O(1) socket_to_game
    /// index, with fallback to a full scan if the index misses (graceful degradation).
    pub fn get_game_by_socket_id(&self, socket_id: &str) -> Option<Arc<Mutex<Game>>> {
        for game_ref in self.socket_lookup_candidates(socket_id) {
            let is_member = {
                let game = match game_ref.lock() {
                    Ok(g) => g,
                    Err(_) => continue,
                };
                game.manager_socket_id == socket_id
                    || game.players.iter().any(|p| p.id == socket_id)
            };
            if is_member {
                return Some(game_ref);
            }
        }
        None
    }
    /// Get a quiz by ID.
    pub fn get_quiz_by_id(&self, quiz_id: &str) -> Option<Quizz> {
        self.quizzes.get(quiz_id).cloned()
    }

    /// List all available quiz IDs.
    pub fn list_quiz_ids(&self) -> Vec<String> {
        self.quizzes.keys().cloned().collect()
    }

    /// Reload quizzes from a HashMap. Used after DB operations to keep the registry in sync.
    pub fn reload_quizzes(
        &mut self,
        quizzes: std::collections::HashMap<String, razzoozle_protocol::quizz::Quizz>,
    ) {
        self.quizzes = quizzes;
    }

    /// Get the number of active games
    pub fn game_count(&self) -> usize {
        self.games_by_id.len()
    }
    /// Get references to all active games (for iteration over Arc<Mutex<Game>>).
    pub fn get_all_games(&self) -> Vec<Arc<Mutex<Game>>> {
        self.games_by_id.values().cloned().collect()
    }

    /// Lock a game, recovering from mutex poisoning (a prior panic while some
    /// other task held this same lock) instead of propagating a second panic.
    /// A poisoned Game is still structurally usable data — Rust only poisons
    /// out of caution — so recovering it here keeps the eviction reaper (a
    /// single unsupervised background loop, see main.rs) alive instead of it
    /// dying forever on the first panic anywhere that touches a Game lock.
    pub(super) fn lock_game_recover(
        game_ref: &Arc<Mutex<Game>>,
    ) -> std::sync::MutexGuard<'_, Game> {
        game_ref
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Record (or update) which game a socket_id currently belongs to. Call
    /// whenever a socket starts representing a player in a game (join,
    /// reconnect-with-new-socket-id).
    pub fn index_player_socket(&mut self, socket_id: String, game_id: String) {
        self.socket_to_game.insert(socket_id, game_id);
    }

    /// Drop a socket_id from the index once it's dead/superseded (leave,
    /// disconnect-remove, mark-disconnected, or reconnect assigning a new id
    /// to the same player).
    pub fn deindex_player_socket(&mut self, socket_id: &str) {
        self.socket_to_game.remove(socket_id);
    }

    /// Check if a socket_id is currently indexed (for testing).
    #[cfg(test)]
    pub fn is_socket_indexed(&self, socket_id: &str) -> bool {
        self.socket_to_game.contains_key(socket_id)
    }

    /// Candidate games to scan for a given socket_id: the O(1) index hit if
    /// we have one, else every active game (self-healing fallback if the
    /// index is ever incomplete/stale).
    pub fn socket_lookup_candidates(&self, socket_id: &str) -> Vec<Arc<Mutex<Game>>> {
        match self.socket_to_game.get(socket_id) {
            Some(game_id) => self.games_by_id.get(game_id).cloned().into_iter().collect(),
            None => self.games_by_id.values().cloned().collect(),
        }
    }

    /// Clean up avatar directories for games that no longer exist.
    /// Mirrors Node's cleanupStaleAvatars: deletes avatar dirs that are NOT in the active game set.
    /// Generic directory is always preserved.
    pub fn cleanup_stale_avatars(&self) {
        use std::fs;
        use std::path::Path;

        let active_game_ids: std::collections::HashSet<_> =
            self.games_by_id.keys().cloned().collect();
        let config_path = std::env::var("CONFIG_PATH").unwrap_or_else(|_| "config".to_string());
        let avatar_root = Path::new(&config_path).join("media/avatars");

        if !avatar_root.exists() {
            return;
        }

        let entries = match fs::read_dir(&avatar_root) {
            Ok(e) => e,
            Err(_) => return,
        };

        let mut removed = 0;

        for entry in entries.flatten() {
            let path = entry.path();
            let name = match entry.file_name().into_string() {
                Ok(n) => n,
                Err(_) => continue,
            };

            // Skip non-directories and the "generic" directory
            if !path.is_dir() || name == "generic" {
                continue;
            }

            // Delete if game ID is not active
            if !active_game_ids.contains(&name) {
                if let Err(e) = fs::remove_dir_all(&path) {
                    tracing::warn!("Failed to remove stale avatar directory {}: {}", name, e);
                } else {
                    removed += 1;
                }
            }
        }

        if removed > 0 {
            tracing::info!("Removed {} stale avatar director(ies)", removed);
        }
    }

    /// Restore games from the snapshot and apply the reconnect grace window where applicable.
    /// Returns the `ResumePlan`s for games restored mid-flight so the caller can
    /// re-spawn their lifecycle tasks (BLOCKER #12).
    /// Crash-guarded: a snapshot load failure logs a warning but returns an empty Vec (never panics).
    pub async fn load_snapshot(&mut self) -> Vec<crate::state::snapshot::ResumePlan> {
        let snapshot = crate::state::snapshot::load_snapshot().await;
        self.result_outbox.extend(
            snapshot
                .pending_results
                .into_iter()
                .map(|result| (result.game_id.clone(), Some(Arc::new(result)))),
        );

        let mut plans = Vec::new();
        for (mut game, plan) in snapshot.games {
            let game_id = game.game_id.clone();
            // Older snapshots can store the same PIN twice. Insert would
            // replace the first game's code; keep that code and reissue one.
            if self.games_by_code.contains_key(&game.invite_code) {
                let colliding = game.invite_code.clone();
                let kept_by = self.games_by_code[&colliding]
                    .lock()
                    .unwrap()
                    .game_id
                    .clone();
                let replacement =
                    self.generate_invite_code(|| rand::thread_rng().gen_range(100_000..1_000_000));
                warn!(
                    "snapshot invite code already used by game {kept_by}; game {game_id} receives a new one"
                );
                game.invite_code = replacement;
            }
            let invite_code = game.invite_code.clone();
            if game.engine.phase == GamePhase::Finished {
                // Older terminal snapshots have no link to their random DB keys.
                let pending = self.result_outbox.entry(game_id.clone()).or_insert(None);
                if let Some(result) = pending.as_mut().and_then(Arc::get_mut) {
                    result.fill_flower_battle_standings(&game);
                }
            }
            // The stale-game reaper owns the deadline for console-detached games.
            if game.console_detached_at_ms.is_none() {
                self.mark_game_as_empty(game_id.clone());
            }
            let game = Arc::new(Mutex::new(game));

            self.games_by_code.insert(invite_code, Arc::clone(&game));
            self.games_by_id.insert(game_id, game);

            if let Some(plan) = plan {
                plans.push(plan);
            }
        }
        plans
    }

    pub(super) fn queue_result(
        outbox: &mut HashMap<String, Option<Arc<PendingGameResult>>>,
        game: &Game,
        end_reason: Option<&str>,
    ) {
        if game.engine.phase == GamePhase::Finished || end_reason.is_some() {
            outbox
                .entry(game.game_id.clone())
                .or_insert_with(|| Some(Arc::new(PendingGameResult::from_game(game, end_reason))));
        }
    }

    pub(crate) fn acknowledge_result(&mut self, game_id: &str) {
        let pending = if self.games_by_id.contains_key(game_id) {
            self.result_outbox.insert(game_id.to_owned(), None)
        } else {
            self.result_outbox.remove(game_id)
        };
        if let Some(result) = pending.flatten() {
            if self.recent_results.len() == RECENT_RESULT_LIMIT {
                self.recent_results.pop_front();
            }
            self.recent_results.push_back((
                game_id.to_owned(),
                result.owner_user_id,
                result.result_id,
            ));
        }
        self.result_persisted.notify_waiters();
    }

    pub(crate) async fn wait_for_result_id(
        registry: &RwLock<Self>,
        game_id: &str,
        user_id: i64,
    ) -> Option<Uuid> {
        let result_persisted = registry.read().await.result_persisted.clone();
        loop {
            let next_write = result_persisted.notified();
            let state = registry.read().await;
            if let Some((_, owner, result_id)) = state
                .recent_results
                .iter()
                .rev()
                .find(|(id, _, _)| id == game_id)
            {
                return (*owner == Some(user_id)).then_some(*result_id);
            }
            let awaiting_write = match state.result_outbox.get(game_id) {
                Some(pending) => pending
                    .as_ref()
                    .is_some_and(|result| result.visible_to(Some(user_id))),
                // A finale can broadcast after the snapshot deadline, before it has queued a write.
                None => state.games_by_id.get(game_id).is_some_and(|game| {
                    let game = game.lock().unwrap();
                    game.owner_user_id == Some(user_id) && game.engine.phase == GamePhase::Finished
                }),
            };
            if !awaiting_write {
                return None;
            }
            drop(state);
            next_write.await;
        }
    }

    pub(crate) async fn wait_for_result_writes(registry: &RwLock<Self>, me: Option<i64>) {
        let result_persisted = registry.read().await.result_persisted.clone();
        loop {
            // Subscribe before reading so a concurrent acknowledgement cannot be missed.
            let next_write = result_persisted.notified();
            if !registry
                .read()
                .await
                .result_outbox
                .values()
                .flatten()
                .any(|pending| pending.visible_to(me))
            {
                return;
            }
            next_write.await;
        }
    }

    #[cfg(test)]
    pub(crate) fn pending_result(&self, game_id: &str) -> Option<&PendingGameResult> {
        self.result_outbox.get(game_id)?.as_deref()
    }
}
