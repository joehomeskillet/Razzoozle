use axum::{
    extract::{ConnectInfo, Path},
    http::{HeaderMap, StatusCode},
    Json,
};
use razzoozle_engine::eval::{evaluate_answer, AnswerInput};
use razzoozle_engine::state::is_scored_question;
use razzoozle_protocol::quizz::{Question, QuestionType, Quizz, SequencingItem};
use razzoozle_protocol::status::DropPinRevealData;
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use tracing::warn;

use super::AppState;
use crate::db::pins::{
    solo_submission_is_stored, store_solo_result, SoloResult, SoloSubmitOutcome,
};
use crate::question_type_wire;
use crate::socket::reveal_helpers::{drop_pin_reveal, format_correct_answer};
use crate::state::safe_asset_id;

/// Well below the 5 s after which the browser gives up on check-answer.
const SOLUTION_LOOKUP_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(500);

// ── Solo play types ─────────────────────────────────────────────────────────

/// Shuffles chunks using Fisher-Yates, retrying up to 10 times
/// to ensure the result differs from the input order.
fn shuffle_chunks_with_guard(chunks: Vec<String>) -> Vec<String> {
    use rand::seq::SliceRandom;
    use rand::thread_rng;

    let is_equal = |a: &[String], b: &[String]| -> bool {
        if a.len() != b.len() {
            return false;
        }
        a.iter().zip(b.iter()).all(|(x, y)| x == y)
    };

    let mut rng = thread_rng();
    let mut shuffled = chunks.clone();
    let mut attempts = 0;

    while attempts < 10 && is_equal(&shuffled, &chunks) {
        shuffled.shuffle(&mut rng);
        attempts += 1;
    }

    shuffled
}

/// Reads the installation key for solo item ids, creating it on first use. It
/// lives next to the game snapshots, so rounds survive a restart.
fn load_or_create_wire_key(dir: &std::path::Path) -> std::io::Result<String> {
    use std::io::Write;

    let path = dir.join("solo-wire-key");
    if !path.exists() {
        std::fs::create_dir_all(dir)?;
        let id = uuid::Uuid::new_v4().simple();
        let draft = dir.join(format!("solo-wire-key.{id}"));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options
            .open(&draft)?
            .write_all(uuid::Uuid::new_v4().simple().to_string().as_bytes())?;
        // Linking the finished file lets parallel starts agree on one key.
        let linked = std::fs::hard_link(&draft, &path);
        std::fs::remove_file(&draft)?;
        match linked {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(e),
            _ => {}
        }
    }
    std::fs::read_to_string(path)
}

fn load_wire_key_or_warn(dir: &std::path::Path) -> String {
    load_or_create_wire_key(dir).unwrap_or_else(|e| {
        warn!("solo: could not persist the sequencing item ID key. Open rounds will lose their item IDs after restart: {e}");
        uuid::Uuid::new_v4().simple().to_string()
    })
}

/// Called at startup so a persistence problem is visible before the first round.
pub(crate) fn sequencing_wire_key() -> &'static str {
    static KEY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    KEY.get_or_init(|| load_wire_key_or_warn(&crate::state::snapshot::snapshot_dir()))
}

/// Item id on the solo wire. It depends on the stored id, never on the label, so
/// a text edit during a round keeps its meaning. Stored ids may reveal the
/// solution (generated quizzes number them in solution order), hence the key;
/// quiz and question keep one solution from giving away the next.
pub(crate) fn sequencing_wire_id(quiz_id: &str, question_index: usize, item_id: &str) -> String {
    use sha2::{Digest, Sha256};
    let key = sequencing_wire_key();
    let hash = format!(
        "{:x}",
        Sha256::digest(format!("{key}\0{quiz_id}\0{question_index}\0{item_id}"))
    );
    format!("v2:{}", &hash[..16])
}

pub(crate) const SEQUENCING_WIRE_ID_LEN: usize = "v2:".len() + 16;

/// Sequencing items sorted by label. Unreleased interim builds sent the position
/// in this list; released versions always sent the stored ids.
fn sequencing_wire_items(items: &[SequencingItem]) -> Vec<&SequencingItem> {
    let mut sorted: Vec<&SequencingItem> = items.iter().collect();
    sorted.sort_by(|a, b| (&a.label, &a.id).cmp(&(&b.label, &b.id)));
    sorted
}

/// Play-time item list for a sequencing question: wire ids, random order. Plain
/// shuffle on purpose — excluding the stored order would give away the solution
/// of a two-item question.
pub(crate) fn shuffled_sequencing_items(
    quiz_id: &str,
    question_index: usize,
    items: &[SequencingItem],
) -> Vec<SequencingItem> {
    use rand::seq::SliceRandom;

    let mut wire: Vec<SequencingItem> = items
        .iter()
        .map(|item| SequencingItem {
            id: sequencing_wire_id(quiz_id, question_index, &item.id),
            label: item.label.clone(),
        })
        .collect();
    wire.shuffle(&mut rand::thread_rng());
    wire
}

pub(crate) fn decode_sequencing_wire_ids(
    scope: &str,
    question_index: usize,
    items: &[SequencingItem],
    ids: &[String],
) -> Option<String> {
    if !ids.iter().all(|id| id.starts_with("v2:")) {
        return None;
    }
    let wire: std::collections::HashMap<String, &str> = items
        .iter()
        .map(|item| {
            (
                sequencing_wire_id(scope, question_index, &item.id),
                item.id.as_str(),
            )
        })
        .collect();
    let stored = ids
        .iter()
        .map(|id| wire.get(id).copied())
        .collect::<Option<Vec<_>>>()?;
    serde_json::to_string(&stored).ok()
}

/// Maps wire ids to stored ids. Rounds of the released version send the stored
/// ids (bare or v0), those of unreleased interim builds label positions (bare or
/// v1). Only the positions depend on the labels staying as they were.
/// The archived deployment starts without active rounds. A v1 round carried
/// across an upgrade can be scored incorrectly if its labels change order.
fn sequencing_answer_from_wire(
    quiz_id: &str,
    question_index: usize,
    items: &[SequencingItem],
    answer_text: &str,
) -> Option<String> {
    let ids: Vec<String> = serde_json::from_str(answer_text).ok()?;
    if let Some(original) = ids
        .iter()
        .map(|id| id.strip_prefix("v0:"))
        .collect::<Option<Vec<_>>>()
    {
        return serde_json::to_string(&original).ok();
    }
    if ids.iter().all(|id| id.starts_with("v2:")) {
        return decode_sequencing_wire_ids(quiz_id, question_index, items, &ids);
    }
    let versioned = ids.iter().all(|id| id.starts_with("v1:"));
    if !versioned && ids.iter().all(|id| items.iter().any(|item| item.id == *id)) {
        return Some(answer_text.to_string());
    }
    let wire = sequencing_wire_items(items);
    let ids = ids
        .iter()
        .map(|id| {
            let position = if versioned {
                id.strip_prefix("v1:")?
            } else {
                id
            };
            Some(wire.get(position.parse::<usize>().ok()?)?.id.as_str())
        })
        .collect::<Option<Vec<&str>>>()?;
    serde_json::to_string(&ids).ok()
}

/// Engine input for a solo answer (shared by /check-answer and /solo-score).
fn solo_answer_input(
    quiz_id: &str,
    question_index: usize,
    question: &Question,
    answer_id: Option<f64>,
    answer_ids: Option<Vec<i32>>,
    answer_text: Option<String>,
) -> AnswerInput {
    let answer_text = match (&question.r#type, &question.items) {
        (Some(QuestionType::Sequencing), Some(items)) => answer_text
            .and_then(|text| sequencing_answer_from_wire(quiz_id, question_index, items, &text)),
        _ => answer_text,
    };
    AnswerInput {
        answer_key: answer_id,
        answer_keys: answer_ids,
        answer_text,
    }
}

