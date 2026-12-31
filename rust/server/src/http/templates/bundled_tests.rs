use super::bundled::{deliver, deliver_bundled_templates, TEMPLATES};
use super::{
    list_templates_in_dir, load_template_file, quiz_questions_from_template, templates_dir,
    update_template_in_dir, TemplateWriteBody,
};
use razzoozle_engine::eval::{evaluate_answer, AnswerInput};
use razzoozle_protocol::quizz::{Question, QuestionType};
use serde_json::json;
use std::{collections::BTreeSet, fs, path::PathBuf};

fn bundled_templates() -> impl Iterator<Item = PathBuf> {
    let config = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../config");
    fs::read_dir(config.join("templates"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
}

const ID: &str = "tpl-cities";
const FIRST: &str = r#"{"id":"tpl-cities","name":"First"}"#;
const SECOND: &str = r#"{"id":"tpl-cities","name":"Second"}"#;
const THIRD: &str = r#"{"id":"tpl-cities","name":"Third"}"#;

/// The template directory of an installation.
struct Library(tempfile::TempDir);

impl Library {
    fn new() -> Self {
        Self(tempfile::tempdir().unwrap())
    }

    /// Start a server that ships this version.
    fn start(&self, version: &str) {
        deliver(self.0.path(), &[(ID, version)]).unwrap();
    }

    fn path(&self) -> PathBuf {
        self.0.path().join(format!("{ID}.json"))
    }

    fn stored(&self) -> Option<String> {
        fs::read_to_string(self.path()).ok()
    }
}

#[test]
fn every_template_of_the_repository_is_built_into_the_server() {
    let files: BTreeSet<_> = bundled_templates()
        .map(|path| path.file_stem().unwrap().to_str().unwrap().to_owned())
        .collect();
    let built_in: BTreeSet<_> = TEMPLATES.iter().map(|(id, _)| (*id).to_owned()).collect();
    assert_eq!(built_in, files);
    for (id, content) in TEMPLATES {
        let template: serde_json::Value = serde_json::from_str(content).unwrap();
        assert_eq!(template["id"], *id);
        assert!(!content.contains('ß'), "{id}");
    }
}

#[test]
fn an_empty_config_directory_gets_every_bundled_template() {
    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    let dir = PathBuf::from(super::super::get_config_path()).join("templates");
    assert_eq!(templates_dir(), dir);
    assert!(!dir.exists());
    for _start in 0..2 {
        deliver_bundled_templates();
        let listed = list_templates_in_dir(&dir, false);
        assert!(listed.iter().all(|template| template.can_use));
        let listed: BTreeSet<_> = listed.into_iter().map(|template| template.id).collect();
        assert_eq!(
            listed,
            TEMPLATES.iter().map(|(id, _)| (*id).into()).collect()
        );
        // The templates and the marker, no temporary file.
        assert_eq!(fs::read_dir(&dir).unwrap().count(), TEMPLATES.len() + 1);
    }
}

#[test]
fn a_deleted_template_stays_away() {
    let library = Library::new();
    library.start(FIRST);
    assert_eq!(library.stored().as_deref(), Some(FIRST));
    fs::remove_file(library.path()).unwrap();
    for version in [FIRST, SECOND, SECOND] {
        library.start(version);
        assert_eq!(library.stored(), None);
    }
}

#[test]
fn an_unchanged_template_follows_every_new_version() {
    let library = Library::new();
    for version in [FIRST, SECOND, THIRD] {
        library.start(version);
        assert_eq!(library.stored().as_deref(), Some(version));
    }
}

#[test]
fn an_edited_template_is_never_replaced() {
    let library = Library::new();
    library.start(FIRST);
    let body = TemplateWriteBody {
        cover: None,
        name: "Mine".into(),
        category: "custom".into(),
        description: String::new(),
        tags: vec![],
        questions: vec![],
    };
    update_template_in_dir(library.0.path(), ID.into(), body, None).unwrap();
    let edited = library.stored();
    assert!(edited.as_ref().unwrap().contains("Mine"));
    for version in [FIRST, SECOND, THIRD] {
        library.start(version);
        assert_eq!(library.stored(), edited);
    }
}

#[test]
fn an_unknown_file_without_a_mark_is_kept_and_stays_away_once_deleted() {
    let library = Library::new();
    fs::write(library.path(), "{\"name\":\"Mine\"}").unwrap();
    for version in [FIRST, SECOND] {
        library.start(version);
        assert_eq!(library.stored().as_deref(), Some("{\"name\":\"Mine\"}"));
    }
    fs::remove_file(library.path()).unwrap();
    library.start(THIRD);
    assert_eq!(library.stored(), None);
}

#[test]
fn a_current_file_without_a_mark_follows_the_next_version() {
    let library = Library::new();
    fs::write(library.path(), FIRST).unwrap();
    for version in [FIRST, SECOND] {
        library.start(version);
        assert_eq!(library.stored().as_deref(), Some(version));
    }
}

#[test]
fn an_unedited_copy_from_before_the_marker_is_replaced() {
    // The version of July 2026, byte for byte.
    let old = include_str!("../../../tests/fixtures/tpl-sprachen-vocab-2026-07.json");
    let edited = old.replace("Warmup", "Start");
    let (_, bundled) = TEMPLATES
        .iter()
        .find(|(id, _)| *id == "tpl-sprachen-vocab")
        .unwrap();
    for (stored, expected) in [(old, *bundled), (&edited, &edited)] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tpl-sprachen-vocab.json");
        fs::write(&path, stored).unwrap();
        deliver(dir.path(), TEMPLATES).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), expected);
    }
}

