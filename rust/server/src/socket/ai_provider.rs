//! AI provider text generation: OpenAI-compatible or Anthropic backends.
//!
//! Public interface for generate_text, generate_question, generate_distractors, generate_quiz.
//! Delegates HTTP calls to ai_http, utility functions to ai_utils.
//!
//! User's own AI key (if set) takes precedence over admin global key.

use super::{ai_http, ai_secrets, ai_utils};
use serde_json::{json, Value};
use sqlx::PgPool;

const INVALID_OUTPUT: &str = "errors:ai.invalidOutput";

#[derive(Debug)]
pub struct GenerateTextOptions {
    pub system: Option<String>,
    pub prompt: String,
    pub json: bool,
    pub max_tokens: Option<u32>,
    pub user_id: Option<i64>,
    pub db_pool: Option<PgPool>,
}

/// Get the API key for the active provider, checking user's key first, then admin global.
async fn resolve_provider_key(
    active_id: &str,
    user_id: Option<i64>,
    db_pool: Option<&PgPool>,
) -> Result<Option<String>, String> {
    // Check user's key first (if user_id and db_pool are provided)
    if let (Some(uid), Some(pool)) = (user_id, db_pool) {
        if let Ok(Some(key)) = crate::db::user_ai::get_user_ai_key(pool, uid, active_id).await {
            return Ok(Some(key));
        }
    }

    // Fall back to admin global key
    ai_secrets::get_key(active_id)
        .ok()
        .flatten()
        .map(Ok)
        .transpose()
}

/// Generate text via the active provider. Returns the raw model string (secret-scanned).
pub async fn generate_text(opts: GenerateTextOptions) -> Result<String, String> {
    let settings = crate::socket::ai_config::get_ai_settings();
    generate_text_with_settings(&settings, opts).await
}

fn active_provider<'a>(settings: &'a Value, kind: &str) -> Option<(&'a str, &'a Value)> {
    let section = &settings[kind];
    let active_id = section["activeProvider"]
        .as_str()
        .filter(|id| *id != "off")?;
    let provider = section["providers"]
        .as_array()?
        .iter()
        .find(|p| p["id"].as_str() == Some(active_id))?;
    Some((active_id, provider))
}

pub(super) fn text_provider_configured(settings: &Value) -> bool {
    active_provider(settings, "text").is_some_and(|(_, provider)| {
        provider["model"].is_string()
            && (provider["kind"].as_str() == Some("anthropic") || provider["baseUrl"].is_string())
    })
}

/// By the rule the AI page shows as "ready". Its address comes from the environment.
pub(super) fn image_provider_configured(settings: &Value) -> bool {
    active_provider(settings, "image").is_some()
}

pub(super) async fn generate_text_with_settings(
    settings: &Value,
    opts: GenerateTextOptions,
) -> Result<String, String> {
    let (active_id, provider) =
        active_provider(settings, "text").ok_or("errors:ai.notConfigured".to_string())?;

    let key = resolve_provider_key(active_id, opts.user_id, opts.db_pool.as_ref()).await?;
    let kind = provider["kind"].as_str().unwrap_or("openai-compatible");
    let model = provider["model"]
        .as_str()
        .ok_or("errors:ai.notConfigured".to_string())?;

    // Clamp temperature to [0, 2] with default 0.7.
    let temperature = provider["temperature"]
        .as_f64()
        .unwrap_or(0.7)
        .clamp(0.0, 2.0);

    let raw = if kind == "anthropic" {
        if key.is_none() {
            return Err("errors:ai.noKey".to_string());
        }
        ai_http::call_anthropic(
            model,
            &key.unwrap(),
            opts.system.as_deref(),
            &opts.prompt,
            opts.json,
            opts.max_tokens,
            temperature,
        )
        .await?
    } else {
        // openai-compatible
        let base_url = provider["baseUrl"].as_str();
        if base_url.is_none() {
            return Err("errors:ai.notConfigured".to_string());
        }

        if key.is_none() && !ai_utils::is_local_base_url(base_url) {
            return Err("errors:ai.noKey".to_string());
        }

        let mut messages = vec![];
        if let Some(sys) = opts.system {
            messages.push(("system".to_string(), sys));
        }

        let msg_content = if opts.json {
            format!("{}\n\nRespond ONLY with valid JSON.", opts.prompt)
        } else {
            opts.prompt.clone()
        };
        messages.push(("user".to_string(), msg_content));

        ai_http::call_openai_compatible(
            base_url.unwrap(),
            model,
            key.as_deref(),
            messages,
            opts.json,
            temperature,
        )
        .await?
    };

    ai_utils::assert_no_secret(&raw)?;
    Ok(raw)
}

