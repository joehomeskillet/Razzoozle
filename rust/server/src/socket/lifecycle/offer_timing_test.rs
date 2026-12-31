//! WP-OFFER-TIMING: Proof that offers fire immediately after Q2, with 11-second expiry.

#[cfg(test)]
mod tests {
    use super::super::flower_battle_tick::apply_reveal_tick;
    use crate::state::get_now_ms;
    use crate::state::Game;
    use razzoozle_engine::flower_battle::POWERUP_VOTE_TIMEOUT_MS;
    use razzoozle_protocol::game::ExperienceMode;
    use razzoozle_protocol::player::Player;
    use razzoozle_protocol::quizz::{Question, QuestionType, Quizz};
    use socketioxide::SocketIo;
    use std::sync::{Arc, Mutex};

    fn make_io() -> SocketIo {
        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        io
    }

    fn choice_q() -> Question {
        Question {
            question: "Q?".to_string(),
            r#type: Some(QuestionType::Choice),
            media: None,
            answers: None,
            solutions: Some(vec![0]),
            min: None,
            max: None,
            correct: None,
            step: None,
            precision: None,
            unit: None,
            chunks: None,
            cooldown: 1,
            time: 10,
            practice: None,
            bonus: None,
            submitted_by: None,
            accepted_answers: None,
            match_mode: None,
            tolerance: None,
            decimals: None,
            sentence: None,
            tokens: None,
            pos_set: None,
            disabled_tokens: None,
            items: None,
            correct_order: None,
            segments: None,
            slots: None,
            left_items: None,
            hotspots: None,
            hotspot_space: None,
        }
    }

    fn mk_player(sid: &str, cid: &str, team: &str) -> Player {
        Player {
            id: sid.into(),
            client_id: cid.into(),
            connected: true,
            username: cid.into(),
            points: 0,
            streak: 0,
            player_token: None,
            is_bot: None,
            avatar: None,
            achievements: None,
            team_id: Some(team.into()),
            identifier_hash: None,
        }
    }

