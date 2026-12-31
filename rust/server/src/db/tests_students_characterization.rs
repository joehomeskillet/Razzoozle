//! Characterization tests for `db::classes` — student-level operations
//! (add_student, get_students, students_for_class, remove_student,
//! update_student, move/remove_student_from_class, get_student_classes,
//! list_all_students, can_manage_student, create_student, class pins).
//! WP MOD-010 / ADR-011. Class-level operations are in
//! `tests_classes_characterization.rs`.
//!
//! These lock down what the code CURRENTLY DOES ahead of a Tier-1 module
//! split (classes.rs is 1629 lines). Some behaviors are surprising or
//! arguably wrong; they are still pinned so a refactor cannot change them by
//! accident. Each such case is called out with a comment.
//!
//! Requires a migrated disposable PostgreSQL database (`TEST_DATABASE_URL`). Ignored by default so
//! `cargo test` stays green without a DB; `rust/gate.sh` runs them.
//! Run with: `cargo test -- --ignored --test-threads=1` (TEST_DATABASE_URL set).
//! Such a run fails if the database is missing or unreachable.

#[cfg(test)]
mod tests {
    use super::super::*;
    use sqlx::postgres::PgPoolOptions;
    use tokio::sync::Mutex;

    static DB_ISOLATION_LOCK: Mutex<()> = const { Mutex::const_new(()) };