/// JSON shape hints for LLM prompts — one entry per platform question type.
fn shape_hint_for_type(q_type: &str) -> &'static str {
    match q_type {
        "choice" => {
            r#"JSON shape: {"question": string, "answers": [4 strings], "correctIndex": number 0-3}."#
        }
        "boolean" => {
            r#"JSON shape: {"question": string, "answer": boolean} where answer is true if the statement is correct."#
        }
        "multiple-select" => {
            r#"JSON shape: {"question": string, "answers": [2-4 strings], "correctIndexes": [>=2 distinct indices]}."#
        }
        "type-answer" => {
            r#"JSON shape: {"question": string, "acceptedAnswers": [1-5 short accepted strings]}."#
        }
        "sentence-builder" => {
            r#"JSON shape: {"question": string, "chunks": [2-12 word strings in correct order]}."#
        }
        "sequencing" => {
            r#"JSON shape: {"question": string, "items": [{"id": string, "label": string}, ... at least 2]}. correct order = array order."#
        }
        "mathematik" => {
            r#"JSON shape: {"question": string, "correct": number, "tolerance": number, "decimals": number}."#
        }
        "wortarten" => {
            r#"JSON shape: {"question": string, "sentence": string, "tokens": string[], "posSet": string[], "solutions": number[] indices into posSet}."#
        }
        "fill-blank" => {
            r#"JSON shape: {"question": string, "segments": string[] (len=slots+1), "slots": [{"options": string[], "correctIndex": number}]}."#
        }
        "matching" => {
            r#"JSON shape: {"question": string, "leftItems": [{"label": string, "options": string[], "correctIndex": number}]}."#
        }
        "drop-pin" => {
            r#"JSON shape: {"question": string, "hotspots": [{"x":0-1,"y":0-1,"w":0-1,"h":0-1}]}. Coordinates are relative to the image from its top-left corner. Image media is supplied separately."#
        }
        "slider" => {
            r#"JSON shape: {"question": string, "min": number, "max": number, "correct": number, "unit": string optional}."#
        }
        "poll" => r#"JSON shape: {"question": string, "answers": [2-4 opinion strings]}."#,
        _ => {
            r#"JSON shape: {"question": string, "answers": [4 strings], "correctIndex": number 0-3}."#
        }
    }
}

fn str_list(parsed: &Value, key: &str, max: usize) -> Vec<String> {
    parsed
        .get(key)
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .take(max)
                .map(|s| s.to_string())
                .collect()
        })
        .unwrap_or_default()
}

fn llm_index(value: &Value) -> Option<usize> {
    match value.as_str() {
        Some(text) => text.trim().parse().ok(),
        None => value
            .as_f64()
            .filter(|index| *index >= 0.0 && index.fract() == 0.0)
            .map(|index| index as usize),
    }
}

fn llm_number(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str()?.trim().parse().ok())
        .filter(|number| number.is_finite())
}

fn choice_answers(parsed: &Value) -> Vec<&str> {
    parsed["answers"]
        .as_array()
        .into_iter()
        .flatten()
        .take(4)
        .map(|value| value.as_str().unwrap_or_default())
        .collect()
}