#[test]
fn an_old_version_put_back_after_the_delivery_is_kept() {
    let old = include_str!("../../../tests/fixtures/tpl-sprachen-vocab-2026-07.json");
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tpl-sprachen-vocab.json");
    deliver(dir.path(), TEMPLATES).unwrap();
    fs::write(&path, old).unwrap();
    for _start in 0..2 {
        deliver(dir.path(), TEMPLATES).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), old);
    }
}

#[test]
fn an_unreadable_marker_changes_nothing() {
    let library = Library::new();
    library.start(FIRST);
    fs::write(library.0.path().join(".delivered"), "{").unwrap();
    assert!(deliver(library.0.path(), &[(ID, SECOND)]).is_err());
    assert_eq!(library.stored().as_deref(), Some(FIRST));
}

#[test]
fn one_blocked_template_does_not_stop_the_others() {
    let library = Library::new();
    fs::create_dir(library.0.path().join("tpl-blocked.json")).unwrap();
    deliver(library.0.path(), &[("tpl-blocked", FIRST), (ID, FIRST)]).unwrap();
    assert_eq!(library.stored().as_deref(), Some(FIRST));
    fs::remove_file(library.path()).unwrap();
    library.start(FIRST);
    assert_eq!(library.stored(), None);
}

#[test]
fn a_blocked_template_directory_is_only_a_warning() {
    use crate::socket::test_support::{capture_logs, captured_logs};

    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    // Also fails for root, unlike a directory without write permission.
    fs::write(templates_dir(), "a file").unwrap();
    capture_logs();
    deliver_bundled_templates();
    let logs = captured_logs();
    assert!(logs.contains("WARN"), "{logs}");
    assert!(
        logs.contains("Could not place the bundled templates"),
        "{logs}"
    );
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

/// Question, position of the place and of the next large capital in the picture.
/// Not taken from scripts/build-europe-map.py: city coordinates from Natural Earth
/// (populated places 1:50m), projected with PROJ
/// (+proj=laea +lat_0=52 +lon_0=10 +R=6371 +units=m) and scaled to the picture.
const MAP_PLACES: [(&str, [f64; 2], &str, [f64; 2]); 6] = [
    (
        "Wo liegt Paris?",
        [0.33674, 0.63158],
        "Brussels",
        [0.35822, 0.58264],
    ),
    (
        "Wo liegt Berlin?",
        [0.44203, 0.54045],
        "Prague",
        [0.45344, 0.60379],
    ),
    (
        "Wo liegt Rom?",
        [0.43885, 0.82109],
        "Ljubljana",
        [0.45788, 0.7099],
    ),
    (
        "Wo liegt Madrid?",
        [0.25673, 0.83626],
        "Lisbon",
        [0.19065, 0.85547],
    ),
    (
        "Wo liegt Athen?",
        [0.57227, 0.89877],
        "Skopje",
        [0.53743, 0.80214],
    ),
    // Reykjavík stands for Iceland.
    (
        "Wo liegt Island?",
        [0.21187, 0.15228],
        "Dublin",
        [0.2686, 0.49131],
    ),
];

#[test]
fn bundled_map_pins_match_the_picture() {
    let path = bundled_templates()
        .find(|path| path.ends_with("tpl-geografie-pinpoint.json"))
        .unwrap();
    let questions: Vec<Question> = serde_json::from_value(
        quiz_questions_from_template(&load_template_file(&path).unwrap().0).unwrap(),
    )
    .unwrap();
    assert_eq!(questions.len(), MAP_PLACES.len());

    for (question, (text, place, neighbour, capital)) in questions.iter().zip(MAP_PLACES) {
        assert_eq!(question.question, text);
        assert_eq!(question.hotspot_space.as_deref(), Some("image"));
        let url = question.media.as_ref().unwrap().url.trim_start_matches('/');
        // Older quizzes have this address and zones for another picture.
        assert_ne!(url, "media/europe-map.webp");
        let file = fs::read(web_public().join(url)).unwrap();
        assert!(file.len() <= 200 * 1024, "{url}: {} bytes", file.len());
        let map = image::load_from_memory(&file).unwrap().to_luma8();
        let (width, height) = map.dimensions();
        assert!(width >= 1600 && width > height, "{url}: {width}x{height}");
        // Land is light, the sea and the borders are dark. One pixel of leeway for the coast.
        let column = (place[0] * f64::from(width)) as u32;
        let row = (place[1] * f64::from(height)) as u32;
        let on_land = (row - 1..=row + 1)
            .flat_map(|y| (column - 1..=column + 1).map(move |x| (x, y)))
            .any(|(x, y)| map.get_pixel(x, y)[0] > 200);
        assert!(on_land, "{text}: no land at {column}, {row}");

        let counts = |[x, y]: [f64; 2]| {
            let answer = AnswerInput {
                answer_key: None,
                answer_keys: None,
                answer_text: Some(json!({"x": x, "y": y}).to_string()),
            };
            evaluate_answer(question, &answer).correct
        };
        assert!(counts(place), "{text} must accept the place");
        // Also a pin that misses the capital by 40 km in the direction of the place.
        let km = f64::hypot(
            (capital[0] - place[0]) * 7488.0,
            (capital[1] - place[1]) * 4212.0,
        );
        let nearly = [0, 1].map(|i| capital[i] + (place[i] - capital[i]) * 40.0 / km);
        for pin in [capital, nearly] {
            assert!(!counts(pin), "{text} must refuse {neighbour} at {pin:?}");
        }
        for (other, position, ..) in MAP_PLACES {
            assert_eq!(counts(position), other == text, "{text} with {other}");
        }
    }
}
