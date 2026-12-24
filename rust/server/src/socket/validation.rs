//! Question validation mirroring Node's `questionValidator`
//! (`packages/common/src/validators/quizz.ts` superRefine + base schema).
//!
//! Returns `Result<(), &'static str>` where `Err` is an i18n key
//! (`errors:quizz.*`) matching the Node/Zod messages.

use razzoozle_protocol::quizz::{Question, QuestionType};
use serde_json::Value;
use std::collections::HashSet;

fn is_js_whitespace(c: char) -> bool {
    // ECMAScript String.prototype.trim(): WhiteSpace + LineTerminator
    // (includes U+FEFF BOM/ZWNBSP, which Rust's char::is_whitespace omits).
    matches!(
        c,
        '\u{0009}'..='\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

fn is_blank(s: &str) -> bool {
    s.chars().all(is_js_whitespace)
}

fn check_null_fields(obj: &serde_json::Map<String, Value>) -> Result<(), &'static str> {
    const OPTIONAL_FIELDS: &[&str] = &[
        "type",
        "media",
        "answers",
        "solutions",
        "min",
        "max",
        "correct",
        "step",
        "unit",
        "chunks",
        "practice",
        "bonus",
        "submittedBy",
        "acceptedAnswers",
        "tolerance",
        "decimals",
        "sentence",
        "tokens",
        "posSet",
        "disabledTokens",
        "items",
        "correctOrder",
        "segments",
        "slots",
        "leftItems",
        "hotspots",
    ];
    if matches!(obj.get("matchMode"), Some(Value::Null)) {
        return Err("errors:quizz.invalidMatchMode");
    }
    for key in OPTIONAL_FIELDS {
        if matches!(obj.get(*key), Some(Value::Null)) {
            return Err("errors:quizz.invalidPayload");
        }
    }
    if let Some(Value::Object(media)) = obj.get("media") {
        if matches!(media.get("type"), Some(Value::Null)) {
            return Err("errors:quizz.invalidMediaType");
        }
        if matches!(media.get("url"), Some(Value::Null)) {
            return Err("errors:quizz.invalidMediaUrl");
        }
    }
    Ok(())
}

fn is_out_of_i32_range(v: &Value) -> bool {
    if let Some(n) = v.as_i64() {
        return n < i32::MIN as i64 || n > i32::MAX as i64;
    }
    if let Some(n) = v.as_u64() {
        return n > i32::MAX as u64;
    }
    if let Some(f) = v.as_f64() {
        return f.fract() == 0.0 && (f < i32::MIN as f64 || f > i32::MAX as f64);
    }
    false
}

fn classify_serde_failure(normalized: &Value) -> &'static str {
    let Some(obj) = normalized.as_object() else {
        return "errors:quizz.invalidPayload";
    };

    if let Some(media_val) = obj.get("media") {
        if let Some(media_obj) = media_val.as_object() {
            if let Some(t) = media_obj.get("type") {
                if !matches!(t.as_str(), Some("image" | "video" | "audio")) {
                    return "errors:quizz.invalidMediaType";
                }
            }
            if !media_obj.get("url").is_some_and(|u| u.is_string()) {
                return "errors:quizz.invalidMediaUrl";
            }
        } else {
            return "errors:quizz.invalidPayload";
        }
    }

    if let Some(mode) = obj.get("matchMode") {
        if !mode.is_string() {
            return "errors:quizz.invalidMatchMode";
        }
    }

    for key in ["decimals", "cooldown", "time"] {
        if let Some(v) = obj.get(key) {
            if is_out_of_i32_range(v) {
                return "errors:quizz.integerOutOfRange";
            }
        }
    }

    for array_key in ["solutions", "disabledTokens"] {
        if let Some(arr) = obj.get(array_key).and_then(|v| v.as_array()) {
            if arr.iter().any(is_out_of_i32_range) {
                return "errors:quizz.integerOutOfRange";
            }
        }
    }

    for slot_array_key in ["slots", "leftItems"] {
        if let Some(arr) = obj.get(slot_array_key).and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(idx) = item.get("correctIndex") {
                    if is_out_of_i32_range(idx) {
                        return "errors:quizz.integerOutOfRange";
                    }
                }
            }
        }
    }

    "errors:quizz.invalidPayload"
}

