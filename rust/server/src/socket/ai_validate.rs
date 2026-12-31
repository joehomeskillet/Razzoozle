//! Input validation for AI socket handlers (mirrors Node Zod validators).
//! All validation functions return translation keys; the client shows them as text.

use razzoozle_protocol::constants;
use serde_json::Value;

/// A payload only a broken or outdated client sends.
const INVALID_REQUEST: &str = "errors:ai.invalidRequest";
/// The longest question the app accepts anywhere (public submissions).
const QUESTION_MAX_CHARS: usize = 1000;

fn chars(text: &str) -> usize {
    text.chars().count()
}

/// Validate SET_SETTINGS payload. Returns the validated data or an error message.
pub fn validate_set_settings(payload: &Value) -> Result<(), String> {
    // Check basic structure
    let text = payload
        .get("text")
        .ok_or(INVALID_REQUEST)?
        .as_object()
        .ok_or(INVALID_REQUEST)?;

    let image = payload
        .get("image")
        .ok_or(INVALID_REQUEST)?
        .as_object()
        .ok_or(INVALID_REQUEST)?;

    // Validate text section
    let active = text
        .get("activeProvider")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;
    if active.is_empty() {
        return Err(INVALID_REQUEST.to_string());
    }

    let providers = text
        .get("providers")
        .and_then(|v| v.as_array())
        .ok_or(INVALID_REQUEST)?;

    for (idx, provider) in providers.iter().enumerate() {
        let obj = provider
            .as_object()
            .ok_or(INVALID_REQUEST)?;

        let id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or(INVALID_REQUEST)?;
        if id.is_empty() || chars(id) > 40 {
            return Err(INVALID_REQUEST.to_string());
        }

        let label = obj
            .get("label")
            .and_then(|v| v.as_str())
            .ok_or(INVALID_REQUEST)?;
        if label.is_empty() || chars(label) > 60 {
            return Err("errors:ai.providerLabel".to_string());
        }

        let kind = obj
            .get("kind")
            .and_then(|v| v.as_str())
            .ok_or(INVALID_REQUEST)?;
        if kind != "openai-compatible" && kind != "anthropic" {
            return Err(INVALID_REQUEST.to_string());
        }

        let model = obj
            .get("model")
            .and_then(|v| v.as_str())
            .ok_or(INVALID_REQUEST)?;
        if model.is_empty() || chars(model) > 120 {
            return Err("errors:ai.providerModel".to_string());
        }

        // Optional: baseUrl validation (if present, must be valid URL)
        if let Some(base_url) = obj.get("baseUrl").and_then(|v| v.as_str()) {
            if !base_url.starts_with("http://") && !base_url.starts_with("https://") {
                return Err("errors:ai.providerUrl".to_string());
            }
        }

        // Optional: temperature validation (0-2)
        if let Some(temp) = obj.get("temperature").and_then(|v| v.as_f64()) {
            if !(constants::AI::TEMP_MIN..=constants::AI::TEMP_MAX).contains(&temp) {
                return Err("errors:ai.providerTemperature".to_string());
            }
        }
    }

    // Validate image section
    let img_active = image
        .get("activeProvider")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;
    if img_active.is_empty() {
        return Err(INVALID_REQUEST.to_string());
    }

    let img_providers = image
        .get("providers")
        .and_then(|v| v.as_array())
        .ok_or(INVALID_REQUEST)?;

    for (idx, provider) in img_providers.iter().enumerate() {
        let obj = provider
            .as_object()
            .ok_or(INVALID_REQUEST)?;

        let id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or(INVALID_REQUEST)?;
        if id.is_empty() || chars(id) > 40 {
            return Err(INVALID_REQUEST.to_string());
        }

        let label = obj
            .get("label")
            .and_then(|v| v.as_str())
            .ok_or(INVALID_REQUEST)?;
        if label.is_empty() || chars(label) > 60 {
            return Err("errors:ai.providerLabel".to_string());
        }

        // Optional: baseUrl, workflow, resolution
        if let Some(base_url) = obj.get("baseUrl").and_then(|v| v.as_str()) {
            if !base_url.starts_with("http://") && !base_url.starts_with("https://") {
                return Err("errors:ai.providerUrl".to_string());
            }
        }

        if let Some(workflow) = obj.get("workflow").and_then(|v| v.as_str()) {
            if chars(workflow) > 300 {
                return Err("errors:ai.providerWorkflow".to_string());
            }
        }

        if let Some(_resolution) = obj.get("resolution") {
            let res = obj
                .get("resolution")
                .and_then(|v| v.as_u64())
                .ok_or(INVALID_REQUEST)?;
            if res != 512 && res != 768 && res != 1024 {
                return Err(INVALID_REQUEST.to_string());
            }
        }
    }

    Ok(())
}

