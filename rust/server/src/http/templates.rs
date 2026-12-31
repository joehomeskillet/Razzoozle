//! Quiz template library — file-backed under config/templates/*.json

mod bundled;
#[cfg(test)]
mod bundled_tests;

pub(crate) use bundled::deliver_bundled_templates;

use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    Json,
};
use razzoozle_protocol::media_usage::MediaUsageEntry;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use super::{AppState, RATE_LIMITER};
use crate::db;
use crate::state::safe_asset_id;

// The server owns the template directory. Serialize revision checks and renames.
static TEMPLATE_WRITES: Mutex<()> = Mutex::new(());

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TemplateMeta {
    pub id: String,
    pub category: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(rename = "questionCount")]
    pub question_count: usize,
    #[serde(rename = "canUse")]
    pub can_use: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    /// File time in milliseconds; tells templates of the same name apart.
    #[serde(rename = "updatedAt", skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<u64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TemplateFull {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
    pub id: String,
    pub category: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(rename = "questionCount")]
    pub question_count: usize,
    pub questions: Vec<Value>,
    #[serde(skip)]
    revision: String,
}

#[derive(Debug, Deserialize)]
pub struct TemplateWriteBody {
    #[serde(default, deserialize_with = "cover_update")]
    pub cover: Option<Option<String>>,
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub questions: Vec<Value>,
}

#[derive(Debug, Deserialize)]
pub struct TemplateCreateBody {
    pub cover: Option<String>,
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub questions: Vec<Value>,
    #[serde(rename = "fromQuizId")]
    #[serde(default)]
    pub from_quiz_id: Option<String>,
}

// Distinguish a cached editor (absent) from an explicit reset (null).
fn cover_update<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d).map(Some)
}

fn invalid_cover(key: &'static str) -> (StatusCode, String) {
    (StatusCode::BAD_REQUEST, key.to_owned())
}

fn templates_dir() -> PathBuf {
    if let Some(config) = std::env::var_os("CONFIG_PATH") {
        return PathBuf::from(config).join("templates");
    }
    for c in [
        PathBuf::from("config/templates"),
        PathBuf::from("../config/templates"),
        PathBuf::from("../../config/templates"),
    ] {
        if c.is_dir() {
            return c;
        }
    }
    PathBuf::from("config/templates")
}

fn load_template_file(path: &std::path::Path) -> Option<(Value, String)> {
    let raw = fs::read_to_string(path).ok()?;
    Some((serde_json::from_str(&raw).ok()?, raw))
}

fn modified_millis(path: &std::path::Path) -> Option<u64> {
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    let since = modified.duration_since(std::time::UNIX_EPOCH).ok()?;
    u64::try_from(since.as_millis()).ok()
}

fn template_revision(content: &[u8]) -> String {
    format!("\"{:x}\"", Sha256::digest(content))
}

fn template_response(template: TemplateFull) -> (HeaderMap, Json<TemplateFull>) {
    let mut headers = HeaderMap::new();
    headers.insert(
        header::ETAG,
        HeaderValue::from_str(&template.revision).unwrap(),
    );
    (headers, Json(template))
}

/// Generate a safe template filename stem.
fn slugify_id(name: &str) -> String {
    let slug = db::quiz_slug(name, 50);
    if safe_asset_id(&slug).is_ok() {
        slug
    } else {
        format!("quiz-{slug}")
    }
}

/// Find next available template ID by checking for collisions on disk.
fn next_template_id(dir: &std::path::Path, base: &str) -> String {
    let mut attempt = base.to_string();
    let mut counter = 1;

    while dir.join(format!("{}.json", attempt)).exists() {
        attempt = format!("{}-{}", base, counter);
        counter += 1;
    }

    attempt
}

pub async fn handle_list_templates(headers: HeaderMap) -> (HeaderMap, Json<Vec<TemplateMeta>>) {
    let include_revisions = headers.contains_key("x-template-revisions");
    let mut response_headers = HeaderMap::new();
    response_headers.insert(
        header::VARY,
        HeaderValue::from_static("x-template-revisions"),
    );
    (
        response_headers,
        Json(list_templates_in_dir(&templates_dir(), include_revisions)),
    )
}