/// Map LLM JSON into a question object the editor / engine understand.
/// Pure (no network) — unit-tested for every type.
fn map_llm_to_question(
    q_type: &str,
    parsed: &Value,
    language: &str,
) -> Result<Value, &'static str> {
    let mut built = json!({
        "question": parsed.get("question").and_then(|v| v.as_str()).unwrap_or(""),
        "type": q_type,
        "time": 20,
        "cooldown": 5,
    });

    match q_type {
        "choice" => {
            let answers = choice_answers(parsed);
            let index = llm_index(&parsed["correctIndex"])
                .filter(|&index| {
                    answers
                        .get(index)
                        .is_some_and(|answer| !answer.trim().is_empty())
                })
                .ok_or(INVALID_OUTPUT)?;
            built["answers"] = json!(answers);
            built["solutions"] = json!([index]);
        }
        "boolean" => {
            // Cached editors still expect answer labels in the server reply.
            built["answers"] = if language.starts_with("de") {
                json!(["Richtig", "Falsch"])
            } else {
                json!(["True", "False"])
            };
            let idx = parsed
                .get("answer")
                .and_then(|v| v.as_bool())
                .map(|is_correct| if is_correct { 0 } else { 1 });
            built["solutions"] = json!(idx.as_slice());
        }
        "multiple-select" => {
            let answers = choice_answers(parsed);
            let mut indices = Vec::new();
            for value in parsed["correctIndexes"].as_array().ok_or(INVALID_OUTPUT)? {
                let index = llm_index(value)
                    .filter(|&index| {
                        answers
                            .get(index)
                            .is_some_and(|answer| !answer.trim().is_empty())
                    })
                    .ok_or(INVALID_OUTPUT)?;
                if !indices.contains(&index) {
                    indices.push(index);
                }
            }
            if indices.len() < 2 {
                return Err(INVALID_OUTPUT);
            }
            built["answers"] = json!(answers);
            built["solutions"] = json!(indices);
        }
        "type-answer" => {
            let accepted = str_list(parsed, "acceptedAnswers", 20);
            built["acceptedAnswers"] =
                Value::Array(accepted.into_iter().map(Value::String).collect());
            built["matchMode"] = Value::String("normalized".to_string());
        }
        "sentence-builder" => {
            let mut chunks = str_list(parsed, "chunks", 16);
            if chunks.len() < 2 {
                chunks = vec!["A".into(), "B".into()];
            }
            built["chunks"] = Value::Array(chunks.into_iter().map(Value::String).collect());
        }
        "sequencing" => {
            let items: Vec<Value> = parsed
                .get("items")
                .and_then(|a| a.as_array())
                .map(|arr| {
                    arr.iter()
                        .enumerate()
                        .map(|(i, it)| {
                            let id = it
                                .get("id")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string())
                                .unwrap_or_else(|| format!("item-{i}"));
                            let label = it
                                .get("label")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string())
                                .or_else(|| {
                                    it.get("id").and_then(|v| v.as_str()).map(|s| s.to_string())
                                })
                                .unwrap_or_else(|| format!("Item {}", i + 1));
                            json!({ "id": id, "label": label })
                        })
                        .collect()
                })
                .unwrap_or_else(|| {
                    vec![
                        json!({ "id": "a", "label": "First" }),
                        json!({ "id": "b", "label": "Second" }),
                    ]
                });
            let order: Vec<Value> = items
                .iter()
                .filter_map(|it| it.get("id").cloned())
                .collect();
            built["items"] = Value::Array(items);
            built["correctOrder"] = Value::Array(order);
        }
        "mathematik" => {
            built["correct"] = json!(llm_number(&parsed["correct"]).ok_or(INVALID_OUTPUT)?);
            built["tolerance"] = json!(parsed
                .get("tolerance")
                .map_or(Some(0.1), llm_number)
                .filter(|tolerance| *tolerance >= 0.0)
                .ok_or(INVALID_OUTPUT)?);
            built["decimals"] = json!(parsed
                .get("decimals")
                .map_or(Some(2), llm_index)
                .filter(|&decimals| decimals <= 6)
                .ok_or(INVALID_OUTPUT)?);
        }
        "wortarten" => {
            built["sentence"] = json!(parsed
                .get("sentence")
                .and_then(|v| v.as_str())
                .unwrap_or(""));
            let tokens = str_list(parsed, "tokens", 64);
            let mut pos_set = str_list(parsed, "posSet", 16);
            if pos_set.is_empty() {
                pos_set = vec![
                    "Nomen".into(),
                    "Verb".into(),
                    "Adjektiv".into(),
                    "Artikel".into(),
                ];
            }
            let solutions: Vec<Value> = parsed
                .get("solutions")
                .and_then(|a| a.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_u64().or_else(|| v.as_i64().map(|i| i as u64)))
                        .map(|n| json!(n))
                        .collect()
                })
                .unwrap_or_default();
            built["tokens"] = Value::Array(tokens.into_iter().map(Value::String).collect());
            built["posSet"] = Value::Array(pos_set.into_iter().map(Value::String).collect());
            built["solutions"] = Value::Array(solutions);
        }
        "fill-blank" => {
            let mut segments: Vec<_> = parsed["segments"]
                .as_array()
                .into_iter()
                .flatten()
                .take(16)
                .map(|value| value.as_str().unwrap_or_default())
                .collect();
            let slots = parsed
                .get("slots")
                .and_then(|a| a.as_array())
                .cloned()
                .unwrap_or_else(|| vec![json!({ "options": ["A", "B"], "correctIndex": 0 })]);
            segments.resize(segments.len().max(slots.len() + 1), "");
            built["segments"] = json!(segments);
            built["slots"] = Value::Array(slots);
        }
        "matching" => {
            let left = parsed
                .get("leftItems")
                .and_then(|a| a.as_array())
                .cloned()
                .unwrap_or_else(|| {
                    vec![json!({ "label": "A", "options": ["1", "2"], "correctIndex": 0 })]
                });
            built["leftItems"] = Value::Array(left);
        }
        "drop-pin" => {
            built["hotspotSpace"] = json!("image");
            let hotspots = parsed
                .get("hotspots")
                .and_then(|a| a.as_array())
                .cloned()
                .unwrap_or_else(|| vec![json!({ "x": 0.3, "y": 0.3, "w": 0.2, "h": 0.2 })]);
            built["hotspots"] = Value::Array(hotspots);
        }
        "slider" => {
            let min = llm_number(&parsed["min"]).ok_or(INVALID_OUTPUT)?;
            let max = llm_number(&parsed["max"]).ok_or(INVALID_OUTPUT)?;
            let correct = llm_number(&parsed["correct"]).ok_or(INVALID_OUTPUT)?;
            if min >= max || !(min..=max).contains(&correct) {
                return Err(INVALID_OUTPUT);
            }
            built["min"] = json!(min);
            built["max"] = json!(max);
            built["correct"] = json!(correct);
            if let Some(unit) = parsed.get("unit").and_then(|v| v.as_str()) {
                built["unit"] = json!(unit);
            }
        }
        "poll" => {
            let mut answers = str_list(parsed, "answers", 4);
            if answers.len() < 2 {
                answers = vec!["A".into(), "B".into()];
            }
            built["answers"] = Value::Array(answers.into_iter().map(Value::String).collect());
        }
        _ => {
            // Unknown → safe choice-like default
            built["type"] = json!("choice");
            built["answers"] = json!(["A", "B", "C", "D"]);
            built["solutions"] = json!([]);
        }
    }

    Ok(built)
}

