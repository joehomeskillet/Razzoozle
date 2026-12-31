use super::*;

#[tokio::test]
async fn misses_are_throttled_and_the_old_pin_route_is_gone() {
    let c = Client {
        app: router(make_test_app_state().await),
        id: "constructor".into(),
    };
    for _ in 0..crate::state::ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT {
        c.error("get", "", Value::Null, "not_found").await;
    }
    c.error("get", "", Value::Null, "rate_limited").await;
    let request = Request::post(format!("/api/assignment/{}/validate-pin", unique()))
        .extension(ConnectInfo(SocketAddr::from(([198, 51, 100, 197], 40003))))
        .body(Body::empty())
        .unwrap();
    assert_eq!(c.app.oneshot(request).await.unwrap().status(), 404);
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_school_can_reload_a_valid_link_after_the_miss_budget_is_spent() {
    let f = Fixture::new().await;
    f.create().await;
    let peer = ConnectInfo(SocketAddr::from(([198, 51, 100, 195], 40003)));
    let get = |id: &str| {
        let request = Request::get(format!("/api/assignment/{id}"))
            .extension(peer)
            .body(Body::empty())
            .unwrap();
        f.client.app.clone().oneshot(request)
    };
    for _ in 0..crate::state::ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT {
        assert_eq!(get(&unique()).await.unwrap().status(), 404);
    }
    let limited = get(&unique()).await.unwrap();
    assert_eq!(limited.status(), 429);
    let retry_after: u64 = limited.headers()[header::RETRY_AFTER]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..=60).contains(&retry_after));
    for _ in 0..600 {
        assert_eq!(get(&f.client.id).await.unwrap().status(), 200);
    }
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn console_roles_and_ownership_cover_every_route() {
    let f = Fixture::new().await;
    let c = &f.client;
    let (player_id, player) = user(&f.pool, "user").await;
    let (other_id, other) = user(&f.pool, "lehrkraft").await;
    let (admin_id, admin) = user(&f.pool, "admin").await;
    for route in MANAGER {
        c.error(route, &player, body(route), "unauthorized").await;
    }
    let unlock = json!({"studentId":f.student});
    for existing in [false, true] {
        if existing {
            f.create().await;
            c.error("create", &other, f.create_body(), "not_found")
                .await;
        }
        for route in ["results", "patch", "unlock", "delete"] {
            let request = if route == "unlock" {
                unlock.clone()
            } else {
                body(route)
            };
            c.error(route, &other, request, "not_found").await;
        }
    }
    for (who, visible) in [(&f.teacher, true), (&other, false), (&admin, true)] {
        let list = c.send("list", who, Value::Null, 200).await;
        assert_eq!(
            list["assignments"]
                .as_array()
                .unwrap()
                .iter()
                .any(|a| a["id"] == c.id),
            visible
        );
    }
    let filtered = c
        .send("list", &admin, json!({"quizzId": unique()}), 200)
        .await;
    assert_eq!(filtered, json!({"assignments":[]}));
    c.success("create", &admin, f.create_body(), 0).await;
    c.send("results", &admin, Value::Null, 200).await;
    c.success("unlock", &admin, unlock, 0).await;
    c.success("patch", &admin, body("patch"), 0).await;
    c.success("delete", &admin, Value::Null, 0).await;
    sqlx::query("DELETE FROM users WHERE id = ANY($1)")
        .bind([player_id, other_id, admin_id])
        .execute(&f.pool)
        .await
        .unwrap();
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn roster_login_refusals_pin_lock_and_teacher_unlock() {
    let f = Fixture::new().await;
    let c = &f.client;
    c.error("login", "", f.credentials(), "not_found").await;
    f.create().await;
    let db = Some(f.pool.clone());
    let pin = body("login")["pin"].as_str().unwrap().to_owned();
    let inactive = db::create_student(&db, "Inactive", "", &[f.class], f.owner, None, None, &pin)
        .await
        .unwrap();
    db::set_student_active(&db, inactive, false, None)
        .await
        .unwrap();
    let outsider = db::create_student(&db, "Outside", "", &[], f.owner, None, None, &pin)
        .await
        .unwrap();
    let public = c.success("get", "", Value::Null, 0).await;
    assert_eq!(public["roster"][0]["studentId"], f.student);
    for student in [inactive, outsider, outsider + 1] {
        c.error(
            "login",
            "",
            json!({"studentId": student, "pin": pin}),
            "invalid",
        )
        .await;
    }
    c.error(
        "login",
        "",
        json!({"studentId":f.student}),
        "invalid_request",
    )
    .await;
    for code in ["invalid", "invalid", "invalid", "invalid", "locked"] {
        c.error(
            "login",
            "",
            json!({"studentId": f.student, "pin": "wrong"}),
            code,
        )
        .await;
    }
    c.error("login", "", f.credentials(), "locked").await;
    let report = c.send("results", &f.teacher, Value::Null, 200).await;
    assert!(report["students"][0]["lockedUntil"].is_i64());
    c.success("unlock", &f.teacher, json!({"studentId":f.student}), 0)
        .await;
    c.success("login", "", f.credentials(), 0).await;
    f.cleanup().await;
}

async fn rejected(c: &Client, token: &str) {
    for route in PROTECTED {
        c.error(route, token, body(route), "login_required").await;
        if matches!(route, "answer" | "submit") {
            c.error(route, token, json!({}), "login_required").await;
        }
    }
    c.success("logout", token, json!({}), 0).await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn every_invalid_session_has_identical_responses_and_logout_is_idempotent() {
    let f = Fixture::new().await;
    let c = &f.client;
    f.create().await;
    rejected(c, "").await;
    rejected(c, &unique()).await;
    let old = f.login().await;
    let new = f.login().await;
    rejected(c, old["token"].as_str().unwrap()).await;
    let token = new["token"].as_str().unwrap();
    c.send("attempt", token, json!({}), 200).await;
    c.send("logout", token, json!({}), 204).await;
    rejected(c, token).await;
    let expired = f.login().await;
    sqlx::query("UPDATE assignment_access SET token_expires_at = 'epoch' WHERE assignment_id = $1")
        .bind(&c.id)
        .execute(&f.pool)
        .await
        .unwrap();
    rejected(c, expired["token"].as_str().unwrap()).await;
    let revoked = f.login().await;
    sqlx::query("DELETE FROM class_students WHERE class_id = $1 AND student_id = $2")
        .bind(f.class)
        .bind(f.student)
        .execute(&f.pool)
        .await
        .unwrap();
    rejected(c, revoked["token"].as_str().unwrap()).await;
    c.error("login", "", f.credentials(), "invalid").await;
    f.cleanup().await;
}

/// Game creation and assignment creation share the quiz visibility rules.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn rf8_game_and_assignment_share_quiz_access() {
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::socket::test_support::AbortOnDrop;
    use razzoozle_protocol::constants;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    let f = Fixture::new().await;
    let peer = Fixture::new().await;
    let (admin_id, admin) = user(&f.pool, "admin").await;
    let mut state = make_test_app_state().await;
    state.db_pool = Some(f.pool.clone());
    let quiz = razzoozle_protocol::quizz::Quizz {
        subject: "RF8".into(),
        questions: Vec::new(),
        archived: None,
        theme_id: None,
        cover: None,
    };
    state
        .registry
        .write()
        .await
        .reload_quizzes([(f.quiz.clone(), quiz)].into());
    let app = router(state.clone());
    let owner = Some(f.owner);
    for (token, class, owner_id, visibility, allowed) in [
        (&peer.teacher, peer.class, owner, "private", false),
        (&f.teacher, f.class, owner, "private", true),
        (&admin, f.class, owner, "private", true),
        (&peer.teacher, peer.class, owner, "org", true),
        (&peer.teacher, peer.class, owner, "link", true),
        (&peer.teacher, peer.class, owner, "public", true),
        (&peer.teacher, peer.class, None, "private", true),
    ] {
        sqlx::query(
            "UPDATE quizzes SET owner_id = $2, visibility = $3::quiz_visibility WHERE id = $1",
        )
        .bind(&f.quiz)
        .bind(owner_id)
        .bind(visibility)
        .execute(&f.pool)
        .await
        .unwrap();
        // The solo link of a private quiz works for everybody who has it.
        let request = Request::get(format!("/api/quizz/{}/solo", f.quiz))
            .extension(ConnectInfo(SocketAddr::from(([192, 0, 2, 88], 40003))))
            .header("x-manager-token", token)
            .body(Body::empty())
            .unwrap();
        assert_eq!(app.clone().oneshot(request).await.unwrap().status(), 200);
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = AbortOnDrop(server);
        crate::socket::game::register(
            &socket,
            crate::socket::HandlerCtx {
                io,
                registry: state.registry.clone(),
                client_id: socket.id.to_string(),
                db_pool: state.db_pool.clone(),
                session_token: Some(token.clone()),
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        client.emit(constants::game::CREATE, json!(f.quiz)).await;
        let events = client.poll_events().await;
        crate::state::socket_role::release(&socket.id.to_string());
        let mut create = f.create_body();
        create["classId"] = json!(class);
        if allowed {
            assert!(events
                .iter()
                .any(|(event, _)| event == constants::manager::GAME_CREATED));
            f.client.send("create", token, create, 200).await;
            f.client.send("delete", token, Value::Null, 204).await;
        } else {
            assert!(events
                .iter()
                .any(|(event, data)| event == constants::game::ERROR_MESSAGE
                    && data == "errors:quizz.notFound"));
            f.client
                .error("create", token, create, "quiz_not_found")
                .await;
        }
    }
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(admin_id)
        .execute(&f.pool)
        .await
        .unwrap();
    peer.cleanup().await;
    f.cleanup().await;
}
