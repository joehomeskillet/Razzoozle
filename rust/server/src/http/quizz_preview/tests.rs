use super::super::{router, AppState};
use crate::db::users;
use crate::socket::test_support::empty_registry;
use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{Request, StatusCode};
use axum::response::Response;
use axum::Router;
use serde_json::{json, Value};
use std::net::SocketAddr;
use tower::ServiceExt;

const SELECT: &str = "/api/quizz-preview";
const CHECK: &str = "/api/quizz-preview/check-answer";

async fn app_state(db_pool: Option<sqlx::PgPool>) -> AppState {
    AppState {
        registry: empty_registry().await,
        db_pool,
        io: socketioxide::SocketIo::builder().build_layer().1,
    }
}

fn question(kind: &str) -> Value {
    json!({"question": "Preview", "type": kind, "time": 20, "cooldown": 5})
}

async fn post(
    app: &Router,
    path: &str,
    body: Value,
    auth: Option<(&str, &str)>,
    ip: [u8; 4],
) -> Response {
    let mut builder = Request::post(path).header("content-type", "application/json");
    if let Some((header, value)) = auth {
        builder = builder.header(header, value);
    }
    let mut request = builder.body(Body::from(body.to_string())).unwrap();
    request
        .extensions_mut()
        .insert(ConnectInfo(SocketAddr::from((ip, 1))));
    app.clone().oneshot(request).await.unwrap()
}

async fn ok_json(response: Response) -> Value {
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 256 * 1024).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

async fn preview_api() -> Router {
    // Exercise the same routes and body extractors without requiring PostgreSQL.
    super::routes().with_state(app_state(None).await)
}

async fn preview(app: &Router, path: &str, body: Value) -> Response {
    post(app, path, body, None, [198, 18, 11, 1]).await
}

#[tokio::test]
async fn both_preview_ways_require_a_session() {
    let app = router(app_state(None).await);
    for path in [SELECT, CHECK] {
        let response = preview(&app, path, json!({"question": question("choice")})).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
    }
}

#[tokio::test]
async fn both_preview_ways_limit_body_size() {
    let app = preview_api().await;
    let mut draft = question("choice");
    draft["question"] = json!("a".repeat(256 * 1024));
    for path in [SELECT, CHECK] {
        let response = preview(&app, path, json!({"question": draft})).await;
        assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE, "{path}");
    }
}

#[tokio::test]
async fn both_preview_ways_share_a_request_budget() {
    let app = router(app_state(None).await);
    let ip = [198, 18, 11, 2];
    for index in 0..crate::state::SOLO_RATE_MAX_PER_CLIENT {
        let path = if index % 2 == 0 { SELECT } else { CHECK };
        let response = post(
            &app,
            path,
            json!({}),
            Some(("x-manager-token", "invalid")),
            ip,
        )
        .await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }
    for path in [SELECT, CHECK] {
        let response = post(
            &app,
            path,
            json!({}),
            Some(("x-manager-token", "invalid")),
            ip,
        )
        .await;
        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
    }
}

