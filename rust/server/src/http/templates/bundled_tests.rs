use super::{load_template_file, quiz_questions_from_template};
use razzoozle_engine::eval::{evaluate_answer, AnswerInput};
use razzoozle_protocol::quizz::{Question, QuestionType};
use serde_json::json;
use std::{fs, path::PathBuf};

fn bundled_templates() -> impl Iterator<Item = PathBuf> {
    let config = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../config");
    fs::read_dir(config.join("templates"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
}

/// Vite copies these files into the web build without a change.
fn web_public() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packages/web/public")
}

#[test]
fn bundled_boolean_math_accepts_true_for_seven_plus_five() {
    let path = bundled_templates()
        .find(|path| path.ends_with("tpl-boolean-mathematik.json"))
        .unwrap();
    let questions = quiz_questions_from_template(&load_template_file(&path).unwrap().0).unwrap();
    let question: Question = serde_json::from_value(questions[0].clone()).unwrap();
    assert_eq!(question.question, "Ist 7 + 5 = 12?");
    for (index, correct) in [(0.0, true), (1.0, false)] {
        let result = evaluate_answer(
            &question,
            &AnswerInput {
                answer_key: Some(index),
                answer_keys: None,
                answer_text: None,
            },
        );
        assert_eq!(result.correct, correct, "answer index {index}");
    }
}

#[test]
fn every_bundled_solution_scores_in_the_engine() {
    for path in bundled_templates() {
        let questions: Vec<Question> = serde_json::from_value(
            quiz_questions_from_template(&load_template_file(&path).unwrap().0).unwrap(),
        )
        .unwrap();
        for question in questions {
            let numbered = |key| AnswerInput {
                answer_key: Some(key),
                answer_keys: None,
                answer_text: None,
            };
            let text = |value| AnswerInput {
                answer_key: None,
                answer_keys: None,
                answer_text: Some(value),
            };
            let (answers, scored) = match question.r#type.as_ref().unwrap_or(&QuestionType::Choice)
            {
                QuestionType::Choice | QuestionType::Boolean => (
                    question
                        .solutions
                        .as_ref()
                        .unwrap()
                        .iter()
                        .map(|&i| numbered(f64::from(i)))
                        .collect(),
                    true,
                ),
                QuestionType::MultipleSelect => (
                    vec![AnswerInput {
                        answer_key: None,
                        answer_keys: question.solutions.clone(),
                        answer_text: None,
                    }],
                    true,
                ),
                QuestionType::TypeAnswer => (
                    question
                        .accepted_answers
                        .as_ref()
                        .unwrap()
                        .iter()
                        .cloned()
                        .map(text)
                        .collect(),
                    true,
                ),
                QuestionType::Mathematik => {
                    (vec![text(question.correct.unwrap().to_string())], true)
                }
                QuestionType::Slider => (vec![numbered(question.correct.unwrap())], true),
                QuestionType::SentenceBuilder => (
                    vec![text(question.chunks.as_ref().unwrap().join(" "))],
                    true,
                ),
                QuestionType::Sequencing => {
                    (vec![text(json!(question.correct_order).to_string())], true)
                }
                QuestionType::Wortarten => {
                    let tags = question.pos_set.as_ref().unwrap();
                    let labels: Vec<_> = question
                        .solutions
                        .as_ref()
                        .unwrap()
                        .iter()
                        .map(|&i| &tags[i as usize])
                        .collect();
                    (vec![text(json!(labels).to_string())], true)
                }
                QuestionType::FillBlank => {
                    let indices: Vec<_> = question
                        .slots
                        .as_ref()
                        .unwrap()
                        .iter()
                        .map(|slot| slot.correct_index)
                        .collect();
                    (vec![text(json!(indices).to_string())], true)
                }
                QuestionType::Matching => {
                    let indices: Vec<_> = question
                        .left_items
                        .as_ref()
                        .unwrap()
                        .iter()
                        .map(|item| item.correct_index)
                        .collect();
                    (vec![text(json!(indices).to_string())], true)
                }
                QuestionType::DropPin => (
                    question
                        .hotspots
                        .as_ref()
                        .unwrap()
                        .iter()
                        .map(|zone| {
                            text(
                                json!({
                                    "x": zone.x + zone.w / 2.0, "y": zone.y + zone.h / 2.0,
                                })
                                .to_string(),
                            )
                        })
                        .collect(),
                    true,
                ),
                QuestionType::Poll
                | QuestionType::WordCloud
                | QuestionType::Brainstorm
                | QuestionType::Confidence
                | QuestionType::MicroLesson => (vec![numbered(0.0)], false),
            };
            assert!(
                !answers.is_empty(),
                "{} has no test answer",
                question.question
            );
            for answer in answers {
                let result = evaluate_answer(&question, &answer);
                assert_eq!(
                    result.correct,
                    scored,
                    "{}: {}",
                    path.display(),
                    question.question
                );
                assert_eq!(result.base, if scored { 1.0 } else { 0.0 });
            }
        }
    }
}

#[tokio::test]
async fn every_bundled_template_image_is_served() {
    use axum::{
        body::Body,
        http::{header, Request, StatusCode},
        routing::get,
        Router,
    };
    use tower::ServiceExt;

    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    // The images come with the web build. No installation gets the repository's config/media.
    let previous = std::env::var_os("WEB_DIST");
    std::env::set_var("WEB_DIST", web_public());
    let router = Router::new().route(
        "/media/*path",
        get(super::super::static_files::handle_media_asset),
    );
    let mut served = Vec::new();
    for path in bundled_templates() {
        let (template, _) = load_template_file(&path).unwrap();
        for question in template["questions"].as_array().unwrap() {
            let media = &question["media"];
            if media["type"] != "image" {
                continue;
            }
            let url = media["url"].as_str().unwrap().to_owned();
            let response = router
                .clone()
                .oneshot(Request::get(&url).body(Body::empty()).unwrap())
                .await
                .unwrap();
            served.push((path.clone(), url, response));
        }
    }
    match previous {
        Some(path) => std::env::set_var("WEB_DIST", path),
        None => std::env::remove_var("WEB_DIST"),
    }

    assert!(!served.is_empty(), "no bundled template has an image");
    for (path, url, response) in served {
        assert_eq!(
            response.status(),
            StatusCode::OK,
            "{}: {url}",
            path.display()
        );
        assert!(response.headers()[header::CONTENT_TYPE]
            .to_str()
            .unwrap()
            .starts_with("image/"));
    }
}

#[test]
fn bundled_map_pins_match_the_picture() {
    let path = bundled_templates()
        .find(|path| path.ends_with("tpl-geografie-pinpoint.json"))
        .unwrap();
    let questions: Vec<Question> = serde_json::from_value(
        quiz_questions_from_template(&load_template_file(&path).unwrap().0).unwrap(),
    )
    .unwrap();
    assert!((4..=6).contains(&questions.len()));

    let mut pins = Vec::new();
    for question in &questions {
        assert_eq!(question.hotspot_space.as_deref(), Some("image"));
        let url = question.media.as_ref().unwrap().url.trim_start_matches('/');
        let file = fs::read(web_public().join(url)).unwrap();
        assert!(file.len() <= 200 * 1024, "{url}: {} bytes", file.len());
        let map = image::load_from_memory(&file).unwrap().to_luma8();
        let (width, height) = map.dimensions();
        assert!(width >= 1600 && width > height, "{url}: {width}x{height}");

        let [zone] = question.hotspots.as_deref().unwrap() else {
            panic!("{}: one place, one zone", question.question);
        };
        let (x, y) = (zone.x + zone.w / 2.0, zone.y + zone.h / 2.0);
        // Land is light, the sea and the borders are dark.
        let land = map.get_pixel(
            (x * f64::from(width)) as u32,
            (y * f64::from(height)) as u32,
        );
        assert!(land[0] > 200, "{}: {land:?}", question.question);
        pins.push(json!({"x": x, "y": y}).to_string());
    }
    for (asked, question) in questions.iter().enumerate() {
        for (placed, pin) in pins.iter().enumerate() {
            let answer = AnswerInput {
                answer_key: None,
                answer_keys: None,
                answer_text: Some(pin.clone()),
            };
            assert_eq!(
                evaluate_answer(question, &answer).correct,
                asked == placed,
                "{} with the pin of: {}",
                question.question,
                questions[placed].question
            );
        }
    }
}