/// Generate a single question for any platform type (13 kinds). Language: BCP-47-ish tag.
pub async fn generate_question(
    topic: &str,
    q_type: &str,
    language: &str,
    user_id: Option<i64>,
    db_pool: Option<PgPool>,
) -> Result<Value, String> {
    let shape_hint = shape_hint_for_type(q_type);

    let prompt = format!(
        r#"Write ONE quiz question of kind "{}" about: "{}". Language: {}. {}"#,
        q_type, topic, language, shape_hint
    );

    let system = "You are a quiz author. Produce a single high-quality quiz question. Output strict JSON only, no prose.";

    let raw = generate_text(GenerateTextOptions {
        system: Some(system.to_string()),
        prompt,
        json: true,
        max_tokens: Some(900),
        user_id,
        db_pool,
    })
    .await?;

    let parsed = ai_utils::parse_json(&raw)?;
    let built = map_llm_to_question(q_type, &parsed, language)?;

    ai_utils::assert_no_secret(&built.to_string())?;
    Ok(built)
}

/// Generate distractor answers. Input: question, correct answer, count (1-3), language.
pub async fn generate_distractors(
    question: &str,
    correct: &str,
    count: usize,
    language: &str,
    user_id: Option<i64>,
    db_pool: Option<PgPool>,
) -> Result<Vec<String>, String> {
    let clamped = count.clamp(1, 3);
    let system = "You produce plausible WRONG answers (distractors) for a quiz question. Output strict JSON only, no prose.";
    let prompt = format!(
        r#"Question: "{}". Correct answer: "{}". Return exactly {} plausible but WRONG short answers in {}, none equal to the correct answer. JSON shape: {{"distractors": [strings]}}."#,
        question, correct, clamped, language
    );

    let raw = generate_text(GenerateTextOptions {
        system: Some(system.to_string()),
        prompt,
        json: true,
        max_tokens: Some(400),
        user_id,
        db_pool,
    })
    .await?;

    let parsed = ai_utils::parse_json(&raw)?;
    let correct_lower = correct.to_lowercase();

    let distractors: Vec<String> = parsed
        .get("distractors")
        .and_then(|d| d.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .filter(|d| !d.is_empty() && d.to_lowercase().trim() != correct_lower.trim())
                .take(3)
                .map(|s| s.to_string())
                .collect()
        })
        .unwrap_or_default();

    if distractors.is_empty() || distractors.len() > 3 {
        return Err("errors:ai.invalidOutput".to_string());
    }

    ai_utils::assert_no_secret(&distractors.join("\n"))?;
    Ok(distractors)
}