fn validate_slot_base(options: &[String], correct_index: i32) -> Result<(), &'static str> {
    for opt in options {
        if is_blank(opt) {
            return Err("errors:quizz.slotOptionEmpty");
        }
    }
    if options.len() < 2 {
        return Err("errors:quizz.slotTooFewOptions");
    }
    if options.len() > 12 {
        return Err("errors:quizz.slotTooManyOptions");
    }
    if correct_index < 0 {
        return Err("errors:quizz.slotCorrectIndex");
    }
    Ok(())
}

fn validate_answer_solutions(
    question: &Question,
    min_solutions: usize,
    min_key: &'static str,
) -> Result<(), &'static str> {
    let answer_len = question.answers.as_ref().map(|a| a.len()).unwrap_or(0);
    if answer_len < 2 {
        return Err("errors:quizz.tooFewAnswers");
    }
    let Some(solutions) = question.solutions.as_ref() else {
        return Err(min_key);
    };
    if solutions.len() < min_solutions {
        return Err(min_key);
    }
    for &sol in solutions {
        if sol < 0 || (sol as usize) >= answer_len {
            return Err("errors:quizz.invalidSolutionIndex");
        }
    }
    if min_solutions > 1 {
        let unique: HashSet<i32> = solutions.iter().copied().collect();
        if unique.len() < min_solutions {
            return Err(min_key);
        }
    }
    Ok(())
}

/// Validate a question payload against the Node `questionValidator` contract.
///
/// On failure returns the first matching i18n key (e.g. `errors:quizz.questionEmpty`).
pub fn validate_question(q: &Value) -> Result<(), &'static str> {
    let mut normalized = q.clone();
    validate_and_normalize_question(&mut normalized)
}

fn normalize_i32_value(v: &mut Value) {
    if let Some(f) = v.as_f64() {
        if v.as_i64().is_none()
            && v.as_u64().is_none()
            && f.is_finite()
            && f.fract() == 0.0
            && f >= i32::MIN as f64
            && f <= i32::MAX as f64
        {
            *v = Value::Number(serde_json::Number::from(f as i64));
        }
    }
}

fn normalize_integer_fields(obj: &mut serde_json::Map<String, Value>) {
    for key in ["decimals", "cooldown", "time"] {
        if let Some(v) = obj.get_mut(key) {
            normalize_i32_value(v);
        }
    }
    for array_key in ["solutions", "disabledTokens"] {
        if let Some(arr) = obj.get_mut(array_key).and_then(|v| v.as_array_mut()) {
            for item in arr.iter_mut() {
                normalize_i32_value(item);
            }
        }
    }
    for slot_array_key in ["slots", "leftItems"] {
        if let Some(arr) = obj.get_mut(slot_array_key).and_then(|v| v.as_array_mut()) {
            for item in arr.iter_mut() {
                if let Some(idx) = item.as_object_mut().and_then(|m| m.get_mut("correctIndex")) {
                    normalize_i32_value(idx);
                }
            }
        }
    }
}

/// Validate a question payload and normalize it in place (e.g. scalar `solutions` → `[n]`,
/// integral floats like `6.0` on i32 fields → `6`) so the persisted JSON matches `Question`
/// deserialization.
pub fn validate_and_normalize_question(q: &mut Value) -> Result<(), &'static str> {
    let mut normalized = q.clone();
    if let Some(obj) = normalized.as_object_mut() {
        check_null_fields(obj)?;
        if let Some(sol) = obj.get("solutions").cloned() {
            if sol.is_number() {
                obj.insert("solutions".to_string(), serde_json::json!([sol]));
            }
        }
        normalize_integer_fields(obj);
    }

    let question: Question = serde_json::from_value(normalized.clone())
        .map_err(|_| classify_serde_failure(&normalized))?;

    validate_parsed_question(&question)?;
    *q = normalized;
    Ok(())
}