fn list_templates_in_dir(dir: &std::path::Path, include_revisions: bool) -> Vec<TemplateMeta> {
    let mut out = Vec::new();
    if let Ok(rd) = fs::read_dir(dir) {
        for ent in rd.flatten() {
            let path = ent.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Some((v, raw)) = load_template_file(&path) {
                let questions = v.get("questions").and_then(|q| q.as_array());
                out.push(TemplateMeta {
                    updated_at: modified_millis(&path),
                    revision: include_revisions.then(|| template_revision(raw.as_bytes())),
                    id: v
                        .get("id")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                    category: v
                        .get("category")
                        .and_then(|x| x.as_str())
                        .unwrap_or("custom")
                        .to_string(),
                    name: v
                        .get("name")
                        .and_then(|x| x.as_str())
                        .unwrap_or("Template")
                        .to_string(),
                    description: v
                        .get("description")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                    tags: v
                        .get("tags")
                        .and_then(|x| x.as_array())
                        .map(|a| {
                            a.iter()
                                .filter_map(|t| t.as_str().map(String::from))
                                .collect()
                        })
                        .unwrap_or_default(),
                    question_count: questions.map(|a| a.len()).unwrap_or(0),
                    can_use: questions.is_some_and(|questions| {
                        !questions.is_empty()
                            && questions
                                .iter()
                                .all(|q| crate::socket::validation::validate_question(q).is_ok())
                    }),
                });
            }
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

/// Every medium a stored template names, once per question and cover. Templates have
/// no owner: whoever manages quizzes may read them. An unreadable file is skipped.
pub(crate) fn template_media_usage() -> Vec<(String, MediaUsageEntry)> {
    template_media_usage_in_dir(&templates_dir())
}

fn template_media_usage_in_dir(dir: &std::path::Path) -> Vec<(String, MediaUsageEntry)> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut paths = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .collect::<Vec<_>>();
    paths.sort();
    let mut usage = Vec::new();
    for (template, _) in paths.iter().filter_map(|path| load_template_file(path)) {
        let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
        let entry = |index: usize, label: String| MediaUsageEntry {
            quiz_id: text(&template["id"]),
            quiz_title: text(&template["name"]),
            question_index: index as u32,
            question_label: label,
        };
        // The cover belongs to no question: an empty label.
        let cover = text(&template["cover"]);
        if cover.starts_with("/media/") {
            usage.push((cover, entry(0, String::new())));
        }
        let questions = template["questions"].as_array();
        for (index, question) in questions.into_iter().flatten().enumerate() {
            if let Some(url) = question["media"]["url"].as_str() {
                let label = text(&question["question"]).chars().take(80).collect();
                usage.push((url.to_owned(), entry(index, label)));
            }
        }
    }
    usage
}

pub async fn handle_get_template(
    Path(id): Path<String>,
) -> Result<(HeaderMap, Json<TemplateFull>), (StatusCode, String)> {
    get_template_in_dir(&templates_dir(), &id).map(template_response)
}

fn get_template_in_dir(
    dir: &std::path::Path,
    id: &str,
) -> Result<TemplateFull, (StatusCode, String)> {
    safe_asset_id(id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let path = dir.join(format!("{}.json", id));
    let (v, raw) = load_template_file(&path)
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Template not found".to_string()))?;

    let mut questions = v
        .get("questions")
        .and_then(|q| q.as_array())
        .cloned()
        .unwrap_or_default();
    strip_submitters(&mut questions);

    let full = TemplateFull {
        revision: template_revision(raw.as_bytes()),
        cover: v.get("cover").and_then(Value::as_str).map(str::to_owned),
        id: v
            .get("id")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        category: v
            .get("category")
            .and_then(|x| x.as_str())
            .unwrap_or("custom")
            .to_string(),
        name: v
            .get("name")
            .and_then(|x| x.as_str())
            .unwrap_or("Template")
            .to_string(),
        description: v
            .get("description")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        tags: v
            .get("tags")
            .and_then(|x| x.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|t| t.as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default(),
        question_count: questions.len(),
        questions,
    };
    Ok(full)
}

pub async fn handle_create_template(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(body): Json<TemplateCreateBody>,
) -> Result<(StatusCode, Json<TemplateFull>), (StatusCode, String)> {
    // Admin-gate
    crate::auth::ensure_admin_user(&headers, &state.db_pool)
        .await
        .ok_or_else(|| (StatusCode::FORBIDDEN, "Admin access required".to_string()))?;

    // Determine questions: from fromQuizId or from body
    let (questions, cover) = if let Some(quiz_id) = body.from_quiz_id {
        safe_asset_id(&quiz_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
        let registry = state.registry.read().await;
        let quiz = registry
            .quizzes
            .get(&quiz_id)
            .ok_or_else(|| (StatusCode::NOT_FOUND, format!("Quiz {} not found", quiz_id)))?;
        let questions = serde_json::to_value(&quiz.questions)
            .unwrap_or(Value::Array(vec![]))
            .as_array()
            .cloned()
            .unwrap_or_default();
        let cover = crate::socket::validation::cover_for_copy(quiz.cover.as_deref())
            .map_err(invalid_cover)?;
        (questions, cover.map(str::to_owned))
    } else {
        (body.questions, body.cover)
    };

    let dir = templates_dir();
    create_template_in_dir(
        &dir,
        TemplateWriteBody {
            cover: Some(cover),
            name: body.name,
            category: body.category,
            description: body.description,
            tags: body.tags,
            questions,
        },
    )
}

fn validate_template_questions(
    questions: &mut [Value],
    validate: fn(&mut Value) -> Result<(), &'static str>,
) -> Result<(), (StatusCode, String)> {
    for q in questions.iter_mut() {
        validate(q).map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    }
    Ok(())
}

fn strip_submitters(questions: &mut [Value]) {
    for question in questions.iter_mut().filter_map(Value::as_object_mut) {
        question.remove("submittedBy");
    }
}

/// Validated, normalized questions of a stored template, ready to persist as a quiz.
fn quiz_questions_from_template(template: &Value) -> Result<Value, (StatusCode, String)> {
    let mut questions = template
        .get("questions")
        .and_then(|q| q.as_array())
        .cloned()
        .unwrap_or_default();
    if questions.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "errors:quizz.noQuestions".to_string(),
        ));
    }
    validate_template_questions(
        &mut questions,
        crate::socket::validation::normalize_question_for_read,
    )?;
    strip_submitters(&mut questions);
    Ok(Value::Array(questions))
}

fn create_template_in_dir(
    dir: &std::path::Path,
    mut body: TemplateWriteBody,
) -> Result<(StatusCode, Json<TemplateFull>), (StatusCode, String)> {
    validate_template_questions(
        &mut body.questions,
        crate::socket::validation::validate_and_normalize_question,
    )?;
    strip_submitters(&mut body.questions);

    // Generate ID from name
    if body.name.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "errors:quizz.subjectEmpty".to_string(),
        ));
    }
    let base_id = slugify_id(&body.name);
    let _write = TEMPLATE_WRITES
        .lock()
        .map_err(|e| super::internal_error("Failed to lock template library", e))?;
    let id = next_template_id(dir, &base_id);

    // Build template object
    let cover = body.cover.flatten();
    let mut template = serde_json::json!({
        "id": id,
        "category": body.category,
        "name": body.name,
        "description": body.description,
        "tags": body.tags,
        "questions": body.questions,
    });
    if let Some(value) = cover.as_deref() {
        crate::socket::validation::validate_cover(value).map_err(invalid_cover)?;
        template["cover"] = value.into();
    }

    // Atomic write: tmp + rename
    fs::create_dir_all(dir)
        .map_err(|e| super::internal_error("Failed to create templates directory", e))?;

    let tmp_path = dir.join(format!("{}.json.tmp", id));
    let final_path = dir.join(format!("{}.json", id));

    let json_str = serde_json::to_string_pretty(&template)
        .map_err(|e| super::internal_error("Failed to serialize template", e))?;

    fs::write(&tmp_path, &json_str)
        .map_err(|e| super::internal_error("Failed to write template", e))?;

    fs::rename(&tmp_path, &final_path)
        .map_err(|e| super::internal_error("Failed to rename template file", e))?;

    let full = TemplateFull {
        revision: template_revision(json_str.as_bytes()),
        cover,
        id,
        category: body.category,
        name: body.name,
        description: body.description,
        tags: body.tags,
        question_count: body.questions.len(),
        questions: body.questions,
    };

    Ok((StatusCode::CREATED, Json(full)))
}