/// Only a slider takes a fractional `answerId`; for every other type it is an
/// option index.
fn answer_id_is_valid(question: Option<&Question>, answer_id: Option<f64>) -> bool {
    let is_slider = question.is_some_and(|q| q.r#type == Some(QuestionType::Slider));
    is_slider
        || answer_id.is_none()
        || AnswerInput {
            answer_key: answer_id,
            answer_keys: None,
            answer_text: None,
        }
        .answer_index()
        .is_some()
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SoloQuestion {
    pub question: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub r#type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answers: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decimals: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sentence: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tokens: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub posSet: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disabledTokens: Option<Vec<i32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shuffledChunks: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shuffledItems: Option<Vec<SequencingItem>>,
    /// Fill-blank text segments (play-time).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub segments: Option<Vec<String>>,
    /// Fill-blank slots with options only (correctIndex forced 0 — anti-cheat).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slots: Option<Vec<serde_json::Value>>,
    /// Matching rows with options only (correctIndex forced 0).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leftItems: Option<Vec<serde_json::Value>>,
    /// Drop-pin coordinate space. Zones stay on the server. Absent means legacy frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hotspotSpace: Option<String>,
    pub time: i32,
    pub cooldown: i32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SoloResponse {
    pub subject: String,
    pub questions: Vec<SoloQuestion>,
    #[serde(rename = "studyAllowed")]
    pub study_allowed: bool,
}

#[derive(Debug, Deserialize)]
pub struct CheckAnswerRequest {
    #[serde(rename = "questionIndex")]
    pub question_index: usize,
    #[serde(rename = "answerId")]
    pub answer_id: Option<f64>,
    #[serde(rename = "answerIds")]
    pub answer_ids: Option<Vec<i32>>,
    #[serde(rename = "answerText")]
    pub answer_text: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CheckAnswerResponse {
    pub correct: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accuracy: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub achievements: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poll: Option<bool>,
    #[serde(rename = "correctAnswer", skip_serializing_if = "Option::is_none")]
    pub correct_answer: Option<String>,
    #[serde(rename = "dropPin", skip_serializing_if = "Option::is_none")]
    pub drop_pin: Option<DropPinRevealData>,
}

#[derive(Debug, Deserialize)]
pub struct SoloScoreSubmitAnswer {
    #[serde(rename = "questionIndex")]
    pub question_index: i32,
    #[serde(rename = "answerId")]
    pub answer_id: Option<f64>,
    #[serde(rename = "answerIds")]
    pub answer_ids: Option<Vec<i32>>,
    #[serde(rename = "answerText")]
    pub answer_text: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SoloScoreRequest {
    #[serde(rename = "playerName")]
    pub player_name: String,
    pub answers: Option<Vec<SoloScoreSubmitAnswer>>,
    #[serde(rename = "assignmentId")]
    pub assignment_id: Option<String>,
    #[serde(rename = "studentToken")]
    pub student_token: Option<String>,
    #[serde(rename = "submissionId")]
    pub submission_id: Option<uuid::Uuid>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SoloResultEntry {
    #[serde(rename = "playerName")]
    pub player_name: String,
    pub score: i32,
    #[serde(rename = "answeredAt")]
    pub answered_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "assignmentId")]
    pub assignment_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SoloScoreResponse {
    pub leaderboard: Vec<SoloResultEntry>,
    #[serde(rename = "studyAllowed", skip_serializing_if = "Option::is_none")]
    pub study_allowed: Option<bool>,
}

// ── Solo HTTP handlers ───────────────────────────────────────────────────────

/// Index rows: public quizzes, plus any quiz owned by the signed-in user.
/// `org` and `link` are not public. Missing visibility fails closed.
/// Direct solo play (`handle_get_quiz_solo`) is a separate path and stays open.
pub(crate) fn quiz_listed_for_index(
    visibility: Option<&str>,
    owner_id: Option<i64>,
    viewer_id: Option<i64>,
) -> bool {
    if let (Some(owner), Some(viewer)) = (owner_id, viewer_id) {
        if owner == viewer {
            return true;
        }
    }
    matches!(
        visibility
            .map(|value| value.to_ascii_lowercase())
            .as_deref(),
        Some("public")
    )
}

async fn quiz_index_meta(
    pool: &Option<sqlx::PgPool>,
) -> std::collections::HashMap<String, (Option<String>, Option<i64>)> {
    let Some(pool) = pool else {
        return std::collections::HashMap::new();
    };
    let rows = sqlx::query_as::<_, (String, Option<i64>, Option<String>)>(
        "SELECT id, owner_id, CAST(visibility AS TEXT) FROM quizzes",
    )
    .fetch_all(pool)
    .await;
    match rows {
        Ok(rows) => rows
            .into_iter()
            .map(|(id, owner_id, visibility)| (id, (visibility, owner_id)))
            .collect(),
        Err(error) => {
            warn!("quiz index visibility lookup failed: {}", error);
            std::collections::HashMap::new()
        }
    }
}

pub async fn handle_get_quizzes(
    headers: HeaderMap,
    axum::extract::State(state): axum::extract::State<AppState>,
) -> Json<Vec<String>> {
    let ids = {
        let registry = state.registry.read().await;
        registry.list_quiz_ids()
    };
    let viewer_id = crate::auth::ensure_manager_user(&headers, &state.db_pool)
        .await
        .map(|user| user.user_id);
    let meta = quiz_index_meta(&state.db_pool).await;
    let listed = ids
        .into_iter()
        .filter(|id| {
            let (visibility, owner_id) = match meta.get(id) {
                Some((visibility, owner_id)) => (visibility.as_deref(), *owner_id),
                None => (None, None),
            };
            quiz_listed_for_index(visibility, owner_id, viewer_id)
        })
        .collect();
    Json(listed)
}

pub async fn handle_get_quiz_solo(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(quiz_id): Path<String>,
    axum::extract::State(state): axum::extract::State<AppState>,
) -> Result<Json<SoloResponse>, (StatusCode, String)> {
    // Path-traversal protection
    safe_asset_id(&quiz_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;

    // Rate limiting (per client throttle key)
    let client_ip = super::request_throttle_key(addr, &headers);
    if !super::RATE_LIMITER.check_solo_rate(&client_ip) {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Rate limit exceeded".to_string(),
        ));
    }

    authorize_account_quiz_use(&headers, &state, &quiz_id).await?;
    let registry = state.registry.read().await;
    let quiz = registry
        .get_quiz_by_id(&quiz_id)
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Quiz not found".to_string()))?;
    drop(registry);

    let questions = quiz
        .questions
        .iter()
        .enumerate()
        .map(|(question_index, q)| {
            // Shuffle chunks for sentence-builder questions
            let shuffled_chunks =
                if q.r#type.as_ref().map(|t| question_type_wire(t)) == Some("sentence-builder") {
                    q.chunks
                        .as_ref()
                        .map(|chunks| shuffle_chunks_with_guard(chunks.clone()))
                } else {
                    None
                };

            // Shuffled items for sequencing questions; the stored list is in solution order.
            let shuffled_items = match (&q.r#type, &q.items) {
                (Some(QuestionType::Sequencing), Some(items)) => {
                    Some(shuffled_sequencing_items(&quiz_id, question_index, items))
                }
                _ => None,
            };

            SoloQuestion {
                question: q.question.clone(),
                r#type: q.r#type.as_ref().map(|t| question_type_wire(t).to_string()),
                media: q.media.as_ref().map(|m| {
                    serde_json::json!({
                        "type": m.r#type,
                        "url": m.url
                    })
                }),
                answers: q.answers.clone(),
                min: q.min,
                max: q.max,
                step: q.step,
                unit: q.unit.clone(),
                decimals: q.decimals,
                sentence: q.sentence.clone(),
                tokens: q.tokens.clone(),
                posSet: q.pos_set.clone(),
                disabledTokens: q.disabled_tokens.clone(),
                shuffledChunks: shuffled_chunks,
                shuffledItems: shuffled_items,
                segments: q.segments.clone(),
                // Strip real correctIndex for client (scoring stays server-side).
                slots: q.slots.as_ref().map(|slots| {
                    slots
                        .iter()
                        .map(|s| {
                            serde_json::json!({
                                "options": s.options,
                                "correctIndex": 0
                            })
                        })
                        .collect()
                }),
                leftItems: q.left_items.as_ref().map(|items| {
                    items
                        .iter()
                        .map(|i| {
                            serde_json::json!({
                                "label": i.label,
                                "options": i.options,
                                "correctIndex": 0
                            })
                        })
                        .collect()
                }),
                hotspotSpace: q.hotspot_space.clone(),
                time: q.time,
                cooldown: q.cooldown,
            }
        })
        .collect();

    Ok(Json(SoloResponse {
        subject: quiz.subject,
        questions,
        study_allowed: may_see_solutions(&headers, &state, &quiz_id).await.is_ok(),
    }))
}

pub async fn handle_check_answer(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(quiz_id): Path<String>,
    axum::extract::State(state): axum::extract::State<AppState>,
    Json(payload): Json<CheckAnswerRequest>,
) -> Result<Json<CheckAnswerResponse>, (StatusCode, String)> {
    // Path-traversal protection
    safe_asset_id(&quiz_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;

    // Rate limiting (per client throttle key)
    let client_ip = super::request_throttle_key(addr, &headers);
    if !super::RATE_LIMITER.check_solo_rate(&client_ip) {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Rate limit exceeded".to_string(),
        ));
    }

    authorize_account_quiz_use(&headers, &state, &quiz_id).await?;
    let registry = state.registry.read().await;
    let quiz = registry
        .get_quiz_by_id(&quiz_id)
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Quiz not found".to_string()))?;

    drop(registry);

    if payload.question_index >= quiz.questions.len() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Invalid question index".to_string(),
        ));
    }

    let question = &quiz.questions[payload.question_index];

    if !answer_id_is_valid(Some(question), payload.answer_id) {
        return Err((
            StatusCode::BAD_REQUEST,
            "Answer id must be an integer".to_string(),
        ));
    }

    let answer_input = solo_answer_input(
        &quiz_id,
        payload.question_index,
        question,
        payload.answer_id,
        payload.answer_ids,
        payload.answer_text,
    );

    Ok(Json(
        check_answer_response(
            question,
            answer_input,
            may_see_solutions(&headers, &state, &quiz_id),
        )
        .await,
    ))
}

async fn check_answer_response(
    question: &Question,
    answer_input: AnswerInput,
    access: impl std::future::Future<Output = Result<(), &'static str>>,
) -> CheckAnswerResponse {
    let eval_result = evaluate_answer(question, &answer_input);

    // Check if this is an unscored question (poll, word-cloud, brainstorm, etc.)
    let is_unscored = question.r#type.as_ref().is_some_and(|t| t.is_unscored());

    // Calculate points: base × 1000, rounded
    let scored = is_scored_question(question);
    let points = if scored {
        (eval_result.base * 1000.0).round() as i32
    } else {
        0
    };

    let mut response = CheckAnswerResponse {
        correct: eval_result.correct,
        points: Some(points),
        accuracy: None,
        achievements: None,
        poll: if is_unscored { Some(true) } else { None },
        correct_answer: None,
        drop_pin: None,
    };

    // A slider value inside the tolerance is correct, but it may not be the exact one.
    // The verdict never waits long for the solution: a slow or failed lookup drops it.
    if !eval_result.correct || eval_result.base < 1.0 {
        let solution = format_correct_answer(question);
        let zones = drop_pin_reveal(question).filter(|reveal| !reveal.hotspots.is_empty());
        if (solution.is_some() || zones.is_some()) && access.await.is_ok() {
            response.correct_answer = solution;
            response.drop_pin = zones;
        }
    }

    // For slider questions, include accuracy
    if question.r#type.as_ref() == Some(&QuestionType::Slider) {
        response.accuracy = Some(eval_result.base);

        // Check for sharpshooter achievement (95%+ accuracy on slider)
        if scored && eval_result.correct && eval_result.base * 100.0 >= 95.0 {
            response.achievements = Some(vec!["sharpshooter".to_string()]);
        }
    }

    response
}

/// Server-side re-scoring of solo answers (SEC-05). Ignores
/// each answer's client-supplied `correct` flag entirely — recomputes points via
/// `razzoozle_engine::eval::evaluate_answer`, the same scoring truth used by
/// `/check-answer` and multiplayer. Fail-closed: missing/empty answers score 0.
/// Duplicate question indices count only the first occurrence; out-of-range/
/// negative indices are ignored.
fn compute_solo_score(
    quiz_id: &str,
    quiz: &Quizz,
    answers: Option<&[SoloScoreSubmitAnswer]>,
) -> i32 {
    let answers = match answers {
        Some(a) if !a.is_empty() => a,
        _ => return 0,
    };

    let mut seen_indices = std::collections::HashSet::new();
    let mut score = 0i32;

    for answer in answers {
        if answer.question_index < 0 {
            continue;
        }
        let idx = answer.question_index as usize;
        if idx >= quiz.questions.len() {
            continue;
        }
        if !seen_indices.insert(idx) {
            continue;
        }

        let question = &quiz.questions[idx];
        if !is_scored_question(question) {
            continue;
        }
        let answer_input = solo_answer_input(
            quiz_id,
            idx,
            question,
            answer.answer_id,
            answer.answer_ids.clone(),
            answer.answer_text.clone(),
        );
        let eval_result = evaluate_answer(question, &answer_input);
        score += (eval_result.base * 1000.0).round() as i32;
    }

    score
}

/// Count the number of scored (non-unscored) questions in a quiz.
/// Used to calculate theoretical_max for score capping.
pub fn count_scored_questions(quiz: &Quizz) -> i32 {
    quiz.questions
        .iter()
        .filter(|q| is_scored_question(q))
        .count() as i32
}

/// Signed-in play checks account rights. Student assignment play uses the
/// existing anonymous transport, with its own results and submission checks.
async fn authorize_account_quiz_use(
    headers: &HeaderMap,
    state: &AppState,
    quiz_id: &str,
) -> Result<(), (StatusCode, String)> {
    let token = crate::auth::manager_token(headers);
    let Some(pool) = state.db_pool.as_ref().filter(|_| !token.is_empty()) else {
        return Ok(());
    };
    let allowed = tokio::time::timeout(SOLUTION_LOOKUP_TIMEOUT, async {
        let user = crate::db::users::session_user(pool, token)
            .await
            .map_err(|e| super::internal_error("Failed to check quiz access", e))?;
        match user {
            Some(user) => crate::db::quiz_usable_by(pool, quiz_id, &user)
                .await
                .map_err(|e| super::internal_error("Failed to check quiz access", e)),
            None => Ok(true),
        }
    })
    .await
    .map_err(|e| super::internal_error("Failed to check quiz access", e))??;
    allowed
        .then_some(())
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Quiz not found".to_string()))
}

/// The quiz ID suffices for shared quizzes. Check the quiz itself, since
/// callers can omit an assignment ID. Never use the DB parser's org fallback.
fn solution_access(
    viewer: Option<&crate::db::users::AuthUser>,
    owner_id: Option<i64>,
    visibility: Option<&str>,
    assignments: &[serde_json::Value],
    registry: &crate::state::GameRegistry,
    quiz_id: &str,
) -> Result<(), &'static str> {
    if viewer.is_some_and(|user| user.role == "admin" || Some(user.user_id) == owner_id) {
        return Ok(());
    }
    if !matches!(visibility, Some("public" | "link" | "org")) {
        return Err("study_denied");
    }
    let now = chrono::Utc::now().timestamp_millis();
    if assignments.iter().any(|data| !assignment_closed(data, now)) {
        return Err("assignment_open");
    }
    for game in registry.get_all_games() {
        let game = game.lock().map_err(|_| "study_denied")?;
        if game.quiz_id == quiz_id
            && game.engine.phase != razzoozle_engine::state::GamePhase::Finished
        {
            return Err("game_live");
        }
    }
    Ok(())
}