/// Validate and normalize every question in a JSON array (`quizzValidator.questions`).
pub fn validate_questions(questions_json: &mut Value) -> Result<(), &'static str> {
    let arr = questions_json
        .as_array_mut()
        .ok_or("errors:quizz.invalidPayload")?;
    if arr.is_empty() {
        return Err("errors:quizz.noQuestions");
    }
    for q in arr.iter_mut() {
        validate_and_normalize_question(q)?;
    }
    Ok(())
}

fn validate_parsed_question(question: &Question) -> Result<(), &'static str> {
    // Base: non-empty question text
    if question.question.is_empty() {
        return Err("errors:quizz.questionEmpty");
    }

    // media type & URL (Node questionMediaValidator)
    if let Some(ref media) = question.media {
        if let Some(ref media_type) = media.r#type {
            if !matches!(media_type.as_str(), "image" | "video" | "audio") {
                return Err("errors:quizz.invalidMediaType");
            }
        }
        if !is_valid_media_url(&media.url) {
            return Err("errors:quizz.invalidMediaUrl");
        }
    }

    // answers (when present): non-empty items, 2–4 length
    if let Some(ref answers) = question.answers {
        for a in answers {
            if a.is_empty() {
                return Err("errors:quizz.answerEmpty");
            }
        }
        if answers.len() < 2 {
            return Err("errors:quizz.tooFewAnswers");
        }
        if answers.len() > 4 {
            return Err("errors:quizz.tooManyAnswers");
        }
    }

    // solutions (when present): non-negative i32 indices
    if let Some(ref solutions) = question.solutions {
        for &s in solutions {
            if s < 0 {
                return Err("errors:quizz.invalidSolutionIndex");
            }
        }
    }

    // step (when present): positive finite number
    if let Some(step) = question.step {
        if !step.is_finite() || step <= 0.0 {
            return Err("errors:quizz.sliderStepPositive");
        }
    }

    // chunks (when present): non-empty, max 40 chars each, min 2 / max 16 items
    if let Some(ref chunks) = question.chunks {
        for c in chunks {
            if c.is_empty() {
                return Err("errors:quizz.chunkEmpty");
            }
            if c.chars().count() > 40 {
                return Err("errors:quizz.chunkTooLong");
            }
        }
        if chunks.len() < 2 {
            return Err("errors:quizz.tooFewChunks");
        }
        if chunks.len() > 16 {
            return Err("errors:quizz.tooManyChunks");
        }
    }

    // cooldown 3–15, time 5–120
    if !(3..=15).contains(&question.cooldown) {
        return Err("errors:quizz.cooldownRange");
    }
    if !(5..=120).contains(&question.time) {
        return Err("errors:quizz.timeRange");
    }

    // acceptedAnswers (when present): non-empty (trimmed) items ≤200 chars, max 20
    if let Some(ref accepted) = question.accepted_answers {
        for a in accepted {
            if a.chars().count() > 200 {
                return Err("errors:quizz.acceptedAnswerTooLong");
            }
            if is_blank(a) {
                return Err("errors:quizz.acceptedAnswerEmpty");
            }
        }
        if accepted.len() > 20 {
            return Err("errors:quizz.acceptedAnswersMax");
        }
    }

    // matchMode (when present): exact | normalized | fuzzy
    if let Some(ref mode) = question.match_mode {
        if !matches!(mode.as_str(), "exact" | "normalized" | "fuzzy") {
            return Err("errors:quizz.invalidMatchMode");
        }
    }

    // disabledTokens (when present): non-negative i32 indices
    if let Some(ref disabled) = question.disabled_tokens {
        for &idx in disabled {
            if idx < 0 {
                return Err("errors:quizz.invalidDisabledToken");
            }
        }
    }

    // items (when present): non-empty trimmed id & label
    if let Some(ref items) = question.items {
        for item in items {
            if is_blank(&item.id) {
                return Err("errors:quizz.sequencingItemIdEmpty");
            }
            if is_blank(&item.label) {
                return Err("errors:quizz.sequencingItemLabelEmpty");
            }
        }
    }

    // slots (when present): 2..=12 non-empty trimmed options, non-negative correctIndex
    if let Some(ref slots) = question.slots {
        for slot in slots {
            validate_slot_base(&slot.options, slot.correct_index)?;
        }
    }

    // leftItems (when present): non-empty trimmed label + slot rules
    if let Some(ref items) = question.left_items {
        for item in items {
            if is_blank(&item.label) {
                return Err("errors:quizz.matchingLabelEmpty");
            }
            validate_slot_base(&item.options, item.correct_index)?;
        }
    }

    // hotspots (when present): relative [0–1], minimum size 0.01
    if let Some(ref spots) = question.hotspots {
        for h in spots {
            if !h.x.is_finite() || !h.y.is_finite() || !h.w.is_finite() || !h.h.is_finite() {
                return Err("errors:quizz.invalidPayload");
            }
            if h.x < 0.0 || h.x > 1.0 || h.y < 0.0 || h.y > 1.0 {
                return Err("errors:quizz.dropPinHotspotBounds");
            }
            if h.w < 0.01 || h.h < 0.01 {
                return Err("errors:quizz.dropPinHotspotSize");
            }
            if h.w > 1.0 || h.h > 1.0 {
                return Err("errors:quizz.dropPinHotspotBounds");
            }
        }
    }

    // Per-type superRefine (mirrors Node)
    match question.r#type.as_ref() {
        Some(QuestionType::Slider) => {
            let (min, max, correct) = match (question.min, question.max, question.correct) {
                (Some(min), Some(max), Some(correct))
                    if min.is_finite() && max.is_finite() && correct.is_finite() =>
                {
                    (min, max, correct)
                }
                _ => return Err("errors:quizz.sliderMissing"),
            };
            if min >= max {
                return Err("errors:quizz.sliderRange");
            }
            if correct < min || correct > max {
                return Err("errors:quizz.sliderCorrect");
            }
        }
        Some(QuestionType::Poll) => {
            // Opinion vote: needs answers, no correct solution.
            if question.answers.as_ref().map(|a| a.len()).unwrap_or(0) < 2 {
                return Err("errors:quizz.tooFewAnswers");
            }
        }
        Some(QuestionType::MultipleSelect) => {
            validate_answer_solutions(&question, 2, "errors:quizz.solutionsMin2")?;
        }
        Some(QuestionType::TypeAnswer) => {
            if question
                .accepted_answers
                .as_ref()
                .map(|a| a.len())
                .unwrap_or(0)
                < 1
            {
                return Err("errors:quizz.acceptedAnswersMin");
            }
        }
        Some(QuestionType::SentenceBuilder) => {
            // Base already enforces min(2) when chunks is present; still require
            // the field itself (Node superRefine: !q.chunks || length < 2).
            if question.chunks.is_none() {
                return Err("errors:quizz.tooFewChunks");
            }
        }
        Some(QuestionType::Mathematik) => {
            // Mathematik: correct and tolerance (>= 0) required; decimals 0..=6
            match question.correct {
                Some(c) if c.is_finite() => {}
                _ => return Err("errors:quizz.mathematikCorrectMissing"),
            };

            match question.tolerance {
                Some(t) if t.is_finite() && t >= 0.0 => {}
                Some(_) => return Err("errors:quizz.mathematikToleranceNegative"),
                None => return Err("errors:quizz.mathematikToleranceMissing"),
            };

            if let Some(d) = question.decimals {
                if !(0..=6).contains(&d) {
                    return Err("errors:quizz.mathematikDecimalsRange");
                }
            }
        }
        Some(QuestionType::Wortarten) => {
            // Wortarten: sentence + tokens + solutions + disabledTokens + pos_set
            if question
                .sentence
                .as_ref()
                .map(|s| is_blank(s))
                .unwrap_or(true)
            {
                return Err("errors:quizz.sentenceEmpty");
            }
            let tokens = match &question.tokens {
                Some(t) if !t.is_empty() => t,
                _ => return Err("errors:quizz.wortartenTokensEmpty"),
            };
            if tokens.len() > 100 {
                return Err("errors:quizz.wortartenTooManyTokens");
            }
            for token in tokens {
                if is_blank(token) {
                    return Err("errors:quizz.wortartenTokenEmpty");
                }
            }
            let Some(solutions) = &question.solutions else {
                return Err("errors:quizz.wortartenSolutionsLength");
            };
            if solutions.len() != tokens.len() {
                return Err("errors:quizz.wortartenSolutionsLength");
            }
            if let Some(disabled) = &question.disabled_tokens {
                for &idx in disabled {
                    if idx < 0 || (idx as usize) >= tokens.len() {
                        return Err("errors:quizz.invalidDisabledToken");
                    }
                }
            }
            let pos_set = match &question.pos_set {
                Some(ps) if !ps.is_empty() => ps,
                _ => return Err("errors:quizz.wortartenPosSetEmpty"),
            };
            for pos in pos_set {
                if is_blank(pos) {
                    return Err("errors:quizz.wortartenPosEmpty");
                }
            }
            for &sol in solutions {
                if sol < 0 || (sol as usize) >= pos_set.len() {
                    return Err("errors:quizz.invalidSolutionIndex");
                }
            }
        }
        Some(QuestionType::Sequencing) => {
            // Sequencing: >= 2 items with unique IDs and complete, unique permutation in correctOrder.
            let items = match question.items.as_ref() {
                Some(items) if items.len() >= 2 => items,
                _ => return Err("errors:quizz.sequencingMinItems"),
            };
            let mut item_ids = HashSet::with_capacity(items.len());
            for item in items {
                if !item_ids.insert(item.id.as_str()) {
                    return Err("errors:quizz.sequencingDuplicateItemId");
                }
            }
            let order = match question.correct_order.as_ref() {
                Some(order) if order.len() == items.len() => order,
                _ => return Err("errors:quizz.sequencingOrderInvalid"),
            };
            let mut seen_order = HashSet::with_capacity(order.len());
            for id in order {
                if !item_ids.contains(id.as_str()) || !seen_order.insert(id.as_str()) {
                    return Err("errors:quizz.sequencingOrderInvalid");
                }
            }
        }
        Some(QuestionType::FillBlank) => {
            let slots = match question.slots.as_ref() {
                Some(slots) if !slots.is_empty() => slots,
                _ => return Err("errors:quizz.fillBlankMinSlots"),
            };
            if let Some(segs) = &question.segments {
                if segs.len() != slots.len() + 1 {
                    return Err("errors:quizz.fillBlankSegmentCount");
                }
            }
            for s in slots {
                if s.correct_index < 0 || (s.correct_index as usize) >= s.options.len() {
                    return Err("errors:quizz.slotCorrectIndex");
                }
            }
        }
        Some(QuestionType::Matching) => {
            let items = match question.left_items.as_ref() {
                Some(items) if !items.is_empty() => items,
                _ => return Err("errors:quizz.matchingMinItems"),
            };
            for i in items {
                if i.correct_index < 0 || (i.correct_index as usize) >= i.options.len() {
                    return Err("errors:quizz.slotCorrectIndex");
                }
            }
        }
        Some(QuestionType::DropPin) => {
            let Some(media) = question.media.as_ref() else {
                return Err("errors:quizz.dropPinMediaRequired");
            };
            if media.url.is_empty() || media.r#type.as_deref() != Some("image") {
                return Err("errors:quizz.dropPinMediaRequired");
            }
            let spots = match question.hotspots.as_ref() {
                Some(h) if !h.is_empty() => h,
                _ => return Err("errors:quizz.dropPinMinHotspots"),
            };
            for h in spots {
                if h.x + h.w > 1.0 + 1e-9 || h.y + h.h > 1.0 + 1e-9 {
                    return Err("errors:quizz.dropPinHotspotBounds");
                }
            }
        }
        Some(QuestionType::WordCloud) | Some(QuestionType::Brainstorm) => {
            // Word cloud / brainstorm: unscored collection formats, same shape as poll
            // — need seed answers, no correct solution required.
            if question.answers.as_ref().map(|a| a.len()).unwrap_or(0) < 2 {
                return Err("errors:quizz.tooFewAnswers");
            }
        }
        Some(QuestionType::Confidence) | Some(QuestionType::MicroLesson) => {
            // Confidence / micro-lesson: unscored, no extra fields required
        }
        // choice / boolean / None → default (allows >=1 solution for existing data compat)
        _ => {
            validate_answer_solutions(&question, 1, "errors:quizz.noSolution")?;
        }
    }

    Ok(())
}