/// Validate SET_KEY payload.
pub fn validate_set_key(payload: &Value) -> Result<(String, Option<String>), String> {
    let provider_id = payload
        .get("providerId")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;

    if provider_id.is_empty() || chars(provider_id) > 40 {
        return Err(INVALID_REQUEST.to_string());
    }

    let key = payload
        .get("key")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;

    if chars(key) > 400 {
        return Err("errors:ai.invalidUserKey".to_string());
    }

    // Trim and return Option<String>
    let trimmed_key = if key.trim().is_empty() {
        None
    } else {
        Some(key.trim().to_string())
    };

    Ok((provider_id.to_string(), trimmed_key))
}

/// Validate TEST_PROVIDER payload.
pub fn validate_test_provider(payload: &Value) -> Result<Option<String>, String> {
    if let Some(provider_id) = payload.get("providerId") {
        let id = provider_id.as_str().ok_or(INVALID_REQUEST)?;

        if id.is_empty() || chars(id) > 40 {
            return Err(INVALID_REQUEST.to_string());
        }

        Ok(Some(id.to_string()))
    } else {
        Ok(None)
    }
}

/// Validate GENERATE_QUESTION payload.
pub fn validate_generate_question(payload: &Value) -> Result<(String, String, String), String> {
    let topic = payload
        .get("topic")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;

    if topic.is_empty() || chars(topic) > constants::AI::TOPIC_MAX_LEN {
        return Err("errors:ai.topicLength".to_string());
    }

    let q_type = payload
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or("choice");

    // Types with a prompt and mapping in ai_provider.rs. The editor offers the
    // same list (AI_QUESTION_TYPES in QuestionEditorAIAssist.tsx).
    const ALLOWED_TYPES: &[&str] = &[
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
    ];
    if !ALLOWED_TYPES.contains(&q_type) {
        return Err("errors:ai.unsupportedType".to_string());
    }

    let language = payload
        .get("language")
        .and_then(|v| v.as_str())
        .unwrap_or("de");

    if language.len() < 2 || language.len() > 8 {
        return Err(INVALID_REQUEST.to_string());
    }

    Ok((topic.to_string(), q_type.to_string(), language.to_string()))
}

/// Validate GENERATE_DISTRACTORS payload.
pub fn validate_generate_distractors(
    payload: &Value,
) -> Result<(String, String, usize, String), String> {
    let question = payload
        .get("question")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;

    if question.is_empty() || chars(question) > QUESTION_MAX_CHARS {
        return Err("errors:ai.questionLength".to_string());
    }

    let correct = payload
        .get("correct")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;

    if correct.is_empty() || chars(correct) > 200 {
        return Err("errors:ai.answerLength".to_string());
    }

    let count = payload
        .get("count")
        .and_then(|v| v.as_u64())
        .map(|c| c as usize)
        .unwrap_or(3);

    if !(1..=3).contains(&count) {
        return Err(INVALID_REQUEST.to_string());
    }

    let language = payload
        .get("language")
        .and_then(|v| v.as_str())
        .unwrap_or("de");

    if language.len() < 2 || language.len() > 8 {
        return Err(INVALID_REQUEST.to_string());
    }

    Ok((
        question.to_string(),
        correct.to_string(),
        count,
        language.to_string(),
    ))
}