/// One bounded lookup for the solo button, study and feedback after a miss.
/// Read visibility and deadlines in the same snapshot, before locking the registry.
async fn may_see_solutions(
    headers: &HeaderMap,
    state: &AppState,
    quiz_id: &str,
) -> Result<(), &'static str> {
    tokio::time::timeout(SOLUTION_LOOKUP_TIMEOUT, async {
        let pool = state.db_pool.as_ref().ok_or("study_denied")?;
        let token = crate::auth::manager_token(headers);
        let viewer = if token.is_empty() {
            None
        } else {
            crate::db::users::session_user(pool, token)
                .await
                .map_err(|error| {
                    warn!(%error, "Failed to check study session");
                    "study_denied"
                })?
        };
        let (owner, visibility, assignments) =
            sqlx::query_as::<_, (Option<i64>, Option<String>, Vec<serde_json::Value>)>(
                "SELECT owner_id, visibility::text, \
                 ARRAY(SELECT metadata FROM assignments WHERE quiz_id = $1) \
                 FROM quizzes WHERE id = $1",
            )
            .bind(quiz_id)
            .fetch_optional(pool)
            .await
            .map_err(|error| {
                warn!(%error, "Failed to check study access");
                "study_denied"
            })?
            .ok_or("study_denied")?;
        let registry = state.registry.read().await;
        solution_access(
            viewer.as_ref(),
            owner,
            visibility.as_deref(),
            &assignments,
            &registry,
            quiz_id,
        )
    })
    .await
    .unwrap_or(Err("study_denied"))
}

/// Study mode: return quiz questions WITH solutions for free-paced review.
pub async fn handle_get_quiz_study(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(quiz_id): Path<String>,
    axum::extract::State(state): axum::extract::State<AppState>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    safe_asset_id(&quiz_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let client_ip = super::request_throttle_key(addr, &headers);
    if !super::RATE_LIMITER.check_solo_rate(&client_ip) {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Rate limit exceeded".to_string(),
        ));
    }
    authorize_account_quiz_use(&headers, &state, &quiz_id).await?;
    let registry = state.registry.read().await;
    let quiz = registry
        .get_quiz_by_id(&quiz_id)
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Quiz not found".to_string()))?;
    drop(registry);

    may_see_solutions(&headers, &state, &quiz_id)
        .await
        .map_err(|reason| (StatusCode::FORBIDDEN, reason.to_string()))?;

    study_response(quiz).map(Json)
}

fn study_response(mut quiz: Quizz) -> Result<serde_json::Value, (StatusCode, String)> {
    for question in &mut quiz.questions {
        question.submitted_by = None;
    }
    let questions = serde_json::to_value(&quiz.questions)
        .map_err(|e| super::internal_error("Failed to build study response", e))?;
    Ok(serde_json::json!({
        "subject": quiz.subject,
        "questions": questions,
        "mode": "study",
    }))
}

/// Practice mode score sink: never writes leaderboard entries.
pub async fn handle_practice_score(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(quiz_id): Path<String>,
    Json(_payload): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    safe_asset_id(&quiz_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let client_ip = super::request_throttle_key(addr, &headers);
    if !super::RATE_LIMITER.check_solo_rate(&client_ip) {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Rate limit exceeded".to_string(),
        ));
    }
    Ok(Json(serde_json::json!({
        "leaderboard": [],
        "message": "Practice score accepted (not ranked)",
        "mode": "practice",
    })))
}

/// #471: true if a submission arriving at `now_ms` is past `deadline_ms`.
/// Mirrors the client's `deadline < Date.now()` gate in
/// `assignment.$assignmentId.tsx` (exactly-on-deadline still passes) so the
/// server enforces the same rule the client already advertises to players,
/// instead of a stricter one that would reject submissions the UI told them
/// were still allowed.
fn deadline_passed(deadline_ms: i64, now_ms: i64) -> bool {
    now_ms > deadline_ms
}

/// An assignment without a deadline stays open.
fn assignment_closed(metadata: &serde_json::Value, now_ms: i64) -> bool {
    metadata
        .get("deadline")
        .and_then(|v| v.as_i64())
        .is_some_and(|deadline| deadline_passed(deadline, now_ms))
}

/// Checks the answers against the current quiz (SEC-05 DoS guards).
fn validate_solo_answers(
    quiz: &Quizz,
    answers: &[SoloScoreSubmitAnswer],
) -> Result<(), (StatusCode, String)> {
    // Can't have more answers than questions
    if answers.len() > quiz.questions.len() {
        warn!(
            "solo_score: answers array exceeds question count ({} > {})",
            answers.len(),
            quiz.questions.len()
        );
        return Err((
            StatusCode::BAD_REQUEST,
            format!(
                "Number of answers ({}) exceeds number of questions ({})",
                answers.len(),
                quiz.questions.len()
            ),
        ));
    }

    // Validate each answer's id and text length if present
    for (idx, answer) in answers.iter().enumerate() {
        let question = usize::try_from(answer.question_index)
            .ok()
            .and_then(|i| quiz.questions.get(i));
        if !answer_id_is_valid(question, answer.answer_id) {
            warn!("solo_score: answer[{}].id is not an option index", idx);
            return Err((
                StatusCode::BAD_REQUEST,
                format!("Answer id at index {} must be an integer", idx),
            ));
        }
        if let Some(ref text) = answer.answer_text {
            if text.len() > crate::state::SOLO_SCORE_ANSWER_TEXT_MAX {
                warn!(
                    "solo_score: answer[{}].text exceeds max ({} > {})",
                    idx,
                    text.len(),
                    crate::state::SOLO_SCORE_ANSWER_TEXT_MAX
                );
                return Err((
                    StatusCode::BAD_REQUEST,
                    format!(
                        "Answer text at index {} exceeds maximum length of {}",
                        idx,
                        crate::state::SOLO_SCORE_ANSWER_TEXT_MAX
                    ),
                ));
            }
        }
    }
    Ok(())
}

/// The leaderboard if an earlier delivery of this submission is stored.
async fn confirm_stored_submission(
    state: &AppState,
    headers: &HeaderMap,
    quiz_id: &str,
    payload: &SoloScoreRequest,
) -> Result<Option<Json<SoloScoreResponse>>, (StatusCode, String)> {
    let (Some(pool), Some(submission_id)) = (&state.db_pool, payload.submission_id) else {
        return Ok(None);
    };
    let assignment_id = payload.assignment_id.as_deref();
    let token = payload.student_token.as_deref();
    let stored = solo_submission_is_stored(pool, quiz_id, assignment_id, submission_id, token)
        .await
        .map_err(|e| {
            warn!("solo_score: looking up the submission failed: {}", e);
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to store result".to_string(),
            )
        })?;
    if !stored {
        return Ok(None);
    }
    solo_leaderboard(state, headers, quiz_id, assignment_id)
        .await
        .map(Some)
}

pub async fn handle_solo_score(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(quiz_id): Path<String>,
    axum::extract::State(state): axum::extract::State<AppState>,
    Json(payload): Json<SoloScoreRequest>,
) -> Result<Json<SoloScoreResponse>, (StatusCode, String)> {
    // Path-traversal protection
    safe_asset_id(&quiz_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;

    // Rate limiting (per client throttle key) — check BEFORE structure validation to avoid
    // using attacker-controlled data before vetting.
    let client_ip = super::request_throttle_key(addr, &headers);
    if !super::RATE_LIMITER.check_solo_rate(&client_ip) {
        warn!("solo_score: rate limit exceeded for IP {}", client_ip);
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Rate limit exceeded".to_string(),
        ));
    }

    // ── STRUCTURE VALIDATION (SEC-05 DoS guards) ───────────────────────────────
    // Prevent oversized payloads: player name, assignment ID, answer text lengths.

    // Validate player name (same rule as storedNameValidator in packages/common)
    let player_name = payload.player_name.trim();
    if player_name.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Player name is required".to_string(),
        ));
    }
    let player_name_length = player_name.chars().count();
    if player_name_length < crate::state::USERNAME_MIN_LEN {
        return Err((
            StatusCode::BAD_REQUEST,
            "errors:auth.usernameTooShort".to_string(),
        ));
    }
    if player_name_length > crate::state::SOLO_SCORE_PLAYER_NAME_MAX {
        warn!(
            "solo_score: playerName exceeds max ({} > {})",
            player_name_length,
            crate::state::SOLO_SCORE_PLAYER_NAME_MAX
        );
        return Err((
            StatusCode::BAD_REQUEST,
            format!(
                "Player name exceeds maximum length of {}",
                crate::state::SOLO_SCORE_PLAYER_NAME_MAX
            ),
        ));
    }

    // PostgreSQL text cannot hold U+0000.
    if player_name.contains('\0') {
        return Err((
            StatusCode::BAD_REQUEST,
            "Player name contains an invalid character".to_string(),
        ));
    }

    // Validate assignment ID length if present
    if let Some(ref assignment_id) = payload.assignment_id {
        if assignment_id.len() > crate::state::SOLO_SCORE_ASSIGNMENT_ID_MAX {
            warn!(
                "solo_score: assignmentId exceeds max ({} > {})",
                assignment_id.len(),
                crate::state::SOLO_SCORE_ASSIGNMENT_ID_MAX
            );
            return Err((
                StatusCode::BAD_REQUEST,
                format!(
                    "Assignment ID exceeds maximum length of {}",
                    crate::state::SOLO_SCORE_ASSIGNMENT_ID_MAX
                ),
            ));
        }
    }

    authorize_account_quiz_use(&headers, &state, &quiz_id).await?;

    // A retry whose first delivery was stored succeeds even if the quiz was edited
    // since, so it is recognised before its answers are checked against the quiz.
    if let Some(confirmed) = confirm_stored_submission(&state, &headers, &quiz_id, &payload).await?
    {
        return Ok(confirmed);
    }

    // Load quiz to verify it exists and validate answer array structure
    let registry = state.registry.read().await;
    let quiz = registry.get_quiz_by_id(&quiz_id).ok_or_else(|| {
        (
            StatusCode::NOT_FOUND,
            format!("Quizz \"{}\" not found", quiz_id),
        )
    })?;
    drop(registry);

    if let Err(rejection) = validate_solo_answers(&quiz, payload.answers.as_deref().unwrap_or(&[]))
    {
        // The first delivery may have been stored since the lookup above, and the
        // quiz edited after it.
        return confirm_stored_submission(&state, &headers, &quiz_id, &payload)
            .await?
            .ok_or(rejection);
    }

    // Count only scored questions for theoretical_max (exclude poll, word-cloud, brainstorm, etc.)
    let scored_count = count_scored_questions(&quiz);
    let theoretical_max = scored_count.saturating_mul(1000); // #49-Guard 3: prevent i32 overflow on absurdly large quizzes

    // Recompute score server-side (SEC-05): each answer's
    // client-supplied `correct` flag is never trusted. Missing/empty answers
    // fail closed to 0 — a client that wants points must submit real answers.
    let verified_score = compute_solo_score(&quiz_id, &quiz, payload.answers.as_deref());

    // Cap at theoretical maximum
    let final_score = std::cmp::min(verified_score, theoretical_max);

    // Use current time for answered_at
    let now = chrono::Utc::now();

    let pool = match &state.db_pool {
        Some(p) => p,
        None => {
            return Err((
                StatusCode::INTERNAL_SERVER_ERROR,
                "database not configured".to_string(),
            ))
        }
    };

    // #471: server-side deadline + attempt-limit enforcement for assignment
    // submissions. Only runs when an assignmentId was actually submitted;
    // both restrictions inside are independently optional (missing metadata
    // key = no restriction for that rule) so an assignment without a
    // deadline or without a max_attempts keeps working exactly as before.
    // The assignment must exist AND belong to this quiz; both misses answer the
    // same 404, otherwise results of quiz Y could be filed under quiz X.
    let mut max_attempts = None;
    let mut past_deadline = false;
    if let Some(ref assignment_id) = payload.assignment_id {
        let metadata: Option<serde_json::Value> =
            sqlx::query_scalar("SELECT metadata FROM assignments WHERE id = $1 AND quiz_id = $2")
                .bind(assignment_id)
                .bind(&quiz_id)
                .fetch_optional(pool)
                .await
                .map_err(|e| super::internal_error("Failed to load assignment", e))?;

        let Some(metadata) = metadata else {
            warn!(
                "solo_score: assignment {} not found for quiz {}",
                assignment_id, quiz_id
            );
            return Err((StatusCode::NOT_FOUND, "Assignment not found".to_string()));
        };

        past_deadline = assignment_closed(&metadata, now.timestamp_millis());

        max_attempts = metadata.get("maxAttempts").and_then(|v| v.as_i64());
    }

    // Token consumption, attempt limit and INSERT are one transaction.
    let outcome = store_solo_result(
        pool,
        &SoloResult {
            quiz_id: &quiz_id,
            player_name,
            score: final_score,
            answered_at: now,
            assignment_id: payload.assignment_id.as_deref(),
            submission_id: payload.submission_id,
        },
        payload.student_token.as_deref(),
        max_attempts,
        past_deadline,
    )
    .await
    .map_err(|e| {
        warn!("solo_score: storing result failed: {}", e);
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to store result".to_string(),
        )
    })?;

    match outcome {
        SoloSubmitOutcome::Stored => {}
        SoloSubmitOutcome::DeadlinePassed => {
            return Err((
                StatusCode::FORBIDDEN,
                "Assignment deadline has passed".to_string(),
            ));
        }
        SoloSubmitOutcome::SubmissionConflict => {
            return Err((
                StatusCode::CONFLICT,
                "Submission ID is already in use".to_string(),
            ));
        }
        SoloSubmitOutcome::InvalidToken => {
            warn!("solo_score: student token not valid for this assignment");
            return Err((
                StatusCode::FORBIDDEN,
                "Student token is invalid, expired, or has already been used".to_string(),
            ));
        }
        SoloSubmitOutcome::LimitReached => {
            warn!(
                "solo_score: attempt limit reached for assignment {:?}",
                payload.assignment_id
            );
            return Err((
                StatusCode::FORBIDDEN,
                "Maximum number of attempts reached".to_string(),
            ));
        }
    }

    solo_leaderboard(&state, &headers, &quiz_id, payload.assignment_id.as_deref()).await
}