#[tokio::test]
async fn both_preview_ways_bound_expensive_fuzzy_answers() {
    let app = preview_api().await;
    let mut draft = question("type-answer");
    draft["matchMode"] = json!("fuzzy");
    draft["acceptedAnswers"] = json!(["a".repeat(201)]);
    for path in [SELECT, CHECK] {
        let response = preview(&app, path, json!({"question": draft})).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{path}");
    }
    draft["acceptedAnswers"] = json!(["correct"]);
    let response = preview(
        &app,
        CHECK,
        json!({"question": draft, "answerText": "b".repeat(201)}),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn both_preview_ways_limit_sequence_items() {
    let app = preview_api().await;
    let mut draft = question("sequencing");
    draft["items"] = json!(vec![json!({"id": "item", "label": "Item"}); 257]);
    for path in [SELECT, CHECK] {
        let response = preview(&app, path, json!({"question": draft})).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{path}");
    }
}

#[tokio::test]
async fn sequence_ids_match_between_both_ways() {
    let app = preview_api().await;
    let mut draft = question("sequencing");
    draft["items"] = json!([
        {"id": "second", "label": "Eleven"},
        {"id": "first", "label": "Ten"}
    ]);
    draft["correctOrder"] = json!(["first", "second"]);

    for _ in 0..2 {
        let loaded =
            ok_json(preview(&app, SELECT, json!({"question": draft, "questionIndex": 3})).await)
                .await;
        let select = &loaded["select"];
        assert!(select.get("correctOrder").is_none());
        let items = select["shuffledItems"].as_array().unwrap();
        let ids: Vec<_> = ["Ten", "Eleven"]
            .map(|label| {
                let item = items.iter().find(|item| item["label"] == label).unwrap();
                let id = item["id"].as_str().unwrap();
                assert!(id.starts_with("v2:"));
                id
            })
            .into();
        let input = json!({
            "question": draft, "questionIndex": 7, "answerText": json!(ids).to_string()
        });
        let verdict = ok_json(preview(&app, CHECK, input).await).await;
        assert_eq!(verdict["correct"], true);
    }
}

#[tokio::test]
async fn preview_slider_scores_without_changing_the_live_leaderboard() {
    let state = app_state(None).await;
    let mut draft = question("slider");
    draft["min"] = json!(0);
    draft["max"] = json!(50);
    draft["step"] = json!(1);
    draft["correct"] = json!(26);
    draft["precision"] = json!("exact");
    let game = {
        let quiz =
            serde_json::from_value(json!({"subject": "Quiz", "questions": [draft]})).unwrap();
        let mut registry = state.registry.write().await;
        registry.reload_quizzes([("preview-test".into(), quiz)].into());
        let (id, _, _) = registry
            .create_game(
                "manager".into(),
                Some("preview-test".into()),
                "client".into(),
                Some(1),
                false,
                Value::Null,
                None,
            )
            .unwrap();
        registry.get_game_by_id(&id).unwrap()
    };
    let before = {
        let mut game = game.lock().unwrap();
        game.add_player("player".into(), "player-client".into(), "Ada".into(), None)
            .unwrap();
        game.engine.players[0].points = 400;
        json!(game.engine.sorted_leaderboard())
    };

    let app = super::routes().with_state(state);
    for (bonus, practice, points) in [(false, false, 1000), (true, false, 2000), (true, true, 0)] {
        draft["bonus"] = json!(bonus);
        draft["practice"] = json!(practice);
        let verdict =
            ok_json(preview(&app, CHECK, json!({"question": draft, "answerId": 26})).await).await;
        assert_eq!(verdict["correct"], true);
        assert_eq!(verdict["points"], points);
    }
    let verdict =
        ok_json(preview(&app, CHECK, json!({"question": draft, "answerId": 0})).await).await;
    assert_eq!(verdict["correct"], false);
    assert_eq!(verdict["correctAnswer"], "26");
    assert_eq!(
        json!(game.lock().unwrap().engine.sorted_leaderboard()),
        before
    );
}

#[tokio::test]
async fn preview_select_omits_matching_and_fill_blank_solutions() {
    let app = preview_api().await;
    let mut matching = question("matching");
    matching["leftItems"] = json!([{"label": "Ten", "options": ["11", "10"], "correctIndex": 1}]);
    let matching = ok_json(preview(&app, SELECT, json!({"question": matching})).await).await;
    assert_eq!(
        matching["select"]["matchItems"],
        json!([{"label": "Ten", "options": ["11", "10"]}])
    );
    assert!(matching["select"].get("leftItems").is_none());

    let mut fill = question("fill-blank");
    fill["slots"] = json!([{"options": ["11", "10"], "correctIndex": 1}]);
    let fill = ok_json(preview(&app, SELECT, json!({"question": fill})).await).await;
    assert_eq!(fill["select"]["slotOptions"], json!([["11", "10"]]));
    assert!(fill["select"].get("slots").is_none());
}

#[tokio::test]
async fn sentence_builder_uses_playable_chunks_without_live_timing() {
    let app = preview_api().await;
    let mut draft = question("sentence-builder");
    draft["chunks"] = json!(["Das", "ist", "ein Satz."]);
    let loaded = ok_json(preview(&app, SELECT, json!({"question": draft})).await).await;
    let select = &loaded["select"];
    let mut chunks: Vec<String> = serde_json::from_value(select["shuffledChunks"].clone()).unwrap();
    chunks.sort();
    assert_eq!(chunks, ["Das", "ein Satz.", "ist"]);
    for field in [
        "serverNowMs",
        "questionStartAtServerMs",
        "answerDeadlineAtServerMs",
    ] {
        assert!(select.get(field).is_none());
    }
    let input = json!({"question": draft, "answerText": "Das ist ein Satz."});
    assert_eq!(
        ok_json(preview(&app, CHECK, input).await).await["correct"],
        true
    );
}

#[tokio::test]
async fn unfinished_question_can_be_previewed() {
    let app = preview_api().await;
    let mut choice = question("choice");
    choice["question"] = json!("");
    choice["answers"] = json!(["", ""]);
    for draft in [choice.clone(), question("matching"), question("drop-pin")] {
        let loaded = ok_json(preview(&app, SELECT, json!({"question": draft})).await).await;
        assert_eq!(loaded["select"]["type"], draft["type"]);
    }
    let verdict =
        ok_json(preview(&app, CHECK, json!({"question": choice, "answerId": 0})).await).await;
    assert_eq!(verdict["correct"], false);
    assert!(verdict.get("correctAnswer").is_none());
    let invalid = preview(&app, CHECK, json!({"question": choice, "answerId": 0.5})).await;
    assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn preview_does_not_score_blank_or_missing_choice_solutions() {
    let app = preview_api().await;
    for (kind, selection, solutions) in [
        ("choice", json!({"answerId": 0}), json!([0])),
        ("choice", json!({"answerId": 3}), json!([3])),
        ("boolean", json!({"answerId": 0}), json!([0])),
        ("multiple-select", json!({"answerIds": [0]}), json!([0])),
        ("multiple-select", json!({"answerIds": []}), json!([])),
    ] {
        let mut draft = question(kind);
        draft["answers"] = json!(["  ", "Other"]);
        draft["solutions"] = solutions;
        let mut input = selection;
        input["question"] = draft;
        let verdict = ok_json(preview(&app, CHECK, input).await).await;
        assert_eq!(verdict, json!({"correct": false, "points": 0}), "{kind}");
    }
}

#[tokio::test]
#[ignore = "requires migrated disposable PostgreSQL"]
async fn every_editor_role_can_preview() {
    let pool = crate::migrate::tests::disposable_test_pool().await;
    let state = app_state(Some(pool.clone())).await;
    let mut accounts = Vec::new();
    for role in ["admin", "lehrkraft", "user"] {
        let name = format!("preview_{role}_{}", uuid::Uuid::new_v4().simple());
        let id = users::create_user(&pool, &name, "fixture-password", role)
            .await
            .unwrap();
        let token = users::mint_session(&pool, id, 1).await.unwrap();
        accounts.push((id, token));
    }
    let owner_id = accounts[1].0;
    let expired = users::mint_session(&pool, owner_id, -1).await.unwrap();
    let quiz_id = format!("preview-{}", uuid::Uuid::new_v4().simple());
    let mut saved = question("choice");
    saved["answers"] = json!(["hidden-solution", "other"]);
    saved["solutions"] = json!([0]);
    let quiz = json!({"subject": "Private", "questions": [saved]});
    sqlx::query(
        "INSERT INTO quizzes (id, owner_id, subject, questions, visibility)
                 VALUES ($1, $2, 'Private', $3, 'org')",
    )
    .bind(&quiz_id)
    .bind(owner_id)
    .bind(&quiz["questions"])
    .execute(&pool)
    .await
    .unwrap();
    state
        .registry
        .write()
        .await
        .reload_quizzes([(quiz_id.clone(), serde_json::from_value(quiz).unwrap())].into());

    let user_ids: Vec<_> = accounts.iter().map(|(id, _)| *id).collect();
    let age = sqlx::query_scalar::<_, chrono::DateTime<chrono::Utc>>(
        "UPDATE sessions SET last_seen = now() - interval '1 hour'
         WHERE user_id = ANY($1) RETURNING last_seen",
    )
    .bind(&user_ids)
    .fetch_one(&pool)
    .await
    .unwrap();

    let app = router(state);
    let ip = [198, 18, 11, 3];
    let valid = json!({"question": question("choice"), "answerId": 0});
    let oversized = json!({"question": "x".repeat(256 * 1024)});
    for path in [SELECT, CHECK] {
        for (_, token) in &accounts {
            let bearer = format!("Bearer {token}");
            let response = post(
                &app,
                path,
                valid.clone(),
                Some(("authorization", &bearer)),
                ip,
            )
            .await;
            assert_eq!(response.status(), StatusCode::OK, "{path}");
        }
        let response = post(&app, path, valid.clone(), None, ip).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
        let response = post(
            &app,
            path,
            valid.clone(),
            Some(("x-manager-token", &expired)),
            ip,
        )
        .await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");

        let foreign_session = Some(("x-manager-token", accounts[2].1.as_str()));
        let response = post(&app, path, oversized.clone(), foreign_session, ip).await;
        assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE, "{path}");
        let reference = json!({"quizId": quiz_id, "questionIndex": 0, "answerId": 1});
        let response = post(&app, path, reference, foreign_session, ip).await;
        assert_eq!(
            response.status(),
            StatusCode::UNPROCESSABLE_ENTITY,
            "{path}"
        );
        let mut draft = question("choice");
        draft["answers"] = json!(["draft distractor", "draft solution"]);
        draft["solutions"] = json!([1]);
        let supplied = json!({
            "quizId": quiz_id, "questionIndex": 0, "question": draft, "answerId": 0
        });
        let result = ok_json(post(&app, path, supplied, foreign_session, ip).await).await;
        if path == SELECT {
            assert_eq!(result["select"]["answers"], draft["answers"]);
        } else {
            assert_eq!(result["correct"], false);
            assert_eq!(result["points"], 0);
            assert_eq!(result["correctAnswer"], "draft solution");
        }
    }
    let unchanged_sessions = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM sessions WHERE user_id = ANY($1) AND last_seen = $2",
    )
    .bind(&user_ids)
    .bind(age)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(unchanged_sessions, (accounts.len() + 1) as i64);

    // Observe writes through the same writable database the authenticated routes use.
    let (questions, solo_results, game_results) = sqlx::query_as::<_, (Value, i64, i64)>(
        "SELECT questions,
            (SELECT count(*) FROM solo_results WHERE quiz_id = $1),
            (SELECT count(*) FROM game_results WHERE quiz_id = $1)
         FROM quizzes WHERE id = $1",
    )
    .bind(&quiz_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(questions, json!([saved]));
    assert_eq!((solo_results, game_results), (0, 0));

    sqlx::query("DELETE FROM quizzes WHERE id = $1")
        .bind(&quiz_id)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE id = ANY($1)")
        .bind(&user_ids)
        .execute(&pool)
        .await
        .unwrap();
}
