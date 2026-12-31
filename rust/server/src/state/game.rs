use crate::bot::BotManager;
use rand::Rng;
use razzoozle_engine::flower_battle::{
    EffectsState, OfferCacheKey, SeasonState, VoteState, OFFER_THRESHOLD,
};
use razzoozle_engine::state::{GameError, GamePhase, GameState};
use razzoozle_protocol::experience::{
    FinalResultsProjection, GameResultPlayerProjection, PowerupOffer, PyramidConfidenceOutcome,
    TerminalViewKind,
};
use razzoozle_protocol::game::{CreateGamePayload, SelectedModes, TeamAssignment};
use razzoozle_protocol::player::{ItemTypeId, Player, PyramidConfidenceLevel};
use razzoozle_protocol::quizz::Quizz;
use razzoozle_protocol::status::{
    FinishedData, GameStatus, LobbyTeamMember, RoundRecapAward, ShowResultData, ShowStartData,
    Status, WaitData,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicI32;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tracing::warn;
use uuid::Uuid;

pub(super) static SNAPSHOT_INSTANCE_ID: LazyLock<String> =
    LazyLock::new(|| Uuid::new_v4().to_string());

use super::{get_now_ms, GAME_EVICTION_TTL_MS, TEAMS};
use crate::db::users::hash_token;
use crate::socket::lifecycle::flower_battle_emit::migrate_socket_keyed_cache as rekey;

fn new_player_token() -> String {
    const URLSAFE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut rng = rand::thread_rng();
    (0..43)
        .map(|_| URLSAFE[rng.gen_range(0..URLSAFE.len())] as char)
        .collect()
}

/// A display paired by code. Its token lets the same browser come back after a
/// dropped connection. The server keeps the hash only, and it goes with the game.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayPairing {
    token_hash: String,
    pub(crate) client_id: String,
    pub name: String,
    /// The connection that last used the token: one display at a time.
    #[serde(skip)]
    pub socket_id: String,
}

impl DisplayPairing {
    pub(crate) fn matches(&self, token_hash: &str, client_id: &str) -> bool {
        self.token_hash == token_hash && self.client_id == client_id
    }
}

/// Server-authoritative PyramidClimb inventory for one real player.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerItemInventory {
    pub skip: u8,
    pub push_down: u8,
}

impl Default for PlayerItemInventory {
    fn default() -> Self {
        Self {
            skip: 1,
            push_down: 1,
        }
    }
}

impl PlayerItemInventory {
    /// Most items of one kind that a player can hold.
    pub const MAX_COUNT: u8 = 3;

    pub fn count(self, item_id: ItemTypeId) -> u8 {
        match item_id {
            ItemTypeId::Skip => self.skip,
            ItemTypeId::PushDown => self.push_down,
        }
    }

    pub fn consume(&mut self, item_id: ItemTypeId) -> bool {
        let count = match item_id {
            ItemTypeId::Skip => &mut self.skip,
            ItemTypeId::PushDown => &mut self.push_down,
        };
        if *count == 0 {
            return false;
        }
        *count -= 1;
        true
    }
}

/// Server-local persistent state for one PyramidClimb pickup slot (position + respawn generation).
/// Always exactly 3 entries, one per slot. Part of the new persistent Pyramid state added in
/// Collect-Grant Phase 2 (pyr-collect-grant.md).
///
/// Single-Winner model: granted_team_ids tracks which teams have already collected this generation.
/// Once a team reaches the step and collects, it can't collect again until respawn happens
/// (spawn_seq increments).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PyramidSpawnState {
    /// Stable slot identity (0..3), constant across respawns.
    pub slot_index: i32,
    /// Current spawn position: Terrace 1..=8 (never 0 = start, never 9 = temple).
    pub step: i32,
    /// Fixed per slot_index — never re-rolled on respawn (deterministic item economy).
    pub item_id: ItemTypeId,
    /// Increments on every collect+respawn. The idempotency/generation key:
    /// a (team_id, slot_index, spawn_seq) triple can grant at most once (R-2).
    pub spawn_seq: u32,
    /// Single-Winner: team IDs that have collected this generation. Empty after respawn.
    pub granted_team_ids: HashSet<String>,
}

impl PyramidSpawnState {
    /// Initial spawn position for a given slot (§4.1 of SDD).
    fn initial_position(slot_index: i32) -> (i32, ItemTypeId) {
        match slot_index {
            0 => (2, ItemTypeId::Skip),
            1 => (5, ItemTypeId::PushDown),
            2 => (8, ItemTypeId::PushDown),
            _ => panic!("Invalid slot_index: {}", slot_index),
        }
    }

    /// Create initial spawn state for a slot.
    pub fn new(slot_index: i32) -> Self {
        let (step, item_id) = Self::initial_position(slot_index);
        Self {
            slot_index,
            step,
            item_id,
            spawn_seq: 0,
            granted_team_ids: HashSet::new(),
        }
    }
}

/// Progress of an answer window for the snapshot. Relative, because the clock
/// runs on while the server is down. Nothing remaining means it was closed.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerWindow {
    pub elapsed_ms: i64,
    pub remaining_ms: i64,
    /// Part of the remaining time an earlier restart added. It does not count as
    /// response time.
    #[serde(default)]
    pub extra_ms: i64,
}

/// Flower Battle rules fixed at game creation.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct FlowerBattleSettings {
    pub powerups_enabled: bool,
    pub acid_rain_enabled: bool,
    powerup_threshold: u8,
}

impl Default for FlowerBattleSettings {
    fn default() -> Self {
        Self::from_config(None, None, None)
    }
}

impl FlowerBattleSettings {
    pub fn from_config(
        powerups_enabled: Option<bool>,
        acid_rain_enabled: Option<bool>,
        powerup_threshold: Option<i32>,
    ) -> Self {
        Self {
            powerups_enabled: powerups_enabled.unwrap_or(true),
            acid_rain_enabled: acid_rain_enabled.unwrap_or(true),
            powerup_threshold: powerup_threshold
                .filter(|value| (1..=5).contains(value))
                .map_or(OFFER_THRESHOLD, |value| value as u8),
        }
    }

    pub fn powerup_threshold(self) -> u8 {
        match self.powerup_threshold {
            threshold @ 1..=5 => threshold,
            _ => OFFER_THRESHOLD,
        }
    }

    pub fn sun_points_target(self) -> Option<u8> {
        if !self.powerups_enabled {
            return Some(0);
        }
        let target = self.powerup_threshold();
        (target != OFFER_THRESHOLD).then_some(target)
    }
}