pub async fn handle_update_template(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(_state): State<AppState>,
    Json(body): Json<TemplateWriteBody>,
) -> Result<(HeaderMap, Json<TemplateFull>), (StatusCode, String)> {
    // Admin-gate
    crate::auth::ensure_admin_user(&headers, &_state.db_pool)
        .await
        .ok_or_else(|| (StatusCode::FORBIDDEN, "Admin access required".to_string()))?;

    safe_asset_id(&id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let dir = templates_dir();
    update_template_in_dir(&dir, id, body, headers.get(header::IF_MATCH)).map(template_response)
}

fn update_template_in_dir(
    dir: &std::path::Path,
    id: String,
    mut body: TemplateWriteBody,
    if_match: Option<&HeaderValue>,
) -> Result<TemplateFull, (StatusCode, String)> {
    let path = dir.join(format!("{}.json", id));
    let _write = TEMPLATE_WRITES
        .lock()
        .map_err(|e| super::internal_error("Failed to lock template library", e))?;

    // Check that the template exists
    if !path.exists() {
        return Err((StatusCode::NOT_FOUND, "Template not found".to_string()));
    }
    let keep_cover = body.cover.is_none();
    let mut cover = body.cover.flatten();
    if if_match.is_some() || keep_cover {
        let content = fs::read(&path)
            .map_err(|e| super::internal_error("Failed to read template revision", e))?;
        if if_match.is_some_and(|expected| expected != template_revision(&content).as_str()) {
            return Err((StatusCode::CONFLICT, "errors:quizz.conflict".to_string()));
        }
        if keep_cover {
            let old: Value = serde_json::from_slice(&content)
                .map_err(|e| super::internal_error("Failed to read template", e))?;
            cover = old.get("cover").and_then(Value::as_str).map(str::to_owned);
        }
    }

    validate_template_questions(
        &mut body.questions,
        crate::socket::validation::validate_and_normalize_question,
    )?;
    strip_submitters(&mut body.questions);

    // Build updated template object
    let mut template = serde_json::json!({
        "id": id,
        "category": body.category,
        "name": body.name,
        "description": body.description,
        "tags": body.tags,
        "questions": body.questions,
    });
    if let Some(value) = cover.as_deref() {
        if !keep_cover || !value.starts_with("rz:") {
            crate::socket::validation::validate_cover(value).map_err(invalid_cover)?;
        }
        template["cover"] = value.into();
    }

    // Atomic write: tmp + rename
    let tmp_path = path.with_file_name(format!("{}.json.tmp", id));

    let json_str = serde_json::to_string_pretty(&template)
        .map_err(|e| super::internal_error("Failed to serialize template", e))?;

    fs::write(&tmp_path, &json_str)
        .map_err(|e| super::internal_error("Failed to write template", e))?;

    fs::rename(&tmp_path, &path)
        .map_err(|e| super::internal_error("Failed to rename template file", e))?;

    let full = TemplateFull {
        revision: template_revision(json_str.as_bytes()),
        cover,
        id,
        category: body.category,
        name: body.name,
        description: body.description,
        tags: body.tags,
        question_count: body.questions.len(),
        questions: body.questions,
    };

    Ok(full)
}

pub async fn handle_delete_template(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(_state): State<AppState>,
) -> Result<StatusCode, (StatusCode, String)> {
    // Admin-gate
    crate::auth::ensure_admin_user(&headers, &_state.db_pool)
        .await
        .ok_or_else(|| (StatusCode::FORBIDDEN, "Admin access required".to_string()))?;

    safe_asset_id(&id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let path = templates_dir().join(format!("{}.json", id));
    let _write = TEMPLATE_WRITES
        .lock()
        .map_err(|e| super::internal_error("Failed to lock template library", e))?;

    fs::remove_file(&path).map_err(|e| {
        tracing::warn!(%e, "Template not found or could not be deleted");
        (
            StatusCode::NOT_FOUND,
            "Template not found or could not be deleted".to_string(),
        )
    })?;

    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct CreateFromTemplateBody {
    #[serde(rename = "templateId")]
    pub template_id: String,
    #[serde(default)]
    pub subject: Option<String>,
}

pub async fn handle_create_from_template(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(body): Json<CreateFromTemplateBody>,
) -> Result<Json<Value>, (StatusCode, String)> {
    let user = crate::auth::ensure_manager_user(&headers, &state.db_pool)
        .await
        .ok_or_else(|| (StatusCode::UNAUTHORIZED, String::new()))?;
    // Same blank check as the editor save (`validation::is_blank`), before any write.
    if body
        .subject
        .as_deref()
        .is_some_and(crate::socket::validation::is_blank)
    {
        return Err((
            StatusCode::BAD_REQUEST,
            "errors:quizz.subjectEmpty".to_string(),
        ));
    }
    if RATE_LIMITER
        .check_game_create_rate(&format!("template-create:{}", user.user_id))
        .is_err()
    {
        return Err((StatusCode::TOO_MANY_REQUESTS, String::new()));
    }
    safe_asset_id(&body.template_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let path = templates_dir().join(format!("{}.json", body.template_id));
    let (tpl, _) = load_template_file(&path)
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Template not found".to_string()))?;
    let questions = quiz_questions_from_template(&tpl).inspect_err(|(_, key)| {
        tracing::warn!(template_id = body.template_id, %key, "Invalid quiz template questions");
    })?;
    let name = tpl
        .get("name")
        .and_then(|x| x.as_str())
        .unwrap_or("Template");
    let subject = body.subject.unwrap_or_else(|| name.to_owned());
    let new_id = format!(
        "tpl-{}-{}",
        slugify_id(&body.template_id),
        uuid::Uuid::new_v4().simple()
    );

    let cover = crate::socket::validation::cover_for_copy(tpl.get("cover").and_then(Value::as_str))
        .map_err(invalid_cover)?;
    db::create_quiz(
        &state.db_pool,
        &new_id,
        &subject,
        questions.clone(),
        None,
        cover,
        Some(user.user_id),
    )
    .await
    .map_err(|e| {
        tracing::warn!(quiz_id = new_id, %e, "Failed to save quiz from template");
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "errors:quizz.failedToSave".to_string(),
        )
    })?;

    db::refresh_quiz(&state.db_pool, &state.registry, &new_id).await;

    let mut quiz = serde_json::json!({
        "id": new_id,
        "subject": subject,
        "questions": questions,
        "archived": false,
    });
    if let Some(value) = cover {
        quiz["cover"] = value.into();
    }
    Ok(Json(quiz))
}

#[cfg(test)]
mod tests {
    use super::super::AppState;
    use super::{
        handle_create_from_template, handle_create_template, handle_delete_template,
        handle_update_template, load_template_file, slugify_id, templates_dir,
        CreateFromTemplateBody, TemplateCreateBody, TemplateWriteBody,
    };
    use crate::state::{safe_asset_id, GameRegistry};
    use axum::extract::State;
    use axum::http::{HeaderMap, StatusCode};
    use socketioxide::SocketIo;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    #[test]
    fn template_media_usage_names_question_media_and_covers_and_skips_unreadable_files() {
        let dir = tempfile::tempdir().unwrap();
        let template = serde_json::json!({
            "id": "map", "name": "Cities", "cover": "/media/questions/cover.png",
            "questions": [
                {"question": "No picture"},
                {"question": "Where?", "media": {"url": "/media/questions/map.png"}},
            ],
        });
        std::fs::write(dir.path().join("map.json"), template.to_string()).unwrap();
        std::fs::write(dir.path().join("broken.json"), "{").unwrap();
        std::fs::write(dir.path().join(".delivered"), "").unwrap();

        let usage = super::template_media_usage_in_dir(dir.path());
        let found = usage
            .iter()
            .map(|(url, entry)| {
                (
                    url.as_str(),
                    entry.quiz_id.as_str(),
                    entry.quiz_title.as_str(),
                    entry.question_index,
                    entry.question_label.as_str(),
                )
            })
            .collect::<Vec<_>>();
        assert_eq!(
            found,
            [
                ("/media/questions/cover.png", "map", "Cities", 0, ""),
                ("/media/questions/map.png", "map", "Cities", 1, "Where?"),
            ]
        );
        assert!(super::template_media_usage_in_dir(&dir.path().join("missing")).is_empty());
    }

    #[test]
    fn publicly_read_templates_omit_submitter_names() {
        let dir = tempfile::tempdir().unwrap();
        let question = serde_json::json!({
            "question": "Which city?", "submittedBy": "Private submitter"
        });
        let path = dir.path().join("sample.json");
        let template = serde_json::json!({"id":"sample", "questions":[question]});
        std::fs::write(&path, template.to_string()).unwrap();

        let response = super::get_template_in_dir(dir.path(), "sample").unwrap();
        assert_eq!(
            response.questions,
            vec![serde_json::json!({"question": "Which city?"})],
        );
        assert_eq!(load_template_file(&path).unwrap().0, template);
    }

    #[test]
    fn legacy_template_edit_preserves_an_unknown_quiz_cover() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("map.json");
        let mut template = serde_json::json!({
            "id": "map", "name": "Map", "category": "custom", "questions": [], "cover": "rz:future",
        });
        std::fs::write(&path, template.to_string()).unwrap();
        let update = |body| {
            super::update_template_in_dir(
                dir.path(),
                "map".into(),
                serde_json::from_value(body).unwrap(),
                None,
            )
        };
        assert!(update(template.clone()).is_err());
        template.as_object_mut().unwrap().remove("cover");
        template["name"] = "Renamed".into();
        update(template).unwrap();
        let stored = load_template_file(&path).unwrap().0;
        assert_eq!(stored["name"], "Renamed");
        assert_eq!(stored["cover"], "rz:future");
    }

    #[test]
    fn quiz_cover_survives_template_storage_legacy_edits_and_reset() {
        let dir = tempfile::tempdir().unwrap();
        let mut json = serde_json::json!({
            "name": "Map", "category": "custom", "questions": [], "cover": "rz:space",
        });
        let create = serde_json::from_value(json.clone()).unwrap();
        let created = super::create_template_in_dir(dir.path(), create).unwrap().1;
        let read = || {
            super::get_template_in_dir(dir.path(), &created.id)
                .unwrap()
                .cover
        };
        assert_eq!(read().as_deref(), Some("rz:space"));
        let update = |value| {
            super::update_template_in_dir(
                dir.path(),
                created.id.clone(),
                serde_json::from_value(value).unwrap(),
                None,
            )
        };
        json.as_object_mut().unwrap().remove("cover");
        update(json.clone()).unwrap();
        assert_eq!(read().as_deref(), Some("rz:space"));
        json["cover"] = "/media/../file".into();
        assert!(update(json.clone()).is_err());
        assert_eq!(read().as_deref(), Some("rz:space"));
        json["cover"] = serde_json::Value::Null;
        update(json).unwrap();
        assert_eq!(read(), None);
    }

    #[test]
    fn template_writes_and_quiz_creation_strip_submitter_names() {
        let dir = tempfile::tempdir().unwrap();
        let question = serde_json::json!({
            "question": "Which city?", "type": "choice",
            "answers": ["Paris", "Bern"], "solutions": [0], "time": 20, "cooldown": 5,
            "submittedBy": "Private submitter"
        });
        let body = || TemplateWriteBody {
            cover: None,
            name: "Cities".into(),
            category: "custom".into(),
            description: String::new(),
            tags: vec![],
            questions: vec![question.clone()],
        };
        let created = super::create_template_in_dir(dir.path(), body()).unwrap().1;
        let path = dir.path().join(format!("{}.json", created.id));
        let (stored_on_create, _) = load_template_file(&path).unwrap();
        let updated =
            super::update_template_in_dir(dir.path(), created.id.clone(), body(), None).unwrap();
        let (stored_on_update, _) = load_template_file(&path).unwrap();
        let quiz = super::quiz_questions_from_template(&serde_json::json!({
            "questions": [question],
        }))
        .unwrap();

        for question in [
            &created.questions[0],
            &stored_on_create["questions"][0],
            &updated.questions[0],
            &stored_on_update["questions"][0],
            &quiz[0],
        ] {
            assert_eq!(question["question"], "Which city?");
            assert!(question.get("submittedBy").is_none());
        }
    }

    // ── Helper: create a HeaderMap with no authorization ─────────────────────
    fn empty_headers() -> HeaderMap {
        HeaderMap::new()
    }

    // ── Helper: create a minimal SocketIo instance ──────────────────────────
    fn make_socket_io() -> SocketIo {
        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        io
    }

    // ── Helper: create a minimal AppState with no DB pool ────────────────────
    async fn make_test_app_state() -> AppState {
        let empty_quiz = razzoozle_protocol::quizz::Quizz {
            subject: "Test".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let registry = GameRegistry::new(&None, empty_quiz).await;

        AppState {
            registry: Arc::new(RwLock::new(registry)),
            db_pool: None, // No database = admin check will fail
            io: make_socket_io(),
        }
    }

    // ── Test: safe_asset_id rejects path-traversal ──────────────────────────
    #[test]
    fn test_path_traversal_dots_rejected() {
        let result = safe_asset_id("../evil");
        assert!(
            result.is_err(),
            "Path traversal '../evil' should be rejected"
        );

        let result = safe_asset_id("..%2Fevil");
        assert!(
            result.is_err(),
            "Encoded path traversal '..%2Fevil' should be rejected"
        );

        let result = safe_asset_id("../../etc/passwd");
        assert!(result.is_err(), "Deep path traversal should be rejected");
    }

    // ── Test: safe_asset_id rejects reserved keywords ────────────────────────
    #[test]
    fn test_reserved_keywords_rejected() {
        let result = safe_asset_id("__proto__");
        assert!(
            result.is_err(),
            "Reserved keyword '__proto__' should be rejected"
        );

        let result = safe_asset_id("constructor");
        assert!(
            result.is_err(),
            "Reserved keyword 'constructor' should be rejected"
        );

        let result = safe_asset_id("prototype");
        assert!(
            result.is_err(),
            "Reserved keyword 'prototype' should be rejected"
        );
    }

    // ── Test: safe_asset_id accepts valid IDs ──────────────────────────────
    #[test]
    fn test_valid_asset_ids_accepted() {
        let result = safe_asset_id("tpl-math-quad");
        assert!(
            result.is_ok(),
            "Valid ID 'tpl-math-quad' should be accepted"
        );

        let result = safe_asset_id("my_template_42");
        assert!(
            result.is_ok(),
            "Valid ID 'my_template_42' should be accepted"
        );

        let result = safe_asset_id("Quiz2024");
        assert!(result.is_ok(), "Valid ID 'Quiz2024' should be accepted");
    }

    // ── Test: slugify_id converts name to lowercase slug ──────────────────────
    #[test]
    fn test_slugify_id_lowercase() {
        let result = slugify_id("Math Quadratic");
        assert_eq!(
            result, "math-quadratic",
            "Should convert to lowercase with hyphens"
        );

        let result = slugify_id("UPPER CASE NAME");
        assert_eq!(result, "upper-case-name", "Should lowercase all caps");
    }

    #[test]
    fn test_slugify_id_transliterates_or_uses_ascii_fallback() {
        for (title, expected) in [
            ("Übung Brüche", "uebung-brueche"),
            ("Élève", "eleve"),
            ("地理", "quiz"),
            ("U\u{308}bung", "uebung"),
        ] {
            let slug = slugify_id(title);
            assert_eq!(slug, expected);
            safe_asset_id(&slug).unwrap();
        }
    }

    // ── Test: slugify_id replaces non-alphanumeric with dash ─────────────────
    #[test]
    fn test_slugify_id_special_chars() {
        let result = slugify_id("Quiz@2024#Edition!");
        assert!(
            result.contains('-'),
            "Special chars should be replaced with dashes"
        );
        assert!(!result.contains('@'), "@ should be replaced");
        assert!(!result.contains('#'), "# should be replaced");
        assert!(!result.contains('!'), "! should be replaced");
    }

    // ── Test: slugify_id handles UTF-8 safely (no panics) ────────────────────
    #[test]
    fn test_slugify_id_utf8_safe() {
        let result = slugify_id("Café ☕ Quiz");
        assert!(!result.is_empty(), "Should handle UTF-8 without panicking");
        assert!(result.contains('-'), "UTF-8 symbols should become dashes");
    }

    // ── Test: slugify_id handles emoji without panic ─────────────────────────
    #[test]
    fn test_slugify_id_emoji_safe() {
        let result = slugify_id("Quiz 🎓 2024");
        assert!(!result.is_empty(), "Emoji should not cause panic");
    }

    // ── Test: slugify_id trims excessive length ────────────────────────────
    #[test]
    fn test_slugify_id_max_length() {
        let long_name = "a".repeat(100);
        let result = slugify_id(&long_name);
        assert!(
            result.len() <= 50,
            "Slugified ID should be trimmed to 50 chars max"
        );
    }

    // ── Test: slugify_id trims trailing dashes ──────────────────────────────
    #[test]
    fn test_slugify_id_trim_dashes() {
        let result = slugify_id("---test---");
        assert!(!result.starts_with('-'), "Should trim leading dashes");
        assert!(!result.ends_with('-'), "Should trim trailing dashes");
    }

    // ── Test: load and parse bundled templates (format validation) ──────────
    #[test]
    fn test_bundled_templates_parse() {
        let expected = vec!["tpl-icebreaker", "tpl-math-quad", "tpl-sprachen-vocab"];

        for template_id in expected {
            let path = templates_dir().join(format!("{}.json", template_id));
            if path.exists() {
                let v = load_template_file(&path);
                assert!(
                    v.is_some(),
                    "Bundled template {} should parse as valid JSON",
                    template_id
                );

                if let Some((json, _)) = v {
                    assert!(
                        json.get("id").is_some(),
                        "Template {} should have 'id' field",
                        template_id
                    );
                    assert!(
                        json.get("category").is_some(),
                        "Template {} should have 'category' field",
                        template_id
                    );
                    assert!(
                        json.get("name").is_some(),
                        "Template {} should have 'name' field",
                        template_id
                    );
                }
            }
        }
    }

    // ── Test: atomic write leaves no .tmp file ──────────────────────────────
    #[test]
    #[ignore = "requires tempfile crate"]
    fn test_atomic_write_tmp_cleanup() {
        // Test ignored due to tempfile dependency
    }

    // ── Test: empty slug uses a safe fallback ───────────────────────────────────
    #[test]
    fn test_empty_template_slug_falls_back_to_quiz() {
        assert_eq!(slugify_id("@#$%"), "quiz");
    }

    #[tokio::test]
    async fn r1_create_from_template_requires_a_session() {
        let result = handle_create_from_template(
            empty_headers(),
            State(make_test_app_state().await),
            axum::Json(CreateFromTemplateBody {
                template_id: "tpl-boolean-mathematik".to_string(),
                subject: None,
            }),
        )
        .await;
        assert_eq!(result.unwrap_err().0, StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn create_from_template_checks_the_session_before_a_blank_subject() {
        let state = make_test_app_state().await;
        // U+FEFF is blank for the editor check. Without a session the response is 401.
        let blank = handle_create_from_template(
            empty_headers(),
            State(state.clone()),
            axum::Json(CreateFromTemplateBody {
                template_id: "tpl-boolean-mathematik".to_string(),
                subject: Some(" \u{FEFF} ".to_string()),
            }),
        )
        .await
        .unwrap_err();
        assert_eq!(blank.0, StatusCode::UNAUTHORIZED);

        let titled = handle_create_from_template(
            empty_headers(),
            State(state),
            axum::Json(CreateFromTemplateBody {
                template_id: "tpl-boolean-mathematik".to_string(),
                subject: Some("  Geographie".to_string()),
            }),
        )
        .await
        .unwrap_err();
        assert_eq!(titled.0, StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    #[ignore = "requires R1 disposable PostgreSQL"]
    async fn r1_template_route_persists_for_authenticated_owner() {
        use crate::db::{self, users};

        let pool = crate::migrate::tests::disposable_test_pool().await;
        let user_id = users::create_user(
            &pool,
            &format!("r1-{}", uuid::Uuid::new_v4()),
            "test-only",
            "user",
        )
        .await
        .unwrap();
        let session = users::mint_session(&pool, user_id, 1).await.unwrap();
        let mut headers = HeaderMap::new();
        headers.insert("x-manager-token", session.parse().unwrap());
        let mut state = make_test_app_state().await;
        state.db_pool = Some(pool.clone());

        // U+FEFF is blank for the editor check and is not removed by `str::trim`.
        let blank = handle_create_from_template(
            headers.clone(),
            State(state.clone()),
            axum::Json(CreateFromTemplateBody {
                template_id: "tpl-boolean-mathematik".into(),
                subject: Some(" \u{FEFF} ".into()),
            }),
        )
        .await
        .unwrap_err();
        assert_eq!(blank.0, StatusCode::BAD_REQUEST);
        assert_eq!(blank.1, "errors:quizz.subjectEmpty");

        for _ in 0..crate::state::GAME_CREATE_RATE_MAX_PER_USER {
            let axum::Json(created) = handle_create_from_template(
                headers.clone(),
                State(state.clone()),
                axum::Json(CreateFromTemplateBody {
                    template_id: "tpl-boolean-mathematik".into(),
                    subject: Some("Élève 地理".into()),
                }),
            )
            .await
            .unwrap();
            let id = created["id"].as_str().unwrap();
            safe_asset_id(id).unwrap();
            let (quiz, _) = db::get_quiz(&state.db_pool, id, Some(user_id))
                .await
                .unwrap()
                .unwrap();
            assert_eq!(quiz.subject, "Élève 地理");
            assert!(!quiz.questions.is_empty());
            assert_eq!(state.registry.read().await.get_quiz_by_id(id), Some(quiz));
            db::delete_quiz(&state.db_pool, id, Some(user_id))
                .await
                .unwrap();
        }

        let limited = handle_create_from_template(
            headers,
            State(state),
            axum::Json(CreateFromTemplateBody {
                template_id: "tpl-boolean-mathematik".into(),
                subject: None,
            }),
        )
        .await;
        assert_eq!(limited.unwrap_err().0, StatusCode::TOO_MANY_REQUESTS);
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&pool)
            .await
            .unwrap();
    }

    // ── Test: handle_create_template forbids non-admin (403) ─────────────────
    #[tokio::test]
    async fn test_create_template_requires_admin() {
        let body = TemplateCreateBody {
            cover: None,
            name: "Test Template".to_string(),
            category: "test".to_string(),
            description: String::new(),
            tags: vec![],
            questions: vec![],
            from_quiz_id: None,
        };

        let headers = empty_headers();
        let state = make_test_app_state().await;

        let err = handle_create_template(headers, State(state), axum::Json(body))
            .await
            .unwrap_err();

        assert_eq!(
            err.0,
            StatusCode::FORBIDDEN,
            "CREATE template without admin should return 403"
        );
    }

    // ── Test: handle_update_template forbids non-admin (403) ─────────────────
    #[tokio::test]
    async fn test_update_template_requires_admin() {
        let headers = empty_headers();
        let state = make_test_app_state().await;

        let template_id = "tpl-test".to_string();
        let body = TemplateWriteBody {
            cover: None,
            name: "Updated Template".to_string(),
            category: "test".to_string(),
            description: String::new(),
            tags: vec![],
            questions: vec![],
        };

        let err = handle_update_template(
            headers,
            axum::extract::Path(template_id),
            State(state),
            axum::Json(body),
        )
        .await
        .unwrap_err();

        assert_eq!(
            err.0,
            StatusCode::FORBIDDEN,
            "UPDATE template without admin should return 403"
        );
    }

    // ── Test: handle_delete_template forbids non-admin (403) ─────────────────
    #[tokio::test]
    async fn test_delete_template_requires_admin() {
        let headers = empty_headers();
        let state = make_test_app_state().await;

        let template_id = "tpl-test".to_string();

        let err = handle_delete_template(headers, axum::extract::Path(template_id), State(state))
            .await
            .unwrap_err();

        assert_eq!(
            err.0,
            StatusCode::FORBIDDEN,
            "DELETE template without admin should return 403"
        );
    }

    #[test]
    fn test_quiz_from_template_validates_and_normalizes_questions() {
        let slider = |step: i32| {
            serde_json::json!({ "questions": [{
                "question": "Guess?", "type": "slider", "min": 0, "max": 10,
                "correct": 5, "step": step, "cooldown": 5.0, "time": 20
            }]})
        };
        assert_eq!(
            super::quiz_questions_from_template(&slider(0)).unwrap_err(),
            (
                StatusCode::BAD_REQUEST,
                "errors:quizz.sliderStepPositive".to_string()
            )
        );
        assert_eq!(
            super::quiz_questions_from_template(&slider(1)).unwrap()[0]["cooldown"].as_i64(),
            Some(5)
        );
        assert_eq!(
            super::quiz_questions_from_template(&serde_json::json!({}))
                .unwrap_err()
                .1,
            "errors:quizz.noQuestions"
        );
    }

    #[test]
    fn test_all_bundled_templates_can_become_quizzes() {
        let dir =
            std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../config/templates");
        let mut checked = 0;
        for entry in std::fs::read_dir(&dir).unwrap().flatten() {
            let path = entry.path();
            if path.extension().and_then(|x| x.to_str()) != Some("json") {
                continue;
            }
            let (mut template, _) = load_template_file(&path).unwrap();
            let mut quiz_questions = super::quiz_questions_from_template(&template)
                .unwrap_or_else(|error| panic!("{}: {error:?}", path.display()));
            for questions in [
                template["questions"].as_array_mut().unwrap(),
                quiz_questions.as_array_mut().unwrap(),
            ] {
                super::validate_template_questions(
                    questions,
                    crate::socket::validation::validate_and_normalize_question,
                )
                .unwrap_or_else(|error| panic!("{}: {error:?}", path.display()));
            }
            checked += 1;
        }
        assert!(checked >= 7, "found only {checked} bundled templates");
    }

    #[test]
    fn stale_template_write_returns_conflict_and_keeps_the_other_tab_changes() {
        let dir = tempfile::tempdir().unwrap();
        let body = |name: &str, questions: Vec<serde_json::Value>| TemplateWriteBody {
            cover: None,
            name: name.into(),
            category: "custom".into(),
            description: String::new(),
            tags: vec![],
            questions,
        };
        let question = serde_json::json!({
            "question": "Which city?", "type": "choice", "answers": ["Paris", "Bern"],
            "solutions": [0], "time": 20, "cooldown": 5,
        });
        let id = super::create_template_in_dir(dir.path(), body("Cities", vec![]))
            .unwrap()
            .1
            .id
            .clone();
        let load = || super::get_template_in_dir(dir.path(), &id).unwrap();
        let (tab_a, _) = super::template_response(load());
        let (tab_b, _) = super::template_response(load());
        let etag = axum::http::header::ETAG;
        let listed = super::list_templates_in_dir(dir.path(), true);
        assert_eq!(listed[0].revision.as_deref(), tab_a[&etag].to_str().ok());
        let legacy_list = super::list_templates_in_dir(dir.path(), false);
        assert!(serde_json::to_value(&legacy_list[0])
            .unwrap()
            .get("revision")
            .is_none());
        let updated = super::update_template_in_dir(
            dir.path(),
            id.clone(),
            body("Cities", vec![question]),
            tab_a.get(&etag),
        )
        .unwrap();
        assert_ne!(updated.revision, tab_a[&etag].to_str().unwrap());
        let refused = super::update_template_in_dir(
            dir.path(),
            id.clone(),
            body("Old tab", vec![]),
            tab_b.get(&etag),
        )
        .unwrap_err();
        assert_eq!(refused.0, StatusCode::CONFLICT);
        let stored = load();
        assert_eq!(stored.name, "Cities");
        assert_eq!(stored.questions, updated.questions);
    }

    #[test]
    fn listed_templates_carry_the_time_of_their_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.json");
        std::fs::write(&path, r#"{"id":"sample","name":"Sample"}"#).unwrap();
        let changed = std::time::UNIX_EPOCH + std::time::Duration::from_millis(1_790_000_000_000);
        std::fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(changed)
            .unwrap();

        let listed = super::list_templates_in_dir(dir.path(), false);
        assert_eq!(
            serde_json::to_value(&listed[0]).unwrap()["updatedAt"],
            1_790_000_000_000_u64,
        );
    }

    #[test]
    fn test_create_and_update_template_validate_questions() {
        let uniq = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("rzz-tpl-write-{uniq}"));
        let bad_question = serde_json::json!({
            "question": "Guess?",
            "type": "slider",
            "min": 0,
            "max": 10,
            "correct": 5,
            "step": 0,
            "cooldown": 5,
            "time": 20
        });

        let create_err = super::create_template_in_dir(
            &dir,
            TemplateWriteBody {
                cover: None,
                name: "Bad Slider Create".to_string(),
                category: "math".to_string(),
                description: String::new(),
                tags: vec![],
                questions: vec![bad_question.clone()],
            },
        )
        .unwrap_err();
        assert_eq!(create_err.0, StatusCode::BAD_REQUEST);
        assert_eq!(create_err.1, "errors:quizz.sliderStepPositive");

        let created = super::create_template_in_dir(
            &dir,
            TemplateWriteBody {
                cover: None,
                name: "Empty Shell".to_string(),
                category: "custom".to_string(),
                description: String::new(),
                tags: vec![],
                questions: vec![],
            },
        )
        .expect("empty template shell should succeed")
        .1;
        let listed = super::list_templates_in_dir(&dir, false);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, created.id);
        assert!(!listed[0].can_use);

        let mut valid_question = bad_question.clone();
        valid_question["step"] = serde_json::json!(1);
        let update_err = super::update_template_in_dir(
            &dir,
            created.id.clone(),
            TemplateWriteBody {
                cover: None,
                name: "Updated Bad".to_string(),
                category: "math".to_string(),
                description: String::new(),
                tags: vec![],
                questions: vec![bad_question],
            },
            None,
        )
        .unwrap_err();
        assert_eq!(update_err.0, StatusCode::BAD_REQUEST);
        assert_eq!(update_err.1, "errors:quizz.sliderStepPositive");

        let updated = super::update_template_in_dir(
            &dir,
            created.id.clone(),
            TemplateWriteBody {
                cover: None,
                name: "Ready".to_string(),
                category: "math".to_string(),
                description: String::new(),
                tags: vec![],
                questions: vec![valid_question],
            },
            None,
        )
        .unwrap();
        assert_eq!(updated.question_count, 1);
        assert!(super::list_templates_in_dir(&dir, false)[0].can_use);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn aw2_quiz_templates_list_and_create_from_match_admin_and_teacher_with_two_owners() {
        use crate::db::{self, users};
        use crate::http::router;
        use axum::body::{to_bytes, Body};
        use axum::http::Request;
        use tower::ServiceExt;

        let pool = crate::migrate::tests::disposable_test_pool().await;

        let admin = users::create_user(
            &pool,
            &format!("aw2_qtpl_admin_{}", uuid::Uuid::new_v4().simple()),
            "test-only",
            "admin",
        )
        .await
        .unwrap();
        let teacher = users::create_user(
            &pool,
            &format!("aw2_qtpl_teacher_{}", uuid::Uuid::new_v4().simple()),
            "test-only",
            "lehrkraft",
        )
        .await
        .unwrap();
        let admin_session = users::mint_session(&pool, admin, 1).await.unwrap();
        let teacher_session = users::mint_session(&pool, teacher, 1).await.unwrap();

        let mut state = make_test_app_state().await;
        state.db_pool = Some(pool.clone());
        let app = router(state);

        let list_for = |token: &str| {
            let app = app.clone();
            let token = token.to_owned();
            async move {
                let res = app
                    .oneshot(
                        Request::builder()
                            .uri("/api/templates")
                            .header("x-manager-token", token)
                            .body(Body::empty())
                            .unwrap(),
                    )
                    .await
                    .unwrap();
                assert_eq!(res.status(), StatusCode::OK);
                let body = to_bytes(res.into_body(), 1024 * 1024).await.unwrap();
                serde_json::from_slice::<Vec<super::TemplateMeta>>(&body).unwrap()
            }
        };

        let admin_list = list_for(&admin_session).await;
        let teacher_list = list_for(&teacher_session).await;
        assert!(!admin_list.is_empty());
        assert_eq!(
            admin_list.iter().map(|t| &t.id).collect::<Vec<_>>(),
            teacher_list.iter().map(|t| &t.id).collect::<Vec<_>>()
        );

        let teacher_create = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/templates")
                    .header("content-type", "application/json")
                    .header("x-manager-token", &teacher_session)
                    .body(Body::from(
                        serde_json::json!({
                            "name": "Teacher Denied",
                            "category": "math",
                            "questions": []
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(teacher_create.status(), StatusCode::FORBIDDEN);

        let create_from = |token: &str, subject: Option<&str>| {
            let app = app.clone();
            let token = token.to_owned();
            let mut payload = serde_json::json!({"templateId": "tpl-boolean-mathematik"});
            if let Some(subject) = subject {
                payload["subject"] = serde_json::json!(subject);
            }
            async move {
                let res = app
                    .oneshot(
                        Request::builder()
                            .method("POST")
                            .uri("/api/templates/create-from")
                            .header("content-type", "application/json")
                            .header("x-manager-token", token)
                            .body(Body::from(payload.to_string()))
                            .unwrap(),
                    )
                    .await
                    .unwrap();
                assert_eq!(res.status(), StatusCode::OK);
                let body = to_bytes(res.into_body(), 1024 * 1024).await.unwrap();
                serde_json::from_slice::<serde_json::Value>(&body).unwrap()["id"]
                    .as_str()
                    .unwrap()
                    .to_string()
            }
        };

        let admin_quiz = create_from(&admin_session, None).await;
        let teacher_quiz = create_from(&teacher_session, Some("AW2 Teacher Template Quiz")).await;
        let admin_meta = db::get_quizzes_meta(&Some(pool.clone()), None).await;
        let teacher_meta = db::get_quizzes_meta(&Some(pool.clone()), Some(teacher)).await;

        sqlx::query("DELETE FROM quizzes WHERE id = ANY($1)")
            .bind(&[admin_quiz.clone(), teacher_quiz.clone()])
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind([admin, teacher])
            .execute(&pool)
            .await
            .unwrap();

        let template_name = &admin_list
            .iter()
            .find(|template| template.id == "tpl-boolean-mathematik")
            .unwrap()
            .name;
        assert!(admin_meta.iter().any(
            |q| q["id"] == admin_quiz && q["subject"].as_str() == Some(template_name.as_str())
        ));
        assert!(admin_meta.iter().any(|q| q["id"] == teacher_quiz));
        assert!(teacher_meta.iter().any(|q| q["id"] == teacher_quiz));
        assert!(!teacher_meta.iter().any(|q| q["id"] == admin_quiz));
    }
}