    async fn lock_db_isolation() -> tokio::sync::MutexGuard<'static, ()> {
        DB_ISOLATION_LOCK.lock().await
    }

    /// These tests are `#[ignore]`d, so reaching this point is an explicit DB run.
    /// A missing or unreachable database must fail instead of passing unasserted.
    async fn get_test_pool() -> sqlx::PgPool {
        let db_url = crate::migrate::tests::test_database_url();
        PgPoolOptions::new()
            .max_connections(1)
            .connect(&db_url)
            .await
            .expect("TEST_DATABASE_URL must point to a reachable test database")
    }

    /// Deletes exactly the rows owned by the users this test created. IDs instead of
    /// name patterns: `_` is a LIKE wildcard, so a pattern also hits foreign rows.
    async fn cleanup(pool: &sqlx::PgPool, owner_ids: &[i64]) {
        for sql in [
            "DELETE FROM students_audit WHERE student_id IN \
             (SELECT id FROM students WHERE owner_id = ANY($1))",
            "DELETE FROM students WHERE owner_id = ANY($1)",
            "DELETE FROM classes WHERE owner_id = ANY($1)",
            "DELETE FROM users WHERE id = ANY($1)",
        ] {
            sqlx::query(sql)
                .bind(owner_ids)
                .execute(pool)
                .await
                .expect("clean up own fixtures");
        }
    }

    /// Pool + Option<pool> + a fresh owner user with a per-run unique name.
    async fn ready(tag: &str) -> (sqlx::PgPool, Option<sqlx::PgPool>, i64) {
        let pool = get_test_pool().await;
        let opt = Some(pool.clone());
        let username = format!("{tag}_owner_{}", uuid::Uuid::new_v4());
        let owner = create_user(&pool, &username, "pass123", "user")
            .await
            .expect("create_user");
        (pool, opt, owner)
    }

    async fn count_membership(pool: &sqlx::PgPool, student_id: i64, class_id: i64) -> i64 {
        sqlx::query_as::<_, (i64,)>(
            "SELECT COUNT(*) FROM class_students WHERE student_id = $1 AND class_id = $2",
        )
        .bind(student_id)
        .bind(class_id)
        .fetch_one(pool)
        .await
        .unwrap()
        .0
    }

    // ── add_student / get_students / students_for_class ────────────────────

    /// `add_student` does not pre-validate `class_id`; an invalid FK surfaces
    /// the raw Postgres error text straight to the caller (no friendly
    /// "class not found" translation, unlike most other functions here).
    #[tokio::test]
    #[ignore]
    async fn test_add_student_invalid_class_id_leaks_raw_db_error() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_addstudent").await;

        let err = add_student(&opt, 9_999_999_999, "test_cc_addstudent_s1", owner)
            .await
            .expect_err("nonexistent class_id must fail");
        assert!(
            err.to_lowercase().contains("foreign key"),
            "expected a raw FK-violation message, got: {err}"
        );

        cleanup(&pool, &[owner]).await;
    }

    /// `get_students` has no `active` filter: deactivated students are still
    /// returned (the client is expected to filter/display them, not the DB layer).
    #[tokio::test]
    #[ignore]
    async fn test_get_students_includes_inactive_students() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_getstudents").await;
        let class_id = create_class(&opt, "test_cc_getstudents_class", owner)
            .await
            .unwrap();
        let student_id = add_student(&opt, class_id, "test_cc_getstudents_s1", owner)
            .await
            .unwrap();

        set_student_active(&opt, student_id, false, Some(owner))
            .await
            .unwrap();

        let rows = get_students(&opt, class_id, Some(owner)).await.unwrap();
        cleanup(&pool, &[owner]).await;
        assert!(
            rows.iter()
                .any(|r| r["id"] == student_id && r["active"] == false),
            "the manager must see the inactive membership, got {rows:?}"
        );
    }

    /// `students_for_class` orders by display_name ascending, independent of
    /// insertion order.
    #[tokio::test]
    #[ignore]
    async fn test_students_for_class_orders_alphabetically() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_sfc").await;
        let class_id = create_class(&opt, "test_cc_sfc_class", owner)
            .await
            .unwrap();
        add_student(&opt, class_id, "test_cc_sfc_zeta", owner)
            .await
            .unwrap();
        add_student(&opt, class_id, "test_cc_sfc_alpha", owner)
            .await
            .unwrap();

        let inactive = add_student(&opt, class_id, "test_cc_sfc_inactive", owner)
            .await
            .unwrap();
        set_student_active(&opt, inactive, false, Some(owner))
            .await
            .unwrap();
        let rows = students_for_class(&opt, class_id, owner).await;
        cleanup(&pool, &[owner]).await;
        let names: Vec<&str> = rows.iter().map(|r| r.display_name.as_str()).collect();
        assert_eq!(names, vec!["test_cc_sfc_alpha", "test_cc_sfc_zeta"]);
    }

    /// An admin may open a teacher's class. Roster and PIN login then key off
    /// that class, not the admin's user id. A non-owner who is not an admin
    /// still sees nothing, and another class is not included.
    #[tokio::test]
    #[ignore]
    async fn test_admin_host_roster_and_pins_follow_bound_class() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, teacher) = ready("test_r5b_cls").await;
        let admin = create_user(
            &pool,
            &format!("test_r5b_cls_admin_{teacher}"),
            "pass123",
            "admin",
        )
        .await
        .expect("admin user");
        let stranger = create_user(
            &pool,
            &format!("test_r5b_cls_stranger_{teacher}"),
            "pass123",
            "user",
        )
        .await
        .expect("stranger user");
        let class_id = create_class(&opt, "test_r5b_cls_class", teacher)
            .await
            .unwrap();
        let other_class = create_class(&opt, "test_r5b_cls_other", teacher)
            .await
            .unwrap();
        let student_id = add_student(&opt, class_id, "test_r5b_cls_s1", teacher)
            .await
            .unwrap();
        let other_student = add_student(&opt, other_class, "test_r5b_cls_s2", teacher)
            .await
            .unwrap();
        assert_eq!(
            class_set_student_pin(&opt, student_id, "1234", Some(teacher))
                .await
                .unwrap(),
            1
        );

        let roster = students_for_class(&opt, class_id, admin).await;
        assert!(
            roster.iter().any(|row| row.id == student_id),
            "admin host must see the bound class roster, got {roster:?}"
        );
        assert!(
            roster.iter().all(|row| row.id != other_student),
            "bound class must not include another class"
        );
        assert!(
            students_for_class(&opt, class_id, stranger)
                .await
                .is_empty(),
            "a non-owner who is not an admin must not read the class"
        );
        assert!(
            students_for_class(&opt, class_id, teacher)
                .await
                .iter()
                .any(|row| row.id == student_id),
            "the class owner still sees the roster"
        );

        let pins = crate::db::pins::students_with_pins(&opt, class_id, admin)
            .await
            .unwrap();
        assert!(
            pins.iter()
                .any(|(id, _, pin, active)| *id == student_id && pin == "1234" && *active),
            "admin host must validate PINs of the bound class, got {pins:?}"
        );
        assert!(
            pins.iter().all(|(id, _, _, _)| *id != other_student),
            "PIN lookup must not leave the bound class"
        );
        assert!(
            crate::db::pins::students_with_pins(&opt, class_id, stranger)
                .await
                .unwrap()
                .is_empty(),
            "a stranger must not read PINs"
        );

        cleanup(&pool, &[teacher, admin, stranger]).await;
    }

    /// After a server restart a student signs in from another browser. The PIN
    /// gives them their stored slot back instead of a second one at zero points.
    #[tokio::test]
    #[ignore]
    async fn test_pin_login_after_restart_resumes_the_students_slot() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{snapshot, GameRegistry, QuizFixture};
        use razzoozle_engine::state::GamePhase;
        use razzoozle_protocol::constants;
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let _lock = lock_db_isolation().await;
        let (pool, opt, teacher) = ready("test_r5b_resume").await;
        let class_id = create_class(&opt, "test_r5b_resume_class", teacher)
            .await
            .unwrap();
        let student_id = add_student(&opt, class_id, "test_r5b_resume_s1", teacher)
            .await
            .unwrap();
        class_set_student_pin(&opt, student_id, "1234", Some(teacher))
            .await
            .unwrap();

        let quiz = QuizFixture::load().expect("fixture quiz");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(std::collections::HashMap::from([(
            "test-quiz".to_string(),
            quiz,
        )]));
        let (game_id, invite_code, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                Some(teacher),
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.class_id = Some(class_id);
            game.add_player("old-socket".into(), "old-browser".into(), "S1".into(), None)
                .unwrap();
            game.players[0].identifier_hash = Some(student_id.to_string());
            game.engine.players[0].points = 700;
            game.engine.phase = GamePhase::ShowLeaderboard;
            let restarted = snapshot::game_from_snapshot(&snapshot::game_to_snapshot(&game));
            *game = restarted.expect("restores");
        }

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
        let registry = Arc::new(RwLock::new(registry));
        for (socket, browser) in sockets.iter().zip(["tablet", "phone", "tablet"]) {
            crate::socket::player::register(
                socket,
                crate::socket::HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: browser.into(),
                    db_pool: opt.clone(),
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }
        let login = serde_json::json!({
            "gameId": game_id,
            "data": {
                "username": "Student One",
                "studentId": student_id,
                "emojiPin": ["1", "2", "3", "4"]
            }
        });

        clients[0]
            .emit(constants::player::LOGIN, login.clone())
            .await;
        // The player count is the last event of a login.
        let mut events = Vec::new();
        while !events
            .iter()
            .any(|(name, _)| name == constants::game::TOTAL_PLAYERS)
        {
            events.extend(clients[0].poll_events().await);
        }
        assert!(
            events
                .iter()
                .any(|(name, _)| name == constants::game::SUCCESS_JOIN),
            "{events:?}"
        );
        let state = events
            .iter()
            .find(|(name, _)| name == constants::player::SUCCESS_RECONNECT)
            .map(|(_, payload)| payload)
            .expect("state of the running game");
        assert_eq!(state["player"]["points"], 700);
        assert_eq!(state["status"]["data"]["text"], "game:waitingToContinue");
        assert!(
            events
                .iter()
                .all(|(name, _)| name != constants::game::STATUS),
            "no lobby in a running game: {events:?}"
        );
        {
            let game = game_ref.lock().unwrap();
            assert_eq!(game.players.len(), 1, "no second slot");
            assert_eq!(game.players[0].points, 700);
            assert_eq!(game.players[0].id, sockets[0].id.to_string());
            assert!(game.players[0].connected);
        }

        clients[1]
            .emit(constants::player::LOGIN, login.clone())
            .await;
        assert_eq!(
            clients[1].poll_events().await,
            vec![(
                constants::game::ERROR_MESSAGE.to_string(),
                serde_json::json!("errors:game.alreadyJoined")
            )],
            "the slot is taken again"
        );

        // The tablet never received its token. Its first socket is still connected.
        for (index, taken) in [(0, false), (1, true), (2, false)] {
            clients[index]
                .emit(constants::player::JOIN, serde_json::json!(invite_code))
                .await;
            let room = clients[index].poll_events().await;
            assert_eq!(room[0].1["roster"][0]["alreadyJoined"], taken);
        }
        let mut wrong_pin = login.clone();
        wrong_pin["data"]["emojiPin"] = serde_json::json!(["4", "3", "2", "1"]);
        for index in [0, 2] {
            clients[index]
                .emit(constants::player::LOGIN, wrong_pin.clone())
                .await;
            assert_eq!(
                clients[index].poll_events().await[0].1,
                "errors:game.invalidCredentials"
            );
        }
        // A timeout can precede the disconnect. Replay the reply on the same socket.
        let old_token = game_ref.lock().unwrap().players[0].player_token.clone();
        clients[0]
            .emit(constants::player::LOGIN, login.clone())
            .await;
        let mut retry = clients[0].poll_events().await;
        assert_eq!(retry[0].0, constants::game::SUCCESS_JOIN);
        assert_eq!(retry[0].1["playerToken"].as_str(), old_token.as_deref());
        if retry.len() == 1 {
            retry.extend(clients[0].poll_events().await);
        }
        assert_eq!(retry[1].0, constants::player::SUCCESS_RECONNECT);
        assert_eq!(retry[1].1["player"]["points"], 700);

        clients[2].emit(constants::player::LOGIN, login).await;
        assert_eq!(
            clients[2].poll_events().await[0].0,
            constants::game::SUCCESS_JOIN
        );
        assert_eq!(clients[0].poll_events().await[0].0, constants::game::RESET);
        {
            let game = game_ref.lock().unwrap();
            for players in [&game.players, &game.engine.players] {
                assert_eq!(players.len(), 1);
                assert_eq!(players[0].id, sockets[2].id.to_string());
                assert_eq!(players[0].points, 700);
                assert_ne!(players[0].player_token, old_token);
            }
        }
        let registry = registry.read().await;
        for (index, playing) in [(0, false), (2, true)] {
            let socket = &sockets[index];
            assert_eq!(registry.is_socket_indexed(&socket.id.to_string()), playing);
            assert_eq!(
                socket.rooms().unwrap().iter().any(|room| room == &game_id),
                playing
            );
        }
        drop(registry);

        for socket in &sockets {
            crate::state::socket_role::release(&socket.id.to_string());
        }
        server.abort();
        cleanup(&pool, &[teacher]).await;
    }

    // ── remove_student ───────────────────────────────────────────────────────

    /// A missing student id is Ok(0), never an Err — for both a scoped owner
    /// and the admin (me=None) path.
    #[tokio::test]
    #[ignore]
    async fn test_remove_student_missing_id_is_ok_zero() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_rmstudent").await;

        // The admin path deletes any student, so the missing id must be one of our own:
        // a fixed id could belong to a foreign student.
        let missing_id = create_student(
            &opt,
            "test_cc_rmstudent_s1",
            "",
            &[],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();
        assert_eq!(
            remove_student(&opt, missing_id, Some(owner)).await.unwrap(),
            1
        );

        assert_eq!(
            remove_student(&opt, missing_id, Some(owner)).await.unwrap(),
            0
        );
        assert_eq!(remove_student(&opt, missing_id, None).await.unwrap(), 0);

        cleanup(&pool, &[owner]).await;
    }

    // ── update_student ───────────────────────────────────────────────────────

    /// FIXED (#818, was FRAGWÜRDIG): passing only `first_name` (no `last_name`)
    /// used to silently WIPE the student's existing `last_name` to NULL,
    /// because the SQL's CASE branched on whether `first_name_opt` was
    /// provided instead of whether `last_name_opt` was. Now the CASE gates on
    /// `last_name_opt` itself, so an update that never mentions `last_name`
    /// leaves it untouched — and `display_name` is recomputed from the FINAL
    /// first+last pair (not left stale), so the two columns can't drift apart.
    #[tokio::test]
    #[ignore]
    async fn test_update_student_first_name_only_preserves_last_name() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_updstudent").await;
        let student_id = create_student(
            &opt,
            "test_cc_updstudent_First",
            "Last",
            &[],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();

        let updated = update_student(
            &opt,
            student_id,
            None,
            Some("Newfirst"),
            None,
            BirthdatePatch::Keep,
            Some(owner),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(updated["firstName"], "Newfirst");

        let row: (String, Option<String>, Option<String>) = sqlx::query_as(
            "SELECT display_name, first_name, last_name FROM students WHERE id = $1",
        )
        .bind(student_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            row.1.as_deref(),
            Some("Newfirst"),
            "first_name updates as requested"
        );
        assert_eq!(
            row.2.as_deref(),
            Some("Last"),
            "last_name survives untouched — the caller never passed last_name_opt"
        );
        assert_eq!(
            row.0, "Newfirst Last",
            "display_name is recomputed from the FINAL first+last name, not left stale"
        );

        cleanup(&pool, &[owner]).await;
    }

    #[tokio::test]
    #[ignore]
    async fn test_update_student_legacy_last_name_only_preserves_birthdate() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_legacy_name").await;
        let class_id = create_class(&opt, "test_cc_legacy_name_class", owner)
            .await
            .unwrap();
        let student_id = add_student(&opt, class_id, "Anna Müller", owner)
            .await
            .unwrap();
        let birthdate = chrono::NaiveDate::from_ymd_opt(2015, 6, 1).unwrap();
        let original_names: (Option<String>, Option<String>) = sqlx::query_as(
            "UPDATE students SET birthdate = $1 WHERE id = $2 RETURNING first_name, last_name",
        )
        .bind(birthdate)
        .bind(student_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(original_names, (None, None));

        update_student(
            &opt,
            student_id,
            None,
            None,
            Some("Meier"),
            BirthdatePatch::Keep,
            Some(owner),
        )
        .await
        .unwrap()
        .unwrap();

        let row: (
            String,
            Option<String>,
            Option<String>,
            Option<chrono::NaiveDate>,
        ) = sqlx::query_as(
            "SELECT display_name, first_name, last_name, birthdate FROM students WHERE id = $1",
        )
        .bind(student_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        cleanup(&pool, &[owner]).await;
        assert_eq!(
            row,
            (
                "Anna Meier".into(),
                Some("Anna".into()),
                Some("Meier".into()),
                Some(birthdate)
            )
        );
    }

    /// `BirthdatePatch::Keep` means "unchanged"; a non-owner update is a silent
    /// Ok(None) with no audit row inserted.
    #[tokio::test]
    #[ignore]
    async fn test_update_student_birthdate_preserved_and_wrong_owner_noop() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_updbday").await;
        let bday = chrono::NaiveDate::from_ymd_opt(2015, 6, 1).unwrap();
        let student_id = create_student(
            &opt,
            "test_cc_updbday_s1",
            "",
            &[],
            owner,
            Some(owner),
            Some(bday),
            "1234",
        )
        .await
        .unwrap();

        update_student(
            &opt,
            student_id,
            Some("Renamed"),
            None,
            None,
            BirthdatePatch::Keep,
            Some(owner),
        )
        .await
        .unwrap();
        let stored: (Option<chrono::NaiveDate>,) =
            sqlx::query_as("SELECT birthdate FROM students WHERE id = $1")
                .bind(student_id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(
            stored.0,
            Some(bday),
            "birthdate survives an update that omits it"
        );

        let wrong_owner = owner + 999_000;
        let before_audit: i64 = sqlx::query_as::<_, (i64,)>(
            "SELECT COUNT(*) FROM students_audit WHERE student_id = $1",
        )
        .bind(student_id)
        .fetch_one(&pool)
        .await
        .unwrap()
        .0;
        assert_eq!(
            update_student(
                &opt,
                student_id,
                Some("Hijacked"),
                None,
                None,
                BirthdatePatch::Keep,
                Some(wrong_owner)
            )
            .await
            .unwrap(),
            None,
            "non-owner update is a silent no-op"
        );
        let after_audit: i64 = sqlx::query_as::<_, (i64,)>(
            "SELECT COUNT(*) FROM students_audit WHERE student_id = $1",
        )
        .bind(student_id)
        .fetch_one(&pool)
        .await
        .unwrap()
        .0;
        assert_eq!(
            before_audit, after_audit,
            "rejected update must not write an audit row"
        );

        cleanup(&pool, &[owner]).await;
    }

    // ── move_student_to_class / remove_student_from_class ──────────────────

    /// Re-moving the same student into the same class twice is a silent
    /// ON CONFLICT no-op (no duplicate row, no error); a non-owner target
    /// class is rejected with a real Err (unlike most owner-scope failures
    /// in this file, which return 0/empty instead).
    #[tokio::test]
    #[ignore]
    async fn test_move_student_to_class_idempotent_and_owner_checked() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_movestudent").await;
        let class_id = create_class(&opt, "test_cc_movestudent_class", owner)
            .await
            .unwrap();
        let student_id = create_student(
            &opt,
            "test_cc_movestudent_s1",
            "",
            &[],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();

        move_student_to_class(&opt, student_id, class_id, Some(owner))
            .await
            .unwrap();
        move_student_to_class(&opt, student_id, class_id, Some(owner))
            .await
            .unwrap();
        assert_eq!(
            count_membership(&pool, student_id, class_id).await,
            1,
            "second move must not create a duplicate class_students row"
        );

        let wrong_owner = owner + 999_000;
        let err = move_student_to_class(&opt, student_id, class_id, Some(wrong_owner))
            .await
            .expect_err("non-owner target class must Err");
        assert_eq!(err, "class not found or not owned");

        cleanup(&pool, &[owner]).await;
    }

    /// FIXED (#819, was FRAGWÜRDIG): since migration 022 dropped the
    /// orphan-cleanup trigger, removing a student's LAST class membership no
    /// longer deletes the student row. `remove_student_from_class` used to
    /// still promise `Ok(true)` on orphan-delete in its doc comment while
    /// ALWAYS returning `Ok(false)` in practice — a bool that can never
    /// become true. It now returns `Ok(())`: there is nothing left to report.
    /// The explicit `: ()` annotation below is the actual regression check —
    /// it fails to COMPILE against the old `Result<bool, String>` signature.
    #[tokio::test]
    #[ignore]
    async fn test_remove_student_from_class_no_longer_orphan_deletes() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_rmfromclass").await;
        let class_id = create_class(&opt, "test_cc_rmfromclass_class", owner)
            .await
            .unwrap();
        let student_id = create_student(
            &opt,
            "test_cc_rmfromclass_s1",
            "",
            &[class_id],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();
        assert_eq!(count_membership(&pool, student_id, class_id).await, 1);

        let result: () = remove_student_from_class(&opt, student_id, class_id, Some(owner))
            .await
            .expect("removal must succeed even for the student's last class");
        result;
        assert_eq!(count_membership(&pool, student_id, class_id).await, 0);
        let survives: i64 =
            sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM students WHERE id = $1")
                .bind(student_id)
                .fetch_one(&pool)
                .await
                .unwrap()
                .0;
        assert_eq!(
            survives, 1,
            "the now-classless student row is left behind, not garbage-collected"
        );

        cleanup(&pool, &[owner]).await;
    }

    /// Removing a student from one of two classes drops only that membership.
    /// Drives the `class:removeFromClass` handler the class view emits. Calling
    /// `remove_student_from_class` directly would stay green if that handler
    /// still deleted the student via `remove_student`.
    #[tokio::test]
    #[ignore]
    async fn test_student_in_two_classes_survives_removal_from_one() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::HandlerCtx;
        use crate::state::GameRegistry;
        use razzoozle_protocol::constants;
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_n1_twoclass").await;
        let class_a = create_class(&opt, "test_n1_twoclass_a", owner)
            .await
            .unwrap();
        let class_b = create_class(&opt, "test_n1_twoclass_b", owner)
            .await
            .unwrap();
        let student_id = create_student(
            &opt,
            "test_n1_twoclass_s",
            "",
            &[class_a, class_b],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();

        let token = crate::db::users::mint_session(&pool, owner, 1)
            .await
            .expect("session");
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = razzoozle_protocol::quizz::Quizz {
            subject: "N1".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(GameRegistry::new(&None, quiz).await)),
            io,
            client_id: "n1-twoclass".into(),
            db_pool: opt.clone(),
            session_token: Some(token),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        crate::socket::manager::classes::register(&socket, ctx);
        client
            .emit(
                constants::class::REMOVE_FROM_CLASS,
                serde_json::json!({
                    "studentId": student_id,
                    "classId": class_a,
                }),
            )
            .await;

        let mut ack = None;
        for _ in 0..5 {
            let events = client.poll_events().await;
            if let Some((_, payload)) = events
                .iter()
                .find(|(name, _)| name == constants::class::REMOVED_FROM_CLASS)
            {
                ack = Some(payload.clone());
                break;
            }
            assert!(
                events
                    .iter()
                    .all(|(name, _)| name != constants::class::ERROR),
                "unlink handler failed: {events:?}"
            );
        }
        server.abort();
        let ack = ack.expect("class:removeFromClass must emit class:removedFromClass");
        assert_eq!(ack["studentId"], serde_json::json!(student_id));
        assert_eq!(ack["classId"], serde_json::json!(class_a));
        assert_eq!(ack["studentDeleted"], serde_json::json!(false));

        assert_eq!(
            count_membership(&pool, student_id, class_a).await,
            0,
            "the class named in the handler payload must be unlinked"
        );
        assert_eq!(
            count_membership(&pool, student_id, class_b).await,
            1,
            "the other class membership must stay"
        );
        let survives: i64 =
            sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM students WHERE id = $1")
                .bind(student_id)
                .fetch_one(&pool)
                .await
                .unwrap()
                .0;
        assert_eq!(
            survives, 1,
            "unlinking one class must not delete the student"
        );

        cleanup(&pool, &[owner]).await;
    }

    /// A teacher who only owns a class the student sits in must not delete the
    /// student, and must not strip the owning teacher's class either.
    #[tokio::test]
    #[ignore]
    async fn test_remove_student_foreign_teacher_cannot_delete() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_n1_foreign").await;
        let other_name = format!("test_n1_foreign_b_{}", uuid::Uuid::new_v4());
        let other = create_user(&pool, &other_name, "pass123", "user")
            .await
            .unwrap();
        let class_owner = create_class(&opt, "test_n1_foreign_a", owner)
            .await
            .unwrap();
        let class_other = create_class(&opt, "test_n1_foreign_b", other)
            .await
            .unwrap();
        let student_id = create_student(
            &opt,
            "test_n1_foreign_s",
            "",
            &[class_owner],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();
        move_student_to_class(&opt, student_id, class_other, None)
            .await
            .unwrap();

        assert_eq!(
            remove_student(&opt, student_id, Some(other)).await.unwrap(),
            0,
            "a class owner who does not own the student must not delete them"
        );

        let survives: i64 =
            sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM students WHERE id = $1")
                .bind(student_id)
                .fetch_one(&pool)
                .await
                .unwrap()
                .0;
        assert_eq!(survives, 1, "the student row must still exist");
        assert_eq!(
            count_membership(&pool, student_id, class_owner).await,
            1,
            "the owning teacher's class must stay"
        );
        assert_eq!(
            count_membership(&pool, student_id, class_other).await,
            1,
            "refusing the delete must not unlink the caller's class either"
        );

        let bulk = bulk_delete_students(
            &opt,
            vec![student_id],
            Some(other),
            super::super::classes::BULK_MAX_IDS,
        )
        .await
        .expect("bulk delete must answer, not error");
        assert!(
            bulk.succeeded.is_empty(),
            "a class owner must not bulk-delete a student they do not own: {bulk:?}"
        );
        assert_eq!(
            bulk.failed.len(),
            1,
            "the refused id must be reported, got {bulk:?}"
        );
        assert_eq!(bulk.failed[0].id, student_id);
        assert_eq!(bulk.failed[0].reason, "not_found");
        let still: i64 = sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM students WHERE id = $1")
            .bind(student_id)
            .fetch_one(&pool)
            .await
            .unwrap()
            .0;
        assert_eq!(still, 1, "bulk delete must leave the student row");
        assert_eq!(count_membership(&pool, student_id, class_owner).await, 1);
        assert_eq!(count_membership(&pool, student_id, class_other).await, 1);

        cleanup(&pool, &[owner, other]).await;
    }

    // ── get_student_classes / list_all_students / can_manage_student ───────

    /// Owner-scoping on `get_student_classes` is silent (empty vec for a
    /// wrong owner), unlike `move_student_to_class`'s explicit Err.
    #[tokio::test]
    #[ignore]
    async fn test_get_student_classes_scoped_silently_and_ordered() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_studclasses").await;
        let c1 = create_class(&opt, "test_cc_studclasses_c1", owner)
            .await
            .unwrap();
        let c2 = create_class(&opt, "test_cc_studclasses_c2", owner)
            .await
            .unwrap();
        let student_id = create_student(
            &opt,
            "test_cc_studclasses_s1",
            "",
            &[c1, c2],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();

        let mine = get_student_classes(&opt, student_id, Some(owner))
            .await
            .unwrap();
        let names: Vec<serde_json::Value> = mine.iter().map(|r| r["name"].clone()).collect();
        assert_eq!(
            names,
            vec![
                serde_json::json!("test_cc_studclasses_c1"),
                serde_json::json!("test_cc_studclasses_c2")
            ],
            "ordered by joined_at ASC, i.e. insertion order of class_ids"
        );

        let wrong_owner = owner + 999_000;
        let theirs = get_student_classes(&opt, student_id, Some(wrong_owner))
            .await
            .unwrap();
        assert!(
            theirs.is_empty(),
            "wrong owner silently sees no classes, not an Err"
        );

        cleanup(&pool, &[owner]).await;
    }

    /// A student in two classes is listed exactly once (DISTINCT), with both
    /// class memberships aggregated into its `classes` array.
    #[tokio::test]
    #[ignore]
    async fn test_list_all_students_dedupes_multi_class_membership() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_listall").await;
        let c1 = create_class(&opt, "test_cc_listall_c1", owner)
            .await
            .unwrap();
        let c2 = create_class(&opt, "test_cc_listall_c2", owner)
            .await
            .unwrap();
        let student_id = create_student(
            &opt,
            "test_cc_listall_s1",
            "",
            &[c1, c2],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();

        let all = list_all_students(&opt, Some(owner)).await.unwrap();
        let matches: Vec<&serde_json::Value> = all
            .iter()
            .filter(|s| s["id"] == serde_json::json!(student_id))
            .collect();
        assert_eq!(
            matches.len(),
            1,
            "student must appear exactly once despite 2 memberships"
        );
        assert_eq!(matches[0]["classes"].as_array().unwrap().len(), 2);

        cleanup(&pool, &[owner]).await;
    }

    /// Admin (me=None) can manage anyone; a non-owning stranger cannot; the
    /// real owner can.
    #[tokio::test]
    #[ignore]
    async fn test_can_manage_student_admin_owner_and_stranger() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_canmanage").await;
        let student_id = create_student(
            &opt,
            "test_cc_canmanage_s1",
            "",
            &[],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();

        assert!(can_manage_student(&opt, student_id, None).await.unwrap());
        assert!(can_manage_student(&opt, student_id, Some(owner))
            .await
            .unwrap());
        assert!(!can_manage_student(&opt, student_id, Some(owner + 999_000))
            .await
            .unwrap());

        cleanup(&pool, &[owner]).await;
    }

    // ── create_student ───────────────────────────────────────────────────────

    /// If ANY of the requested class_ids is not owned by `me`, the whole call
    /// aborts before the student row is ever inserted — no partial student.
    #[tokio::test]
    #[ignore]
    async fn test_create_student_partial_class_ownership_aborts_entirely() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_createstud_partial").await;
        let mine = create_class(&opt, "test_cc_createstud_partial_mine", owner)
            .await
            .unwrap();
        let other_username = format!("test_cc_createstud_partial_other_{}", uuid::Uuid::new_v4());
        let other_owner = create_user(&pool, &other_username, "pass123", "user")
            .await
            .unwrap();
        let not_mine = create_class(&opt, "test_cc_createstud_partial_notmine", other_owner)
            .await
            .unwrap();

        let first_name = format!("test_cc_createstud_partial_s1_{owner}");
        let err = create_student(
            &opt,
            &first_name,
            "",
            &[mine, not_mine],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .expect_err("one unowned class id must fail the whole call");
        assert_eq!(err, "permission denied for one or more classes");

        let n: i64 =
            sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM students WHERE display_name = $1")
                .bind(&first_name)
                .fetch_one(&pool)
                .await
                .unwrap()
                .0;
        assert_eq!(
            n, 0,
            "no orphan student row must be left behind by the aborted call"
        );

        cleanup(&pool, &[owner, other_owner]).await;
    }

    /// Empty last_name -> display_name is just the trimmed first name and the
    /// `last_name` column stays NULL (not ""); empty class_ids leaves the
    /// student with zero class_students rows.
    #[tokio::test]
    #[ignore]
    async fn test_create_student_empty_last_name_and_no_classes() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_createstud_empty").await;
        let student_id = create_student(
            &opt,
            "test_cc_createstud_empty_X",
            "",
            &[],
            owner,
            Some(owner),
            None,
            "0000",
        )
        .await
        .unwrap();

        let row: (String, Option<String>) =
            sqlx::query_as("SELECT display_name, last_name FROM students WHERE id = $1")
                .bind(student_id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(row.0, "test_cc_createstud_empty_X");
        assert_eq!(
            row.1, None,
            "empty last_name is stored as NULL, not an empty string"
        );

        let memberships: i64 = sqlx::query_as::<_, (i64,)>(
            "SELECT COUNT(*) FROM class_students WHERE student_id = $1",
        )
        .bind(student_id)
        .fetch_one(&pool)
        .await
        .unwrap()
        .0;
        assert_eq!(memberships, 0);

        cleanup(&pool, &[owner]).await;
    }

    // ── get_class_pins / class_get_student_pin / class_set_student_pin ─────

    /// `add_student` never sets a PIN; `get_class_pins` COALESCEs the NULL to
    /// an empty string (no lazy generation here). A non-owner sees an empty
    /// list, not an error (same "silent" family as get_student_classes).
    #[tokio::test]
    #[ignore]
    async fn test_get_class_pins_coalesces_null_and_owner_scoped() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_classpins").await;
        let class_id = create_class(&opt, "test_cc_classpins_class", owner)
            .await
            .unwrap();
        add_student(&opt, class_id, "test_cc_classpins_s1", owner)
            .await
            .unwrap();

        let rows = get_class_pins(&opt, class_id, Some(owner)).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["pin"], serde_json::json!(""));

        let wrong_owner = owner + 999_000;
        let theirs = get_class_pins(&opt, class_id, Some(wrong_owner))
            .await
            .unwrap();
        assert!(
            theirs.is_empty(),
            "wrong owner gets an empty list, not an Err"
        );

        cleanup(&pool, &[owner]).await;
    }

    /// FRAGWÜRDIG asymmetry: on a permission failure, `class_get_student_pin`
    /// returns an explicit Err, while `class_set_student_pin` swallows the
    /// same failure into a silent `Ok(0)`.
    #[tokio::test]
    #[ignore]
    async fn test_class_pin_get_set_permission_asymmetry() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_cc_pinasym").await;
        let student_id = create_student(
            &opt,
            "test_cc_pinasym_s1",
            "",
            &[],
            owner,
            Some(owner),
            None,
            "1234",
        )
        .await
        .unwrap();
        let wrong_owner = owner + 999_000;

        let err = class_get_student_pin(&opt, student_id, Some(wrong_owner))
            .await
            .expect_err("no-permission get must Err");
        assert_eq!(err, "cannot manage student");

        let rows_affected = class_set_student_pin(&opt, student_id, "9999", Some(wrong_owner))
            .await
            .expect("no-permission set must NOT Err");
        assert_eq!(
            rows_affected, 0,
            "no-permission set is a silent Ok(0), unlike the get path"
        );

        cleanup(&pool, &[owner]).await;
    }

    /// Empty last name and BirthdatePatch::Clear remove the stored values.
    /// get_students must return birthdate (string or null), which the old SELECT omitted.
    #[tokio::test]
    #[ignore]
    async fn r5a_clear_last_name_and_birthdate_and_list_includes_birthdate() {
        let _lock = lock_db_isolation().await;
        let (pool, opt, owner) = ready("test_r5a_bday").await;
        let class_id = create_class(&opt, "test_r5a_bday_class", owner)
            .await
            .unwrap();
        let bday = chrono::NaiveDate::from_ymd_opt(2014, 3, 2).unwrap();
        let student_id = create_student(
            &opt,
            "test_r5a_bday_s",
            "Nachname",
            &[class_id],
            owner,
            Some(owner),
            Some(bday),
            "1234",
        )
        .await
        .unwrap();

        let listed = get_students(&opt, class_id, Some(owner)).await.unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0]["birthdate"], "2014-03-02");

        let updated = update_student(
            &opt,
            student_id,
            Some("test_r5a_bday_s"),
            Some("test_r5a_bday_s"),
            Some(""),
            BirthdatePatch::Clear,
            Some(owner),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(updated["lastName"], serde_json::Value::Null);
        assert_eq!(updated["birthdate"], serde_json::Value::Null);

        let stored: (Option<String>, Option<chrono::NaiveDate>) =
            sqlx::query_as("SELECT last_name, birthdate FROM students WHERE id = $1")
                .bind(student_id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(stored.0.is_none(), "empty last name clears the column");
        assert!(stored.1.is_none(), "BirthdatePatch::Clear nulls birthdate");

        let listed = get_students(&opt, class_id, Some(owner)).await.unwrap();
        assert!(
            listed[0].get("birthdate").is_some(),
            "birthdate key is always present"
        );
        assert!(listed[0]["birthdate"].is_null());

        update_student(
            &opt,
            student_id,
            None,
            None,
            None,
            BirthdatePatch::Set(bday),
            Some(owner),
        )
        .await
        .unwrap();
        update_student(
            &opt,
            student_id,
            None,
            None,
            None,
            BirthdatePatch::Keep,
            Some(owner),
        )
        .await
        .unwrap();
        let kept: (Option<chrono::NaiveDate>,) =
            sqlx::query_as("SELECT birthdate FROM students WHERE id = $1")
                .bind(student_id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(kept.0, Some(bday), "Keep leaves a date that was just set");

        cleanup(&pool, &[owner]).await;
    }
}