/// In-memory game state, wrapping the engine's GameState.
#[derive(Debug)]
pub struct Game {
    pub game_id: String,
    pub invite_code: String,
    pub manager_socket_id: String,
    // The clientId (socket handshake auth, NOT the volatile socket_id) of the
    // manager who created this game — real ownership proof, refreshed on a
    // verified manager:reconnect. `None` only ever for a Game built directly
    // via `Game::new()` in a test that doesn't set it.
    pub manager_client_id: Option<String>,
    // Token hash of the login session that controls this game, set with
    // manager_socket_id. Logins elsewhere must not sign it out. Not snapshotted:
    // the host's reconnect after a restart sets it again.
    pub manager_session: Option<String>,
    // When the host explicitly returned to the console and left the game running.
    pub console_detached_at_ms: Option<u64>,
    // W0-A3: Owner user ID (from authenticated creator). `None` for legacy games
    // created before this field existed or when created without auth.
    // Used with admin bypass for ownership checks via is_game_host.
    // Wave-1 §B calls this `owner_id` (same field — ownership of the game/class).
    pub owner_user_id: Option<i64>,
    // The numbered game:create that opened this game, and when it arrived. The
    // same start again gets this game, not a second one. Not snapshotted: after
    // a restart the host finds the game in the list of running games.
    pub create_request: Option<(CreateGamePayload, std::time::Instant)>,
    // Wave-1 §B: class bound when klassen mode is on. `None` = free-join.
    // `klassen_mode()` is true iff this is Some.
    pub class_id: Option<i64>,
    pub host_token: String,
    // WP #821: UUID of the server process writing the snapshot.
    pub snapshot_instance_id: String,
    pub players: Vec<Player>,
    pub engine: GameState,
    // The quiz ID from which this game was created — immutable for the game's lifetime.
    // Used during result persistence to link results back to the source quiz.
    pub quiz_id: String,
    // Creation timestamp (ms since UNIX epoch) — distinct from last_activity_ms,
    // which advances as the game is used. games_list.rs's admin panel wants the
    // actual creation time, not "how recently touched".
    pub created_at_ms: u64,
    // Last activity timestamp (ms since UNIX epoch)
    pub last_activity_ms: u64,
    // In-memory cache of the (server-global) low-latency config, snapshotted at
    // create time and refreshed on every manager:setGameConfig write. Lets a
    // future per-ping gate check this synchronously instead of an async DB
    // round-trip on every clock:ping.
    pub low_latency: bool,
    // Full low-latency config JSON object (enabled, preloadNextQuestion, etc.).
    // Read ONCE at game creation (Node parity: Game.lowLatency is a read-once snapshot;
    // config changes only affect games created afterwards).
    pub low_latency_config: serde_json::Value,
    // Monotonic per-game server sequence counter for SELECT_ANSWER emissions.
    // Incremented once per opened question when low_latency is true.
    pub server_seq: i32,
    // Auto-advance gate: when false (Node default), the game waits for explicit host
    // signals (manager:nextQuestion / manager:showLeaderboard) instead of auto-advancing
    // on RESULT_DWELL_SECS / LEADERBOARD_DWELL_SECS timeout. Toggleable via MANAGER.SET_AUTO.
    pub auto_mode: bool,
    // Question-lifecycle abort signal (R3/R5): whichever abortable wait the
    // game-lifecycle task (socket::lifecycle::run_game_lifecycle) is currently
    // in — the per-question SELECT_ANSWER cooldown, the post-reveal dwell, or
    // the post-leaderboard dwell — is interrupted by notifying this handle.
    // Re-armed (replaced with a fresh Notify) each time a new abortable wait
    // starts; `None` while no abortable wait is live.
    pub cooldown_abort: Option<Arc<tokio::sync::Notify>>,
    // Pause state: when true, the game is paused; paused_state holds the pre-pause status to resume from
    pub paused: bool,
    // Status to replay and remaining reading or auto-advance time.
    pub paused_state: Option<(GameStatus, Option<Duration>)>,
    pub paused_at_ms: Option<i64>,
    // Only a live dwell can be restarted by switching auto mode on.
    pub auto_wait: Option<Duration>,
    pub auto_deadline: Option<tokio::time::Instant>,
    // Last status broadcast to the manager room (mirrors Node's lastBroadcastStatus),
    // replayed on manager:reconnect so status.data is not an empty object.
    pub last_manager_status: Option<(Status, serde_json::Value)>,
    // Last status the displays received: room-wide as is, round results in their
    // display projection. Differs from last_manager_status in both content and,
    // while the manager alone holds a newer status, in the status itself.
    pub last_display_status: Option<(Status, serde_json::Value)>,
    /// Current terminal presentation and its safe, precomputed results payload.
    /// Cached once from manager FINISHED so view navigation never reconstructs
    /// or exposes the richer FinishedData wire value.
    pub terminal_view: Option<TerminalViewKind>,
    pub final_results_projection: Option<FinalResultsProjection>,
    /// Last emitted game:experience revision. Per-game and snapshotted so
    /// reconnect ordering remains stable across process restarts.
    pub experience_revision: AtomicI32,
    // Absolute server deadline (ms since UNIX epoch, wall-clock `SystemTime`)
    // for the current question's answer window. This is CLIENT-facing only —
    // it feeds `answer_deadline_at_server_ms` in the SELECT_ANSWER payload, so
    // clients can compare it against their own `Date.now()`. Set when a
    // question opens; adjustTimer shifts it in lockstep with `deadline_instant`.
    pub deadline_ms: i64,
    // Internal server-side countdown deadline, expressed on tokio's clock
    // (`tokio::time::Instant`) instead of wall-clock `SystemTime`. The
    // lifecycle's per-question tick loop (`run_cooldown_with_deadline`) computes
    // its remaining-seconds display from THIS field, not `deadline_ms` — under
    // `tokio::time::pause()` (as the test suite drives time), `SystemTime` never
    // moves while `tokio::time::Instant` advances with the virtual clock, so a
    // wall-clock deadline would desync from the tick loop and hang forever.
    // During ShowQuestion this holds the reading deadline. SelectAnswer sets
    // it alongside `deadline_ms`, and adjustTimer shifts both answer clocks.
    pub deadline_instant: Option<tokio::time::Instant>,
    /// Removed with the registry entry to cancel any lifecycle wait.
    pub removal_signal: Option<tokio::sync::watch::Sender<()>>,
    // Wall-clock moment (ms since UNIX epoch) the CURRENT question's answer
    // window opened. Immutable for the life of the question — unlike
    // `deadline_ms`, adjustTimer does NOT shift this — so a resync payload
    // (adjustTimer re-emitting SELECT_ANSWER) can report the true original
    // start alongside the shifted deadline instead of resetting it to "now".
    pub question_start_at_server_ms: i64,
    // Set on restore until the question a restart interrupted is open again. Its
    // confirmed answers are in the engine.
    pub interrupted_question: Option<AnswerWindow>,
    // Client IDs connected when the answer window closed. After a restart before
    // the reveal exactly they count for FlowerBattle growth, whoever is connected
    // by then. `None`: whoever is connected at the reveal.
    pub window_participants: Option<HashSet<String>>,
    // Wakes lifecycle waits on resume or an auto mode change.
    pub pause_resume: Arc<tokio::sync::Notify>,
    // Per-player SHOW_RESULT payloads cached at reveal time — used by setAuto to
    // re-emit with autoAdvanceMs when auto-mode is toggled mid-result-screen.
    pub last_show_result_data: HashMap<String, ShowResultData>,
    // Low-latency playerAnswer coalesce flag: prevents multiple PLAYER_ANSWER
    // emits within the throttle window (100ms). Leading-edge sets true, trailing
    // Per-round recap awards to be emitted via SHOW_ROUND_RECAP phase
    pub temp_round_recap: Option<Vec<RoundRecapAward>>,
    // Per-question shuffled chunks (sentence-builder only)
    pub shuffled_chunks: Option<Vec<String>>,
    // Per-question shuffled items (sequencing only)
    pub shuffled_items: Option<Vec<razzoozle_protocol::quizz::SequencingItem>>,
    // task resets to false after emitting.
    pub answer_count_push_pending: bool,
    // Set while a push of the lobby teams to the waiting phones is on its way.
    pub team_roster_push_pending: bool,
    // Sim-mode bot answer scheduler (None until first bot is added).
    pub bot_manager: Option<Arc<BotManager>>,
    // W1-M2: Snapshotted mode selections at game creation time (scoring, team, klassen, end-screen).
    pub selected_modes: SelectedModes,
    // #477: per-game participant cap, already validated/clamped by
    // resolve_player_cap. `None` = not configured, i.e. use the hard
    // MAX_PLAYERS_PER_GAME ceiling (see effective_player_cap()).
    pub player_cap: Option<usize>,
    /// FlowerBattle power-up / target votes keyed by attacker team until evaluation.
    pub flower_battle_votes: HashMap<String, VoteState>,
    /// Victim team_id → last successful acid_rain attacker team_id (WP #931).
    /// Mirrors `FlowerBattleTeamState.previous_attacker_team_id` in-memory.
    pub flower_battle_previous_attacker: HashMap<String, Option<String>>,
    /// Active FlowerBattle power-up statuses + growth stages (WP #932).
    /// Snapshotted as `activeEffects` (SNAPSHOT_VERSION ≥ 5).
    pub flower_battle_effects: EffectsState,
    /// Offer registry cache (WP #930/#933 L-07). Key = (game_id, team_id, q_idx).
    /// Snapshotted at SNAPSHOT_VERSION ≥ 6 — reconnect cache-hit returns same offer.
    pub flower_battle_offers: HashMap<OfferCacheKey, PowerupOffer>,
    /// Accumulated sun points per team (WP #930/#933 L-05/L-06).
    pub flower_battle_sun_points: HashMap<String, u8>,
    /// Last issued personalized status revision. Incremented under the game
    /// mutex and persisted so reconnect LWW ordering survives server restarts.
    pub flower_battle_player_status_revision: u64,
    /// Early-finish winners (WP #933). Set once when ModeOutcome::Completed fires.
    pub flower_battle_winner_team_ids: Option<Vec<String>>,
    pub(crate) deep_sea_failed: bool,
    /// Idempotency: `finish_and_broadcast` must run at most once per game.
    pub finish_broadcast_done: bool,
    /// Shared by concurrent finish attempts. A failed lookup leaves both hints absent.
    pub(crate) finale_study: Arc<tokio::sync::OnceCell<Option<crate::http::solo::FinaleStudy>>>,
    /// Garden-background PRNG seed (WP #939A). Generated ONCE via a real CSPRNG
    /// (`rand::thread_rng()`, same source as `add_player`'s token generation)
    /// at game creation and never re-rolled — unlike the pre-#939A behavior of
    /// deriving `background.seed` from `game_id` on every projection, which was
    /// deterministic-but-guessable and NOT re-randomized on rematch. Persisted
    /// (Snapshotted as `flowerBattleSeed`, SNAPSHOT_VERSION ≥ 7) so reconnect /
    /// crash-restore and every Display/Presenter/Satellite client project the
    /// identical `FlowerGardenScene` background for the life of the session.
    pub flower_battle_seed: u64,
    pub flower_battle_settings: FlowerBattleSettings,
    /// Season/Weather cycle state (WP-SEASON-0, `docs/sdd/flower-battle-v3-seasons.md`).
    /// Additive to the existing envelope — no new `GamePhase`, no second root
    /// state. `Default` is `SeasonMode::Off` (inactive), which is also the
    /// safe restore fallback for pre-v9 snapshots (Snapshotted as
    /// `seasonState`, SNAPSHOT_VERSION ≥ 9). Contract-freeze only in this WP:
    /// schedule computation (WP-SEASON-1), resolution docking (WP-SEASON-2)
    /// and weather seeding (WP-SEASON-5) land separately.
    pub season_state: SeasonState,
    // ------------------------------------------------------------------
    // PyramidClimb confidence wager (WP conf-1) — process-local only.
    // Never applied to `Player.points`; folded into step projection via
    // `pyramid_display`. Votes clear each question; cumulative points
    // persist for the session (like flower_battle_sun_points).
    // ------------------------------------------------------------------
    /// Per-client confidence vote this round: `(level, cast_at_ms)`.
    /// Keyed by `client_id`. Latest cast wins if a player re-submits.
    pub pyramid_confidence_votes: HashMap<String, (PyramidConfidenceLevel, u64)>,
    /// Cumulative PyramidClimb-only score delta per `team_id`.
    pub pyramid_confidence_points: HashMap<String, i32>,
    /// Last resolved wager outcome per team (emitted on PyramidTeamState;
    /// cleared when the next question opens).
    pub pyramid_confidence_results: HashMap<String, PyramidConfidenceOutcome>,
    /// Idempotency: resolve once per ShowResult window.
    pub pyramid_confidence_resolved: bool,
    /// Per-real-player authoritative item inventory, keyed by durable client_id.
    pub player_item_inventories: HashMap<String, PlayerItemInventory>,
    /// client_id → question index skipped. An index, never a global boolean.
    pub pyramid_skipped_question_by_player: HashMap<String, usize>,
    /// Persistent team knockback measured in rendered Pyramid steps.
    pub pyramid_push_down_steps: HashMap<String, i32>,
    /// PyramidClimb item spawn states (persistent, per-game). Always exactly 3 slots.
    /// Respawn algorithm and grant evaluation live in socket/manager/game_flow/pyramid_items.rs.
    pub pyramid_item_spawns: [PyramidSpawnState; 3],
    /// Seed for deterministic question-order shuffling (WP #476).
    /// None = no shuffle (questions in original order).
    pub question_order_seed: Option<u64>,
    /// Cached shuffled question indices (if seed is Some).
    /// Permutation of 0..questions.len(); None = natural order.
    pub shuffled_question_indices: Option<Vec<usize>>,
    /// Teams occupied at the start, in TEAMS order.
    pub starting_teams: [bool; TEAMS.len()],
    /// Displays paired by code, including their reconnect credentials.
    pub display_pairings: Vec<DisplayPairing>,
    /// Sound switch of the host, repeated to the displays. `None`: never sent.
    pub display_muted: Option<bool>,
    /// Card of the final awards the host is on (step, paused), repeated to the
    /// displays. The host sends it again after a server restart.
    pub display_recap: Option<(u64, bool)>,
}