fn quiz_prompt(topic: &str, count: usize, language: &str) -> String {
    let language = match language
        .split(['-', '_'])
        .next()
        .unwrap_or(language)
        .to_ascii_lowercase()
        .as_str()
    {
        "de" => "German",
        "en" => "English",
        "es" => "Spanish",
        "fr" => "French",
        "it" => "Italian",
        "zh" => "Chinese",
        _ => language,
    };
    format!(
        r#"Write a quiz about "{}" with exactly {} multiple-choice questions in {}. JSON shape: {{"subject": string, "questions": [{{"question": string, "answers": [4 strings], "correctIndex": 0-3}}]}}"#,
        topic, count, language
    )
}

/// Generate a full quiz. Input: topic, count (1-15), language.
pub async fn generate_quiz(
    topic: &str,
    count: usize,
    language: &str,
    user_id: Option<i64>,
    db_pool: Option<PgPool>,
) -> Result<Value, String> {
    let system = "You are a quiz author. Produce a full quiz of choice questions. Output strict JSON only, no prose.";
    let raw = generate_text(GenerateTextOptions {
        system: Some(system.to_string()),
        prompt: quiz_prompt(topic, count, language),
        json: true,
        max_tokens: Some((count as u32) * 160 + 400),
        user_id,
        db_pool,
    })
    .await?;

    let parsed = ai_utils::parse_json(&raw)?;
    let quizz = map_llm_to_quiz(&parsed, topic);
    ai_utils::assert_no_secret(&quizz.to_string())?;
    Ok(quizz)
}

