pub use super::*;

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::status::ScoringMode;

    fn fixture_quizz() -> Quizz {
        let json = include_str!("../../../../spikes/golden-frames/fixture-quiz.json");
        serde_json::from_str(json).expect("fixture quiz")
    }

    fn make_player(client_id: &str, username: &str) -> Player {
        Player {
            id: format!("socket-{client_id}"),
            client_id: client_id.to_string(),
            connected: true,
            username: username.to_string(),
            points: 0,
            streak: 0,
            player_token: None,
            is_bot: None,
            avatar: None,
            achievements: None,
            team_id: None,
            identifier_hash: None,
        }
    }

    fn advance_round(
        state: &mut GameState,
        p1_key: i32,
        p2_key: i32,
        p1_time_ms: i64,
        p2_time_ms: i64,
    ) {
        state.open_answers().unwrap();
        state.set_clock_ms(p1_time_ms);
        state
            .record_answer("player1", Some(p1_key), None, None)
            .unwrap();
        state.set_clock_ms(p2_time_ms);
        state
            .record_answer("player2", Some(p2_key), None, None)
            .unwrap();
        state.reveal(ScoringMode::Speed).unwrap();
        state.leaderboard_view().unwrap();
    }

    fn ten_second_round() -> GameState {
        let mut quiz = fixture_quizz();
        quiz.questions[0].time = 10;
        let players = ["Ada", "Ben", "Cat"]
            .into_iter()
            .map(|name| make_player(name, name))
            .collect();
        let mut state = GameState::new(quiz, players);
        state.start().unwrap();
        state.show_question(0).unwrap();
        state.open_answers().unwrap();
        state
    }

    #[test]
    fn untimed_reveal_scores_only_correctness() {
        let mut state = ten_second_round();
        state.set_time_limit(false);
        state.set_clock_ms(1_000);
        state.record_answer("Ada", Some(1), None, None).unwrap();
        state.set_clock_ms(600_000);
        state.record_answer("Ben", Some(1), None, None).unwrap();
        state.record_answer("Cat", Some(0), None, None).unwrap();
        let results = state.reveal(ScoringMode::Speed).unwrap();
        assert_eq!(
            [results[0].points, results[1].points, results[2].points],
            [1000, 1000, 0]
        );
        assert!(results
            .iter()
            .all(|r| !r.first_correct && r.first_correct_bonus.is_none()));
        assert_eq!(state.scoring_seconds(10), i32::MAX);
        assert_eq!(state.scoring_mode, ScoringMode::Accuracy);

        let mut state = ten_second_round();
        state.set_time_limit(false);
        let question = &mut state.quiz.questions[0];
        question.r#type = Some(QuestionType::Matching);
        question.left_items = Some(vec![
            razzoozle_protocol::quizz::MatchingItem {
                label: "Capital".into(),
                options: vec!["Paris".into(), "Lyon".into()],
                correct_index: 0,
            };
            4
        ]);
        for (name, ms) in [("Ada", 1_000), ("Ben", 600_000)] {
            state.set_clock_ms(ms);
            state
                .record_answer(name, None, None, Some("[0,0,0,1]".into()))
                .unwrap();
        }
        state.reveal(ScoringMode::Speed).unwrap();
        for name in ["Ada", "Ben"] {
            let result = state.result_for(name).unwrap();
            assert!(result.partial);
            assert_eq!(result.points, 750);
        }
    }

    #[test]
    fn saved_round_records_only_an_explicitly_disabled_time_limit() {
        for timed in [true, false] {
            let mut state = ten_second_round();
            state.set_time_limit(timed);
            state.reveal(ScoringMode::Speed).unwrap();
            let saved = serde_json::to_value(&state.questions_history[0]).unwrap();
            let untimed = serde_json::json!(false);
            assert_eq!(saved.get("timeLimit"), (!timed).then_some(&untimed));
            assert_eq!(saved["time"], 10);
            let restored: razzoozle_protocol::results_display::QuestionResult =
                serde_json::from_value(saved.clone()).unwrap();
            assert_eq!(serde_json::to_value(restored).unwrap(), saved);
        }
    }

    #[test]
    fn untimed_reveal_awards_no_speed_trophy() {
        let mut state = ten_second_round();
        state.set_time_limit(false);
        state.quiz.questions.truncate(1);
        state.set_clock_ms(100);
        state.record_answer("Ada", Some(1), None, None).unwrap();
        state.record_answer("Ben", Some(0), None, None).unwrap();
        state.reveal(ScoringMode::Speed).unwrap();
        let awards = &state.result_for("Ada").unwrap().achievements;
        for id in ["speed_demon", "speedy_gonzales", "first_responder"] {
            assert!(!awards.iter().any(|award| award == id), "{id}");
        }
        assert!(state
            .recap_stats
            .values()
            .all(|stat| stat.fastest_ms.is_none()));
        for (name, answered) in [("Ada", true), ("Ben", true), ("Cat", false)] {
            assert_eq!(
                state
                    .result_for(name)
                    .unwrap()
                    .achievements
                    .iter()
                    .any(|id| id == "participation"),
                answered
            );
        }
    }

    #[test]
    fn timed_reveal_is_unchanged() {
        let mut state = ten_second_round();
        state.set_clock_ms(1_000);
        state.record_answer("Ada", Some(1), None, None).unwrap();
        state.reveal(ScoringMode::Speed).unwrap();
        let result = state.result_for("Ada").unwrap();
        assert_eq!(result.points, 900 + 100);
        assert_eq!(result.first_correct_bonus, Some(100));
        assert_eq!(state.recap_stats["Ada"].fastest_ms, Some(1_000));
    }

    #[test]
    fn r93a_lucky_guess_uses_the_extended_window() {
        for (response_ms, lucky) in [(9_600, false), (29_000, true)] {
            let mut quiz = fixture_quizz();
            quiz.questions[0].time = 10;
            let mut state = GameState::new(quiz, vec![make_player("ada", "Ada")]);
            state.start().unwrap();
            state.show_question(0).unwrap();
            state.open_answers().unwrap();
            state.answer_time_adjustment_secs = 20;
            state.set_clock_ms(response_ms);
            state.record_answer("ada", Some(1), None, None).unwrap();
            state.reveal(ScoringMode::Speed).unwrap();

            let result = state.result_for("ada").unwrap();
            assert!(result.correct);
            assert_eq!(
                result.achievements.iter().any(|id| id == "lucky_guess"),
                lucky
            );
            assert_eq!(state.recap_stats["ada"].lucky_guess, lucky);
        }
    }

    #[test]
    fn full_game_flow_with_fixture_quiz() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(
            quiz,
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );

        assert_eq!(state.phase, GamePhase::ShowRoom);

        let start = state.start().unwrap();
        assert_eq!(state.phase, GamePhase::ShowStart);
        assert_eq!(start.subject, "Golden Test Quiz");

        let q1 = state.show_question(0).unwrap();
        assert_eq!(state.phase, GamePhase::ShowQuestion);
        assert_eq!(q1.question, "What is 2 + 2?");

        advance_round(&mut state, 1, 0, 100, 200);

        assert_eq!(state.phase, GamePhase::ShowLeaderboard);
        let board = state.sorted_leaderboard();
        assert_eq!(board[0].client_id, "player1");
        assert_eq!(board[1].client_id, "player2");

        let p1_result = state.result_for("player1").unwrap();
        let p2_result = state.result_for("player2").unwrap();
        assert!(p1_result.correct);
        assert!(!p2_result.correct);
        assert!(p1_result.points > p2_result.points);
        assert_eq!(p1_result.streak, 1);
        assert!(p1_result.first_correct);
        assert!(!p2_result.first_correct);

        let phase = state.next_or_finish().unwrap();
        assert_eq!(phase, GamePhase::ShowQuestion);
        assert_eq!(state.current_question_index, 1);
        assert_eq!(
            state.current_question().question,
            "What is the capital of France?"
        );

        advance_round(&mut state, 2, 1, 100, 200);

        assert_eq!(state.result_for("player1").unwrap().streak, 2);
        assert_eq!(state.sorted_leaderboard()[0].client_id, "player1");

        // Last round: leaderboard_view() (called inside advance_round) already
        // transitioned straight to FINISHED — no separate next_or_finish() call
        // needed (or possible: phase is no longer ShowLeaderboard).
        assert_eq!(state.phase, GamePhase::Finished);
    }

    #[test]
    fn second_leaderboard_uses_points_from_before_reveal_for_old_standings() {
        let mut quiz = fixture_quizz();
        quiz.questions.push(quiz.questions[0].clone());
        // Bo either keeps a shared first place or catches up with Ada from second.
        for ada_scores in [false, true] {
            let players = ["Ada", "Al", "Ana", "Ben", "Bo"]
                .into_iter()
                .map(|name| make_player(name, name))
                .collect();
            let mut state = GameState::new(quiz.clone(), players);
            state.start().unwrap();
            state.show_question(0).unwrap();
            state.open_answers().unwrap();
            if ada_scores {
                state.record_answer("Ada", Some(1), None, None).unwrap();
            }
            state.reveal(ScoringMode::Speed).unwrap();
            let mut first = state.leaderboard_view().unwrap();
            // Only the new ranking names the trophies of the round.
            for row in &mut first.leaderboard {
                row.achievements = None;
            }
            assert_eq!(first.old_leaderboard, first.leaderboard);

            state.next_or_finish().unwrap();
            state.open_answers().unwrap();
            state.record_answer("Bo", Some(2), None, None).unwrap();
            state.reveal(ScoringMode::Speed).unwrap();
            let second = state.leaderboard_view().unwrap();

            assert_eq!(state.phase, GamePhase::ShowLeaderboard);
            assert_eq!(
                state.last_round_rank_before["Bo"],
                if ada_scores { 2 } else { 1 }
            );
            assert_eq!(state.ranks_by_client()["Bo"], 1);
            assert_eq!(second.old_leaderboard, first.leaderboard);
        }
    }

    #[test]
    fn leaderboard_rows_carry_only_the_trophies_of_this_round() {
        let mut quiz = fixture_quizz();
        let scored = quiz.questions[0].clone();
        let mut practice = scored.clone();
        practice.practice = Some(true);
        let mut poll = scored.clone();
        poll.r#type = Some(QuestionType::Poll);
        quiz.questions = vec![scored.clone(), scored.clone(), practice, poll, scored];

        let mut bot = make_player("bot", "Bot");
        bot.is_bot = Some(true);
        let mut state = GameState::new(
            quiz,
            vec![make_player("ada", "Ada"), make_player("bo", "Bo"), bot],
        );
        let none = |players: &[Player]| players.iter().all(|p| p.achievements.is_none());
        state.start().unwrap();
        state.show_question(0).unwrap();
        for index in 0..4 {
            let opened_ms = index * 10_000;
            state.set_clock_ms(opened_ms);
            state.open_answers().unwrap();
            // The bot is first, so Ada's second right answer earns her nothing new.
            state.set_clock_ms(opened_ms + 2_000);
            state.record_answer("bot", Some(1), None, None).unwrap();
            state.set_clock_ms(opened_ms + 3_000);
            state.record_answer("ada", Some(1), None, None).unwrap();
            state.record_answer("bo", Some(0), None, None).unwrap();
            state.reveal(ScoringMode::Speed).unwrap();
            let view = state.leaderboard_view().unwrap();

            for row in &view.leaderboard {
                let expected = (index == 0 && row.client_id == "ada")
                    .then(|| vec!["first_correct".to_string()]);
                assert_eq!(row.achievements, expected, "{} in {index}", row.username);
            }
            assert!(none(&view.old_leaderboard));
            // The finale and the next ranking are built from these.
            assert!(none(&state.players) && none(&state.old_leaderboard));
            state.next_or_finish().unwrap();
        }
    }

    #[test]
    fn unscored_rounds_leave_streaks_and_statistics_intact() {
        let mut quiz = fixture_quizz();
        let scored = quiz.questions[0].clone();
        let mut practice = scored.clone();
        practice.practice = Some(true);
        quiz.questions = vec![scored.clone(), practice];
        for kind in [
            QuestionType::Poll,
            QuestionType::WordCloud,
            QuestionType::Brainstorm,
            QuestionType::Confidence,
            QuestionType::MicroLesson,
        ] {
            let mut question = scored.clone();
            question.r#type = Some(kind);
            quiz.questions.push(question);
        }
        quiz.questions
            .extend([scored.clone(), quiz.questions[3].clone()]);

        let mut state = GameState::new(
            quiz,
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );
        state.start().unwrap();
        state.show_question(0).unwrap();
        for index in 0..state.quiz.questions.len() {
            advance_round(&mut state, 1, 0, 100, 200);
            assert_eq!(state.players[0].streak, if index < 7 { 1 } else { 2 });
            if index == 7 {
                let result = state.result_for("player1").unwrap();
                assert!(result.achievements.iter().any(|id| id == "participation"));
            }
            if index + 1 < state.quiz.questions.len() {
                state.next_or_finish().unwrap();
            }
        }
        assert_eq!(state.game_counters["player1"].answered, 2);
        assert_eq!(state.recap_stats["player1"].answered, 2);
        assert_eq!(state.question_stats.len(), 2);
    }

    #[test]
    fn illegal_transitions_are_rejected() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(quiz, vec![make_player("player1", "Alice")]);

        assert!(matches!(
            state.show_question(0),
            Err(GameError::InvalidTransition { .. })
        ));

        state.start().unwrap();
        assert!(matches!(
            state.reveal(ScoringMode::Speed),
            Err(GameError::InvalidTransition { .. })
        ));
    }

    #[test]
    fn start_requires_at_least_one_player() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(quiz, vec![]);
        assert!(matches!(state.start(), Err(GameError::NoPlayers)));
    }

    #[test]
    fn sorted_leaderboard_tie_breaks_by_username_asc() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(
            quiz,
            vec![
                make_player("c1", "zoe"),
                make_player("c2", "ada"),
                make_player("c3", "mid"),
            ],
        );
        state.players[0].points = 100; // zoe
        state.players[1].points = 100; // ada — tie with zoe
        state.players[2].points = 50; // mid
        let ranked = state.sorted_leaderboard();
        let names: Vec<&str> = ranked.iter().map(|p| p.username.as_str()).collect();
        assert_eq!(names, vec!["ada", "zoe", "mid"]);
    }

    #[test]
    fn duplicate_answer_is_rejected() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(quiz, vec![make_player("player1", "Alice")]);
        state.start().unwrap();
        state.show_question(0).unwrap();
        state.open_answers().unwrap();
        state.record_answer("player1", Some(1), None, None).unwrap();
        assert!(matches!(
            state.record_answer("player1", Some(0), None, None),
            Err(GameError::DuplicateAnswer { .. })
        ));
    }

    /// Builds a single-question quiz of the given `question_type` (JSON
    /// `type` string, e.g. "multiple-select" / "type-answer") for the
    /// per-question-type record_answer payload-guard tests below.
    fn quiz_with_question_type(question_type: &str) -> Quizz {
        let json = format!(
            r#"{{"question": "Q?", "type": "{question_type}", "answers": ["a", "b"], "solutions": [0], "cooldown": 1, "time": 10}}"#
        );
        let question: Question = serde_json::from_str(&json).expect("question parses");
        Quizz {
            subject: "Test".to_string(),
            questions: vec![question],
            archived: None,
            theme_id: None,
            cover: None,
        }
    }

    fn ready_state(question_type: &str) -> GameState {
        let quiz = quiz_with_question_type(question_type);
        let mut state = GameState::new(quiz, vec![make_player("player1", "Alice")]);
        state.start().unwrap();
        state.show_question(0).unwrap();
        state.open_answers().unwrap();
        state
    }

    #[test]
    fn record_answer_rejects_multi_select_without_array() {
        let mut state = ready_state("multiple-select");
        assert!(matches!(
            state.record_answer("player1", Some(0), None, None),
            Err(GameError::InvalidAnswerShape { .. })
        ));
    }

    #[test]
    fn record_answer_accepts_multi_select_with_array() {
        let mut state = ready_state("multiple-select");
        assert!(state
            .record_answer("player1", None, Some(vec![0, 1]), None)
            .is_ok());
    }

    #[test]
    fn record_answer_rejects_array_for_non_multi_select() {
        let mut state = ready_state("choice");
        assert!(matches!(
            state.record_answer("player1", None, Some(vec![0]), None),
            Err(GameError::InvalidAnswerShape { .. })
        ));
    }

    #[test]
    fn record_answer_rejects_empty_text_for_type_answer() {
        let mut state = ready_state("type-answer");
        assert!(matches!(
            state.record_answer("player1", None, None, Some("   ".to_string())),
            Err(GameError::InvalidAnswerShape { .. })
        ));
        assert!(matches!(
            state.record_answer("player1", None, None, None),
            Err(GameError::InvalidAnswerShape { .. })
        ));
    }

    #[test]
    fn record_answer_accepts_non_empty_text_for_type_answer() {
        let mut state = ready_state("type-answer");
        assert!(state
            .record_answer("player1", None, None, Some("Paris".to_string()))
            .is_ok());
    }

    /// Extra time after a restart is time to answer, not a better score.
    #[test]
    fn extra_time_neither_improves_nor_voids_the_response_time() {
        let mut state = GameState::new(
            fixture_quizz(),
            ["a", "b", "c"].map(|id| make_player(id, id)).to_vec(),
        );
        state.start().unwrap();
        state.show_question(0).unwrap();
        state.set_clock_ms(100_000);
        // One second was left, the reopened question runs for ten.
        state.reopen_answers(9_000, 9_000).unwrap();
        for (client_id, after_ms, expected, extra_left) in [
            ("a", 2_000, 9_000, 7_000),
            ("b", 9_000, 9_000, 0),
            ("c", 10_000, 10_000, 0),
        ] {
            state.set_clock_ms(100_000 + after_ms);
            assert_eq!(state.extra_time_left_at(100_000 + after_ms), extra_left);
            state.record_answer(client_id, Some(1), None, None).unwrap();
            assert_eq!(state.current_answers[client_id].response_time_ms, expected);
        }
    }

    // Race-safety net for R3/R4 (rust/server socket::lifecycle): the server's
    // per-question cooldown-timeout, manager:skipQuestion/revealAnswer, and the
    // all-answered path can all independently decide "reveal now" and race each
    // other. They all funnel into engine.reveal() — this phase guard is what
    // makes AT MOST ONE of them actually score/transition; every other racer's
    // call is a no-op Err, never a double-reveal.
    #[test]
    fn reveal_twice_is_rejected_once_already_revealed() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(quiz, vec![make_player("player1", "Alice")]);
        state.start().unwrap();
        state.show_question(0).unwrap();
        state.open_answers().unwrap();
        state.record_answer("player1", Some(1), None, None).unwrap();

        assert!(state.reveal(ScoringMode::Speed).is_ok());
        // A second "reveal now" racing in (e.g. all-answered firing just after a
        // manager:skipQuestion already resolved it) must be rejected, not
        // silently re-score the round.
        assert!(matches!(
            state.reveal(ScoringMode::Speed),
            Err(GameError::InvalidTransition { .. })
        ));
    }

    #[test]
    fn practice_question_skips_first_correct_bonus() {
        let mut quiz = fixture_quizz();
        // Mark the first question as practice
        quiz.questions[0].practice = Some(true);

        let mut state = GameState::new(
            quiz,
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );

        state.start().unwrap();
        state.show_question(0).unwrap();
        state.open_answers().unwrap();

        // Player 1 answers correctly first, Player 2 answers incorrectly
        state.set_clock_ms(100);
        state.record_answer("player1", Some(1), None, None).unwrap();
        state.set_clock_ms(200);
        state.record_answer("player2", Some(0), None, None).unwrap();

        let results = state.reveal(ScoringMode::Speed).unwrap();

        // Both should have first_correct=false because it's a practice question
        let p1_result = results.iter().find(|r| r.client_id == "player1").unwrap();
        let p2_result = results.iter().find(|r| r.client_id == "player2").unwrap();

        assert!(p1_result.correct);
        assert!(!p2_result.correct);
        // Key assertion: first_correct is false even though player1 got it first
        assert!(
            !p1_result.first_correct,
            "practice question should not award first_correct"
        );
        assert!(!p2_result.first_correct);
    }

    #[test]
    fn result_history_stores_practice_verdicts_for_the_right_players() {
        let mut quiz = fixture_quizz();
        let question = &mut quiz.questions[0];
        question.r#type = Some(razzoozle_protocol::quizz::QuestionType::Mathematik);
        question.correct = Some(2.5);
        question.tolerance = Some(0.1);
        question.practice = Some(true);
        let mut bot = make_player("bot", "Bot");
        bot.is_bot = Some(true);
        let mut state = GameState::new(
            quiz,
            vec![
                bot,
                make_player("ada", "Ada"),
                make_player("bob", "Bob"),
                make_player("cy", "Cy"),
            ],
        );
        state.start().unwrap();
        state.show_question(0).unwrap();
        state.open_answers().unwrap();
        state
            .record_answer("ada", Some(-1), None, Some("2,5".into()))
            .unwrap();
        state
            .record_answer("bob", Some(-1), None, Some("3".into()))
            .unwrap();
        let round = state.reveal(ScoringMode::Speed).unwrap();
        assert!(round[1].correct);
        assert_eq!(round[1].points, 0);
        let saved = serde_json::to_value(&state.questions_history[0].player_answers).unwrap();
        assert_eq!(saved.as_array().unwrap().len(), 3);
        assert_eq!(saved[0]["playerName"], "Ada");
        assert_eq!(saved[0]["correct"], true);
        assert_eq!(saved[1]["correct"], false);
        assert!(saved[2].get("correct").is_none());
    }

    #[test]
    fn wp_s_whole_game_fields_persist_and_questions_history_accumulates() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(
            quiz,
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );

        assert_eq!(state.phase, GamePhase::ShowRoom);

        state.start().unwrap();
        assert_eq!(state.phase, GamePhase::ShowStart);

        // First question
        state.show_question(0).unwrap();

        // Insert sentinels into game_counters and recap_stats before first reveal
        state.game_counters.insert(
            "sentinel_counter".into(),
            GameCounter {
                answered: 99,
                correct: 88,
                ever: true,
            },
        );
        state.recap_stats.insert(
            "sentinel_recap".into(),
            RecapStat {
                username: "TestUser".to_string(),
                fastest_ms: Some(1000),
                peak_streak: 42,
                correct: 10,
                wrong: 5,
                partial: 0,
                answered: 15,
                missed: 0,
                best_climb: 3,
                worst_rank_ever: 5,
                achievement_ids: vec!["ach1".into()],
                lucky_guess: true,
            },
        );

        state.open_answers().unwrap();
        state.set_clock_ms(100);
        state.record_answer("player1", Some(1), None, None).unwrap();
        state.set_clock_ms(200);
        state.record_answer("player2", Some(0), None, None).unwrap();
        state.reveal(ScoringMode::Speed).unwrap();
        state.leaderboard_view().unwrap();

        // Verify questions_history has 1 entry after first round
        assert_eq!(
            state.questions_history.len(),
            1,
            "questions_history should have 1 entry after first round"
        );

        // Verify sentinels still exist (show_question didn't clear them)
        assert!(
            state.game_counters.contains_key("sentinel_counter"),
            "game_counters should persist after show_question"
        );
        assert!(
            state.recap_stats.contains_key("sentinel_recap"),
            "recap_stats should persist after show_question"
        );

        // Second question
        let phase = state.next_or_finish().unwrap();
        assert_eq!(phase, GamePhase::ShowQuestion);

        state.open_answers().unwrap();
        state.set_clock_ms(150);
        state.record_answer("player1", Some(2), None, None).unwrap();
        state.set_clock_ms(250);
        state.record_answer("player2", Some(1), None, None).unwrap();
        state.reveal(ScoringMode::Speed).unwrap();

        // Verify questions_history has 2 entries after second round
        assert_eq!(
            state.questions_history.len(),
            2,
            "questions_history should have 2 entries after second round"
        );

        // Verify sentinels STILL exist (show_question didn't clear them on second call either)
        assert!(
            state.game_counters.contains_key("sentinel_counter"),
            "game_counters should persist after second show_question"
        );
        assert_eq!(
            state.game_counters["sentinel_counter"].answered, 99,
            "game_counters sentinel value should not be mutated"
        );
        assert!(
            state.recap_stats.contains_key("sentinel_recap"),
            "recap_stats should persist after second show_question"
        );
        assert_eq!(
            state.recap_stats["sentinel_recap"].peak_streak, 42,
            "recap_stats sentinel value should not be mutated"
        );
    }

    #[test]
    fn recap_stats_fold_per_player() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(
            quiz,
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );

        state.start().unwrap();
        state.show_question(0).unwrap();
        advance_round(&mut state, 1, 0, 150, 250);

        // Verify recap_stats for p1
        let p1_stat = state.recap_stats.get("player1").unwrap();
        assert_eq!(p1_stat.username, "Alice");
        assert_eq!(p1_stat.answered, 1);
        assert_eq!(p1_stat.correct, 1);
        assert_eq!(p1_stat.wrong, 0);

        // Verify recap_stats for p2
        let p2_stat = state.recap_stats.get("player2").unwrap();
        assert_eq!(p2_stat.username, "Bob");
        assert_eq!(p2_stat.answered, 1);
        assert_eq!(p2_stat.correct, 0);
        assert_eq!(p2_stat.wrong, 1);

        // Verify question_stats for question 0
        let q0_stat = state.question_stats.get(&0).unwrap();
        assert_eq!(q0_stat.total, 2);
        assert_eq!(q0_stat.correct, 1);
    }

    #[test]
    fn player_recap_counts_partial_and_missed_scored_questions_in_accuracy() {
        let mut quiz = fixture_quizz();
        let mut fill_blank = quiz.questions[0].clone();
        fill_blank.r#type = Some(QuestionType::FillBlank);
        fill_blank.slots = Some(vec![
            razzoozle_protocol::quizz::Slot {
                options: vec!["yes".into(), "no".into()],
                correct_index: 0,
            };
            2
        ]);
        quiz.questions.insert(1, fill_blank);
        let mut practice = quiz.questions[0].clone();
        practice.practice = Some(true);
        quiz.questions.push(practice);
        let mut state = GameState::new(quiz, vec![make_player("player1", "Alice")]);
        state.start().unwrap();
        state.show_question(0).unwrap();
        for index in 0..4 {
            state.open_answers().unwrap();
            if index == 0 {
                state.record_answer("player1", Some(1), None, None).unwrap();
            } else if index == 1 {
                state
                    .record_answer("player1", None, None, Some("[0,1]".into()))
                    .unwrap();
            }
            state.reveal(ScoringMode::Speed).unwrap();
            if index == 1 {
                let result = state.result_for("player1").unwrap();
                assert!(result.partial);
                assert!(result.points > 0);
                assert_eq!(result.streak, 0);
            }
            state.leaderboard_view().unwrap();
            if index < 3 {
                state.next_or_finish().unwrap();
            }
        }

        let recap = state.build_player_recap("player1").unwrap().my_recap;
        assert_eq!(recap.accuracy_pct, 33);
        assert_eq!(recap.missed, 1);
        assert_eq!(recap.correct, 1);
        assert_eq!(recap.wrong, 0);
        assert_eq!(recap.rank, Some(1));
        assert_eq!(recap.peak_streak, 1);
        assert_eq!(serde_json::to_value(recap).unwrap()["partial"], 1);
    }

    #[test]
    fn build_manager_recap_superlatives() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(
            quiz,
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );

        state.start().unwrap();
        state.show_question(0).unwrap();
        advance_round(&mut state, 1, 0, 100, 300);

        // Build recap
        let recap = state.build_manager_recap(false);

        // Verify superlatives were generated (should have fastest_finger at minimum)
        assert!(
            !recap.superlatives.is_empty(),
            "Should have superlatives after round 1"
        );
        assert!(!recap.superlatives.iter().any(
            |award| award.key == razzoozle_protocol::results_display::SuperlativeKey::MostWrong
        ));
    }

    #[test]
    fn tied_superlatives_do_not_single_out_a_player() {
        use razzoozle_protocol::results_display::SuperlativeKey;

        let mut state = GameState::new(
            fixture_quizz(),
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );
        state.start().unwrap();
        state.show_question(0).unwrap();
        advance_round(&mut state, 1, 1, 100, 100);

        let recap = state.build_manager_recap(false);
        assert!(!recap.superlatives.iter().any(|award| matches!(
            award.key,
            SuperlativeKey::FastestFinger
                | SuperlativeKey::MostCorrect
                | SuperlativeKey::LongestStreak
        )));
        for id in ["player1", "player2"] {
            let highlight = state.build_player_recap(id).unwrap().highlight;
            assert!(highlight.is_none_or(|award| !matches!(
                award.key,
                SuperlativeKey::FastestFinger
                    | SuperlativeKey::MostCorrect
                    | SuperlativeKey::LongestStreak
            )));
        }
        assert_eq!(recap.hardest_question.unwrap().correct_pct, 100.0);
    }

    #[test]
    fn hardest_question_tie_goes_to_the_earlier_question() {
        // New maps exercise different iteration orders for the tied questions.
        for _ in 0..32 {
            let mut state = GameState::new(fixture_quizz(), vec![]);
            state.question_stats.extend(
                [(0, 3, 5), (1, 2, 5), (4, 4, 10)]
                    .map(|(index, correct, total)| (index, QuestionStat { correct, total })),
            );

            let recap = state.build_manager_recap(false);
            let question = recap.hardest_question.unwrap();
            assert_eq!(question.question_index, 1);
            assert_eq!(question.correct_pct, 40.0);
        }
    }

    #[test]
    fn wp_n3_default_config_zero_bonus_points() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(quiz, vec![make_player("p1", "Alice")]);
        state.start().unwrap();
        state.show_question(0).unwrap();
        state.open_answers().unwrap();
        state.set_clock_ms(100);
        state.record_answer("p1", Some(1), None, None).unwrap();
        let results = state.reveal(ScoringMode::Speed).unwrap();
        assert_eq!(results[0].bonus_points, 0, "default config has zero bonus");
    }

    #[test]
    fn achievement_ids_enrichment_and_superlatives() {
        let quiz = fixture_quizz();
        let mut state = GameState::new(
            quiz,
            vec![
                make_player("player1", "Alice"),
                make_player("player2", "Bob"),
            ],
        );

        state.start().unwrap();
        state.show_question(0).unwrap();

        // Play the first round: player1 answers correctly (triggers first_correct achievement)
        state.open_answers().unwrap();
        state.set_clock_ms(100);
        state.record_answer("player1", Some(1), None, None).unwrap();
        state.set_clock_ms(200);
        state.record_answer("player2", Some(0), None, None).unwrap();
        let results = state.reveal(ScoringMode::Speed).unwrap();

        // Verify that player1 unlocked at least one achievement (first_correct)
        let p1_result = results.iter().find(|r| r.client_id == "player1").unwrap();
        assert!(
            !p1_result.achievements.is_empty(),
            "player1 should have unlocked achievements"
        );

        // Verify that achievement_ids is populated in recap_stats
        let p1_stat = state.recap_stats.get("player1").unwrap();
        assert!(
            !p1_stat.achievement_ids.is_empty(),
            "recap_stats should have achievement_ids populated"
        );

        // Verify that MostAchievements superlative is present
        let recap = state.build_manager_recap(false);
        let has_most_achievements = recap.superlatives.iter().any(|s| {
            s.key == razzoozle_protocol::results_display::SuperlativeKey::MostAchievements
        });
        assert!(
            has_most_achievements,
            "recap should include MostAchievements superlative when achievements are unlocked"
        );
    }
    #[test]
    fn display_order_permutation_and_reconnect_stability() {
        // Test that randomize_answers generates a Fisher-Yates permutation
        // and that reconnect (current_show_question_data) returns the same order.
        let quiz = fixture_quizz();
        let mut state = GameState::new(quiz, vec![make_player("p1", "Alice")]);

        // Start game and show first question with randomize_answers disabled
        state.start().unwrap();
        let q1_no_randomize = state.show_question(0).unwrap();
        assert_eq!(
            q1_no_randomize.display_order, None,
            "display_order should be None when randomize_answers is false"
        );

        // Play through round 0 completely: open answers → record → reveal → leaderboard
        state.open_answers().unwrap();
        state.set_clock_ms(100);
        state.record_answer("p1", Some(1), None, None).unwrap();
        state.set_clock_ms(200);
        let _results = state.reveal(ScoringMode::Speed).unwrap();
        let _leaderboard = state.leaderboard_view().unwrap();

        // Now in ShowLeaderboard. Move to next question (which will be question 1).
        // Before doing that, enable randomization for question 1.
        state.set_randomize_answers(true);
        state.next_or_finish().unwrap();

        // Now in ShowQuestion for question 1, with randomization enabled
        let q2_randomized = state.current_show_question_data();

        // With randomizeAnswers enabled and a question with >1 answers (non-slider),
        // display_order should be Some(permutation)
        let order = q2_randomized
            .display_order
            .as_ref()
            .expect("display_order should be Some when randomize_answers is true");

        let expected_len = state
            .current_question()
            .answers
            .as_ref()
            .map(|a| a.len())
            .unwrap_or(0);
        assert_eq!(
            order.len(),
            expected_len,
            "permutation length should match answer count"
        );

        // Verify it's a permutation: sorted == (0..n)
        let mut sorted = order.clone();
        sorted.sort();
        let expected: Vec<i32> = (0..expected_len as i32).collect();
        assert_eq!(
            sorted, expected,
            "display_order should be a valid permutation"
        );

        // Reconnect should return the SAME order (stored, not regenerated)
        let q2_reconnect = state.current_show_question_data();
        assert_eq!(
            q2_reconnect.display_order, q2_randomized.display_order,
            "current_show_question_data should return the same stored order for reconnect stability"
        );
    }
}