impl Game {
    /// Wave-1 §B: klassen mode is active when a class is bound to this game.
    #[inline]
    pub fn klassen_mode(&self) -> bool {
        self.class_id.is_some()
    }

    /// Alias for Wave-1 contract wording (`owner_id` == `owner_user_id`).
    #[inline]
    pub fn owner_id(&self) -> Option<i64> {
        self.owner_user_id
    }

    /// Generate shuffled question indices using Fisher-Yates with seeded RNG.
    /// Returns None if no seed, or a permutation of 0..n_questions.
    pub fn shuffle_questions(seed: u64, n_questions: usize) -> Vec<usize> {
        use rand::SeedableRng;
        let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
        let mut indices: Vec<usize> = (0..n_questions).collect();
        use rand::Rng;
        for i in (1..indices.len()).rev() {
            let j = rng.gen_range(0..=i);
            indices.swap(i, j);
        }
        indices
    }

    pub fn new(
        game_id: String,
        invite_code: String,
        manager_socket_id: String,
        quiz_id: String,
        quiz: Quizz,
    ) -> Self {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;

        // P2a — generate random host_token using uuid v4 (CSPRNG)
        let host_token = Uuid::new_v4().to_string();

        // WP #939A — generate the FlowerBattle garden-background seed exactly
        // once per session (always, regardless of experience_mode: unused for
        // non-FlowerBattle games, but cheap and keeps Game::new() branch-free).
        let flower_battle_seed: u64 = rand::thread_rng().gen();

        Self {
            game_id,
            invite_code,
            manager_socket_id,
            manager_client_id: None,
            manager_session: None,
            console_detached_at_ms: None,
            owner_user_id: None,
            create_request: None,
            class_id: None,
            host_token,
            snapshot_instance_id: SNAPSHOT_INSTANCE_ID.clone(),
            players: Vec::new(),
            engine: GameState::new(quiz, Vec::new()),
            quiz_id,
            created_at_ms: now,
            last_activity_ms: now,
            low_latency: false,
            low_latency_config: serde_json::json!({
                "enabled": false,
                "preloadNextQuestion": true,
                "answerAck": true,
                "scoreboardBroadcastThrottleMs": 100,
                "maxLatencyCompensationMs": 150,
            }),
            server_seq: 0,
            auto_mode: false,
            temp_round_recap: None,
            shuffled_chunks: None,
            shuffled_items: None,
            cooldown_abort: None,
            paused: false,
            paused_state: None,
            paused_at_ms: None,
            auto_wait: None,
            auto_deadline: None,
            last_manager_status: None,
            last_display_status: None,
            terminal_view: None,
            final_results_projection: None,
            experience_revision: AtomicI32::new(0),
            deadline_ms: 0,
            deadline_instant: None,
            removal_signal: Some(tokio::sync::watch::Sender::new(())),
            question_start_at_server_ms: 0,
            interrupted_question: None,
            window_participants: None,
            pause_resume: Arc::new(tokio::sync::Notify::new()),
            last_show_result_data: HashMap::new(),
            answer_count_push_pending: false,
            team_roster_push_pending: false,
            bot_manager: None,
            selected_modes: SelectedModes {
                scoring_mode: None,
                team_mode: None,
                klassen: None,
                end_screen: None,
                round_recap: None,
                participant_cap: None,
                experience_mode: None,
                team_assignment: Default::default(),
                leaderboard: None,
                time_limit: None,
                team_count: None,
            },
            player_cap: None,
            flower_battle_votes: HashMap::new(),
            flower_battle_previous_attacker: HashMap::new(),
            flower_battle_effects: EffectsState::new(),
            flower_battle_offers: HashMap::new(),
            flower_battle_sun_points: HashMap::new(),
            flower_battle_player_status_revision: 0,
            flower_battle_winner_team_ids: None,
            deep_sea_failed: false,
            finish_broadcast_done: false,
            finale_study: Arc::default(),
            flower_battle_seed,
            flower_battle_settings: FlowerBattleSettings::default(),
            season_state: SeasonState::default(),
            pyramid_confidence_votes: HashMap::new(),
            pyramid_confidence_points: HashMap::new(),
            pyramid_confidence_results: HashMap::new(),
            pyramid_confidence_resolved: false,
            player_item_inventories: HashMap::new(),
            pyramid_skipped_question_by_player: HashMap::new(),
            pyramid_push_down_steps: HashMap::new(),
            pyramid_item_spawns: [
                PyramidSpawnState::new(0),
                PyramidSpawnState::new(1),
                PyramidSpawnState::new(2),
            ],
            question_order_seed: None,
            shuffled_question_indices: None,
            starting_teams: [false; TEAMS.len()],
            display_pairings: Vec::new(),
            display_muted: None,
            display_recap: None,
        }
    }

    pub fn start(&mut self) -> Result<ShowStartData, GameError> {
        let data = self.engine.start()?;
        // A sleeping phone keeps its seat and its team, so it counts as well.
        self.starting_teams = TEAMS.map(|team| {
            self.players
                .iter()
                .any(|player| player.team_id.as_deref() == Some(team))
        });
        Ok(data)
    }

    /// Remember a display paired by code and return its reconnect token.
    pub fn add_display_pairing(
        &mut self,
        client_id: String,
        socket_id: String,
        name: String,
    ) -> String {
        let token = new_player_token();
        self.display_pairings
            .retain(|pairing| pairing.socket_id != socket_id);
        self.display_pairings.push(DisplayPairing {
            token_hash: hash_token(&token),
            client_id,
            name,
            socket_id,
        });
        token
    }

    /// The pairing this token was issued for, in the same browser only.
    pub fn display_pairing_mut(
        &mut self,
        token: &str,
        client_id: &str,
    ) -> Option<&mut DisplayPairing> {
        let token_hash = hash_token(token);
        self.display_pairings
            .iter_mut()
            .find(|pairing| pairing.matches(&token_hash, client_id))
    }

    /// Record the last status payload broadcast to the manager room.
    pub fn record_last_manager_status(&mut self, status: &GameStatus) {
        let Ok(val) = serde_json::to_value(status) else {
            warn!("record_last_manager_status: failed to serialize status, reconnect replay will be stale");
            return;
        };

        let (Some(name_val), Some(data)) = (val.get("name"), val.get("data")) else {
            warn!("record_last_manager_status: missing 'name' or 'data' field, reconnect replay will be stale");
            return;
        };

        match serde_json::from_value::<Status>(name_val.clone()) {
            Ok(s) => {
                self.last_manager_status = Some((s, data.clone()));
            }
            Err(_) => {
                warn!("record_last_manager_status: unserializable status name, reconnect replay will be stale");
            }
        }
    }