/// Validate GENERATE_QUIZ payload.
pub fn validate_generate_quiz(payload: &Value) -> Result<(String, usize, String), String> {
    let topic = payload
        .get("topic")
        .and_then(|v| v.as_str())
        .ok_or(INVALID_REQUEST)?;

    if topic.is_empty() || chars(topic) > constants::AI::TOPIC_MAX_LEN {
        return Err("errors:ai.topicLength".to_string());
    }

    let count = payload
        .get("count")
        .and_then(|v| v.as_u64())
        .ok_or(INVALID_REQUEST)?;

    if count < 1 || count > constants::AI::QUIZ_MAX_QUESTIONS as u64 {
        return Err(INVALID_REQUEST.to_string());
    }

    let language = payload
        .get("language")
        .and_then(|v| v.as_str())
        .unwrap_or("de");

    if language.len() < 2 || language.len() > 8 {
        return Err(INVALID_REQUEST.to_string());
    }

    Ok((topic.to_string(), count as usize, language.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn generate_question_accepts_all_thirteen_types() {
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
            let r = validate_generate_question(&json!({
                "topic": "Hauptstädte",
                "type": ty,
                "language": "de"
            }));
            assert!(r.is_ok(), "type {ty} should be accepted: {r:?}");
            assert_eq!(r.unwrap().1, ty);
        }
    }

    #[test]
    fn generate_question_rejects_unsupported_types_with_translatable_key() {
        for ty in ["not-a-real-type", "word-cloud", "micro-lesson"] {
            let r = validate_generate_question(&json!({
                "topic": "x",
                "type": ty,
                "language": "de"
            }));
            assert_eq!(r.unwrap_err(), "errors:ai.unsupportedType");
        }
    }

    #[test]
    fn lengths_count_characters_and_allow_a_whole_question() {
        let ok = validate_generate_distractors(&json!({
            "question": "ü".repeat(1000),
            "correct": "ä".repeat(200),
        }));
        assert!(ok.is_ok(), "{ok:?}");
        assert!(validate_generate_question(&json!({ "topic": "ö".repeat(200) })).is_ok());
        assert!(validate_generate_quiz(&json!({ "topic": "ö".repeat(200), "count": 3 })).is_ok());
        assert!(validate_set_key(&json!({ "providerId": "a", "key": "é".repeat(400) })).is_ok());
    }

    #[test]
    fn rejections_are_translation_keys() {
        let question = |question: String, correct: &str| {
            validate_generate_distractors(&json!({ "question": question, "correct": correct }))
                .unwrap_err()
        };
        assert_eq!(question("a".repeat(1001), "b"), "errors:ai.questionLength");
        assert_eq!(question(String::new(), "b"), "errors:ai.questionLength");
        assert_eq!(question("a".into(), &"b".repeat(201)), "errors:ai.answerLength");
        let topic = json!({ "topic": "a".repeat(201), "count": 3 });
        assert_eq!(validate_generate_question(&topic).unwrap_err(), "errors:ai.topicLength");
        assert_eq!(validate_generate_quiz(&topic).unwrap_err(), "errors:ai.topicLength");
        let key = json!({ "providerId": "a", "key": "k".repeat(401) });
        assert_eq!(validate_set_key(&key).unwrap_err(), "errors:ai.invalidUserKey");
        assert_eq!(validate_set_key(&json!({})).unwrap_err(), "errors:ai.invalidRequest");
        assert_eq!(validate_test_provider(&json!({ "providerId": 1 })).unwrap_err(), "errors:ai.invalidRequest");
        assert_eq!(validate_set_settings(&json!({})).unwrap_err(), "errors:ai.invalidRequest");

        let settings = |field: &str, value: Value| {
            let mut provider = json!({ "id": "a", "label": "A", "kind": "anthropic", "model": "m" });
            provider[field] = value;
            validate_set_settings(&json!({
                "text": { "activeProvider": "a", "providers": [provider] },
                "image": { "activeProvider": "a", "providers": [] },
            }))
        };
        assert!(settings("label", json!("ü".repeat(60))).is_ok());
        for (field, value, key) in [
            ("label", json!(""), "errors:ai.providerLabel"),
            ("model", json!("m".repeat(121)), "errors:ai.providerModel"),
            ("baseUrl", json!("ftp://x"), "errors:ai.providerUrl"),
            ("temperature", json!(3), "errors:ai.providerTemperature"),
        ] {
            assert_eq!(settings(field, value).unwrap_err(), key);
        }
    }
}