    /// PROOF: After Q2 with Red answering perfectly (4 sun points total),
    /// an offer fires with expires_at = now + POWERUP_VOTE_TIMEOUT_MS (11 seconds).
    /// This proves the offer is created immediately, NOT after Q3.
    #[tokio::test]
    async fn offer_fires_immediately_after_q2_reveal() {
        let io = make_io();
        let mut game = Game::new(
            "flb-ot".into(),
            "PIN".into(),
            "mgr".into(),
            "qz".into(),
            Quizz {
                subject: "FLB".into(),
                questions: vec![choice_q(); 3],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game.engine.players = vec![
            mk_player("s1", "red-p", "red"),
            mk_player("s2", "blue-p", "blue"),
        ];
        game.players = game.engine.players.clone();

        // Manually set game state to "after Q2 reveal":
        // - current_question_index = 1 (Q2, 0-indexed)
        // - Red team has accumulated 4 sun points from Q1 and Q2
        game.engine.current_question_index = 1;
        game.flower_battle_sun_points.insert("red".to_string(), 4);
        game.flower_battle_sun_points.insert("blue".to_string(), 0);

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        // Capture time immediately before the growth tick (simulating Q2 reveal time)
        let time_at_reveal = get_now_ms();

        // The growth tick calls generate_offers_after_growth()
        // which will see red's 4 sun points, trigger an offer, and set expires_at.
        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);

        let g = game_ref.lock().unwrap();

        // PROOF: Offer should exist at (game_id, "red", question_index=1)
        let offer_key = (game_id.clone(), "red".to_string(), 1);
        let offer = g
            .flower_battle_offers
            .get(&offer_key)
            .expect("PROOF: Offer must exist after Q2 with 4 sun points");

        // PROOF: expires_at = time_at_reveal + 11000 ms
        let expected_expires = time_at_reveal as i64 + POWERUP_VOTE_TIMEOUT_MS;
        let tolerance = 200; // ±200ms for test jitter

        let expires_diff = (offer.expires_at - expected_expires).abs();
        assert!(
            expires_diff < tolerance,
            "expires_at={} must be close to now={} + 11000ms (expected ~{}), diff={}ms",
            offer.expires_at,
            time_at_reveal,
            expected_expires,
            expires_diff
        );

        assert!(
            g.flower_battle_votes.contains_key("red"),
            "PROOF: Vote must be open for red team"
        );

        println!("===== FINDING =====");
        println!("✓ Offer fires immediately after Q2 reveal");
        println!("  - Offer ID: {}", offer.id);
        println!("  - Question index: 1 (Q2)");
        println!("  - Created at: {} ms", time_at_reveal);
        println!("  - Expires at: {} ms", offer.expires_at);
        println!(
            "  - Timeout window: {} ms (11 seconds)",
            POWERUP_VOTE_TIMEOUT_MS
        );
        println!();
        println!("⚠️  ISSUE: E2E step 15 polls AFTER Q3 is answered (~8+ seconds later)");
        println!("   If polling delay > 11 seconds, offer has expired by then.");
    }

    /// PROOF: POWERUP_VOTE_TIMEOUT_MS is exactly 11 seconds (11000 ms).
    #[test]
    fn confirm_eleven_second_timeout() {
        assert_eq!(POWERUP_VOTE_TIMEOUT_MS, 11_000, "timeout must be 11000 ms");
        println!("✓ POWERUP_VOTE_TIMEOUT_MS = {} ms", POWERUP_VOTE_TIMEOUT_MS);
    }

    /// Offer at 0 s. A vote at 10.9 s counts, one at 11.1 s does not. A pause or
    /// a restart at 4 s leaves 7 s. Auto-advance waits on that same deadline.
    #[test]
    fn powerup_vote_lasts_eleven_seconds() {
        use razzoozle_engine::flower_battle::{
            VoteChoice, VoteError, VoteKind, TARGET_VOTE_TIMEOUT_MS,
        };

        assert_eq!(TARGET_VOTE_TIMEOUT_MS, 12_000, "target vote stays 12 s");

        let io = make_io();
        let mut game = Game::new(
            "flb-11s".into(),
            "PIN".into(),
            "mgr".into(),
            "qz".into(),
            Quizz {
                subject: "FLB".into(),
                questions: vec![choice_q(); 3],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game.engine.players = vec![
            mk_player("s1", "red-p", "red"),
            mk_player("s2", "blue-p", "blue"),
        ];
        game.players = game.engine.players.clone();
        game.engine.current_question_index = 1;
        game.engine.phase = razzoozle_engine::state::GamePhase::ShowResult;
        game.flower_battle_sun_points.insert("red".to_string(), 4);
        game.flower_battle_sun_points.insert("blue".to_string(), 0);

        let game_id = game.game_id.clone();
        apply_reveal_tick(&io, &mut game, &game_id);

        let offer = game
            .flower_battle_offers
            .get(&(game_id, "red".to_string(), 1))
            .expect("offer after the result")
            .clone();
        let start = offer.expires_at - POWERUP_VOTE_TIMEOUT_MS;
        assert_eq!(offer.expires_at - start, 11_000, "the offer lasts 11 s");

        {
            let vote = game
                .flower_battle_votes
                .get_mut("red")
                .expect("vote opened with the offer");
            vote.vote("on-time", VoteChoice::PowerupOption(0), start + 10_900)
                .expect("a vote at 10.9 s counts");
            let late = vote
                .vote("late", VoteChoice::PowerupOption(1), start + 11_100)
                .expect_err("a vote at 11.1 s does not count");
            assert_eq!(late, VoteError::Late);
            assert!(vote.votes.contains_key("on-time"));
            assert!(!vote.votes.contains_key("late"));
        }

        let left = super::super::vote_time_left(&game, VoteKind::Powerup)
            .expect("auto-advance reads the open power-up vote");
        let now = super::super::timing::now_ms();
        let skew = (left.as_millis() as i64 - (offer.expires_at - now)).abs();
        assert!(
            skew < 50,
            "auto-advance waits on the offer deadline, so the next question cannot open before 11 s (skew {skew} ms)"
        );

        let mut snapshot = crate::state::snapshot::game_to_snapshot(&game);
        snapshot["flowerBattleVotesAtMs"] = serde_json::json!(start + 4_000);
        let restored = crate::state::snapshot::game_from_snapshot(&snapshot)
            .expect("restart restores the vote");
        assert_eq!(
            restored.flower_battle_votes["red"].deadline_ms - restored.last_activity_ms as i64,
            7_000,
            "a restart at 4 s leaves 7 s"
        );

        let frozen = start + 4_000;
        let resumed_at = frozen + 60_000;
        game.resume_flower_votes(frozen, resumed_at);
        assert_eq!(
            game.flower_battle_votes["red"].deadline_ms - resumed_at,
            7_000,
            "a pause at 4 s for 60 s leaves 7 s"
        );
    }
}