    /// True when a host command belongs to a screen this game has already left.
    /// The host names the status and question it clicked on, so a click that was
    /// delayed on the way cannot act on a later phase or round. A command that
    /// names neither is not restricted. The engine changes its phase before the
    /// new screen is sent, so the screen must match both. Only valid while the
    /// caller keeps the lock it executes the command under.
    pub fn is_outdated_host_command(&self, payload: &serde_json::Value) -> bool {
        let screen_left = payload.get("screen").is_some_and(|screen| {
            let Ok(screen) = Status::deserialize(screen) else {
                return true;
            };
            let phase = match screen {
                Status::ShowRoom | Status::Wait => GamePhase::ShowRoom,
                Status::ShowStart => GamePhase::ShowStart,
                Status::ShowPrepared | Status::ShowQuestion => GamePhase::ShowQuestion,
                Status::SelectAnswer => GamePhase::SelectAnswer,
                Status::ShowResult | Status::ShowResponses => GamePhase::ShowResult,
                Status::ShowRoundRecap => GamePhase::ShowRoundRecap,
                Status::ShowLeaderboard => GamePhase::ShowLeaderboard,
                Status::Paused if self.paused => self.engine.phase,
                Status::Paused => return true,
                Status::Finished => GamePhase::Finished,
            };
            phase != self.engine.phase
                || self
                    .last_manager_status
                    .as_ref()
                    .is_some_and(|(shown, _)| *shown != screen)
        });
        let question_left = payload
            .get("questionIndex")
            .and_then(|v| v.as_u64())
            .is_some_and(|index| index != self.engine.current_question_index as u64);

        screen_left || question_left
    }

    /// Wire-format status name (e.g. `"SHOW_QUESTION"`) for reconnect payloads.
    pub fn status_wire_name(status: &Status) -> String {
        serde_json::to_value(status)
            .ok()
            .and_then(|v| v.as_str().map(str::to_string))
            .unwrap_or_else(|| "WAIT".to_string())
    }

    /// Wire-format status name from the live engine phase (manager reconnect).
    pub fn phase_wire_name(phase: GamePhase) -> String {
        match phase {
            GamePhase::ShowRoom => "WAIT".to_string(),
            GamePhase::ShowStart => "SHOW_START".to_string(),
            GamePhase::ShowQuestion => "SHOW_QUESTION".to_string(),
            GamePhase::SelectAnswer => "SELECT_ANSWER".to_string(),
            GamePhase::ShowResult => "SHOW_RESULT".to_string(),
            GamePhase::ShowRoundRecap => "SHOW_ROUND_RECAP".to_string(),
            GamePhase::ShowLeaderboard => "SHOW_LEADERBOARD".to_string(),
            GamePhase::Finished => "FINISHED".to_string(),
        }
    }

    /// The engine has settled the result, but the lifecycle has yet to release it.
    pub(crate) fn finale_pending(&self) -> bool {
        self.engine.phase == GamePhase::Finished && !self.finish_broadcast_done
    }

    /// A replayed SELECT_ANSWER holds the clock of the moment it was sent. The
    /// deadline is absolute: with the current clock next to it the client knows
    /// the time left before its first clock sync.
    fn on_current_clock(mut data: serde_json::Value) -> serde_json::Value {
        if data.get("serverNowMs").is_some() {
            data["serverNowMs"] = serde_json::json!(get_now_ms());
        }
        data
    }

    fn with_reconnect_team_count(&self, mut data: serde_json::Value) -> serde_json::Value {
        if let Some(fields) = data.as_object_mut() {
            if let Some(count) = self.selected_modes.team_count {
                fields.insert("teamCount".into(), count.into());
            } else {
                fields.remove("teamCount");
            }
        }
        data
    }

    fn replay_data(&self, status: &Status, mut data: serde_json::Value) -> serde_json::Value {
        if matches!(status, Status::ShowRoom | Status::Wait) {
            data = self.with_reconnect_team_count(data);
        }
        if *status == Status::SelectAnswer {
            data["answeredCount"] = serde_json::json!(self.completed_player_count());
        }
        if *status == Status::ShowQuestion && self.engine.phase == GamePhase::ShowQuestion {
            if let Some(deadline) = self.deadline_instant {
                let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
                data["cooldown"] = serde_json::json!(remaining.as_nanos().div_ceil(1_000_000_000));
            }
        }
        Self::on_current_clock(data)
    }

    /// Status block for manager:successReconnect — last recorded manager status
    /// when available; otherwise phase wire-name + waitingForPlayers fallback.
    /// ShowRoom (lobby) without a recorded status returns SHOW_ROOM with invite
    /// + teamMode so the manager UI can restore the lobby, not a bare WAIT.
    pub fn manager_reconnect_status(&self) -> (String, serde_json::Value) {
        if let Some((s, data)) = self.reconnect_status() {
            let mut data = self.replay_data(s, data.clone());
            if *s == Status::Finished && data.is_object() {
                data["quizId"] = self.quiz_id.clone().into();
            }
            return (Self::status_wire_name(s), data);
        }
        if self.engine.phase == GamePhase::ShowRoom {
            return (
                "SHOW_ROOM".to_string(),
                self.with_reconnect_team_count(serde_json::json!({
                    "text": "game:waitingForPlayers",
                    "inviteCode": self.invite_code,
                    "teamMode": self.selected_modes.team_mode,
                })),
            );
        }
        let name = self.reconnect_phase_name();
        let mut data = serde_json::json!({ "text": "game:waitingForPlayers" });
        if name == "WAIT" {
            data = self.with_reconnect_team_count(data);
        }
        (name, data)
    }

    /// `game:status` for a display that joins a Classic game: the status the
    /// displays already in the room are showing, round results in the same
    /// projection. The manager's own payload is never replayed, since a PIN is
    /// enough to become a display.
    /// The finale is the exception: displays get it as a results projection, and
    /// a late one needs that projection as a status to render the podium.
    pub fn display_join_status(&self) -> (String, serde_json::Value) {
        if !self.finale_pending() {
            if let Some(finished) = self.display_finished_data() {
                return ("FINISHED".to_string(), serde_json::json!(finished));
            }
        }
        if let Some((status, data)) = self
            .last_display_status
            .as_ref()
            .filter(|(status, _)| *status != Status::Finished || !self.finale_pending())
        {
            // Older snapshots stored this payload before the projector filter
            // existed. A display that joins after restart must not receive it raw.
            return (
                Self::status_wire_name(status),
                self.replay_data(status, Self::sanitize_projector_replay(data)),
            );
        }
        if self.engine.phase == GamePhase::ShowRoom {
            return self.manager_reconnect_status();
        }
        (
            "WAIT".to_string(),
            self.with_reconnect_team_count(serde_json::json!({ "text": "game:waitingForPlayers" })),
        )
    }

    /// A child-chosen DiceBear id is short and has no photo in it.
    /// `dicebear:<style>:<seed>`, at most 256 characters. Data-URLs and any
    /// other value stay off the projector.
    pub(crate) fn projector_avatar(avatar: Option<&str>) -> Option<String> {
        let avatar = avatar?;
        if avatar.chars().count() > 256 {
            return None;
        }
        let mut parts = avatar.splitn(3, ':');
        let (prefix, style, seed) = (parts.next(), parts.next(), parts.next());
        if prefix == Some("dicebear")
            && style.is_some_and(|part| !part.is_empty())
            && seed.is_some_and(|part| !part.is_empty())
        {
            Some(avatar.to_string())
        } else {
            None
        }
    }

    /// Same DiceBear rule as a live projection, applied when a stored display
    /// status is replayed. Leaderboard rows and round-recap awards are the
    /// fields the beamer already draws.
    fn sanitize_projector_replay(data: &serde_json::Value) -> serde_json::Value {
        let mut data = data.clone();
        let Some(obj) = data.as_object_mut() else {
            return data;
        };
        for key in ["oldLeaderboard", "leaderboard"] {
            if let Some(rows) = obj.get_mut(key).and_then(|value| value.as_array_mut()) {
                for row in rows {
                    // Live rows serialize a dropped avatar as JSON null.
                    Self::sanitize_avatar_field(row, "avatar", false);
                }
            }
        }
        if let Some(awards) = obj
            .get_mut("roundRecap")
            .and_then(|value| value.as_array_mut())
        {
            for award in awards {
                // RoundRecapAward skips a missing winner avatar on the wire.
                Self::sanitize_avatar_field(award, "winnerAvatar", true);
            }
        }
        data
    }

    fn sanitize_avatar_field(value: &mut serde_json::Value, key: &str, omit: bool) {
        let Some(obj) = value.as_object_mut() else {
            return;
        };
        if !obj.contains_key(key) {
            return;
        }
        match obj
            .get(key)
            .and_then(|avatar| avatar.as_str())
            .and_then(|avatar| Self::projector_avatar(Some(avatar)))
        {
            Some(avatar) => {
                obj.insert(key.to_string(), serde_json::Value::String(avatar));
            }
            None if omit => {
                obj.remove(key);
            }
            None => {
                obj.insert(key.to_string(), serde_json::Value::Null);
            }
        }
    }

    /// Match the finale standings order to the engine players. A mismatch yields
    /// no avatar rather than another child's picture.
    fn ranked_projector_avatar(
        ranked: &[&Player],
        result: &GameResultPlayerProjection,
        index: usize,
    ) -> Option<String> {
        let player = ranked.get(index)?;
        if player.username != result.username || player.points != result.points {
            return None;
        }
        Self::projector_avatar(player.avatar.as_deref())
    }