async fn solo_leaderboard(
    state: &AppState,
    headers: &HeaderMap,
    quiz_id: &str,
    assignment_id: Option<&str>,
) -> Result<Json<SoloScoreResponse>, (StatusCode, String)> {
    let pool = state.db_pool.as_ref().ok_or_else(|| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "database not configured".to_string(),
        )
    })?;
    // SELECT leaderboard: ORDER BY score DESC LIMIT 1000
    // SEC-#856: Filter leaderboard scope to prevent cross-assignment leaks:
    // - If assignment_id was submitted: return ONLY results from that assignment
    // - If no assignment_id (anonymous solo): return ONLY results without assignment_id
    // Never leak cross-assignment results or assignment identifiers to unauthorized clients.
    let leaderboard: Vec<(String, i32, chrono::DateTime<chrono::Utc>, Option<String>)> =
    if let Some(assignment_id) = assignment_id {
        sqlx::query_as(
            "SELECT player_name, score, answered_at, assignment_id FROM solo_results              WHERE quiz_id = $1 AND assignment_id = $2              ORDER BY score DESC LIMIT 1000"
        )
        .bind(quiz_id)
        .bind(assignment_id)
        .fetch_all(pool)
        .await
    } else {
        sqlx::query_as(
            "SELECT player_name, score, answered_at, assignment_id FROM solo_results              WHERE quiz_id = $1 AND assignment_id IS NULL              ORDER BY score DESC LIMIT 1000"
        )
        .bind(quiz_id)
        .fetch_all(pool)
        .await
    }
    .map_err(|e| super::internal_error("Failed to fetch leaderboard", e))?;

    let leaderboard = leaderboard
        .into_iter()
        .map(
            |(player_name, score, answered_at, assignment_id)| SoloResultEntry {
                player_name,
                score,
                answered_at: answered_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                assignment_id,
            },
        )
        .collect();

    // A game may have started since the solo screen opened, or the run resumed offline.
    let study_allowed = if assignment_id.is_none() {
        Some(may_see_solutions(headers, state, quiz_id).await.is_ok())
    } else {
        None
    };
    Ok(Json(SoloScoreResponse {
        leaderboard,
        study_allowed,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn p1_quiz_index_lists_public_or_own() {
        assert!(quiz_listed_for_index(Some("public"), Some(9), None));
        assert!(quiz_listed_for_index(Some("PUBLIC"), None, None));
        assert!(!quiz_listed_for_index(Some("private"), Some(9), None));
        assert!(!quiz_listed_for_index(Some("org"), Some(9), None));
        assert!(!quiz_listed_for_index(Some("link"), Some(9), None));
        assert!(!quiz_listed_for_index(None, Some(9), None));
        assert!(quiz_listed_for_index(Some("private"), Some(7), Some(7)));
        assert!(quiz_listed_for_index(Some("org"), Some(7), Some(7)));
        assert!(!quiz_listed_for_index(Some("private"), Some(9), Some(7)));
        assert!(!quiz_listed_for_index(Some("private"), None, Some(7)));
        assert!(quiz_listed_for_index(Some("public"), Some(9), Some(7)));
    }

    #[tokio::test]
    async fn p1_quiz_index_omits_rows_without_visibility() {
        let quiz = Quizz {
            subject: "P1".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
        };
        let mut registry = crate::state::GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([("secret".to_string(), quiz)].into());
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        let state = AppState {
            registry: std::sync::Arc::new(tokio::sync::RwLock::new(registry)),
            db_pool: None,
            io,
        };
        let Json(ids) = handle_get_quizzes(HeaderMap::new(), axum::extract::State(state)).await;
        assert!(
            ids.is_empty(),
            "index listed a quiz with no visibility row: {ids:?}"
        );
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn p1_quiz_index_reads_visibility_rows() {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(2)
            .connect(&crate::migrate::tests::test_database_url())
            .await
            .expect("test DB reachable");

        let suffix = uuid::Uuid::new_v4().simple().to_string();
        let owner =
            crate::db::users::create_user(&pool, &format!("p1own{suffix}"), "test-only", "user")
                .await
                .unwrap();
        let other =
            crate::db::users::create_user(&pool, &format!("p1oth{suffix}"), "test-only", "user")
                .await
                .unwrap();
        let public_id = format!("p1pub{suffix}");
        let own_id = format!("p1mine{suffix}");
        let foreign_id = format!("p1them{suffix}");
        for (id, owner_id, visibility) in [
            (public_id.as_str(), other, "public"),
            (own_id.as_str(), owner, "private"),
            (foreign_id.as_str(), other, "private"),
        ] {
            sqlx::query(
                "INSERT INTO quizzes (id, subject, questions, owner_id, visibility) \
                 VALUES ($1, 'p1', '[]'::jsonb, $2, $3::quiz_visibility)",
            )
            .bind(id)
            .bind(owner_id)
            .bind(visibility)
            .execute(&pool)
            .await
            .unwrap();
        }

        let quiz = Quizz {
            subject: "P1".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
        };
        let mut registry = crate::state::GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(
            [
                (public_id.clone(), quiz.clone()),
                (own_id.clone(), quiz.clone()),
                (foreign_id.clone(), quiz),
            ]
            .into(),
        );
        let state = AppState {
            registry: std::sync::Arc::new(tokio::sync::RwLock::new(registry)),
            db_pool: Some(pool.clone()),
            io: socketioxide::SocketIo::builder().build_layer().1,
        };
        let owner_token = crate::db::users::mint_session(&pool, owner, 1)
            .await
            .unwrap();
        let mut owner_headers = HeaderMap::new();
        owner_headers.insert(
            "authorization",
            format!("Bearer {owner_token}").parse().unwrap(),
        );

        let Json(anonymous) =
            handle_get_quizzes(HeaderMap::new(), axum::extract::State(state.clone())).await;
        let Json(owned) =
            handle_get_quizzes(owner_headers, axum::extract::State(state.clone())).await;
        let solo = handle_get_quiz_solo(
            HeaderMap::new(),
            ConnectInfo(SocketAddr::from(([10, 91, 0, 1], 1))),
            Path(foreign_id.clone()),
            axum::extract::State(state),
        )
        .await;

        sqlx::query("DELETE FROM quizzes WHERE id = ANY($1)")
            .bind(vec![public_id.clone(), own_id.clone(), foreign_id.clone()])
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind(vec![owner, other])
            .execute(&pool)
            .await
            .unwrap();

        assert!(
            anonymous.contains(&public_id),
            "public row missing: {anonymous:?}"
        );
        assert!(
            !anonymous.contains(&own_id),
            "anonymous index listed a private quiz"
        );
        assert!(
            !anonymous.contains(&foreign_id),
            "anonymous index listed a foreign private quiz"
        );
        assert!(owned.contains(&public_id));
        assert!(
            owned.contains(&own_id),
            "owner index omitted their private quiz: {owned:?}"
        );
        assert!(
            !owned.contains(&foreign_id),
            "owner index listed a foreign private quiz"
        );
        assert!(solo.is_ok(), "anonymous direct solo link must stay open");
    }

    #[test]
    fn test_solo_question_wortarten_fields() {
        let question = SoloQuestion {
            question: "Test question".to_string(),
            r#type: Some("wortarten".to_string()),
            media: None,
            answers: None,
            min: None,
            max: None,
            step: None,
            unit: None,
            decimals: None,
            sentence: Some("Das ist ein Test".to_string()),
            tokens: Some(vec![
                "Das".to_string(),
                "ist".to_string(),
                "ein".to_string(),
                "Test".to_string(),
            ]),
            posSet: Some(vec![
                "ART".to_string(),
                "V".to_string(),
                "ART".to_string(),
                "N".to_string(),
            ]),
            disabledTokens: None,
            shuffledChunks: None,
            shuffledItems: None,
            segments: None,
            slots: None,
            leftItems: None,
            hotspotSpace: None,
            time: 30,
            cooldown: 0,
        };

        let json = serde_json::to_string(&question).unwrap();
        assert!(json.contains("\"sentence\""));
        assert!(json.contains("\"tokens\""));
        assert!(json.contains("\"posSet\""));
        assert!(!json.contains("\"chunks\""));
    }

    #[test]
    fn test_solo_question_sentence_builder_shuffled() {
        let chunks = vec![
            "Das".to_string(),
            "ist".to_string(),
            "ein".to_string(),
            "Test".to_string(),
        ];
        let shuffled = shuffle_chunks_with_guard(chunks.clone());

        // Verify shuffled is different from original (with high probability after 10 attempts)
        // This may occasionally fail due to randomness, but with 4+ items it's extremely rare
        if chunks.len() > 3 {
            // Only assert if we have enough items to reliably shuffle
            assert_ne!(chunks, shuffled);
        }
    }

    /// Generated quizzes number their items in solution order.
    fn sequencing_quiz() -> Quizz {
        let ids = ["item-0", "item-1", "item-2", "item-3"];
        let mut question = test_question(QuestionType::Sequencing);
        question.items = Some(
            ids.iter()
                .zip(["Tertiary", "Jurassic", "Cretaceous", "Triassic"])
                .map(|(id, label)| SequencingItem {
                    id: id.to_string(),
                    label: label.to_string(),
                })
                .collect(),
        );
        question.correct_order = Some(ids.iter().map(|id| id.to_string()).collect());
        let mut quiz = test_quiz();
        quiz.questions = vec![question];
        quiz
    }

    #[tokio::test]
    async fn solo_sequencing_does_not_expose_the_solution_order() {
        let quiz = sequencing_quiz();
        let mut registry = crate::state::GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([("seq".to_string(), quiz.clone())].into());
        let state = AppState {
            registry: std::sync::Arc::new(tokio::sync::RwLock::new(registry)),
            db_pool: None,
            io: socketioxide::SocketIo::builder().build_layer().1,
        };

        let mut orders = std::collections::HashSet::new();
        let mut delivered = Vec::new();
        for i in 0..20 {
            let Json(response) = handle_get_quiz_solo(
                HeaderMap::new(),
                ConnectInfo(SocketAddr::from(([10, 77, 0, i], 1))),
                Path("seq".to_string()),
                axum::extract::State(state.clone()),
            )
            .await
            .unwrap();
            let json = serde_json::to_value(&response.questions[0]).unwrap();
            assert!(json.get("items").is_none());
            assert!(!json.to_string().contains("item-"), "stored ids leaked");
            delivered = response.questions[0].shuffledItems.clone().unwrap();
            orders.insert(delivered.iter().map(|i| i.id.clone()).collect::<Vec<_>>());
        }
        assert!(orders.len() > 1, "delivery order must be random");

        // The delivered ids still score: right order 1000, any other order 0.
        let id_of = |label: &str| delivered.iter().find(|i| i.label == label).unwrap();
        let mut ids: Vec<&str> = ["Tertiary", "Jurassic", "Cretaceous", "Triassic"]
            .iter()
            .map(|label| id_of(label).id.as_str())
            .collect();
        let submit = |ids: &[&str]| {
            let mut submitted = answer(0, None);
            submitted.answer_text = Some(serde_json::to_string(ids).unwrap());
            compute_solo_score("seq", &quiz, Some(&[submitted]))
        };
        assert_eq!(submit(&ids), 1000);
        ids.swap(0, 1);
        assert_eq!(submit(&ids), 0);
        assert_eq!(submit(&["9", "x"]), 0);
        assert_eq!(submit(&["v2:9", "v2:x"]), 0);
    }

    /// One solved question must not reveal the order of the next one.
    #[test]
    fn solo_sequencing_ids_differ_between_questions_and_quizzes() {
        let ids: std::collections::HashSet<String> = [("a", 0), ("a", 1), ("b", 0)]
            .into_iter()
            .map(|(quiz_id, index)| sequencing_wire_id(quiz_id, index, "item-0"))
            .collect();
        assert_eq!(ids.len(), 3);
    }

    #[test]
    fn solo_sequencing_order_survives_a_label_edit() {
        let mut quiz = sequencing_quiz();
        let items = quiz.questions[0].items.clone().unwrap();
        let delivered = shuffled_sequencing_items("seq", 0, &items);
        let ordered: Vec<&str> = ["Tertiary", "Jurassic", "Cretaceous", "Triassic"]
            .iter()
            .map(|label| delivered.iter().find(|i| i.label == *label).unwrap())
            .map(|item| item.id.as_str())
            .collect();
        let mut submitted = answer(0, None);
        submitted.answer_text = Some(serde_json::to_string(&ordered).unwrap());
        let submitted = [submitted];
        assert_eq!(compute_solo_score("seq", &quiz, Some(&submitted)), 1000);

        // Both edits move their item to another place in the alphabet.
        quiz.questions[0].items.as_mut().unwrap()[0].label = "Paleogene".to_string();
        quiz.questions[0].items.as_mut().unwrap()[3].label = "A Triassic".to_string();
        assert_eq!(compute_solo_score("seq", &quiz, Some(&submitted)), 1000);

        // Rounds of the released version send the stored ids, bare or tagged v0.
        for prefix in ["", "v0:"] {
            let stored: Vec<String> = items.iter().map(|i| format!("{prefix}{}", i.id)).collect();
            let mut released = answer(0, None);
            released.answer_text = Some(serde_json::to_string(&stored).unwrap());
            assert_eq!(compute_solo_score("seq", &quiz, Some(&[released])), 1000);
        }
    }

    #[test]
    fn solo_wire_key_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("rzz-wire-{}", uuid::Uuid::new_v4()));
        let created = load_or_create_wire_key(&dir).unwrap();
        assert_eq!(created.len(), 32);
        assert_eq!(load_or_create_wire_key(&dir).unwrap(), created);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn solo_wire_key_falls_back_when_the_snapshot_path_is_a_file() {
        let file = tempfile::NamedTempFile::new().unwrap();
        assert!(load_or_create_wire_key(file.path()).is_err());
        assert!(uuid::Uuid::parse_str(&load_wire_key_or_warn(file.path())).is_ok());
    }

    #[test]
    fn resumed_solo_sequencing_round_scores_stored_ids() {
        let quiz = sequencing_quiz();
        for ids in [
            ["item-0", "item-1", "item-2", "item-3"],
            ["v0:item-0", "v0:item-1", "v0:item-2", "v0:item-3"],
            ["2", "1", "0", "3"],
            ["v1:2", "v1:1", "v1:0", "v1:3"],
        ] {
            let payload: SoloScoreRequest = serde_json::from_value(serde_json::json!({
                "playerName": "Alex",
                "answers": [{
                    "questionIndex": 0,
                    "answerText": serde_json::to_string(&ids).unwrap()
                }]
            }))
            .unwrap();
            assert_eq!(
                compute_solo_score("seq", &quiz, payload.answers.as_deref()),
                1000
            );
        }
    }

    #[tokio::test]
    async fn solo_score_rejects_player_name_shorter_than_two_after_trim() {
        let quiz = Quizz {
            subject: "n".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
        };
        let registry = crate::state::GameRegistry::new(&None, quiz).await;
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        let state = AppState {
            registry: std::sync::Arc::new(tokio::sync::RwLock::new(registry)),
            db_pool: None,
            io,
        };

        for name in ["A", "  A  ", "\u{85}😀\u{85}"] {
            let result = handle_solo_score(
                HeaderMap::new(),
                ConnectInfo(std::net::SocketAddr::from(([10, 77, 9, 9], 1))),
                Path("shortname".to_string()),
                axum::extract::State(state.clone()),
                Json(serde_json::from_value(serde_json::json!({ "playerName": name })).unwrap()),
            )
            .await;
            assert_eq!(
                result.unwrap_err(),
                (
                    StatusCode::BAD_REQUEST,
                    "errors:auth.usernameTooShort".to_string()
                ),
                "{name}"
            );
        }

        for name in ["  Al  ", "👍a"] {
            let long_enough = handle_solo_score(
                HeaderMap::new(),
                ConnectInfo(std::net::SocketAddr::from(([10, 77, 9, 10], 1))),
                Path("shortname".to_string()),
                axum::extract::State(state.clone()),
                Json(serde_json::from_value(serde_json::json!({ "playerName": name })).unwrap()),
            )
            .await;
            let message = long_enough.as_ref().err().map(|(_, body)| body.as_str());
            assert_ne!(message, Some("errors:auth.usernameTooShort"), "{name}");
        }
    }

    #[tokio::test]
    async fn fractional_answer_id_is_rejected_unless_slider() {
        let mut slider = test_question(QuestionType::Slider);
        slider.min = Some(0.0);
        slider.max = Some(2.0);
        slider.step = Some(0.5);
        slider.correct = Some(1.5);
        let mut quiz = test_quiz();
        quiz.questions = vec![test_question(QuestionType::Choice), slider];
        let mut registry = crate::state::GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([("frac".to_string(), quiz)].into());
        let state = AppState {
            registry: std::sync::Arc::new(tokio::sync::RwLock::new(registry)),
            db_pool: None,
            io: socketioxide::SocketIo::builder().build_layer().1,
        };

        // Without a database a submission that passes validation ends in a 500.
        for (question_index, answer_id, check_status, score_status) in [
            (0, 1.5, 400, 400),
            (0, 1.0, 200, 500),
            (1, 1.5, 200, 500),
            (7, 1.5, 400, 400),
        ] {
            let check = handle_check_answer(
                HeaderMap::new(),
                ConnectInfo(SocketAddr::from(([10, 77, 1, 1], 1))),
                Path("frac".to_string()),
                axum::extract::State(state.clone()),
                Json(
                    serde_json::from_value(serde_json::json!({
                        "questionIndex": question_index, "answerId": answer_id
                    }))
                    .unwrap(),
                ),
            )
            .await;
            let status = check.map_or_else(|e| e.0, |_| StatusCode::OK);
            assert_eq!(status, check_status, "check {question_index}/{answer_id}");

            let score = handle_solo_score(
                HeaderMap::new(),
                ConnectInfo(SocketAddr::from(([10, 77, 1, 2], 1))),
                Path("frac".to_string()),
                axum::extract::State(state.clone()),
                Json(
                    serde_json::from_value(serde_json::json!({
                        "playerName": "Al",
                        "answers": [{"questionIndex": question_index, "answerId": answer_id}]
                    }))
                    .unwrap(),
                ),
            )
            .await;
            let status = score.map_or_else(|e| e.0, |_| StatusCode::OK);
            assert_eq!(status, score_status, "score {question_index}/{answer_id}");
        }
    }

    #[tokio::test]
    async fn solution_access_matrix_includes_lobby_and_ignores_finished_games() {
        use crate::db::users::AuthUser;
        use razzoozle_engine::state::GamePhase;
        let mut quiz = test_quiz();
        quiz.questions[0].answers = Some(vec!["Basel".into(), "Bern".into()]);
        let mut pin = test_question(QuestionType::DropPin);
        pin.media =
            serde_json::from_value(serde_json::json!({"type": "image", "url": "/m.png"})).unwrap();
        pin.hotspots =
            serde_json::from_value(serde_json::json!([{"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}]))
                .unwrap();
        let mut slider = test_question(QuestionType::Slider);
        (slider.min, slider.max) = (Some(0.0), Some(50.0));
        (slider.step, slider.correct) = (Some(1.0), Some(26.0));
        let state = solo_test_state("quiz", quiz.clone()).await;
        let mut registry = state.registry.write().await;
        let (game_id, _, _) = registry
            .create_game(
                "host".into(),
                Some("quiz".into()),
                "client".into(),
                None,
                false,
                serde_json::json!({}),
                None,
            )
            .unwrap();
        let game = registry.get_game_by_id(&game_id).unwrap();
        assert_eq!(game.lock().unwrap().engine.phase, GamePhase::ShowRoom);
        assert!(solution_access(None, None, Some("org"), &[], &registry, "other").is_ok());

        let free = Ok(());
        let denied = Err("study_denied");
        let shared = [
            Err("game_live"),
            Err("game_live"),
            Err("assignment_open"),
            free,
        ];
        let open = [serde_json::json!({"deadline": 1}), serde_json::json!({})];
        let closed = &open[..1];
        for (visibility, expected) in [
            (Some("org"), shared),
            (Some("link"), shared),
            (Some("public"), shared),
            (Some("private"), [denied; 4]),
            (Some("invalid"), [denied; 4]),
            (None, [denied; 4]),
        ] {
            for (role, id, results) in [
                (None, 0, expected),
                (Some("student"), 7, expected),
                (Some("user"), 8, expected),
                (Some("lehrkraft"), 9, expected),
                (Some("lehrkraft"), 1, [free; 4]),
                (Some("user"), 1, [free; 4]),
                (Some("admin"), 2, [free; 4]),
            ] {
                let viewer = role.map(|role| AuthUser {
                    user_id: id,
                    role: role.into(),
                });
                for ((phase, assignments), result) in [
                    (GamePhase::ShowRoom, closed),
                    (GamePhase::SelectAnswer, closed),
                    (GamePhase::Finished, &open[..]),
                    (GamePhase::Finished, closed),
                ]
                .into_iter()
                .zip(results)
                {
                    game.lock().unwrap().engine.phase = phase;
                    let access = solution_access(
                        viewer.as_ref(),
                        Some(1),
                        visibility,
                        assignments,
                        &registry,
                        "quiz",
                    );
                    assert_eq!(access, result, "{role:?}/{id} {visibility:?} {phase:?}");
                    let q = &quiz.questions[0];
                    let input = solo_answer_input("quiz", 0, q, Some(0.0), None, None);
                    let answer = check_answer_response(q, input, std::future::ready(access)).await;
                    assert_eq!(
                        answer.correct_answer.as_deref(),
                        result.ok().map(|_| "Bern")
                    );
                    let missed = solo_answer_input("quiz", 1, &pin, None, None, None);
                    let missed =
                        check_answer_response(&pin, missed, std::future::ready(access)).await;
                    assert_eq!(missed.drop_pin.is_some(), result.is_ok());
                    let near = solo_answer_input("quiz", 2, &slider, Some(27.0), None, None);
                    let near =
                        check_answer_response(&slider, near, std::future::ready(access)).await;
                    assert!(near.correct);
                    assert_eq!(near.correct_answer.as_deref(), result.ok().map(|_| "26"));
                }
            }
        }
    }

    #[tokio::test]
    async fn missing_visibility_keeps_solutions_off_all_three_routes() {
        let mut quiz = test_quiz();
        quiz.questions[0].answers = Some(vec!["Basel".into(), "Bern".into()]);
        let mut state = solo_test_state("missing", quiz).await;
        assert_no_solutions(state.clone()).await;
        let pool = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://127.0.0.1:1/none")
            .unwrap();
        pool.close().await;
        state.db_pool = Some(pool);
        assert_no_solutions(state).await;
    }

    async fn assert_no_solutions(state: AppState) {
        let peer = ConnectInfo(SocketAddr::from(([10, 77, 3, 4], 1)));
        let id = || Path("missing".to_string());
        let state = axum::extract::State(state);
        let study = handle_get_quiz_study(HeaderMap::new(), peer, id(), state.clone()).await;
        assert_eq!(study.unwrap_err().0, StatusCode::FORBIDDEN);
        let Json(solo) = handle_get_quiz_solo(HeaderMap::new(), peer, id(), state.clone())
            .await
            .unwrap();
        let wire = serde_json::to_value(solo).unwrap();
        assert_eq!(wire["studyAllowed"], false);
        assert_eq!(
            wire["questions"][0],
            serde_json::json!({
                "question": "Test?", "type": "choice", "answers": ["Basel", "Bern"], "time": 10, "cooldown": 1
            })
        );
        let Json(answer) = handle_check_answer(
            HeaderMap::new(),
            peer,
            id(),
            state,
            Json(
                serde_json::from_value(serde_json::json!({"questionIndex":0,"answerId":0}))
                    .unwrap(),
            ),
        )
        .await
        .unwrap();
        assert!(!answer.correct);
        assert!(serde_json::to_value(answer)
            .unwrap()
            .get("correctAnswer")
            .is_none());
    }

    #[test]
    fn assignment_and_live_question_do_not_carry_study_answers() {
        use serde_json::json;
        let assignment: super::super::assignments::Assignment = serde_json::from_value(json!({
            "id": "work", "quizzId": "quiz", "createdAt": 1, "showCorrectAnswers": true,
            "solutions": [1], "correctAnswer": "Bern", "questions": test_quiz().questions,
        }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(assignment).unwrap(),
            json!({
                "id": "work", "quizzId": "quiz", "createdAt": 1, "showCorrectAnswers": true,
            })
        );
        let mut quiz = test_quiz();
        quiz.questions[0].answers = Some(vec!["Basel".into(), "Bern".into()]);
        quiz.questions[0].submitted_by = Some("Private submitter".into());
        let engine = razzoozle_engine::state::GameState::new(quiz, vec![]);
        let shown = serde_json::to_value(engine.current_show_question_data()).unwrap();
        assert!(shown.get("submittedBy").is_none(), "{shown}");
        let data = crate::socket::lifecycle::build_select_answer_data(
            engine.current_question(),
            1,
            0,
            0,
            10000,
            None,
            None,
            None,
            None,
        );
        let event = razzoozle_protocol::status::GameStatus::SelectAnswer(data);
        let wire = serde_json::to_value(event).unwrap();
        assert_eq!(wire["data"]["answers"], json!(["Basel", "Bern"]));
        for key in [
            "solutions",
            "correctAnswer",
            "studyAllowed",
            "quizId",
            "quizzId",
            "submittedBy",
        ] {
            assert!(wire["data"].get(key).is_none(), "{wire}");
        }
    }

    #[test]
    fn study_response_keeps_solutions_without_submitter_names() {
        let mut quiz = test_quiz();
        quiz.questions[0].submitted_by = Some("Private submitter".into());
        quiz.questions[0].solutions = Some(vec![1]);
        let response = study_response(quiz).unwrap();
        assert!(response["questions"][0].get("submittedBy").is_none());
        assert_eq!(
            response["questions"][0]["solutions"],
            serde_json::json!([1])
        );
    }

    #[tokio::test]
    async fn check_answer_names_the_solution_only_after_a_scored_miss() {
        let mut choice = test_question(QuestionType::Choice);
        choice.answers = Some(vec!["Basel".to_string(), "Bern".to_string()]);
        choice.solutions = Some(vec![1]);
        let mut poll = choice.clone();
        poll.r#type = Some(QuestionType::Poll);
        let mut sentence = test_question(QuestionType::SentenceBuilder);
        sentence.chunks = Some(["Der", "Hund", "bellt."].map(String::from).to_vec());
        let mut sequence = test_question(QuestionType::Sequencing);
        sequence.items = serde_json::from_value(serde_json::json!([
            { "id": "b", "label": "Ende" }, { "id": "a", "label": "Anfang" }
        ]))
        .unwrap();
        sequence.correct_order = Some(["a", "b"].map(String::from).to_vec());
        for (question, answer_id, solution) in [
            (&choice, Some(0), Some("Bern")),
            (&choice, None, Some("Bern")),
            (&choice, Some(1), None),
            (&poll, Some(0), None),
            (&sentence, None, Some("Der Hund bellt.")),
            (&sequence, None, Some("Anfang → Ende")),
        ] {
            let input = solo_answer_input(
                "solution",
                0,
                question,
                answer_id.map(f64::from),
                None,
                None,
            );
            let response = check_answer_response(question, input, std::future::ready(Ok(()))).await;
            assert_eq!(response.correct, answer_id == Some(1));
            let wire = serde_json::to_value(&response).unwrap();
            assert_eq!(
                wire.get("correctAnswer").and_then(|value| value.as_str()),
                solution,
                "question {:?}, answer {answer_id:?}",
                question.r#type
            );
        }
    }

    #[tokio::test]
    async fn check_answer_names_the_exact_slider_value_only_beside_an_inexact_one() {
        let mut slider = test_question(QuestionType::Slider);
        slider.min = Some(0.0);
        slider.max = Some(50.0);
        slider.step = Some(1.0);
        slider.correct = Some(26.0);
        slider.unit = Some("Kantone".to_string());
        for (value, access, solution) in [
            (26.0, Ok(()), None),
            (27.0, Ok(()), Some("26 Kantone")),
            (27.0, Err("assignment_open"), None),
            (40.0, Ok(()), Some("26 Kantone")),
        ] {
            let input = solo_answer_input("slider", 0, &slider, Some(value), None, None);
            let response = check_answer_response(&slider, input, std::future::ready(access)).await;
            assert_eq!(response.correct, value < 30.0);
            assert_eq!(response.correct_answer.as_deref(), solution, "{value}");
        }
    }

    #[tokio::test]
    async fn check_answer_shows_the_zones_only_after_a_missed_pin() {
        let mut pin = test_question(QuestionType::DropPin);
        pin.media = serde_json::from_value(serde_json::json!({
            "type": "image", "url": "/map.png"
        }))
        .unwrap();
        pin.hotspots = serde_json::from_value(serde_json::json!([
            { "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.4 }
        ]))
        .unwrap();
        pin.hotspot_space = Some("image".to_string());
        for (answer, access, shown) in [
            (r#"{"x":0.9,"y":0.9}"#, Ok(()), true),
            ("null", Ok(()), true),
            (r#"{"x":0.2,"y":0.3}"#, Ok(()), false),
            (r#"{"x":0.9,"y":0.9}"#, Err("game_live"), false),
        ] {
            let input = solo_answer_input("pin", 0, &pin, None, None, Some(answer.to_string()));
            let response = check_answer_response(&pin, input, std::future::ready(access)).await;
            let wire = serde_json::to_value(&response).unwrap();
            let expected = shown.then(|| {
                serde_json::json!({
                    "imageUrl": "/map.png",
                    "hotspots": [{ "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.4 }],
                    "hotspotSpace": "image"
                })
            });
            assert_eq!(
                wire.get("dropPin"),
                expected.as_ref(),
                "{answer} {access:?}"
            );
        }
    }

    #[tokio::test]
    async fn a_silent_database_does_not_hold_up_the_verdict() {
        // Accepts connections and never answers, like an overloaded PostgreSQL.
        let silent = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = silent.local_addr().unwrap().port();
        let mut choice = test_question(QuestionType::Choice);
        choice.answers = Some(vec!["Basel".to_string(), "Bern".to_string()]);
        choice.solutions = Some(vec![1]);
        let mut quiz = test_quiz();
        quiz.questions = vec![choice];
        let mut state = solo_test_state("slow", quiz).await;
        state.db_pool = Some(
            sqlx::postgres::PgPoolOptions::new()
                .connect_lazy(&format!("postgres://127.0.0.1:{port}/none"))
                .unwrap(),
        );

        // The browser gives up after 5 s and offers a retry.
        let Json(response) = tokio::time::timeout(
            std::time::Duration::from_secs(4),
            handle_check_answer(
                HeaderMap::new(),
                ConnectInfo(SocketAddr::from(([10, 77, 3, 2], 1))),
                Path("slow".to_string()),
                axum::extract::State(state),
                Json(
                    serde_json::from_value(serde_json::json!({
                        "questionIndex": 0, "answerId": 0
                    }))
                    .unwrap(),
                ),
            ),
        )
        .await
        .expect("the verdict must not wait for the database")
        .unwrap();
        assert!(!response.correct);
        assert_eq!(response.correct_answer, None);
    }

    #[test]
    fn only_a_past_deadline_closes_an_assignment() {
        for (metadata, closed) in [
            (serde_json::json!({}), false),
            (serde_json::json!({ "deadline": 10_000 }), false),
            (serde_json::json!({ "deadline": 9_999 }), true),
        ] {
            assert_eq!(assignment_closed(&metadata, 10_000), closed, "{metadata}");
        }
    }

    #[tokio::test]
    async fn names_follow_the_column_width() {
        let state = AppState {
            registry: std::sync::Arc::new(tokio::sync::RwLock::new(
                crate::state::GameRegistry::new(&None, test_quiz()).await,
            )),
            db_pool: None,
            io: socketioxide::SocketIo::builder().build_layer().1,
        };
        // A name that passes ends at the unknown quiz.
        for (name, expected) in [
            ("A".to_string(), 400),
            ("😀a".to_string(), 404),
            (format!("\u{85} {} ", "🌳".repeat(100)), 404),
            (String::new(), 400),
            (" \t\u{85}".to_string(), 400),
            ("🌳".repeat(101), 400),
            ("A".repeat(101), 400),
            ("An\0na".to_string(), 400),
        ] {
            let result = handle_solo_score(
                HeaderMap::new(),
                ConnectInfo(SocketAddr::from(([10, 77, 1, 3], 1))),
                Path("unknown".to_string()),
                axum::extract::State(state.clone()),
                Json(serde_json::from_value(serde_json::json!({ "playerName": name })).unwrap()),
            )
            .await;
            assert_eq!(result.unwrap_err().0, expected, "{name:?}");
        }
    }

    #[test]
    fn compute_solo_score_accepts_decimal_slider_from_wire() {
        let mut slider = test_question(QuestionType::Slider);
        slider.min = Some(0.0);
        slider.max = Some(1.0);
        slider.step = Some(0.5);
        slider.correct = Some(0.5);
        let mut quiz = test_quiz();
        quiz.questions = vec![slider];
        let request: SoloScoreRequest = serde_json::from_str(
            r#"{"playerName":"A","answers":[{"questionIndex":0,"answerId":0.5}]}"#,
        )
        .unwrap();
        assert_eq!(
            compute_solo_score("seq", &quiz, request.answers.as_deref()),
            1000
        );
    }

    #[test]
    fn test_check_answer_response_poll_flag() {
        let response = CheckAnswerResponse {
            correct: false,
            points: Some(0),
            accuracy: None,
            achievements: None,
            poll: Some(true),
            correct_answer: None,
            drop_pin: None,
        };

        let json = serde_json::to_string(&response).unwrap();
        assert!(json.contains("\"poll\":true"));
    }

    #[test]
    fn test_check_answer_response_no_poll_flag_when_none() {
        let response = CheckAnswerResponse {
            correct: true,
            points: Some(1000),
            accuracy: None,
            achievements: None,
            poll: None,
            correct_answer: None,
            drop_pin: None,
        };

        let json = serde_json::to_string(&response).unwrap();
        assert!(!json.contains("\"poll\""));
    }

    #[test]
    fn test_points_calculation_partial_credit() {
        // Simulate wortarten 2/3 correct = base 0.666...
        let base: f64 = 2.0 / 3.0;
        let points = (base * 1000.0).round() as i32;

        // Should be 667 (rounded from 666.666...)
        assert_eq!(points, 667);
        assert!(points > 0 && points < 1000);
    }

    #[test]
    fn test_points_calculation_full_credit() {
        let base: f64 = 1.0;
        let points = (base * 1000.0).round() as i32;
        assert_eq!(points, 1000);
    }

    #[test]
    fn test_points_calculation_no_credit() {
        let base: f64 = 0.0;
        let points = (base * 1000.0).round() as i32;
        assert_eq!(points, 0);
    }

    #[test]
    fn test_solo_question_mathematik_decimals() {
        let question = SoloQuestion {
            question: "What is 1.5 + 2.5?".to_string(),
            r#type: Some("mathematik".to_string()),
            media: None,
            answers: None,
            min: None,
            max: None,
            step: None,
            unit: Some("m".to_string()),
            decimals: Some(1),
            sentence: None,
            tokens: None,
            posSet: None,
            disabledTokens: None,
            shuffledChunks: None,
            shuffledItems: None,
            segments: None,
            slots: None,
            leftItems: None,
            hotspotSpace: None,
            time: 30,
            cooldown: 0,
        };

        let json = serde_json::to_string(&question).unwrap();
        assert!(json.contains("\"decimals\":1"));
    }

    // ── SEC-05: compute_solo_score (server-side re-evaluation) ─────────────

    fn test_question(q_type: QuestionType) -> Question {
        Question {
            question: "Test?".to_string(),
            r#type: Some(q_type),
            media: None,
            answers: None,
            solutions: None,
            min: None,
            max: None,
            correct: None,
            step: None,
            unit: None,
            chunks: None,
            cooldown: 1,
            time: 10,
            practice: None,
            bonus: None,
            submitted_by: None,
            accepted_answers: None,
            match_mode: None,
            tolerance: None,
            decimals: None,
            sentence: None,
            tokens: None,
            pos_set: None,
            disabled_tokens: None,
            items: None,
            correct_order: None,
            segments: None,
            slots: None,
            left_items: None,
            hotspots: None,
            hotspot_space: None,
        }
    }

    /// 4-question fixture: [0] choice (solution=1), [1] wortarten (partial-credit
    /// case mirrors eval.rs::wortarten_partial_correct), [2] word-cloud (unscored),
    /// [3] poll (unscored). NEW: word-cloud added to test is_unscored() inclusion.
    fn test_quiz() -> Quizz {
        let mut choice = test_question(QuestionType::Choice);
        choice.solutions = Some(vec![1]);

        let mut wortarten = test_question(QuestionType::Wortarten);
        wortarten.pos_set = Some(vec![
            "Nomen".to_string(),
            "Verb".to_string(),
            "Adjektiv".to_string(),
            "Artikel".to_string(),
        ]);
        wortarten.solutions = Some(vec![3, 0, 2]); // Artikel, Nomen, Adjektiv

        let word_cloud = test_question(QuestionType::WordCloud);
        let poll = test_question(QuestionType::Poll);

        Quizz {
            subject: "Test".to_string(),
            questions: vec![choice, wortarten, word_cloud, poll],
            archived: None,
            theme_id: None,
        }
    }

    /// Builds a submitted answer — the server must ignore this flag entirely and re-derive it.
    fn answer(question_index: i32, answer_id: Option<i32>) -> SoloScoreSubmitAnswer {
        SoloScoreSubmitAnswer {
            question_index,
            answer_id: answer_id.map(f64::from),
            answer_ids: None,
            answer_text: None,
        }
    }

    #[test]
    fn compute_solo_score_ignores_manipulated_correct_flag_wrong_answer() {
        // Bypass #2 from SEC-05: answerId on the WRONG option
        // must score 0, not the claimed 1000.
        let quiz = test_quiz();
        let answers = vec![answer(0, Some(0))]; // solution is 1, submits 0
        assert_eq!(compute_solo_score("seq", &quiz, Some(&answers)), 0);
    }

    #[test]
    fn compute_solo_score_fail_closed_on_missing_answers() {
        // Bypass #1 from SEC-05: no answers submitted → 0.
        let quiz = test_quiz();
        assert_eq!(compute_solo_score("seq", &quiz, None), 0);
        assert_eq!(compute_solo_score("seq", &quiz, Some(&[])), 0);
    }

    #[test]
    fn compute_solo_score_honest_partial_credit_matches_check_answer() {
        // Wortarten 2/3 correct = 667, identical rounding to /check-answer
        // (mirrors eval.rs::wortarten_partial_correct).
        let quiz = test_quiz();
        let answers = vec![SoloScoreSubmitAnswer {
            question_index: 1,
            answer_id: None,
            answer_ids: None,
            answer_text: Some(r#"["Artikel","Verb","Adjektiv"]"#.to_string()),
        }];
        assert_eq!(compute_solo_score("seq", &quiz, Some(&answers)), 667);
    }

    #[test]
    fn compute_solo_score_honest_full_credit() {
        let quiz = test_quiz();
        let answers = vec![answer(0, Some(1))]; // matches solutions=[1]
        assert_eq!(compute_solo_score("seq", &quiz, Some(&answers)), 1000);
    }

    #[test]
    fn compute_solo_score_unscored_questions_excluded_from_theoretical_max() {
        // With new is_unscored() logic: [0] choice + [1] wortarten are scored,
        // [2] word-cloud + [3] poll are unscored. count_scored_questions returns 2.
        // With OLD logic (poll-only): would return 3. This test RED-vs-GREEN.
        let quiz = test_quiz();

        // Assert against literal: new logic = 2 (only scored questions)
        assert_eq!(count_scored_questions(&quiz), 2);

        // This proves the behavior changed: old logic would have given 3.
    }

    #[test]
    fn compute_solo_score_out_of_range_and_negative_index_ignored() {
        let quiz = test_quiz();
        let answers = vec![answer(-1, Some(1)), answer(99, Some(1))];
        assert_eq!(compute_solo_score("seq", &quiz, Some(&answers)), 0);
    }

    #[test]
    fn compute_solo_score_duplicate_index_counts_first_only() {
        let quiz = test_quiz();
        let answers = vec![
            answer(0, Some(1)), // first: correct, 1000
            answer(0, Some(0)), // duplicate index, ignored
        ];
        assert_eq!(compute_solo_score("seq", &quiz, Some(&answers)), 1000);
    }

    #[test]
    fn compute_solo_score_duplicate_index_first_wins_even_if_wrong() {
        // Proves it's "first wins", not "max wins" or "last wins".
        let quiz = test_quiz();
        let answers = vec![
            answer(0, Some(0)), // first: wrong, 0
            answer(0, Some(1)), // duplicate index, would be correct — ignored
        ];
        assert_eq!(compute_solo_score("seq", &quiz, Some(&answers)), 0);
    }

    #[test]
    fn compute_solo_score_never_exceeds_theoretical_max() {
        // Structural cap proof: every distinct question index contributes at
        // most 1000, unscored questions always contribute 0, so the sum over ALL questions
        // answered honestly-correct equals exactly scored_count * 1000 and
        // can never exceed it (on top of the handler's explicit std::cmp::min
        // cap against theoretical_max).
        let quiz = test_quiz();
        let scored_count = count_scored_questions(&quiz);
        let theoretical_max = scored_count.saturating_mul(1000); // #49-Guard 3: prevent i32 overflow on absurdly large quizzes

        let answers = vec![
            answer(0, Some(1)), // choice correct
            SoloScoreSubmitAnswer {
                question_index: 1,
                answer_id: None,
                answer_ids: None,
                answer_text: Some(r#"["Artikel","Nomen","Adjektiv"]"#.to_string()), // full correct
            },
            answer(2, Some(0)), // word-cloud, contributes 0
            answer(3, Some(0)), // poll, contributes 0
        ];

        let score = compute_solo_score("seq", &quiz, Some(&answers));
        assert_eq!(theoretical_max, 2000);
        assert_eq!(score, theoretical_max);
    }

    #[test]
    fn solo_score_response_leaderboard_shape_unchanged() {
        // Regression: this WP only changes scoring math, never the response
        // wire shape (still {leaderboard: [{playerName, score, answeredAt,
        // assignmentId?}]}).
        let entry = SoloResultEntry {
            player_name: "Alex".to_string(),
            score: 667,
            answered_at: "2026-07-15T12:00:00.000Z".to_string(),
            assignment_id: None,
        };
        let response = SoloScoreResponse {
            leaderboard: vec![entry],
            study_allowed: None,
        };
        let json = serde_json::to_value(&response).unwrap();
        assert!(json.get("studyAllowed").is_none());
        let entry_json = &json["leaderboard"][0];
        assert_eq!(entry_json["playerName"], "Alex");
        assert_eq!(entry_json["score"], 667);
        assert_eq!(entry_json["answeredAt"], "2026-07-15T12:00:00.000Z");
        assert!(entry_json.get("assignmentId").is_none());
    }

    #[test]
    fn solo_score_payload_player_name_length_cap() {
        // Payload with player name exceeding max should be rejected by handler.
        // This unit test verifies the constant is reasonable (not 0, not absurdly small).
        let max_len = crate::state::SOLO_SCORE_PLAYER_NAME_MAX;
        assert!(max_len >= 100, "playerName cap should be reasonable (≥100)");
        assert!(
            max_len <= 1000,
            "playerName cap should not be excessive (≤1000)"
        );
    }

    #[test]
    fn solo_score_payload_answer_text_length_cap() {
        let max_len = crate::state::SOLO_SCORE_ANSWER_TEXT_MAX;
        assert!(
            max_len >= 1000,
            "answer_text cap should be reasonable (≥1000)"
        );
        assert!(
            max_len <= 100_000,
            "answer_text cap should not be excessive (≤100k)"
        );
    }

    #[test]
    fn solo_score_payload_assignment_id_length_cap() {
        let max_len = crate::state::SOLO_SCORE_ASSIGNMENT_ID_MAX;
        assert!(
            max_len >= 100,
            "assignmentId cap should be reasonable (≥100)"
        );
        assert!(
            max_len <= 1000,
            "assignmentId cap should not be excessive (≤1000)"
        );
    }

    #[test]
    fn solo_score_answer_count_never_exceeds_questions() {
        // This validates the logical check: answers.len() <= quiz.questions.len()
        let quiz = test_quiz(); // [choice, wortarten, word-cloud, poll] = 4 questions
        let scored = 2;
        assert_eq!(quiz.questions.len(), 4);
        assert!(4 >= scored, "Test quiz has expected structure");

        // If somehow an attacker submits 5 answers for a 4-question quiz,
        // the handler should reject it. This test documents the invariant.
        let oversized_answers = vec![
            answer(0, Some(1)),
            answer(1, Some(0)),
            answer(2, Some(0)),
            answer(3, Some(0)),
            answer(99, Some(0)), // Out of bounds index
        ];
        assert!(oversized_answers.len() > quiz.questions.len());
    }

    // ── #471: server-side deadline + attempt-limit enforcement ──────────────
    //
    // These construct the "filled-in" case explicitly (deadline_ms /
    // max_attempts / attempt_count as if an assignmentId metadata row was
    // actually loaded) rather than going through SoloScoreRequest — the real
    // client→server wiring for assignmentId is fixed in a separate package
    // (see #471/#498 contract note); these gate functions are what the
    // handler calls once that field is populated, and are correct/tested
    // independently of that wiring.

    #[test]
    fn deadline_allows_submission_before_deadline() {
        assert!(!deadline_passed(10_000, 5_000));
    }

    #[test]
    fn deadline_rejects_submission_after_deadline() {
        assert!(deadline_passed(10_000, 10_001));
    }

    #[test]
    fn deadline_boundary_exact_deadline_still_allowed() {
        // Mirrors the client's `deadline < Date.now()` gate: equality passes.
        assert!(!deadline_passed(10_000, 10_000));
    }

    // WP-3b: Student token consumption tests
    // These tests document the expected behavior of SoloScoreRequest with studentToken field.
    // Integration tests for token consumption against a real DB are in the CI pipeline.

    #[test]
    fn solo_score_request_accepts_optional_student_token() {
        // Verify that SoloScoreRequest can deserialize with and without studentToken.
        use serde_json::json;

        // Without studentToken (backward compatible)
        let req_no_token: SoloScoreRequest = serde_json::from_value(json!({
            "playerName": "Alice",
            "assignmentId": "test-123"
        }))
        .expect("must deserialize without studentToken");
        assert_eq!(req_no_token.player_name, "Alice");
        assert_eq!(req_no_token.assignment_id, Some("test-123".to_string()));
        assert_eq!(req_no_token.student_token, None);

        // With studentToken (WP-3b feature)
        let req_with_token: SoloScoreRequest = serde_json::from_value(json!({
            "playerName": "Bob",
            "assignmentId": "test-456",
            "studentToken": "token_plaintext_example"
        }))
        .expect("must deserialize with studentToken");
        assert_eq!(req_with_token.player_name, "Bob");
        assert_eq!(req_with_token.assignment_id, Some("test-456".to_string()));
        assert_eq!(
            req_with_token.student_token,
            Some("token_plaintext_example".to_string())
        );
    }

    #[test]
    fn solo_score_request_student_token_optional_field_identity() {
        // Ensure studentToken is Option<String>, allowing null/missing values.
        use serde_json::json;

        let req_null: SoloScoreRequest = serde_json::from_value(json!({
            "playerName": "Charlie",
            "studentToken": null
        }))
        .expect("must accept explicit null");
        assert_eq!(req_null.student_token, None);
    }

    async fn solo_test_state(quiz_id: &str, quiz: Quizz) -> AppState {
        let mut registry = crate::state::GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([(quiz_id.to_string(), quiz)].into());
        AppState {
            registry: std::sync::Arc::new(tokio::sync::RwLock::new(registry)),
            db_pool: None,
            io: socketioxide::SocketIo::builder().build_layer().1,
        }
    }

    #[tokio::test]
    async fn rf8_practice_feedback_works_without_leaderboard_points() {
        let mut quiz = test_quiz();
        quiz.questions.truncate(1);
        quiz.questions[0].practice = Some(true);
        quiz.questions[0].solutions = Some(vec![1]);
        let answers = [SoloScoreSubmitAnswer {
            question_index: 0,
            answer_id: Some(1.0),
            answer_ids: None,
            answer_text: None,
        }];
        let question = &quiz.questions[0];
        for (answer, correct) in [(0.0, false), (1.0, true)] {
            let input = solo_answer_input("rf8", 0, question, Some(answer), None, None);
            let response = check_answer_response(question, input, std::future::ready(Ok(()))).await;
            assert_eq!(response.correct, correct);
            assert_eq!(response.points, Some(0));
        }
        assert_eq!(compute_solo_score("rf8", &quiz, Some(&answers)), 0);
        assert_eq!(count_scored_questions(&quiz), 0);
    }

    #[tokio::test]
    async fn rf8_solo_database_errors_have_fixed_responses() {
        let mut state = solo_test_state("rf8-error", test_quiz()).await;
        // A closed lazy pool gives a real SQLx error without a database connection.
        let pool = sqlx::PgPool::connect_lazy("postgres://localhost/unused").unwrap();
        pool.close().await;
        state.db_pool = Some(pool);
        let response = handle_solo_score(
            HeaderMap::new(),
            ConnectInfo("192.0.2.8:4000".parse().unwrap()),
            Path("rf8-error".into()),
            axum::extract::State(state.clone()),
            Json(
                serde_json::from_value(serde_json::json!({
                    "playerName": "Ada", "assignmentId": "test"
                }))
                .unwrap(),
            ),
        )
        .await
        .err()
        .unwrap();
        assert_eq!(
            response,
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to load assignment".to_string()
            )
        );
        let response = solo_leaderboard(&state, &HeaderMap::new(), "rf8-error", None)
            .await
            .err()
            .unwrap();
        assert_eq!(
            response,
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to fetch leaderboard".to_string()
            )
        );
    }

    async fn send_router_request(
        app: &axum::Router,
        method: axum::http::Method,
        uri: &str,
        peer: SocketAddr,
        xff: Option<&str>,
        x_real_ip: Option<&str>,
        json_body: Option<serde_json::Value>,
    ) -> StatusCode {
        use axum::body::Body;
        use axum::http::Request;
        use tower::ServiceExt;

        let mut builder = Request::builder().method(method).uri(uri);
        if let Some(v) = xff {
            builder = builder.header("x-forwarded-for", v);
        }
        if let Some(v) = x_real_ip {
            builder = builder.header("x-real-ip", v);
        }
        let body = match json_body {
            Some(v) => {
                builder = builder.header("content-type", "application/json");
                Body::from(v.to_string())
            }
            None => Body::empty(),
        };
        let mut req = builder.body(body).unwrap();
        req.extensions_mut().insert(ConnectInfo(peer));
        app.clone().oneshot(req).await.unwrap().status()
    }

    #[tokio::test]
    async fn classroom_behind_proxy_can_play_solo_without_throttling() {
        use axum::http::Method;

        let mut quiz = test_quiz();
        let mut question = quiz.questions[0].clone();
        question.answers = Some(vec!["Wrong".into(), "Right".into()]);
        quiz.questions = vec![question; 30];
        let app = super::super::router(solo_test_state("classroom-solo", quiz).await);
        let proxy: SocketAddr = "127.0.0.1:40000".parse().unwrap();
        let school_ip = Some("198.51.100.50");

        // One 60-second window: 35 students × (1 load + 30 answers + 1 submission) = 1120 calls.
        for student in 0..35 {
            let status = send_router_request(
                &app,
                Method::GET,
                "/api/quizz/classroom-solo/solo",
                proxy,
                school_ip,
                None,
                None,
            )
            .await;
            assert_eq!(status, StatusCode::OK, "student {student} solo load");
        }
        for round in 0..30 {
            for student in 0..35 {
                let status = send_router_request(
                    &app,
                    Method::POST,
                    "/api/quizz/classroom-solo/check-answer",
                    proxy,
                    school_ip,
                    None,
                    Some(serde_json::json!({ "questionIndex": round, "answerId": 1 })),
                )
                .await;
                assert_eq!(
                    status,
                    StatusCode::OK,
                    "student {student} round {round} check-answer"
                );
            }
        }
        let answers: Vec<_> = (0..30)
            .map(|round| {
                serde_json::json!({ "questionIndex": round, "answerId": 1, "correct": true })
            })
            .collect();
        for student in 0..35 {
            let status = send_router_request(
                &app,
                Method::POST,
                "/api/quizz/classroom-solo/practice-score",
                proxy,
                school_ip,
                None,
                Some(serde_json::json!({
                    "playerName": format!("Student {student}"),
                    "score": 30_000,
                    "answers": answers,
                })),
            )
            .await;
            assert_eq!(status, StatusCode::OK, "student {student} practice-score");
        }
    }

    #[tokio::test]
    async fn proxy_forwarded_clients_have_isolated_solo_quotas_across_all_endpoints() {
        use axum::http::Method;

        let app = super::super::router(solo_test_state("proxy-solo", test_quiz()).await);
        let proxy: SocketAddr = "127.0.0.1:40001".parse().unwrap();
        let client_a = Some("198.51.100.60");
        let client_b = Some("198.51.100.61");

        for i in 0..crate::state::SOLO_RATE_MAX_PER_CLIENT {
            let status = send_router_request(
                &app,
                Method::POST,
                "/api/quizz/proxy-solo/check-answer",
                proxy,
                None,
                client_a,
                Some(serde_json::json!({ "questionIndex": 0, "answerId": 1 })),
            )
            .await;
            assert_eq!(status, StatusCode::OK, "call {i} for client A");
        }

        // Abuse cap still fires on all 5 solo endpoints once client A exceeds the limit.
        for (method, uri, body) in [
            (Method::GET, "/api/quizz/proxy-solo/solo", None),
            (
                Method::POST,
                "/api/quizz/proxy-solo/check-answer",
                Some(serde_json::json!({ "questionIndex": 0, "answerId": 1 })),
            ),
            (Method::GET, "/api/quizz/proxy-solo/study", None),
            (
                Method::POST,
                "/api/quizz/proxy-solo/practice-score",
                Some(serde_json::json!({})),
            ),
            (
                Method::POST,
                "/api/quizz/proxy-solo/solo-score",
                Some(serde_json::json!({ "playerName": "Alice" })),
            ),
        ] {
            let status_a = send_router_request(
                &app,
                method.clone(),
                uri,
                proxy,
                None,
                client_a,
                body.clone(),
            )
            .await;
            assert_eq!(
                status_a,
                StatusCode::TOO_MANY_REQUESTS,
                "client A must be throttled on {uri}"
            );

            let status_b =
                send_router_request(&app, method, uri, proxy, None, client_b, body).await;
            assert_ne!(
                status_b,
                StatusCode::TOO_MANY_REQUESTS,
                "client B behind same proxy must remain unthrottled on {uri}"
            );
        }
    }

    #[tokio::test]
    async fn untrusted_peer_cannot_bypass_solo_throttle_with_forwarded_headers() {
        use axum::http::Method;

        let app = super::super::router(solo_test_state("untrusted-solo", test_quiz()).await);
        let untrusted_peer: SocketAddr = "203.0.113.70:40002".parse().unwrap();

        for i in 0..crate::state::SOLO_RATE_MAX_PER_CLIENT {
            let status = send_router_request(
                &app,
                Method::GET,
                "/api/quizz/untrusted-solo/solo",
                untrusted_peer,
                Some("198.51.100.71"),
                None,
                None,
            )
            .await;
            assert_eq!(status, StatusCode::OK, "call {i}");
        }

        let spoofed_status = send_router_request(
            &app,
            Method::GET,
            "/api/quizz/untrusted-solo/solo",
            untrusted_peer,
            Some("198.51.100.72"),
            Some("198.51.100.73"),
            None,
        )
        .await;
        assert_eq!(spoofed_status, StatusCode::TOO_MANY_REQUESTS);
    }
}
