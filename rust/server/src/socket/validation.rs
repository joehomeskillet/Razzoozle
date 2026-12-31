//! Question validation mirroring Node's `questionValidator`
//! (`packages/common/src/validators/quizz.ts` superRefine + base schema).
//!
//! Returns `Result<(), &'static str>` where `Err` is an i18n key
//! (`errors:quizz.*`) matching the Node/Zod messages.

use crate::db;
use razzoozle_protocol::quizz::{Question, QuestionType, SliderPrecision};
use regex::Regex;
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::LazyLock;

mod math_text;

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

pub(crate) fn is_blank(s: &str) -> bool {
    s.chars().all(is_js_whitespace)
}

fn trim_js(s: &str) -> &str {
    s.trim_matches(is_js_whitespace)
}

static WORD_LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[([^\]\n]+)\]\([^()\n]*\)").unwrap());
static WORD_EDGES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[\p{P}`~]+|[\p{P}`~]+$").unwrap());
static WORD_MARKERS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\*+|~+|`+").unwrap());

// The editor's Markdown regex closes with the same delimiter it opened with.
// Rust's regex engine has no backreferences. Within each word, pick the longest
// opener that can close and then its first closer with nonempty content.
fn without_word_markers(word: &str) -> std::borrow::Cow<'_, str> {
    let mut later = [0; 3];
    let mut runs = Vec::new();
    for run in WORD_MARKERS.find_iter(word) {
        let (kind, max_width, min_width) = match run.as_str().as_bytes()[0] {
            b'*' => (0, 3, 1),
            b'~' => (1, 2, 2),
            _ => (2, usize::MAX, 1),
        };
        runs.push((run.range(), kind, max_width, min_width, 0));
    }
    for (range, kind, _, _, later_width) in runs.iter_mut().rev() {
        *later_width = later[*kind];
        later[*kind] = later[*kind].max(range.len());
    }

    let mut stripped = String::new();
    let mut consumed = 0;
    let mut i = 0;
    while let Some((range, kind, max_width, min_width, later_width)) = runs.get(i) {
        let start = range.start.max(consumed);
        let remaining = range.end - start;
        let in_run = (remaining - 1) / 2;
        let width = remaining.min(*max_width).min(in_run.max(*later_width));
        if width < *min_width {
            i += 1;
            continue;
        }
        let content = start + width;
        let close = if width <= in_run {
            content + 1
        } else {
            i += 1;
            while runs[i].1 != *kind || runs[i].0.len() < width {
                i += 1;
            }
            runs[i].0.start
        };
        stripped.push_str(&word[consumed..start]);
        stripped.push_str(&word[content..close]);
        consumed = close + width;
        if consumed == runs[i].0.end {
            i += 1;
        }
    }
    if consumed == 0 {
        return word.into();
    }
    stripped.push_str(&word[consumed..]);
    stripped.into()
}

fn wortarten_word_key(token: &str) -> String {
    let label = WORD_LINK.replace_all(token, "$1");
    let mut parts = label.split_inclusive(is_js_whitespace);
    match (parts.next(), parts.next()) {
        (Some(word), None) => WORD_EDGES
            .replace_all(&without_word_markers(word), "")
            .into_owned(),
        _ => {
            let stripped: String = label
                .split_inclusive(is_js_whitespace)
                .map(without_word_markers)
                .collect();
            WORD_EDGES.replace_all(&stripped, "").into_owned()
        }
    }
}

fn wortarten_tokens_match(sentence: &str, tokens: &[String]) -> bool {
    WORD_LINK
        .replace_all(sentence, "$1")
        .split(is_js_whitespace)
        .map(wortarten_word_key)
        .filter(|word| !word.is_empty())
        .eq(tokens
            .iter()
            .map(|token| wortarten_word_key(token))
            .filter(|word| !word.is_empty()))
}

const INVALID_PAYLOAD: &str = "errors:quizz.invalidPayload";

fn require(ok: bool, error: &'static str) -> Result<(), &'static str> {
    ok.then_some(()).ok_or(error)
}

fn check_i32(value: &Value, error: &'static str) -> Result<(), &'static str> {
    let number = value.as_f64().filter(|n| n.fract() == 0.0).ok_or(error)?;
    require(
        (i32::MIN as f64..=i32::MAX as f64).contains(&number),
        "errors:quizz.integerOutOfRange",
    )
}

fn check_strings(
    value: Option<&Value>,
    list_error: &'static str,
    item_error: &'static str,
) -> Result<(), &'static str> {
    let Some(value) = value else { return Ok(()) };
    let items = value.as_array().ok_or(list_error)?;
    require(items.iter().all(Value::is_string), item_error)
}

/// Objects of an optional list field; a missing field yields no objects.
fn objects<'a>(
    value: Option<&'a Value>,
    list_error: &'static str,
) -> Result<Vec<&'a serde_json::Map<String, Value>>, &'static str> {
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    let items = value.as_array().ok_or(list_error)?;
    items
        .iter()
        .map(|item| item.as_object().ok_or(INVALID_PAYLOAD))
        .collect()
}

/// JSON types per field, as in the Zod base schema. A known field with a wrong type
/// (`null` included) reports the key of that field instead of `invalidPayload`.
fn check_field_types(question: &Value) -> Result<(), &'static str> {
    const NULL: &Value = &Value::Null;
    let q = question.as_object().ok_or(INVALID_PAYLOAD)?;
    let check =
        |key: &str, ok: fn(&Value) -> bool, error| require(q.get(key).is_none_or(ok), error);

    require(
        q.get("question").is_some_and(Value::is_string),
        "errors:quizz.questionEmpty",
    )?;
    if let Some(media) = q.get("media") {
        let media = media.as_object().ok_or(INVALID_PAYLOAD)?;
        require(
            media.get("type").is_none_or(Value::is_string),
            "errors:quizz.invalidMediaType",
        )?;
        require(
            media.get("url").is_some_and(Value::is_string),
            "errors:quizz.invalidMediaUrl",
        )?;
    }
    check("min", Value::is_number, "errors:quizz.sliderMissing")?;
    check("max", Value::is_number, "errors:quizz.sliderMissing")?;
    check(
        "correct",
        Value::is_number,
        "errors:quizz.mathematikCorrectMissing",
    )?;
    check("step", Value::is_number, "errors:quizz.sliderStepPositive")?;
    check(
        "precision",
        |value| SliderPrecision::deserialize(value).is_ok(),
        INVALID_PAYLOAD,
    )?;
    check(
        "tolerance",
        Value::is_number,
        "errors:quizz.mathematikToleranceMissing",
    )?;
    check("unit", Value::is_string, INVALID_PAYLOAD)?;
    check(
        "hotspotSpace",
        |space| matches!(space.as_str(), Some("image" | "frame")),
        INVALID_PAYLOAD,
    )?;
    check("submittedBy", Value::is_string, INVALID_PAYLOAD)?;
    check("practice", Value::is_boolean, INVALID_PAYLOAD)?;
    check("bonus", Value::is_boolean, INVALID_PAYLOAD)?;
    check(
        "matchMode",
        Value::is_string,
        "errors:quizz.invalidMatchMode",
    )?;
    check("sentence", Value::is_string, "errors:quizz.sentenceEmpty")?;

    check_i32(
        q.get("cooldown").unwrap_or(NULL),
        "errors:quizz.cooldownRange",
    )?;
    check_i32(q.get("time").unwrap_or(NULL), "errors:quizz.timeRange")?;
    if let Some(decimals) = q.get("decimals") {
        check_i32(decimals, "errors:quizz.mathematikDecimalsRange")?;
    }
    for (key, error) in [
        ("solutions", "errors:quizz.invalidSolutionIndex"),
        ("disabledTokens", "errors:quizz.invalidDisabledToken"),
    ] {
        if let Some(indices) = q.get(key) {
            for index in indices.as_array().ok_or(error)? {
                check_i32(index, error)?;
            }
        }
    }

    for (key, list_error, item_error) in [
        (
            "answers",
            "errors:quizz.tooFewAnswers",
            "errors:quizz.answerEmpty",
        ),
        (
            "chunks",
            "errors:quizz.tooFewChunks",
            "errors:quizz.chunkEmpty",
        ),
        (
            "acceptedAnswers",
            "errors:quizz.acceptedAnswersMin",
            "errors:quizz.acceptedAnswerEmpty",
        ),
        (
            "tokens",
            "errors:quizz.wortartenTokensEmpty",
            "errors:quizz.wortartenTokenEmpty",
        ),
        (
            "posSet",
            "errors:quizz.wortartenPosSetEmpty",
            "errors:quizz.wortartenPosEmpty",
        ),
        (
            "correctOrder",
            "errors:quizz.sequencingOrderInvalid",
            "errors:quizz.sequencingOrderInvalid",
        ),
        (
            "segments",
            "errors:quizz.fillBlankSegmentCount",
            "errors:quizz.fillBlankSegmentCount",
        ),
    ] {
        check_strings(q.get(key), list_error, item_error)?;
    }

    for item in objects(q.get("items"), "errors:quizz.sequencingMinItems")? {
        require(
            item.get("id").is_some_and(Value::is_string),
            "errors:quizz.sequencingItemIdEmpty",
        )?;
        require(
            item.get("label").is_some_and(Value::is_string),
            "errors:quizz.sequencingItemLabelEmpty",
        )?;
    }
    let slots = objects(q.get("slots"), "errors:quizz.fillBlankMinSlots")?;
    let left_items = objects(q.get("leftItems"), "errors:quizz.matchingMinItems")?;
    for item in &left_items {
        require(
            item.get("label").is_some_and(Value::is_string),
            "errors:quizz.matchingLabelEmpty",
        )?;
    }
    for slot in slots.iter().chain(&left_items) {
        check_strings(
            Some(slot.get("options").unwrap_or(NULL)),
            "errors:quizz.slotTooFewOptions",
            "errors:quizz.slotOptionEmpty",
        )?;
        check_i32(
            slot.get("correctIndex").unwrap_or(NULL),
            "errors:quizz.slotCorrectIndex",
        )?;
    }
    for zone in objects(q.get("hotspots"), "errors:quizz.dropPinMinHotspots")? {
        for (key, error) in [
            ("x", "errors:quizz.dropPinHotspotBounds"),
            ("y", "errors:quizz.dropPinHotspotBounds"),
            ("w", "errors:quizz.dropPinHotspotSize"),
            ("h", "errors:quizz.dropPinHotspotSize"),
        ] {
            require(zone.get(key).is_some_and(Value::is_number), error)?;
        }
    }
    Ok(())
}

fn validate_slot_base(
    options: &[String],
    correct_index: i32,
    writing: bool,
) -> Result<(), &'static str> {
    for opt in options {
        if writing && is_blank(opt) {
            return Err("errors:quizz.slotOptionEmpty");
        }
    }
    if options.len() < 2 {
        return Err("errors:quizz.slotTooFewOptions");
    }
    if options.len() > 12 {
        return Err("errors:quizz.slotTooManyOptions");
    }
    // Answers are scored by index: of two equal options, one would count as wrong.
    if writing {
        let mut seen = HashSet::with_capacity(options.len());
        for option in options {
            if !seen.insert(trim_js(option)) {
                return Err("errors:quizz.duplicateAnswer");
            }
        }
    }
    if correct_index < 0 {
        return Err("errors:quizz.slotCorrectIndex");
    }
    Ok(())
}

/// Every given solution must point at an existing answer.
fn validate_solution_bounds(question: &Question) -> Result<(), &'static str> {
    let answer_len = question.answers.as_ref().map_or(0, Vec::len);
    let in_bounds = |&index: &i32| usize::try_from(index).is_ok_and(|i| i < answer_len);
    require(
        question.solutions.iter().flatten().all(in_bounds),
        "errors:quizz.invalidSolutionIndex",
    )
}

fn validate_answer_solutions(
    question: &Question,
    min_solutions: usize,
    min_key: &'static str,
    writing: bool,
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
    if !writing {
        return Ok(());
    }
    validate_solution_bounds(question)?;
    if min_solutions > 1 {
        let unique: HashSet<i32> = solutions.iter().copied().collect();
        if unique.len() < min_solutions {
            return Err(min_key);
        }
    }
    Ok(())
}

/// Largest whole number a slider value keeps exactly: the answer protocol
/// carries it as f64 (JavaScript's `Number.MAX_SAFE_INTEGER`).
const SLIDER_LIMIT: f64 = 9_007_199_254_740_991.0;

/// Validate a stored question against the Node `questionReadValidator` contract.
/// Writes go through the stricter `validate_and_normalize_question`.
///
/// On failure returns the first matching i18n key (e.g. `errors:quizz.questionEmpty`).
pub fn validate_question(q: &Value) -> Result<(), &'static str> {
    normalize_question_for_read(&mut q.clone())
}

/// Validate a question and leave it in the normalized form that must be persisted.
pub fn validate_and_normalize_question(q: &mut Value) -> Result<(), &'static str> {
    normalize_question(q, true)
}

pub(crate) fn normalize_question_for_read(q: &mut Value) -> Result<(), &'static str> {
    normalize_question(q, false)
}

fn normalize_question(q: &mut Value, writing: bool) -> Result<(), &'static str> {
    use QuestionType::*;

    const INVALID_QUESTION_TYPE: &str = "errors:quizz.invalidQuestionType";
    let fields = q.as_object_mut().ok_or(INVALID_PAYLOAD)?;
    let kind = match fields.get("type") {
        None => None,
        Some(value @ Value::String(_)) => {
            Some(QuestionType::deserialize(value).map_err(|_| INVALID_QUESTION_TYPE)?)
        }
        Some(_) => return Err(INVALID_QUESTION_TYPE),
    };
    // Drop fields left by older editors after a question type change.
    fields.retain(|field, _| match field.as_str() {
        "answers" => matches!(
            kind,
            None | Some(
                Choice | Boolean | MultipleSelect | Poll | WordCloud | Brainstorm | MicroLesson
            )
        ),
        "solutions" => matches!(
            kind,
            None | Some(Choice | Boolean | MultipleSelect | Wortarten)
        ),
        "min" | "max" | "step" | "precision" => matches!(kind, Some(Slider)),
        "correct" | "unit" => matches!(kind, Some(Slider | Mathematik)),
        "tolerance" | "decimals" => matches!(kind, Some(Mathematik)),
        "acceptedAnswers" | "matchMode" => matches!(kind, Some(TypeAnswer)),
        "chunks" => matches!(kind, Some(SentenceBuilder)),
        "sentence" | "tokens" | "posSet" | "disabledTokens" => matches!(kind, Some(Wortarten)),
        "items" | "correctOrder" => matches!(kind, Some(Sequencing)),
        "segments" | "slots" => matches!(kind, Some(FillBlank)),
        "leftItems" => matches!(kind, Some(Matching)),
        "hotspots" | "hotspotSpace" => matches!(kind, Some(DropPin)),
        _ => true,
    });
    // The editor can send blank slots for optional examples.
    if matches!(kind, Some(WordCloud | Brainstorm)) {
        if let Some(answers) = fields.get_mut("answers").and_then(Value::as_array_mut) {
            if answers.len() <= 4 {
                answers.retain(|answer| !answer.as_str().is_some_and(is_blank));
            }
        }
    }
    db::normalize_question(q);
    check_field_types(q)?;
    let question = Question::deserialize(&*q).map_err(|_| INVALID_PAYLOAD)?;
    validate_parsed_question(&question, writing)
}

/// `quizzValidator.themeId` of a quiz payload: optional string of at most 80
/// Unicode scalar values. A wrong type (`null` included) is an error, not a missing field.
pub fn validate_theme_id(quiz: &Value) -> Result<Option<String>, &'static str> {
    let Some(theme_id) = quiz.get("themeId") else {
        return Ok(None);
    };
    let theme_id = theme_id.as_str().ok_or(INVALID_PAYLOAD)?;
    require(
        theme_id.chars().count() <= 80,
        "errors:quizz.themeIdTooLong",
    )?;
    Ok(Some(theme_id.to_string()))
}

fn validate_parsed_question(question: &Question, writing: bool) -> Result<(), &'static str> {
    // Older editors stored texts of only whitespace; those stay readable.
    let is_blank = |text: &str| {
        if writing {
            is_blank(text)
        } else {
            text.is_empty()
        }
    };

    // Base: non-empty question text
    if is_blank(&question.question) {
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

    // Answers (when present): non-empty items, with limits depending on the format.
    if let Some(ref answers) = question.answers {
        for a in answers {
            if is_blank(a) {
                return Err("errors:quizz.answerEmpty");
            }
        }
        let min_answers = match question.r#type {
            Some(QuestionType::WordCloud | QuestionType::Brainstorm) => 0,
            Some(QuestionType::MicroLesson) => 1,
            _ => 2,
        };
        if answers.len() < min_answers {
            return Err("errors:quizz.tooFewAnswers");
        }
        if answers.len() > 4 {
            return Err("errors:quizz.tooManyAnswers");
        }
        if writing
            && matches!(
                question.r#type,
                None | Some(
                    QuestionType::Choice
                        | QuestionType::Boolean
                        | QuestionType::MultipleSelect
                        | QuestionType::Poll
                )
            )
        {
            let mut seen = HashSet::with_capacity(answers.len());
            for answer in answers {
                // Case counts: "das Essen" and "das essen" are different answers in a spelling question.
                let normalized = trim_js(answer);
                if !normalized.is_empty() && !seen.insert(normalized) {
                    return Err("errors:quizz.duplicateAnswer");
                }
            }
        }
    }

    // solutions (when present): non-negative i32 indices (Wortarten checks -1 separately)
    if !matches!(question.r#type, Some(QuestionType::Wortarten)) {
        if let Some(ref solutions) = question.solutions {
            for &s in solutions {
                if s < 0 {
                    return Err("errors:quizz.invalidSolutionIndex");
                }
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
            if is_blank(c) {
                return Err("errors:quizz.chunkEmpty");
            }
            if (writing || c.chars().count() > 40) && !math_text::chunk_fits(c) {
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
            if a.chars().count() > razzoozle_protocol::constants::quizz::TYPE_ANSWER_MAX_CHARS {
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
            validate_slot_base(&slot.options, slot.correct_index, writing)?;
        }
    }

    // leftItems (when present): non-empty trimmed label + slot rules
    if let Some(ref items) = question.left_items {
        for item in items {
            if is_blank(&item.label) {
                return Err("errors:quizz.matchingLabelEmpty");
            }
            validate_slot_base(&item.options, item.correct_index, writing)?;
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
            if writing
                && [min, max, correct, question.step.unwrap_or(0.0)]
                    .iter()
                    .any(|value| value.abs() > SLIDER_LIMIT)
            {
                return Err("errors:quizz.sliderBounds");
            }
            if min >= max {
                return Err("errors:quizz.sliderRange");
            }
            if correct < min || correct > max {
                return Err("errors:quizz.sliderCorrect");
            }
            // An answer beside the step grid stays playable: the editor only points it out.
            if let (true, Some(step)) = (writing, question.step) {
                if step - (max - min) > 4.0 * f64::EPSILON * step {
                    return Err("errors:quizz.sliderStepRange");
                }
            }
        }
        Some(QuestionType::MultipleSelect) => {
            validate_answer_solutions(question, 2, "errors:quizz.solutionsMin2", writing)?;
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
        // Incomplete questions of these two types stay readable, so they can be repaired.
        Some(QuestionType::Mathematik | QuestionType::Wortarten) if !writing => {}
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
            let sentence = question.sentence.as_deref().unwrap_or_default();
            if is_blank(sentence) {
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
                // Without an active word nobody can answer the question.
                if (0..tokens.len()).all(|i| disabled.contains(&(i as i32))) {
                    return Err("errors:quizz.invalidDisabledToken");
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
                if sol < 0 {
                    return Err("errors:quizz.wortartenMissingPos");
                }
                if (sol as usize) >= pos_set.len() {
                    return Err("errors:quizz.invalidSolutionIndex");
                }
            }
            require(
                wortarten_tokens_match(sentence, tokens),
                "errors:quizz.wortartenTokensMismatch",
            )?;
        }
        Some(QuestionType::Sequencing) => {
            // Sequencing: >= 2 items with unique IDs and complete, unique permutation in correctOrder.
            let items = match question.items.as_ref() {
                Some(items) if items.len() >= 2 => items,
                _ => return Err("errors:quizz.sequencingMinItems"),
            };
            let mut item_ids = HashSet::with_capacity(items.len());
            for item in items {
                if !item_ids.insert(item.id.as_str()) && writing {
                    return Err("errors:quizz.sequencingDuplicateItemId");
                }
            }
            if writing {
                let mut item_labels = HashSet::with_capacity(items.len());
                for item in items {
                    let normalized = trim_js(&item.label);
                    if !normalized.is_empty() && !item_labels.insert(normalized) {
                        return Err("errors:quizz.sequencingDuplicateLabel");
                    }
                }
            }
            let order = match question.correct_order.as_ref() {
                Some(order) if order.len() == items.len() => order,
                _ => return Err("errors:quizz.sequencingOrderInvalid"),
            };
            let mut seen_order = HashSet::with_capacity(order.len());
            for id in order {
                let known_once = item_ids.contains(id.as_str()) && seen_order.insert(id.as_str());
                if writing && !known_once {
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
            if media.url.is_empty() || (writing && media.r#type.as_deref() != Some("image")) {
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
        Some(QuestionType::Poll) => {
            // Polls need options even though they are unscored.
            if question.answers.is_none() {
                return Err("errors:quizz.tooFewAnswers");
            }
        }
        // The lines are the slide content: a written lesson needs at least one.
        Some(QuestionType::MicroLesson) => {
            require(
                !writing || question.answers.is_some(),
                "errors:quizz.answerEmpty",
            )?;
        }
        // Unscored: no extra fields required.
        Some(QuestionType::Confidence | QuestionType::WordCloud | QuestionType::Brainstorm) => {}
        // choice / boolean / None → default (allows >=1 solution for existing data compat)
        _ => {
            validate_answer_solutions(question, 1, "errors:quizz.noSolution", writing)?;
        }
    }

    // Wortarten solutions point into posSet and are checked in that branch.
    if !writing || matches!(question.r#type, Some(QuestionType::Wortarten)) {
        return Ok(());
    }
    validate_solution_bounds(question)
}

pub fn validate_cover(cover: &str) -> Result<(), &'static str> {
    if matches!(
        cover,
        "rz:animals"
            | "rz:books"
            | "rz:computer"
            | "rz:geometry"
            | "rz:history"
            | "rz:lab"
            | "rz:music"
            | "rz:space"
            | "rz:classic"
            | "rz:deep_sea_escape"
            | "rz:flower_battle"
            | "rz:pyramid_climb"
    ) || (is_valid_media_url(cover) && !cover.contains('\0'))
    {
        Ok(())
    } else {
        Err("errors:quizz.invalidMediaUrl")
    }
}

/// A stored motif from a newer version falls back to automatic on copy.
/// Invalid image addresses still fail the same check as a new choice.
pub(crate) fn cover_for_copy(cover: Option<&str>) -> Result<Option<&str>, &'static str> {
    let Some(value) = cover else {
        return Ok(None);
    };
    match validate_cover(value) {
        Ok(()) => Ok(cover),
        Err(_) if value.starts_with("rz:") => Ok(None),
        Err(key) => Err(key),
    }
}

/// Absolute http(s) URL or site-relative `/media/` / `/theme/` path (no `..`).
fn is_valid_media_url(url: &str) -> bool {
    if url.is_empty() {
        return false;
    }
    // Node: /^https?:\/\/\S+$/ — at least one non-whitespace char after scheme
    if let Some(rest) = url.strip_prefix("https://") {
        return !rest.is_empty() && !rest.chars().any(is_js_whitespace);
    }
    if let Some(rest) = url.strip_prefix("http://") {
        return !rest.is_empty() && !rest.chars().any(is_js_whitespace);
    }
    if url.contains("..") {
        return false;
    }
    if let Some(rest) = url.strip_prefix("/media/") {
        return !rest.is_empty() && !rest.chars().any(is_js_whitespace);
    }
    if let Some(rest) = url.strip_prefix("/theme/") {
        return !rest.is_empty() && !rest.chars().any(is_js_whitespace);
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn quiz_cover_accepts_only_motifs_and_image_addresses() {
        assert_eq!(cover_for_copy(None), Ok(None));
        assert_eq!(cover_for_copy(Some("rz:future")), Ok(None));
        assert!(cover_for_copy(Some("/media/../map")).is_err());
        for cover in [
            "rz:books",
            "rz:pyramid_climb",
            "/media/questions/a.png",
            "/theme/map.webp",
            "https://example.org/map.jpg",
        ] {
            assert_eq!(validate_cover(cover), Ok(()));
            assert_eq!(cover_for_copy(Some(cover)), Ok(Some(cover)));
        }
        for cover in [
            "",
            "rz:missing",
            "javascript:alert(1)",
            "/media/../map",
            "/media/a b",
            "/media/a\0",
        ] {
            assert!(validate_cover(cover).is_err());
        }
    }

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
    fn legacy_chunks_on_choice_are_removed_before_validation() {
        let mut q = json!({
            "question": "2+2?",
            "type": "choice",
            "answers": ["3", "4"],
            "solutions": [1],
            "chunks": ["one"],
            "cooldown": 5,
            "time": 20
        });
        validate_and_normalize_question(&mut q).unwrap();
        assert!(q.get("chunks").is_none());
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
        let mut q = json!({
            "question": "What is 2+2?",
            "type": "mathematik",
            "tolerance": 0.1,
            "decimals": 2,
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_and_normalize_question(&mut q),
            Err("errors:quizz.mathematikCorrectMissing")
        );
    }

    #[test]
    fn mathematik_negative_tolerance() {
        let mut q = json!({
            "question": "What is 2+2?",
            "type": "mathematik",
            "correct": 4.0,
            "tolerance": -0.1,
            "decimals": 2,
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_and_normalize_question(&mut q),
            Err("errors:quizz.mathematikToleranceNegative")
        );
    }

    #[test]
    fn mathematik_decimals_out_of_range() {
        let mut q = json!({
            "question": "What is 2+2?",
            "type": "mathematik",
            "correct": 4.0,
            "tolerance": 0.1,
            "decimals": 10,
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_and_normalize_question(&mut q),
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
        let mut q = json!({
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
            validate_and_normalize_question(&mut q),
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
    fn word_cloud_one_example_is_valid() {
        let q = json!({
            "question": "Share words about nature",
            "type": "word-cloud",
            "answers": ["tree"],
            "cooldown": 5,
            "time": 30
        });
        assert!(validate_question(&q).is_ok());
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
    fn brainstorm_one_example_is_valid() {
        let q = json!({
            "question": "Ideas for improvement?",
            "type": "brainstorm",
            "answers": ["fast"],
            "cooldown": 5,
            "time": 45
        });
        assert!(validate_question(&q).is_ok());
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

    fn slider(min: f64, max: f64, correct: f64, step: f64) -> Value {
        json!({
            "question": "Pick a number",
            "type": "slider",
            "min": min,
            "max": max,
            "correct": correct,
            "step": step,
            "cooldown": 5,
            "time": 20
        })
    }

    #[test]
    fn slider_accepts_decimals_and_values_beyond_i32() {
        assert!(validate_question(&slider(0.0, 5.0, 2.5, 0.5)).is_ok());
        let min = 2_147_483_648.0;
        assert!(validate_question(&slider(min, min + 2.0, min + 1.0, 1.0)).is_ok());
        assert!(validate_question(&slider(-SLIDER_LIMIT, SLIDER_LIMIT, 0.0, 1.0)).is_ok());
    }

    #[test]
    fn slider_rejects_inexact_values_and_a_step_that_is_not_positive() {
        assert_eq!(
            validate_and_normalize_question(&mut slider(0.0, SLIDER_LIMIT + 1.0, 1.0, 1.0)),
            Err("errors:quizz.sliderBounds")
        );
        for step in [0.0, -0.5] {
            assert_eq!(
                validate_question(&slider(0.0, 5.0, 1.0, step)),
                Err("errors:quizz.sliderStepPositive")
            );
        }
    }

    #[test]
    fn slider_answer_beside_the_step_grid_can_be_saved() {
        assert!(validate_and_normalize_question(&mut slider(0.0, 10.0, 5.0, 3.0)).is_ok());
        let mut implicit = slider(0.0, 10.0, 5.5, 1.0);
        implicit.as_object_mut().unwrap().remove("step");
        assert!(validate_and_normalize_question(&mut implicit).is_ok());
        for (min, max, correct, error) in [
            (0.0, 10.0, 11.0, "errors:quizz.sliderCorrect"),
            (10.0, 10.0, 10.0, "errors:quizz.sliderRange"),
        ] {
            assert_eq!(
                validate_and_normalize_question(&mut slider(min, max, correct, 3.0)),
                Err(error)
            );
        }
    }

    #[test]
    fn slider_precision_is_validated_and_retained_only_for_sliders() {
        let mut question = slider(0.0, 100.0, 26.0, 1.0);
        question["precision"] = "very".into();
        assert_eq!(validate_question(&question), Err(INVALID_PAYLOAD));
        assert_eq!(
            validate_and_normalize_question(&mut question),
            Err(INVALID_PAYLOAD)
        );
        for precision in ["exact", "rough"] {
            question["precision"] = precision.into();
            validate_and_normalize_question(&mut question).unwrap();
            assert_eq!(question["precision"], precision);
            let parsed: Question = serde_json::from_value(question.clone()).unwrap();
            assert_eq!(
                serde_json::to_value(parsed).unwrap()["precision"],
                precision
            );
        }

        let mut choice = serde_json::json!({
            "question": "Pick", "type": "choice", "answers": ["A", "B"], "solutions": [1],
            "cooldown": 5, "time": 20, "precision": "very"
        });
        validate_and_normalize_question(&mut choice).unwrap();
        assert!(choice.get("precision").is_none());
    }

    #[test]
    fn slider_step_beyond_the_range_is_rejected_on_save_only() {
        let mut legacy = slider(0.0, 10.0, 0.0, 50.0);
        assert!(validate_question(&legacy).is_ok());
        assert_eq!(
            validate_and_normalize_question(&mut legacy),
            Err("errors:quizz.sliderStepRange")
        );
        assert!(validate_and_normalize_question(&mut slider(0.1, 0.4, 0.1, 0.3)).is_ok());
    }

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct QuestionFixtureCase {
        name: String,
        valid: bool,
        expected_error: Option<String>,
        expected_unit: Option<String>,
        expected_answers: Option<Vec<String>>,
        #[serde(default)]
        expected_absent: Vec<String>,
        #[serde(default)]
        readable: bool,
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

        for mut case in cases {
            // Both sides must be able to read the same stored questions. Only
            // integers beyond i32 differ: `Question` cannot hold them.
            if case.expected_error.as_deref() != Some("errors:quizz.integerOutOfRange") {
                let read = validate_question(&case.question);
                assert_eq!(
                    read.is_ok(),
                    case.valid || case.readable,
                    "case '{}' read as {:?}",
                    case.name,
                    read
                );
            }
            let res = validate_and_normalize_question(&mut case.question);
            if case.valid {
                assert!(
                    res.is_ok(),
                    "case '{}' should be valid, got {:?}",
                    case.name,
                    res
                );
                if let Some(unit) = case.expected_unit.as_deref() {
                    assert_eq!(
                        case.question.get("unit").and_then(Value::as_str),
                        Some(unit),
                        "case '{}' should retain its unit",
                        case.name
                    );
                }
                if let Some(answers) = case.expected_answers {
                    assert_eq!(
                        case.question.get("answers"),
                        Some(&json!(answers)),
                        "case '{}'",
                        case.name,
                    );
                }
                for field in case.expected_absent {
                    assert!(
                        case.question.get(&field).is_none(),
                        "case '{}' should discard '{}'",
                        case.name,
                        field
                    );
                }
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
            Err("errors:quizz.mathematikDecimalsRange")
        );
    }

    #[test]
    fn duplicate_answers_and_sequencing_labels_rejected_on_write_only() {
        for q_type in [
            None,
            Some("choice"),
            Some("boolean"),
            Some("multiple-select"),
            Some("poll"),
        ] {
            let mut q = json!({
                "question": "Pick",
                "answers": ["Igel", " Igel "],
                "solutions": if q_type == Some("multiple-select") { json!([0, 1]) } else { json!([0]) },
                "cooldown": 5,
                "time": 20
            });
            if let Some(t) = q_type {
                q["type"] = json!(t);
            }
            assert!(validate_question(&q).is_ok());
            assert_eq!(
                validate_and_normalize_question(&mut q),
                Err("errors:quizz.duplicateAnswer")
            );
        }

        let mut ms_one_sol = json!({
            "question": "Pick",
            "type": "multiple-select",
            "answers": ["Igel", "Igel"],
            "solutions": [0],
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_and_normalize_question(&mut ms_one_sol),
            Err("errors:quizz.duplicateAnswer")
        );

        let mut seq = json!({
            "question": "Order",
            "type": "sequencing",
            "items": [
                { "id": "a", "label": "Mai" },
                { "id": "b", "label": " Mai " }
            ],
            "correctOrder": ["a", "b"],
            "cooldown": 5,
            "time": 20
        });
        assert!(validate_question(&seq).is_ok());
        assert_eq!(
            validate_and_normalize_question(&mut seq),
            Err("errors:quizz.sequencingDuplicateLabel")
        );

        // Spelling questions compare answers that differ only in case.
        let mut spelling = json!({
            "question": "Which one is right?",
            "answers": ["das Essen", "das essen"],
            "solutions": [0],
            "cooldown": 5,
            "time": 20
        });
        assert!(validate_and_normalize_question(&mut spelling).is_ok());
    }

    #[test]
    fn wortarten_negative_solution_reports_missing_pos() {
        let mut q = json!({
            "question": "Wortarten",
            "type": "wortarten",
            "sentence": "Die Katze",
            "tokens": ["Die", "Katze"],
            "posSet": ["Artikel", "Nomen"],
            "solutions": [0, -1],
            "cooldown": 5,
            "time": 20
        });
        assert_eq!(
            validate_and_normalize_question(&mut q),
            Err("errors:quizz.wortartenMissingPos")
        );
    }
}