    /// FINISHED payload for a display, from the results projection: no client
    /// ids, student ids or private recap fields. DiceBear ids are copied from the ranked
    /// player; photos and data-URLs stay unset.
    fn display_finished_data(&self) -> Option<FinishedData> {
        let results = self.final_results_projection.as_ref()?;
        let recap = self
            .last_manager_status
            .as_ref()
            .and_then(|(status, data)| {
                if *status != Status::Finished {
                    return None;
                }
                let mut awards: Vec<razzoozle_protocol::results_display::Superlative> =
                    serde_json::from_value(data.get("recap")?.get("superlatives")?.clone()).ok()?;
                for award in &mut awards {
                    award.winner_avatar = Self::projector_avatar(award.winner_avatar.as_deref());
                }
                (!awards.is_empty()).then(|| serde_json::json!({ "superlatives": awards }))
            });
        let mut ranked: Vec<&Player> = self.engine.players.iter().collect();
        ranked.sort_by(|left, right| {
            right
                .points
                .cmp(&left.points)
                .then_with(|| left.username.cmp(&right.username))
        });
        Some(FinishedData {
            player_count: None,
            quiz_id: None,
            study_allowed: None,
            subject: self.engine.quiz.subject.clone(),
            top: results
                .display_results
                .iter()
                .enumerate()
                .map(|(index, result)| Player {
                    id: String::new(),
                    client_id: String::new(),
                    connected: true,
                    username: result.username.clone(),
                    points: result.points,
                    streak: 0,
                    player_token: None,
                    is_bot: None,
                    avatar: Self::ranked_projector_avatar(&ranked, result, index),
                    achievements: None,
                    team_id: None,
                    identifier_hash: None,
                })
                .collect(),
            rank: None,
            team_standings: results.team_standings.clone(),
            recap,
            auto_mode: None,
            end_screen: self.selected_modes.end_screen,
        })
    }

    /// Lobby WAIT the phone sees on join and on reconnect.
    /// `teamAssignment` is sent only for automatic assignment, so self-select
    /// and older snapshots keep the JSON they already send. `teamMode` stays
    /// the stored toggle: a cached phone ignores `teamAssignment` and must not
    /// grow a picker when the host turned team choice off.
    pub fn player_lobby_wait(&self) -> WaitData {
        self.player_lobby_wait_for("")
    }

    /// Same lobby state, plus this player's team when the server assigns one and
    /// who else is in which team. With an assigned team that is the own team
    /// only: the phone shows no other then.
    pub fn player_lobby_wait_for(&self, socket_id: &str) -> WaitData {
        let team_mode = self.selected_modes.team_mode.unwrap_or(false);
        let auto = self.assigns_team_without_a_picker();
        let team_id = auto
            .then(|| {
                self.players
                    .iter()
                    .find(|player| player.id == socket_id)
                    .and_then(|player| player.team_id.clone())
            })
            .flatten();
        let team_roster: Vec<LobbyTeamMember> = self
            .players
            .iter()
            .filter(|player| player.id != socket_id)
            .filter(|player| {
                if auto {
                    player.team_id == team_id
                } else {
                    team_mode
                }
            })
            .filter_map(|player| {
                Some(LobbyTeamMember {
                    username: player.username.clone(),
                    team_id: player.team_id.clone()?,
                })
            })
            .collect();
        WaitData {
            text: "game:waitingForPlayers".to_string(),
            team_mode: Some(team_mode),
            team_count: self.selected_modes.team_count,
            team_assignment: auto.then_some(TeamAssignment::Auto),
            team_id,
            team_roster: (!team_roster.is_empty()).then_some(team_roster),
        }
    }