fn map_llm_to_quiz(parsed: &Value, topic: &str) -> Value {
    let raw_questions: Vec<Value> = parsed
        .get("questions")
        .and_then(|q| q.as_array())
        .cloned()
        .unwrap_or_default();

    let questions: Vec<Value> = raw_questions
        .into_iter()
        .map(|q| {
            let answers = choice_answers(&q);
            let idx = llm_index(&q["correctIndex"]).filter(|&index| index < answers.len());

            json!({
                "question": q.get("question").and_then(|v| v.as_str()).unwrap_or(""),
                "type": "choice",
                "answers": answers,
                "solutions": idx.as_slice(),
                "time": 20,
                "cooldown": 5,
            })
        })
        .collect();

    let subject = parsed
        .get("subject")
        .and_then(|s| s.as_str())
        .unwrap_or(topic);

    json!({
        "subject": subject,
        "questions": questions,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn text_provider_status_requires_an_active_text_provider_with_model_and_endpoint() {
        let mut settings = json!({"text": {
            "activeProvider": "off",
            "providers": [{"id": "local", "model": "example", "baseUrl": "http://localhost"}]
        }});
        assert!(!text_provider_configured(&settings));
        settings["text"]["activeProvider"] = json!("missing");
        assert!(!text_provider_configured(&settings));
        settings["text"]["activeProvider"] = json!("local");
        assert!(text_provider_configured(&settings));
        settings["text"]["providers"][0]["baseUrl"] = Value::Null;
        assert!(!text_provider_configured(&settings));
        settings["text"]["providers"][0]["kind"] = json!("anthropic");
        assert!(text_provider_configured(&settings));
        settings["text"]["providers"][0]["model"] = Value::Null;
        assert!(!text_provider_configured(&settings));
    }

    #[test]
    fn image_provider_status_requires_an_active_known_provider() {
        let mut settings = crate::socket::ai_config::seed_public_ai_settings();
        assert!(image_provider_configured(&settings));
        settings["image"]["activeProvider"] = json!("off");
        assert!(!image_provider_configured(&settings));
        settings["image"]["activeProvider"] = json!("missing");
        assert!(!image_provider_configured(&settings));
        assert!(!image_provider_configured(&json!({})));
    }

    #[test]
    fn generated_quiz_prompt_names_the_requested_language() {
        use crate::socket::ai_validate::validate_generate_quiz;

        for (tag, name) in [
            (None, "German"),
            (Some("de"), "German"),
            (Some("en"), "English"),
            (Some("es"), "Spanish"),
            (Some("fr"), "French"),
            (Some("it"), "Italian"),
            (Some("zh"), "Chinese"),
            (Some("fr-CH"), "French"),
            (Some("pt"), "pt"),
        ] {
            let mut payload = json!({"topic": "Tiere", "count": 5});
            if let Some(tag) = tag {
                payload["language"] = json!(tag);
            }
            let (topic, count, language) = validate_generate_quiz(&payload).unwrap();
            assert_eq!(language, tag.unwrap_or("de"));
            assert!(
                quiz_prompt(&topic, count, &language).contains(&format!("questions in {name}."))
            );
        }
    }

    #[test]
    fn generated_quiz_accepts_integral_indexes_and_keeps_unmarked_questions() {
        let question = json!({"question": "Q", "answers": ["A", "B"]});
        let questions: Vec<_> = [
            json!(1),
            json!("1"),
            json!(1.0),
            json!(1.5),
            json!(2),
            Value::Null,
        ]
        .into_iter()
        .map(|index| {
            let mut question = question.clone();
            if !index.is_null() {
                question["correctIndex"] = index;
            }
            question
        })
        .collect();
        let quizz = map_llm_to_quiz(&json!({ "questions": questions }), "Topic");
        let solutions: Vec<_> = quizz["questions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|q| q["solutions"].clone())
            .collect();
        assert_eq!(
            solutions,
            [
                json!([1]),
                json!([1]),
                json!([1]),
                json!([]),
                json!([]),
                json!([])
            ]
        );
    }

    #[test]
    fn generated_single_question_reads_integral_indexes() {
        for index in [json!(1.0), json!("1")] {
            let choice = json!({"answers": ["A", "B"], "correctIndex": index});
            assert_eq!(
                map_llm_to_question("choice", &choice, "en").unwrap()["solutions"],
                json!([1])
            );
            let multiple = json!({"answers": ["A", "B", "C"], "correctIndexes": [index, "2"]});
            assert_eq!(
                map_llm_to_question("multiple-select", &multiple, "en").unwrap()["solutions"],
                json!([1, 2])
            );
        }
        let with_gap = json!({"answers": ["", "B", "C"], "correctIndex": "1"});
        let mapped = map_llm_to_question("choice", &with_gap, "en").unwrap();
        assert_eq!(mapped["answers"][1], "B");
        assert_eq!(mapped["solutions"], json!([1]));
    }

    #[test]
    fn generated_numeric_questions_read_numeric_text() {
        let math = map_llm_to_question(
            "mathematik",
            &json!({"correct": "12", "tolerance": "0", "decimals": "0"}),
            "en",
        )
        .unwrap();
        assert_eq!(math["correct"], json!(12.0));
        assert_eq!(math["tolerance"], json!(0.0));
        assert_eq!(math["decimals"], json!(0));
        let slider = map_llm_to_question(
            "slider",
            &json!({"min": "0", "max": "10", "correct": "7"}),
            "en",
        )
        .unwrap();
        assert_eq!(slider["min"], json!(0.0));
        assert_eq!(slider["max"], json!(10.0));
        assert_eq!(slider["correct"], json!(7.0));
        for correct in [Value::Null, json!("garbage"), json!("NaN"), json!("1e999")] {
            let parsed = json!({"min": "0", "max": "10", "correct": correct});
            assert_eq!(
                map_llm_to_question("mathematik", &parsed, "en"),
                Err(INVALID_OUTPUT)
            );
            assert_eq!(
                map_llm_to_question("slider", &parsed, "en"),
                Err(INVALID_OUTPUT)
            );
        }
        assert_eq!(
            map_llm_to_question("slider", &json!({"max": 10, "correct": 7}), "en"),
            Err(INVALID_OUTPUT)
        );
    }

    #[test]
    fn generated_gaps_keep_empty_segments_in_position() {
        let question = json!({
            "segments": ["", "", " is blue."],
            "slots": [{"options": ["The", "A"], "correctIndex": 0}, {"options": ["sky", "tree"], "correctIndex": 0}]
        });
        assert_eq!(
            map_llm_to_question("fill-blank", &question, "en").unwrap()["segments"],
            question["segments"]
        );
    }

    #[test]
    fn does_not_guess_missing_ai_answers() {
        let choice = json!({"question": "Q", "answers": ["A", "B"]});
        assert_eq!(
            map_llm_to_question("choice", &choice, "en"),
            Err(INVALID_OUTPUT)
        );
        assert_eq!(
            map_llm_to_question("boolean", &choice, "en").unwrap()["solutions"],
            json!([])
        );
        let marked = json!({"question": "Q", "answers": ["A", "B"], "correctIndex": 1});
        assert_eq!(
            map_llm_to_question("choice", &marked, "en").unwrap()["solutions"],
            json!([1])
        );
        assert_eq!(
            map_llm_to_question("boolean", &json!({"answer": false}), "en").unwrap()["solutions"],
            json!([1])
        );
    }

    #[test]
    fn maps_all_thirteen_types() {
        let cases: &[(&str, Value)] = &[
            (
                "choice",
                json!({"question": "Q", "answers": ["a", "b", "c", "d"], "correctIndex": 1}),
            ),
            ("boolean", json!({"question": "Q", "answer": true})),
            (
                "multiple-select",
                json!({"question": "Q", "answers": ["a", "b", "c"], "correctIndexes": [0, 2]}),
            ),
            (
                "type-answer",
                json!({"question": "Q", "acceptedAnswers": ["Berlin", "berlin"]}),
            ),
            (
                "sentence-builder",
                json!({"question": "Q", "chunks": ["The", "cat", "sat"]}),
            ),
            (
                "sequencing",
                json!({"question": "Q", "items": [{"id": "1", "label": "First"}, {"id": "2", "label": "Second"}]}),
            ),
            (
                "mathematik",
                json!({"question": "Q", "correct": 42.0, "tolerance": 0.5, "decimals": 1}),
            ),
            (
                "wortarten",
                json!({
                    "question": "Q",
                    "sentence": "Der Hund bellt.",
                    "tokens": ["Der", "Hund", "bellt"],
                    "posSet": ["Artikel", "Nomen", "Verb"],
                    "solutions": [0, 1, 2]
                }),
            ),
            (
                "fill-blank",
                json!({
                    "question": "Q",
                    "segments": ["The ", " is blue."],
                    "slots": [{"options": ["sky", "grass"], "correctIndex": 0}]
                }),
            ),
            (
                "matching",
                json!({
                    "question": "Q",
                    "leftItems": [{"label": "DE", "options": ["yes", "no"], "correctIndex": 0}]
                }),
            ),
            (
                "drop-pin",
                json!({"question": "Q", "hotspots": [{"x": 0.1, "y": 0.2, "w": 0.3, "h": 0.4}]}),
            ),
            (
                "slider",
                json!({"question": "Q", "min": 0, "max": 10, "correct": 7, "unit": "kg"}),
            ),
            (
                "poll",
                json!({"question": "Q", "answers": ["Great", "OK", "Meh"]}),
            ),
        ];

        assert_eq!(cases.len(), 13);
        for (ty, parsed) in cases {
            let built = map_llm_to_question(ty, parsed, "de").unwrap();
            assert_eq!(
                built.get("type").and_then(|v| v.as_str()),
                Some(*ty),
                "type field for {ty}"
            );
            assert!(
                built.get("question").and_then(|v| v.as_str()).is_some(),
                "question for {ty}"
            );
        }

        // Type-specific shape smoke
        let fill = map_llm_to_question(
            "fill-blank",
            &json!({
                "question": "Q",
                "segments": ["a", "b"],
                "slots": [{"options": ["x", "y"], "correctIndex": 1}]
            }),
            "en",
        )
        .unwrap();
        assert_eq!(fill["slots"].as_array().unwrap().len(), 1);
        assert_eq!(fill["segments"].as_array().unwrap().len(), 2);

        let seq = map_llm_to_question(
            "sequencing",
            &json!({"question": "Q", "items": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}]}),
            "en",
        ).unwrap();
        assert_eq!(seq["correctOrder"], json!(["a", "b"]));

        let pin = map_llm_to_question(
            "drop-pin",
            &json!({"question": "Q", "hotspots": [{"x": 0.5, "y": 0.5, "w": 0.1, "h": 0.1}]}),
            "en",
        )
        .unwrap();
        assert_eq!(pin["hotspotSpace"], json!("image"));
        assert!(pin.get("media").is_none());
        assert!(!pin["hotspots"].as_array().unwrap().is_empty());
    }

    #[test]
    fn shape_hints_cover_all_types() {
        for ty in [
            "choice",
            "boolean",
            "slider",
            "poll",
            "multiple-select",
            "type-answer",
            "sentence-builder",
            "mathematik",
            "wortarten",
            "sequencing",
            "fill-blank",
            "matching",
            "drop-pin",
        ] {
            let h = shape_hint_for_type(ty);
            assert!(h.contains("JSON shape"), "{ty}");
        }
    }
}