/// Absolute http(s) URL or site-relative `/media/` / `/theme/` path (no `..`).
fn is_valid_media_url(url: &str) -> bool {
    if url.is_empty() {
        return false;
    }
    // Node: /^https?:\/\/\S+$/ — at least one non-whitespace char after scheme
    if let Some(rest) = url.strip_prefix("https://") {
        return !rest.is_empty() && !rest.chars().any(|c| c.is_whitespace());
    }
    if let Some(rest) = url.strip_prefix("http://") {
        return !rest.is_empty() && !rest.chars().any(|c| c.is_whitespace());
    }
    if url.contains("..") {
        return false;
    }
    if let Some(rest) = url.strip_prefix("/media/") {
        return !rest.is_empty() && !rest.chars().any(|c| c.is_whitespace());
    }
    if let Some(rest) = url.strip_prefix("/theme/") {
        return !rest.is_empty() && !rest.chars().any(|c| c.is_whitespace());
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn choice_ok() {
        let q = json!({
            "question": "2+2?",
            "type": "choice",
            "answers": ["3", "4"],
            "solutions": [1],
            "cooldown": 5,
            "time": 20
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn empty_question() {
        let q = json!({
            "question": "",
            "answers": ["a", "b"],
            "solutions": [0],
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(validate_question(&q), Err("errors:quizz.questionEmpty"));
    }

    #[test]
    fn slider_missing() {
        let q = json!({
            "question": "age?",
            "type": "slider",
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(validate_question(&q), Err("errors:quizz.sliderMissing"));
    }

    #[test]
    fn multiple_select_needs_two_solutions() {
        let q = json!({
            "question": "pick two",
            "type": "multiple-select",
            "answers": ["a", "b", "c"],
            "solutions": [0],
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(validate_question(&q), Err("errors:quizz.solutionsMin2"));
    }

    #[test]
    fn type_answer_needs_accepted() {
        let q = json!({
            "question": "capital?",
            "type": "type-answer",
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_question(&q),
            Err("errors:quizz.acceptedAnswersMin")
        );
    }

    #[test]
    fn solutions_number_normalized() {
        let mut q = json!({
            "question": "2+2?",
            "answers": ["3", "4"],
            "solutions": 1,
            "cooldown": 5,
            "time": 20
        });
        assert!(validate_and_normalize_question(&mut q).is_ok());
        assert_eq!(q.get("solutions"), Some(&json!([1])));
    }

    #[test]
    fn chunks_on_choice_rejected() {
        // Base schema min(2) applies to any type when chunks is present.
        let q = json!({
            "question": "2+2?",
            "type": "choice",
            "answers": ["3", "4"],
            "solutions": [1],
            "chunks": ["one"],
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(validate_question(&q), Err("errors:quizz.tooFewChunks"));
    }

    #[test]
    fn scheme_only_url_rejected() {
        let q = json!({
            "question": "look?",
            "type": "choice",
            "answers": ["a", "b"],
            "solutions": [0],
            "media": { "type": "image", "url": "https://" },
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(validate_question(&q), Err("errors:quizz.invalidMediaUrl"));
    }

    #[test]
    fn valid_http_url_with_path() {
        let q = json!({
            "question": "look?",
            "type": "choice",
            "answers": ["a", "b"],
            "solutions": [0],
            "media": { "type": "image", "url": "http://example.com/img.jpg" },
            "cooldown": 5,
            "time": 20
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn mathematik_valid() {
        let q = json!({
            "question": "What is 2+2?",
            "type": "mathematik",
            "correct": 4.0,
            "tolerance": 0.1,
            "decimals": 2,
            "cooldown": 5,
            "time": 20
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn mathematik_missing_correct() {
        let q = json!({
            "question": "What is 2+2?",
            "type": "mathematik",
            "tolerance": 0.1,
            "decimals": 2,
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_question(&q),
            Err("errors:quizz.mathematikCorrectMissing")
        );
    }

    #[test]
    fn mathematik_negative_tolerance() {
        let q = json!({
            "question": "What is 2+2?",
            "type": "mathematik",
            "correct": 4.0,
            "tolerance": -0.1,
            "decimals": 2,
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_question(&q),
            Err("errors:quizz.mathematikToleranceNegative")
        );
    }

    #[test]
    fn mathematik_decimals_out_of_range() {
        let q = json!({
            "question": "What is 2+2?",
            "type": "mathematik",
            "correct": 4.0,
            "tolerance": 0.1,
            "decimals": 10,
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_question(&q),
            Err("errors:quizz.mathematikDecimalsRange")
        );
    }

    #[test]
    fn sequencing_valid() {
        let q = json!({
            "question": "Order the steps",
            "type": "sequencing",
            "items": [
                { "id": "item-1", "label": "Boil water" },
                { "id": "item-2", "label": "Add tea bag" },
                { "id": "item-3", "label": "Pour" }
            ],
            "correctOrder": ["item-1", "item-3", "item-2"],
            "cooldown": 5,
            "time": 15
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn sequencing_without_answers_is_not_too_few_answers() {
        // Regression: Sequencing used to fall through to choice default.
        let q = json!({
            "question": "Order the steps",
            "type": "sequencing",
            "items": [
                { "id": "a", "label": "A" },
                { "id": "b", "label": "B" }
            ],
            "correctOrder": ["a", "b"],
            "cooldown": 5,
            "time": 15
        });
        assert_ne!(validate_question(&q), Err("errors:quizz.tooFewAnswers"));
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn sequencing_missing_items() {
        let q = json!({
            "question": "Order the steps",
            "type": "sequencing",
            "correctOrder": ["a", "b"],
            "cooldown": 5,
            "time": 15
        });
        assert_eq!(
            validate_question(&q),
            Err("errors:quizz.sequencingMinItems")
        );
    }

    #[test]
    fn sequencing_order_id_not_in_items() {
        let q = json!({
            "question": "Order the steps",
            "type": "sequencing",
            "items": [
                { "id": "a", "label": "A" },
                { "id": "b", "label": "B" }
            ],
            "correctOrder": ["a", "c"],
            "cooldown": 5,
            "time": 15
        });
        assert_eq!(
            validate_question(&q),
            Err("errors:quizz.sequencingOrderInvalid")
        );
    }

    #[test]
    fn word_cloud_valid() {
        let q = json!({
            "question": "Share words about nature",
            "type": "word-cloud",
            "answers": ["tree", "flower"],
            "cooldown": 5,
            "time": 30
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn word_cloud_too_few_answers() {
        let q = json!({
            "question": "Share words about nature",
            "type": "word-cloud",
            "answers": ["tree"],
            "cooldown": 5,
            "time": 30
        });
        assert_eq!(validate_question(&q), Err("errors:quizz.tooFewAnswers"));
    }

    #[test]
    fn word_cloud_no_solution_required() {
        let q = json!({
            "question": "Share words about nature",
            "type": "word-cloud",
            "answers": ["tree", "flower"],
            "cooldown": 5,
            "time": 30
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn brainstorm_valid() {
        let q = json!({
            "question": "Ideas for improvement?",
            "type": "brainstorm",
            "answers": ["fast", "reliable"],
            "cooldown": 5,
            "time": 45
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn brainstorm_too_few_answers() {
        let q = json!({
            "question": "Ideas for improvement?",
            "type": "brainstorm",
            "answers": ["fast"],
            "cooldown": 5,
            "time": 45
        });
        assert_eq!(validate_question(&q), Err("errors:quizz.tooFewAnswers"));
    }

    #[test]
    fn brainstorm_no_solution_required() {
        let q = json!({
            "question": "Ideas for improvement?",
            "type": "brainstorm",
            "answers": ["fast", "reliable"],
            "cooldown": 5,
            "time": 45
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn confidence_valid() {
        let q = json!({
            "question": "Are you confident?",
            "type": "confidence",
            "cooldown": 5,
            "time": 10
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn confidence_permissive() {
        let q = json!({
            "question": "Are you confident?",
            "type": "confidence",
            "cooldown": 5,
            "time": 10
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn micro_lesson_valid() {
        let q = json!({
            "question": "Watch this lesson",
            "type": "micro-lesson",
            "cooldown": 5,
            "time": 60
        });
        assert!(validate_question(&q).is_ok());
    }

    #[test]
    fn micro_lesson_permissive() {
        let q = json!({
            "question": "Watch this lesson",
            "type": "micro-lesson",
            "cooldown": 5,
            "time": 60
        });
        assert!(validate_question(&q).is_ok());
    }

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct QuestionFixtureCase {
        name: String,
        valid: bool,
        expected_error: Option<String>,
        question: Value,
    }

    #[test]
    fn shared_question_cases_fixture() {
        let raw = include_str!(
            "../../../../packages/common/src/validators/__fixtures__/question-cases.json"
        );
        let cases: Vec<QuestionFixtureCase> =
            serde_json::from_str(raw).expect("valid question-cases.json");
        assert!(!cases.is_empty());

        for case in cases {
            let res = validate_question(&case.question);
            if case.valid {
                assert!(
                    res.is_ok(),
                    "case '{}' should be valid, got {:?}",
                    case.name,
                    res
                );
            } else {
                let expected = case
                    .expected_error
                    .as_deref()
                    .expect("invalid fixture case must specify expectedError");
                assert_eq!(
                    res,
                    Err(expected),
                    "case '{}' expected {}, got {:?}",
                    case.name,
                    expected,
                    res
                );
            }
        }
    }

    #[test]
    fn raw_json_integral_float_tokens_normalized_to_i32() {
        let raw = r#"{
            "question": "What is 2+2?",
            "type": "mathematik",
            "correct": 4,
            "tolerance": 0.1,
            "decimals": 6.0,
            "cooldown": 5.0,
            "time": 20.0
        }"#;
        let mut q: Value = serde_json::from_str(raw).expect("valid raw json");
        validate_and_normalize_question(&mut q)
            .expect("integral JSON float tokens like 6.0 should normalize cleanly");
        assert_eq!(q["decimals"].as_i64(), Some(6));
        assert_eq!(q["cooldown"].as_i64(), Some(5));
        assert_eq!(q["time"].as_i64(), Some(20));

        let non_integral_raw = r#"{
            "question": "What is 2+2?",
            "type": "mathematik",
            "correct": 4,
            "tolerance": 0.1,
            "decimals": 6.5,
            "cooldown": 5,
            "time": 20
        }"#;
        let mut non_int_q: Value = serde_json::from_str(non_integral_raw).expect("valid raw json");
        assert_eq!(
            validate_and_normalize_question(&mut non_int_q),
            Err("errors:quizz.invalidPayload")
        );
    }
}