    /// Classic automatic assignment, or Flower Battle / Pyramid while the host
    /// left the picker off. Self-select stays a picker until the game starts.
    pub(crate) fn assigns_team_without_a_picker(&self) -> bool {
        let team_mode = self.selected_modes.team_mode.unwrap_or(false);
        let auto = self.selected_modes.team_assignment == TeamAssignment::Auto;
        if team_mode && !auto {
            return false;
        }
        (team_mode && auto)
            || matches!(
                self.selected_modes.experience_mode,
                Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)
                    | Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb)
            )
    }

    /// Status block for player:successReconnect: what this player would see now
    /// without the interruption. The recorded status is the host's, so the ones
    /// a player never receives live (reveal, recap, leaderboard) become a WAIT.
    pub fn player_reconnect_status(&self) -> (String, serde_json::Value) {
        self.player_reconnect_status_for("")
    }

    /// Same as [`Self::player_reconnect_status`], plus this player's cached
    /// SHOW_RESULT while the reveal is still the live phase. The host status
    /// is not a substitute: it names every player.
    pub fn player_reconnect_status_for(&self, socket_id: &str) -> (String, serde_json::Value) {
        let phase = self.engine.phase;
        match self.reconnect_status() {
            Some((Status::Paused, data)) => (Self::status_wire_name(&Status::Paused), data.clone()),
            _ if phase == GamePhase::ShowRoom => (
                "WAIT".to_string(),
                serde_json::to_value(self.player_lobby_wait_for(socket_id)).unwrap_or_else(|_| {
                    self.with_reconnect_team_count(serde_json::json!({
                        "text": "game:waitingForPlayers",
                        "teamMode": self.selected_modes.team_mode.unwrap_or(false),
                    }))
                }),
            ),
            // The answer window is over, the reveal still waits for a target vote.
            Some((Status::SelectAnswer, _))
                if phase == GamePhase::SelectAnswer && !self.answer_window_open() =>
            {
                (
                    "WAIT".to_string(),
                    self.with_reconnect_team_count(
                        serde_json::json!({ "text": "game:waitingForAnswers" }),
                    ),
                )
            }
            Some((Status::SelectAnswer, data)) if phase == GamePhase::SelectAnswer => {
                // The deadline is absolute: with the current clock next to it the
                // client knows the time left before its first clock sync.
                // Live the count only comes with the next answer.
                let data = self.replay_data(&Status::SelectAnswer, data.clone());
                (Self::status_wire_name(&Status::SelectAnswer), data)
            }
            Some((Status::ShowQuestion, data)) => (
                Self::status_wire_name(&Status::ShowQuestion),
                self.replay_data(&Status::ShowQuestion, data.clone()),
            ),
            Some((Status::Wait, data)) => (
                "WAIT".to_string(),
                self.with_reconnect_team_count(data.clone()),
            ),
            Some((
                status @ (Status::ShowStart | Status::ShowPrepared | Status::Finished),
                data,
            )) => (Self::status_wire_name(status), data.clone()),
            _ => {
                if matches!(phase, GamePhase::ShowResult | GamePhase::ShowRoundRecap) {
                    if let Some(personal) = self.last_show_result_data.get(socket_id) {
                        match serde_json::to_value(personal) {
                            Ok(data) => return ("SHOW_RESULT".to_string(), data),
                            Err(error) => warn!(
                                "player reconnect could not send stored SHOW_RESULT socketId={socket_id}: {error}"
                            ),
                        }
                    }
                }
                (
                    "WAIT".to_string(),
                    self.with_reconnect_team_count(
                        serde_json::json!({ "text": "game:waitingToContinue" }),
                    ),
                )
            }
        }
    }

    fn reconnect_status(&self) -> Option<&(Status, serde_json::Value)> {
        self.last_manager_status
            .as_ref()
            .filter(|(status, _)| *status != Status::Finished || !self.finale_pending())
    }

    fn reconnect_phase_name(&self) -> String {
        if self.finale_pending() {
            "WAIT".to_owned()
        } else {
            Self::phase_wire_name(self.engine.phase)
        }
    }

    /// Full `GameStatus` round-trip from the stored `(Status, data)` tuple.
    /// Returns `None` when no status has been recorded yet — caller must fall
    /// back to a phase-driven placeholder rather than emit an empty envelope.
    /// Used by the reconnect path to re-send `game:status` directly (separate
    /// from the bundled `manager:successReconnect`) so a manager that misses the
    /// first envelope still gets a single authoritative replay.
    pub fn last_manager_game_status(&self) -> Option<GameStatus> {
        let (status, data) = self.last_manager_status.as_ref()?;
        let combined = serde_json::json!({
            "name": status,
            "data": Self::on_current_clock(data.clone()),
        });
        match serde_json::from_value::<GameStatus>(combined) {
            Ok(game_status) => Some(game_status),
            Err(error) => {
                warn!("last_manager_game_status: failed to deserialize recorded status: {error}");
                None
            }
        }
    }

    /// A pause or restart freezes the vote and its matching offer at the same instant.
    pub(crate) fn resume_flower_votes(&mut self, frozen_at: i64, now: i64) {
        for vote in self.flower_battle_votes.values_mut() {
            if vote.deadline_ms > frozen_at {
                let remaining = vote.deadline_ms.saturating_sub(frozen_at);
                vote.deadline_ms = now.saturating_add(remaining);
            }
        }
        for ((_, team_id, _), offer) in &mut self.flower_battle_offers {
            if let Some(vote) = self.flower_battle_votes.get(team_id) {
                if vote.kind == razzoozle_engine::flower_battle::VoteKind::Powerup
                    && vote.offer_id == offer.id
                {
                    offer.expires_at = vote.deadline_ms;
                }
            }
        }
    }

    /// Arm a fresh abort signal for a new abortable wait, returning the handle
    /// the waiting task should select on. Replaces any prior (stale) handle.
    pub fn arm_abort(&mut self) -> Arc<tokio::sync::Notify> {
        let notify = Arc::new(tokio::sync::Notify::new());
        self.cooldown_abort = Some(notify.clone());
        notify
    }

    /// Wake whatever abortable wait is currently live (skip / reveal-now /
    /// all-answered / a manager live-control). No-op if nothing is waiting.
    pub fn signal_abort(&self) {
        if let Some(notify) = &self.cooldown_abort {
            notify.notify_one();
        }
    }

    /// [`Self::signal_abort`], but only in `expected_phase`. Returns whether it fired.
    pub fn abort_phase(&self, expected_phase: GamePhase) -> bool {
        if self.paused || self.engine.phase != expected_phase {
            return false;
        }
        self.signal_abort();
        true
    }

    /// Finish accepting answers before acknowledging a host's reveal command.
    pub fn abort_answer_window(&mut self) -> bool {
        if !self.abort_phase(GamePhase::SelectAnswer) {
            return false;
        }
        self.close_answer_window();
        true
    }

    /// Seconds remaining until `deadline_instant` on tokio's clock — 0 if no
    /// question is currently live or the deadline has already passed. This
    /// is what the lifecycle's per-question tick loop polls once a second to
    /// decide whether to keep counting down or resolve (see the field doc on
    /// `deadline_instant` for why tokio's clock, not wall-clock `SystemTime`).
    /// Rounded up like the clients' own countdown: 0 means the time is really
    /// over, never up to 999 ms early.
    pub fn remaining_answer_secs(&self) -> i32 {
        if self.engine.phase == GamePhase::ShowQuestion {
            return 0;
        }
        match self.deadline_instant {
            Some(deadline) => deadline
                .saturating_duration_since(tokio::time::Instant::now())
                .as_nanos()
                .div_ceil(1_000_000_000) as i32,
            None => 0,
        }
    }

    /// Whether an answer still counts. The phase alone is not enough: it stays
    /// SelectAnswer while a FlowerBattle target vote delays the reveal. Check it
    /// under the same lock that records the answer.
    pub fn answer_window_open(&self) -> bool {
        self.removal_signal.is_some()
            && self.engine.phase == GamePhase::SelectAnswer
            && self
                .deadline_instant
                .is_some_and(|deadline| tokio::time::Instant::now() < deadline)
    }

    /// The answer window to continue after a restart, `None` outside a question.
    pub fn answer_window(&self) -> Option<AnswerWindow> {
        if self.engine.phase != GamePhase::SelectAnswer {
            return self.interrupted_question;
        }
        let remaining = self.deadline_instant.map_or(Duration::ZERO, |deadline| {
            deadline.saturating_duration_since(tokio::time::Instant::now())
        });
        let now = get_now_ms() as i64;
        Some(AnswerWindow {
            elapsed_ms: self.engine.response_time_at(now),
            remaining_ms: remaining.as_millis() as i64,
            extra_ms: self.engine.extra_time_left_at(now),
        })
    }

    /// Players connected when the answer window closed, or now while it is open.
    pub fn window_participants(&self) -> Option<HashSet<String>> {
        if self.engine.phase == GamePhase::ShowQuestion || self.deadline_instant.is_none() {
            return self.window_participants.clone();
        }
        let connected = self.players.iter().filter(|player| player.connected);
        Some(connected.map(|player| player.client_id.clone()).collect())
    }

    /// Time is up: no more answers, even though the phase stays SelectAnswer until
    /// the reveal (a FlowerBattle target vote holds it for 12 s).
    pub fn close_answer_window(&mut self) {
        self.window_participants = self.window_participants();
        self.deadline_instant = None;
    }

    /// `manager:adjustTimer`: shifts BOTH clock representations of the current
    /// question's answer-window deadline by `delta_seconds` (may be negative).
    /// `deadline_ms` (wall-clock, client-facing) and `deadline_instant`
    /// (tokio-clock, drives the actual server tick loop via
    /// `remaining_answer_secs`) MUST move together, or the moment the reveal
    /// really fires and what clients are told about it desync. No-op on
    /// `deadline_instant` when no question is currently live.
    pub fn shift_deadline(&mut self, delta_seconds: i64) {
        self.deadline_ms = self.deadline_ms.saturating_add(delta_seconds * 1000).max(0);

        if let Some(instant) = self.deadline_instant {
            if self.engine.phase == GamePhase::SelectAnswer {
                self.engine.answer_time_adjustment_secs += delta_seconds;
            }
            let shifted = if delta_seconds >= 0 {
                instant.checked_add(Duration::from_secs(delta_seconds as u64))
            } else {
                instant.checked_sub(Duration::from_secs((-delta_seconds) as u64))
            };
            // A negative shift landing before "now" is valid (reveals on the very
            // next tick); `checked_sub` only returns `None` if it would underflow
            // tokio's `Instant` representation entirely, for which `now()` is a
            // safe fallback (equivalent to "reveal immediately").
            self.deadline_instant = Some(shifted.unwrap_or_else(tokio::time::Instant::now));
        }
    }

    /// Check if this game has exceeded its TTL (for eviction)
    pub fn is_stale(&self, now_ms: u64) -> bool {
        now_ms.saturating_sub(self.last_activity_ms) > GAME_EVICTION_TTL_MS
    }

    /// #85 — a connected player sitting quietly in the lobby (no
    /// join/answer/reveal activity) never touches last_activity_ms, so
    /// is_stale can go true under them. The reaper needs this second
    /// signal before reaping: any live player slot means the game is not
    /// actually abandoned.
    #[cfg(test)]
    pub fn has_connected_players(&self) -> bool {
        self.players.iter().any(|p| p.connected)
    }

    /// A human player can keep a game alive by staying connected. Bots are
    /// connected for the whole game and cannot keep it alive on their own.
    pub fn has_connected_humans(&self) -> bool {
        self.players
            .iter()
            .any(|p| p.connected && p.is_bot != Some(true))
    }

    /// #477: resolved per-game player cap — the configured value if one was
    /// set (already clamped to MAX_PLAYERS_PER_GAME by resolve_player_cap),
    /// otherwise the hard ceiling.
    pub fn effective_player_cap(&self) -> usize {
        self.player_cap
            .unwrap_or(crate::state::MAX_PLAYERS_PER_GAME)
    }

    /// #477: true once the game has reached its (configured or hard)
    /// participant cap — the join path must reject before adding a player
    /// when this is true, never after.
    pub fn is_at_player_cap(&self) -> bool {
        self.players.len() >= self.effective_player_cap()
    }

    /// Update last_activity_ms to current time — prevents C4 reaper eviction of active games
    pub fn touch(&mut self) {
        self.last_activity_ms = get_now_ms();
    }

    /// Lobby ghost takeover (#83/#84 follow-up): mark_player_disconnected's
    /// keep-slot grace leaves a `connected=false` row behind when a lobby
    /// tab closes. A fresh login (new socket, same client_id) must be able
    /// to displace that ghost instead of hitting add_player's dup-guard.
    /// Only removes the entry when it's still disconnected — call site
    /// gates on ShowRoom phase; a connected=true match is a real duplicate
    /// (two tabs), left untouched for add_player to reject as before.
    /// Returns the ghost's OLD socket id so the caller can tell the manager
    /// to drop that roster row.
    pub fn take_over_ghost_slot(&mut self, client_id: &str) -> Option<String> {
        let idx = self
            .players
            .iter()
            .position(|p| p.client_id == client_id && !p.connected)?;
        let old_socket_id = self.players[idx].id.clone();
        self.players.remove(idx);
        self.engine.players.retain(|p| p.client_id != client_id);
        self.engine.current_answers.remove(client_id);
        self.engine.answer_order.retain(|cid| cid != client_id);
        self.player_item_inventories.remove(client_id);
        self.pyramid_skipped_question_by_player.remove(client_id);
        Some(old_socket_id)
    }

    /// Moves everything stored under a client id to another one.
    fn rename_client(&mut self, old: &str, new: &str) {
        self.engine.rename_client(old, new);
        rekey(&mut self.player_item_inventories, old, new);
        rekey(&mut self.pyramid_skipped_question_by_player, old, new);
        rekey(&mut self.pyramid_confidence_votes, old, new);
        for vote in self.flower_battle_votes.values_mut() {
            rekey(&mut vote.votes, old, new);
        }
        if let Some(participants) = &mut self.window_participants {
            if participants.remove(old) {
                participants.insert(new.to_string());
            }
        }
        for player in self.players.iter_mut().filter(|p| p.client_id == old) {
            player.client_id = new.to_string();
        }
    }

    /// Frees this browser for another student without giving up the
    /// disconnected slot it holds. The slot keeps score, team and items under a
    /// placeholder id until its student signs in again. Returns whether there
    /// was such a slot.
    pub fn park_ghost_slot(&mut self, client_id: &str) -> bool {
        if !self
            .players
            .iter()
            .any(|p| p.client_id == client_id && !p.connected)
        {
            return false;
        }
        let parked_id = format!("parked-{}", uuid::Uuid::new_v4());
        self.rename_client(client_id, &parked_id);
        // The reconnect finds a slot by its token alone. Only a new sign-in may
        // take this one back, because it also replaces the placeholder.
        let token = new_player_token();
        for player in self
            .players
            .iter_mut()
            .chain(&mut self.engine.players)
            .filter(|p| p.client_id == parked_id)
        {
            player.player_token = Some(token.clone());
        }
        true
    }

    /// Only the same identified browser may retry a lost login reply.
    pub(crate) fn blocks_class_login(player: &Player, client_id: &str) -> bool {
        player.connected && (matches!(client_id, "" | "unknown") || player.client_id != client_id)
    }

    /// Hand a student's slot to the browser they just signed in
    /// from, keeping score, team and answers. The caller has checked the PIN.
    /// The old browser's token stops working, so only one of them can play.
    /// `None` when the student has no slot, is connected elsewhere, or this browser
    /// already plays as somebody else. Returns the player and the old socket id.
    pub fn resume_student_slot(
        &mut self,
        student_id: i64,
        client_id: &str,
        socket_id: &str,
    ) -> Option<(Player, String)> {
        let student = Some(student_id.to_string());
        if self
            .players
            .iter()
            .any(|p| p.identifier_hash == student && Self::blocks_class_login(p, client_id))
        {
            return None;
        }
        let idx = self
            .players
            .iter()
            .position(|p| p.identifier_hash == student)?;
        let old_client_id = self.players[idx].client_id.clone();
        let old_socket_id = self.players[idx].id.clone();
        if old_client_id != client_id && self.players.iter().any(|p| p.client_id == client_id) {
            return None;
        }

        self.rename_client(&old_client_id, client_id);
        rekey(&mut self.last_show_result_data, &old_socket_id, socket_id);

        let token = new_player_token();
        let mut resumed = None;
        // The engine copy comes last: it holds the authoritative points.
        for player in self
            .players
            .iter_mut()
            .chain(&mut self.engine.players)
            .filter(|p| p.client_id == client_id)
        {
            player.id = socket_id.to_string();
            player.connected = true;
            player.player_token = Some(token.clone());
            resumed = Some(player.clone());
        }
        self.touch();
        resumed.map(|player| (player, old_socket_id))
    }

    /// Add a player to the game and return their player data.
    /// Rejects a clientId that's already connected (parity with Node's
    /// player-manager.ts join(): `findByClientId` dup-guard —
    /// "errors:game.playerAlreadyConnected") instead of pushing a second
    /// player record for the same client.
    pub fn add_player(
        &mut self,
        socket_id: String,
        client_id: String,
        username: String,
        avatar: Option<String>,
    ) -> Result<Player, &'static str> {
        if self.players.iter().any(|p| p.client_id == client_id) {
            return Err("errors:game.playerAlreadyConnected");
        }

        let player = Player {
            id: socket_id,
            client_id: client_id.clone(),
            username,
            connected: true,
            points: 0,
            streak: 0,
            is_bot: None,
            player_token: Some(new_player_token()),
            avatar,
            achievements: None,
            team_id: None,
            identifier_hash: None,
        };
        self.players.push(player.clone());
        // Also add to engine's players list
        self.engine.players.push(player.clone());
        self.engine.result_player_ids.remove(&client_id);
        self.player_item_inventories
            .insert(client_id, PlayerItemInventory::default());
        self.touch();
        Ok(player)
    }

    /// Puts a player on a team and returns the updated player. The team is fixed
    /// once the game has left its lobby.
    pub fn set_player_team(&mut self, socket_id: &str, team_id: String) -> Option<Player> {
        if self.engine.phase != GamePhase::ShowRoom {
            return None;
        }
        let player = self.players.iter_mut().find(|p| p.id == socket_id)?;
        player.team_id = Some(team_id.clone());
        let player = player.clone();
        if let Some(player) = self.engine.players.iter_mut().find(|p| p.id == socket_id) {
            player.team_id = Some(team_id);
        }
        Some(player)
    }

    pub fn has_skipped_current_question(&self, client_id: &str) -> bool {
        self.pyramid_skipped_question_by_player.get(client_id)
            == Some(&self.engine.current_question_index)
    }

    pub fn completed_player_count(&self) -> usize {
        self.players
            .iter()
            .filter(|player| {
                self.engine.current_answers.contains_key(&player.client_id)
                    || self.has_skipped_current_question(&player.client_id)
            })
            .count()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::quizz::Quizz;

    fn empty_quiz(subject: &str) -> Quizz {
        Quizz {
            subject: subject.to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        }
    }

    #[test]
    fn r93a_resume_keeps_expired_flower_votes_closed() {
        use razzoozle_engine::flower_battle::{VoteChoice, VoteError, VoteState};

        let mut game = Game::new(
            "game".into(),
            "123456".into(),
            "host".into(),
            "quiz".into(),
            empty_quiz("Votes"),
        );
        for (team, deadline) in [("blue", 999), ("green", 1_000), ("red", 1_500)] {
            let vote = VoteState::new_powerup(deadline, 1, vec!["fertilizer".into()], team);
            game.flower_battle_votes.insert(team.into(), vote);
        }
        game.resume_flower_votes(1_000, 3_000);

        for team in ["blue", "green"] {
            assert_eq!(
                game.flower_battle_votes.get_mut(team).unwrap().vote(
                    "ada",
                    VoteChoice::PowerupOption(0),
                    3_000
                ),
                Err(VoteError::Late)
            );
        }
        assert_eq!(game.flower_battle_votes["red"].deadline_ms, 3_500);
    }

    /// WP #939A — Game::new() always mints a real random seed, never a
    /// hardcoded/zero placeholder (regression guard for the old
    /// game_id-as-seed behavior this WP replaces).
    #[test]
    fn new_game_gets_a_nonzero_flower_battle_seed() {
        let game = Game::new(
            "game-seed-1".to_string(),
            "INV1".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz("Seed"),
        );
        assert_ne!(game.flower_battle_seed, 0);
    }

    /// WP #939A — two sessions never share a seed (rematch/new-session
    /// acceptance: "erhält nachweislich neuen, anderen Seed"). u64 space
    /// makes an accidental collision here astronomically unlikely.
    #[test]
    fn each_new_game_gets_a_distinct_flower_battle_seed() {
        let game_a = Game::new(
            "game-seed-a".to_string(),
            "INVA".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz("SeedA"),
        );
        let game_b = Game::new(
            "game-seed-b".to_string(),
            "INVB".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz("SeedB"),
        );
        assert_ne!(game_a.flower_battle_seed, game_b.flower_battle_seed);
    }

    /// W1-A — Initial pyramid item spawns are deterministically positioned at slots 0/1/2.
    #[test]
    fn pyramid_item_spawns_initialized_correctly() {
        let game = Game::new(
            "game-pyramid-1".to_string(),
            "INV1".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz("Pyramid"),
        );
        assert_eq!(game.pyramid_item_spawns[0].slot_index, 0);
        assert_eq!(game.pyramid_item_spawns[0].step, 2);
        assert_eq!(game.pyramid_item_spawns[0].item_id, ItemTypeId::Skip);
        assert_eq!(game.pyramid_item_spawns[0].spawn_seq, 0);
        assert!(game.pyramid_item_spawns[0].granted_team_ids.is_empty());

        assert_eq!(game.pyramid_item_spawns[1].slot_index, 1);
        assert_eq!(game.pyramid_item_spawns[1].step, 5);
        assert_eq!(game.pyramid_item_spawns[1].item_id, ItemTypeId::PushDown);
        assert_eq!(game.pyramid_item_spawns[1].spawn_seq, 0);
        assert!(game.pyramid_item_spawns[1].granted_team_ids.is_empty());

        assert_eq!(game.pyramid_item_spawns[2].slot_index, 2);
        assert_eq!(game.pyramid_item_spawns[2].step, 8);
        assert_eq!(game.pyramid_item_spawns[2].item_id, ItemTypeId::PushDown);
        assert_eq!(game.pyramid_item_spawns[2].spawn_seq, 0);
        assert!(game.pyramid_item_spawns[2].granted_team_ids.is_empty());
    }

    // WP #476: Seeded question-order shuffling tests
    #[test]
    fn shuffle_questions_same_seed_produces_same_order() {
        const SEED: u64 = 12345;
        const NUM_QUESTIONS: usize = 10;
        let result1 = Game::shuffle_questions(SEED, NUM_QUESTIONS);
        let result2 = Game::shuffle_questions(SEED, NUM_QUESTIONS);
        assert_eq!(
            result1, result2,
            "Same seed should produce identical permutation"
        );
    }

    #[test]
    fn shuffle_questions_different_seeds_produce_different_orders() {
        const NUM_QUESTIONS: usize = 10;
        let result1 = Game::shuffle_questions(111, NUM_QUESTIONS);
        let result2 = Game::shuffle_questions(222, NUM_QUESTIONS);
        assert_ne!(
            result1, result2,
            "Different seeds should produce different permutations"
        );
    }

    #[test]
    fn shuffle_questions_is_valid_permutation() {
        const SEED: u64 = 999;
        const NUM_QUESTIONS: usize = 5;
        let result = Game::shuffle_questions(SEED, NUM_QUESTIONS);
        assert_eq!(result.len(), NUM_QUESTIONS);
        let mut sorted = result.clone();
        sorted.sort_unstable();
        assert_eq!(sorted, (0..NUM_QUESTIONS).collect::<Vec<_>>());
    }

    #[test]
    fn shuffle_questions_reproducible_across_calls() {
        const SEED: u64 = 777;
        let mut results = Vec::new();
        for _ in 0..5 {
            results.push(Game::shuffle_questions(SEED, 7));
        }
        for i in 1..5 {
            assert_eq!(
                results[0], results[i],
                "Each call with same seed must be identical"
            );
        }
    }

    /// Beamer podium: a chosen DiceBear id is shown, a data-URL is not.
    /// Socket, client and student ids stay off the projection.
    #[test]
    fn display_finished_keeps_dicebear_avatar_and_drops_data_urls() {
        let mut game = Game::new(
            "podium".into(),
            "INV".into(),
            "mgr".into(),
            "quiz".into(),
            empty_quiz("Podium"),
        );
        let kept = "dicebear:people:ada-seed";
        let at_limit = format!("dicebear:bottts:{}", "s".repeat(240));
        let over_limit = format!("dicebear:bottts:{}", "s".repeat(241));
        assert_eq!(at_limit.chars().count(), 256);
        assert_eq!(over_limit.chars().count(), 257);
        let rows = [
            ("sock-ada", "client-ada", "Ada", 40, Some(kept)),
            (
                "sock-bea",
                "client-bea",
                "Bea",
                90,
                Some("data:image/png;base64,AAAA"),
            ),
            (
                "sock-cal",
                "client-cal",
                "Cal",
                70,
                Some("https://cdn.example/photo.png"),
            ),
            ("sock-dee", "client-dee", "Dee", 20, Some(at_limit.as_str())),
            (
                "sock-eve",
                "client-eve",
                "Eve",
                10,
                Some(over_limit.as_str()),
            ),
            ("sock-fay", "client-fay", "Fay", 30, Some("dicebear:bottts")),
        ];
        for (socket_id, client_id, username, points, avatar) in rows {
            game.add_player(
                socket_id.into(),
                client_id.into(),
                username.into(),
                avatar.map(str::to_string),
            )
            .unwrap();
            for player in game
                .players
                .iter_mut()
                .chain(game.engine.players.iter_mut())
                .filter(|player| player.username == username)
            {
                player.points = points;
                player.identifier_hash = Some(format!("student-{username}"));
            }
        }
        // Points desc, then username: Bea, Cal, Ada, Fay, Dee, Eve.
        game.final_results_projection = Some(FinalResultsProjection {
            player_rank: None,
            display_results: vec![
                GameResultPlayerProjection {
                    username: "Bea".into(),
                    points: 90,
                    rank: 1,
                },
                GameResultPlayerProjection {
                    username: "Cal".into(),
                    points: 70,
                    rank: 2,
                },
                GameResultPlayerProjection {
                    username: "Ada".into(),
                    points: 40,
                    rank: 3,
                },
                GameResultPlayerProjection {
                    username: "Fay".into(),
                    points: 30,
                    rank: 4,
                },
                GameResultPlayerProjection {
                    username: "Dee".into(),
                    points: 20,
                    rank: 5,
                },
                GameResultPlayerProjection {
                    username: "Eve".into(),
                    points: 10,
                    rank: 6,
                },
            ],
            team_standings: None,
            winner_team_ids: None,
        });

        game.last_manager_status = Some((
            Status::Finished,
            serde_json::json!({
                "recap": {
                    "superlatives": [
                        {"key":"fastest_finger","winnerName":"Ada","winnerAvatar":kept,"value":42,"clientId":"client-ada"},
                        {"key":"most_correct","winnerName":"Bea","winnerAvatar":"data:image/png;base64,AAAA","value":3,"studentId":"student-Bea"}
                    ],
                    "hardestQuestion":{"questionIndex":1,"correctPct":20}
                }
            }),
        ));
        let (name, data) = game.display_join_status();
        assert_eq!(name, "FINISHED");
        let top = data["top"].as_array().unwrap();
        assert_eq!(top[2]["avatar"], kept);
        assert_eq!(top[4]["avatar"], at_limit);
        for index in [0, 1, 3, 5] {
            assert!(top[index].get("avatar").is_none(), "{index}: {top:?}");
        }
        let wire = data.to_string();
        assert!(!wire.contains("data:image"));
        assert!(!wire.contains("https://"));
        assert!(!wire.contains(&over_limit));
        for (socket_id, client_id, username, _, _) in rows {
            assert_eq!(
                top.iter().find(|row| row["username"] == username).unwrap()["id"],
                ""
            );
            assert_eq!(
                top.iter().find(|row| row["username"] == username).unwrap()["clientId"],
                ""
            );
            assert!(!wire.contains(socket_id), "{wire}");
            assert!(!wire.contains(client_id), "{wire}");
            assert!(!wire.contains(&format!("student-{username}")), "{wire}");
        }
        assert_eq!(
            data["recap"],
            serde_json::json!({"superlatives":[
                {"key":"fastest_finger","winnerName":"Ada","winnerAvatar":kept,"value":42.0},
                {"key":"most_correct","winnerName":"Bea","value":3.0}
            ]})
        );
    }

    /// A snapshot saved before the projector filter still holds photos. Replay
    /// after restore must drop them and keep a short DiceBear id.
    #[test]
    fn restored_display_replay_keeps_dicebear_and_drops_photos() {
        use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};

        let game = Game::new(
            "replay-old".into(),
            "OLD01".into(),
            "mgr".into(),
            "quiz".into(),
            empty_quiz("Replay"),
        );
        let kept = "dicebear:people:ada-seed";
        let at_limit = format!("dicebear:bottts:{}", "s".repeat(240));
        let over_limit = format!("dicebear:bottts:{}", "s".repeat(241));
        let data_url = "data:image/png;base64,AAAA";
        let photo = "https://cdn.example/photo.png";
        let mut snap = game_to_snapshot(&game);
        snap["lastDisplayStatus"] = serde_json::json!({
            "name": "SHOW_LEADERBOARD",
            "data": {
                "oldLeaderboard": [
                    {"id": "0", "username": "Ada", "points": 40, "streak": 1, "avatar": kept},
                    {"id": "1", "username": "Bea", "points": 90, "streak": 0, "avatar": data_url},
                    {"id": "2", "username": "Cal", "points": 70, "streak": 0, "avatar": photo},
                ],
                "leaderboard": [
                    {"id": "1", "username": "Bea", "points": 90, "streak": 0, "avatar": data_url},
                    {"id": "0", "username": "Ada", "points": 40, "streak": 1, "avatar": at_limit},
                    {"id": "2", "username": "Eve", "points": 10, "streak": 0, "avatar": over_limit},
                    {"id": "3", "username": "Fay", "points": 30, "streak": 0, "avatar": "dicebear:bottts"},
                ],
                "roundRecap": [
                    {"key": "fastest_finger", "winnerName": "Ada", "winnerAvatar": kept, "value": 12},
                    {"key": "first_correct", "winnerName": "Bea", "winnerAvatar": data_url},
                    {"key": "streak", "winnerName": "Cal", "winnerAvatar": photo},
                    {"key": "rank_climber", "winnerName": "Dee", "winnerAvatar": at_limit},
                    {"key": "most_wrong", "winnerName": "Eve", "winnerAvatar": over_limit},
                ],
            },
        });
        assert!(snap["lastDisplayStatus"]["data"]
            .to_string()
            .contains(data_url));

        let restored = game_from_snapshot(&snap).expect("old snapshot restores");
        let stored = restored
            .last_display_status
            .as_ref()
            .expect("stored display status")
            .1
            .to_string();
        assert!(stored.contains(data_url), "{stored}");
        assert!(stored.contains(photo), "{stored}");

        let (name, data) = restored.display_join_status();
        assert_eq!(name, "SHOW_LEADERBOARD");
        let old = data["oldLeaderboard"].as_array().unwrap();
        assert_eq!(old[0]["avatar"], kept);
        assert!(old[1]["avatar"].is_null(), "{old:?}");
        assert!(old[2]["avatar"].is_null(), "{old:?}");
        let board = data["leaderboard"].as_array().unwrap();
        assert!(board[0]["avatar"].is_null(), "{board:?}");
        assert_eq!(board[1]["avatar"], at_limit);
        assert!(board[2]["avatar"].is_null(), "{board:?}");
        assert!(board[3]["avatar"].is_null(), "{board:?}");
        let recap = data["roundRecap"].as_array().unwrap();
        assert_eq!(recap[0]["winnerAvatar"], kept);
        assert!(recap[1].get("winnerAvatar").is_none(), "{recap:?}");
        assert!(recap[2].get("winnerAvatar").is_none(), "{recap:?}");
        assert_eq!(recap[3]["winnerAvatar"], at_limit);
        assert!(recap[4].get("winnerAvatar").is_none(), "{recap:?}");
        let wire = data.to_string();
        assert!(!wire.contains("data:image"), "{wire}");
        assert!(!wire.contains("https://"), "{wire}");
        assert!(!wire.contains(&over_limit), "{wire}");
        assert_eq!(old[0]["username"], "Ada");
        assert_eq!(board[1]["points"], 40);
    }
}
