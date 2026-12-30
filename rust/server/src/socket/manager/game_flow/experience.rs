//! Experience-mode start gates (E-11rev soft-start + E-12rev unscored filter).
//! Pure helpers — unit-tested without socket I/O.

use razzoozle_protocol::game::{EndScreen, ExperienceMode, SelectedModes, TeamAssignment};
use razzoozle_protocol::manager::StartWarningReason;
use razzoozle_protocol::player::Player;
use razzoozle_protocol::quizz::Question;
use razzoozle_protocol::status::ScoringMode;

/// Soft/hard outcomes for experience start preconditions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartGateResult {
    /// Preconditions satisfied (or not applicable).
    Ok,
    /// Soft warning — manager must re-emit START_GAME with `confirmed: true`.
    SoftWarning { reason: StartWarningReason },
    /// Hard block — cannot start.
    HardBlock { reason: &'static str },
}

/// Count connected players (bots count if connected — host may start with bots).
pub fn connected_player_count(players: &[Player]) -> usize {
    players.iter().filter(|p| p.connected).count()
}

/// Count distinct non-empty team ids among connected, non-bot players with a team set.
/// Compatible with later auto-assignment (#952): empty/unassigned slots do not count as teams.
pub fn non_empty_team_count(players: &[Player]) -> usize {
    let mut seen = std::collections::BTreeSet::new();
    for p in players {
        if !p.connected || p.is_bot == Some(true) {
            continue;
        }
        if let Some(ref tid) = p.team_id {
            let t = tid.trim();
            if !t.is_empty() {
                seen.insert(t.to_string());
            }
        }
    }
    seen.len()
}

/// Guard (#952): no connected player may remain teamless once an Experience
/// team-mode round has started — `game_flow::mod::register_start_game` must
/// run `balance_teams::plan_fill_teamless` first. Checked via `debug_assert!`
/// right after auto-assign so a regression fails tests immediately.
pub fn no_teamless_connected(players: &[Player]) -> bool {
    players.iter().filter(|p| p.connected).all(|p| {
        p.team_id
            .as_deref()
            .map(|t| !t.trim().is_empty())
            .unwrap_or(false)
    })
}

/// E-11rev: soft/hard start gate for experience modes.
///
/// - 0 connected players → always hard block
/// - DeepSeaEscape → hard ≥1 connected (covered by the universal 0-player rule)
/// - PyramidClimb / FlowerBattle without team_mode or with <2 non-empty teams → soft warning
/// - `confirmed` / override skips the soft warning
pub fn evaluate_experience_start_gate(
    experience_mode: Option<ExperienceMode>,
    team_mode: bool,
    players: &[Player],
    confirmed: bool,
) -> StartGateResult {
    let connected = connected_player_count(players);
    if connected == 0 {
        return StartGateResult::HardBlock {
            reason: "noPlayersConnected",
        };
    }

    match experience_mode {
        Some(ExperienceMode::DeepSeaEscape) => {
            // Hard ≥1 connected already enforced above.
            StartGateResult::Ok
        }
        Some(ExperienceMode::PyramidClimb) | Some(ExperienceMode::FlowerBattle) => {
            let teams = non_empty_team_count(players);
            if team_mode && teams >= 2 {
                StartGateResult::Ok
            } else if confirmed {
                // Soft: host acknowledged incomplete team setup (#952 may auto-assign later).
                StartGateResult::Ok
            } else {
                StartGateResult::SoftWarning {
                    reason: StartWarningReason::TeamSetupIncomplete,
                }
            }
        }
        Some(ExperienceMode::Classic) | None => StartGateResult::Ok,
    }
}

/// Whether a question is scored for experience play (not unscored type, not practice).
pub fn is_experience_scored_question(q: &Question) -> bool {
    if q.practice == Some(true) {
        return false;
    }
    if let Some(t) = q.r#type.as_ref() {
        if t.is_unscored() {
            return false;
        }
    }
    true
}

/// E-12rev: filter unscored + practice questions for non-classic experience modes.
/// Returns (kept questions, skipped count). No-op when mode is None or Classic.
pub fn filter_experience_questions(
    experience_mode: Option<ExperienceMode>,
    questions: Vec<Question>,
) -> (Vec<Question>, usize) {
    let active = match experience_mode {
        Some(ExperienceMode::Classic) | None => false,
        Some(_) => true,
    };
    if !active {
        return (questions, 0);
    }
    let original = questions.len();
    let kept: Vec<Question> = questions
        .into_iter()
        .filter(is_experience_scored_question)
        .collect();
    let skipped = original.saturating_sub(kept.len());
    (kept, skipped)
}

/// The global team toggle is the only switch that stores a choice. While it is
/// off, a requested `auto` is dropped and the snapshot keeps the self default.
/// Flower Battle and Pyramid still assign on join; that is not stored here.
pub fn team_assignment_for_create(team_mode: bool, requested: TeamAssignment) -> TeamAssignment {
    if team_mode {
        requested
    } else {
        TeamAssignment::default()
    }
}

/// Build the per-game `selected_modes` snapshot from already-VALIDATED mode
/// components (Node parity: the snapshot always reflects the clamped/wirksam
/// values, never the raw client request — see register_create's call site,
/// which used to inline this as an 8-field struct literal and once regressed
/// by hardcoding `experience_mode: None` there; extracted so the call site is
/// a single argument list instead).
pub fn build_selected_modes_snapshot(
    validated_scoring_mode: ScoringMode,
    validated_team_mode: bool,
    validated_klassen: bool,
    validated_end_screen: EndScreen,
    player_cap: Option<i64>,
    validated_experience_mode: Option<ExperienceMode>,
    team_assignment: TeamAssignment,
) -> SelectedModes {
    SelectedModes {
        scoring_mode: Some(if validated_scoring_mode == ScoringMode::Speed {
            "speed".to_string()
        } else {
            "accuracy".to_string()
        }),
        team_mode: Some(validated_team_mode),
        klassen: Some(validated_klassen),
        end_screen: Some(validated_end_screen),
        round_recap: None,
        participant_cap: player_cap,
        experience_mode: validated_experience_mode,
        team_assignment,
        leaderboard: None,
        time_limit: None,
        team_count: None,
    }
}

/// Validate requested experience mode against the CSV allow-list.
/// Unknown / not-enabled modes clamp to None (no error).
pub fn validate_experience_mode(
    requested: Option<ExperienceMode>,
    allowed_csv: &str,
) -> Option<ExperienceMode> {
    let em = requested?;
    let em_str = format!("{:?}", em).to_lowercase();
    // Match case-insensitively so "pyramidClimb" and "pyramidclimb" both work.
    let allowed = allowed_csv
        .split(',')
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .any(|t| t == em_str);
    if allowed {
        Some(em)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::quizz::QuestionType;

    fn player(connected: bool, team: Option<&str>, bot: bool) -> Player {
        Player {
            id: "p".into(),
            client_id: "c".into(),
            connected,
            username: "user".into(),
            points: 0,
            streak: 0,
            player_token: None,
            is_bot: if bot { Some(true) } else { None },
            avatar: None,
            achievements: None,
            team_id: team.map(|s| s.to_string()),
            identifier_hash: None,
        }
    }

    fn q(ty: QuestionType, practice: bool) -> Question {
        Question {
            question: "Q".into(),
            r#type: Some(ty),
            media: None,
            answers: None,
            solutions: None,
            min: None,
            max: None,
            correct: None,
            step: None,
            precision: None,
            unit: None,
            chunks: None,
            cooldown: 3,
            time: 20,
            practice: if practice { Some(true) } else { None },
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

    #[test]
    fn soft_gate_pyramid_team_empty_warns_unless_confirmed() {
        let players = vec![player(true, None, false), player(true, Some("red"), false)];
        // team_mode off → soft warn
        assert_eq!(
            evaluate_experience_start_gate(
                Some(ExperienceMode::PyramidClimb),
                false,
                &players,
                false
            ),
            StartGateResult::SoftWarning {
                reason: StartWarningReason::TeamSetupIncomplete
            }
        );
        // confirmed overrides
        assert_eq!(
            evaluate_experience_start_gate(
                Some(ExperienceMode::PyramidClimb),
                false,
                &players,
                true
            ),
            StartGateResult::Ok
        );
        // team_mode on but only 1 non-empty team → soft warn
        assert_eq!(
            evaluate_experience_start_gate(
                Some(ExperienceMode::FlowerBattle),
                true,
                &players,
                false
            ),
            StartGateResult::SoftWarning {
                reason: StartWarningReason::TeamSetupIncomplete
            }
        );
        // 2 non-empty teams → ok
        let two_teams = vec![
            player(true, Some("red"), false),
            player(true, Some("blue"), false),
        ];
        assert_eq!(
            evaluate_experience_start_gate(
                Some(ExperienceMode::PyramidClimb),
                true,
                &two_teams,
                false
            ),
            StartGateResult::Ok
        );
    }

    #[test]
    fn soft_gate_deep_sea_zero_players_hard_block() {
        let none: Vec<Player> = vec![];
        assert_eq!(
            evaluate_experience_start_gate(
                Some(ExperienceMode::DeepSeaEscape),
                false,
                &none,
                false
            ),
            StartGateResult::HardBlock {
                reason: "noPlayersConnected"
            }
        );
        // disconnected only
        let offline = vec![player(false, None, false)];
        assert_eq!(
            evaluate_experience_start_gate(
                Some(ExperienceMode::DeepSeaEscape),
                false,
                &offline,
                true
            ),
            StartGateResult::HardBlock {
                reason: "noPlayersConnected"
            }
        );
        // ≥1 connected → ok
        let online = vec![player(true, None, false)];
        assert_eq!(
            evaluate_experience_start_gate(
                Some(ExperienceMode::DeepSeaEscape),
                false,
                &online,
                false
            ),
            StartGateResult::Ok
        );
    }

    #[test]
    fn unscored_filter_counts_skipped() {
        // WP example: 10 questions, 3 filtered (2 unscored types + 1 practice) → 7 kept
        let questions = vec![
            q(QuestionType::Choice, false),
            q(QuestionType::Boolean, false),
            q(QuestionType::Slider, false),
            q(QuestionType::MultipleSelect, false),
            q(QuestionType::TypeAnswer, false),
            q(QuestionType::Mathematik, false),
            q(QuestionType::Sequencing, false),
            q(QuestionType::Poll, false),
            q(QuestionType::WordCloud, false),
            q(QuestionType::Choice, true), // practice
        ];
        let (kept, skipped) =
            filter_experience_questions(Some(ExperienceMode::PyramidClimb), questions);
        assert_eq!(kept.len(), 7);
        assert_eq!(skipped, 3);

        // Classic: no filter
        let questions2 = vec![q(QuestionType::Poll, false), q(QuestionType::Choice, false)];
        let (kept2, skipped2) =
            filter_experience_questions(Some(ExperienceMode::Classic), questions2);
        assert_eq!(kept2.len(), 2);
        assert_eq!(skipped2, 0);

        // None: no filter
        let questions3 = vec![q(QuestionType::Poll, false)];
        let (kept3, skipped3) = filter_experience_questions(None, questions3);
        assert_eq!(kept3.len(), 1);
        assert_eq!(skipped3, 0);
    }

    #[test]
    fn validate_experience_mode_clamps_disallowed() {
        assert_eq!(
            validate_experience_mode(Some(ExperienceMode::PyramidClimb), "classic,pyramidclimb"),
            Some(ExperienceMode::PyramidClimb)
        );
        assert_eq!(
            validate_experience_mode(Some(ExperienceMode::PyramidClimb), "pyramidClimb"),
            Some(ExperienceMode::PyramidClimb)
        );
        assert_eq!(
            validate_experience_mode(Some(ExperienceMode::DeepSeaEscape), "classic"),
            None
        );
        assert_eq!(
            validate_experience_mode(Some(ExperienceMode::Classic), ""),
            None
        );
        assert_eq!(validate_experience_mode(None, "classic"), None);
    }

    /// WP #877 regression guard: register_create once hardcoded
    /// `experience_mode: None` in this snapshot instead of forwarding the
    /// validated mode. This exercises the exact function register_create now
    /// calls, so hardcoding `None` there again fails this test.
    #[test]
    fn build_selected_modes_snapshot_persists_validated_experience_mode() {
        let modes = build_selected_modes_snapshot(
            ScoringMode::Speed,
            true,
            false,
            EndScreen::Full,
            Some(42),
            Some(ExperienceMode::PyramidClimb),
            TeamAssignment::Auto,
        );
        assert_eq!(modes.experience_mode, Some(ExperienceMode::PyramidClimb));
        assert_eq!(modes.scoring_mode, Some("speed".to_string()));
        assert_eq!(modes.team_mode, Some(true));
        assert_eq!(modes.klassen, Some(false));
        assert_eq!(modes.end_screen, Some(EndScreen::Full));
        assert_eq!(modes.participant_cap, Some(42));
        assert_eq!(modes.team_assignment, TeamAssignment::Auto);

        let modes_none = build_selected_modes_snapshot(
            ScoringMode::Accuracy,
            false,
            false,
            EndScreen::Full,
            None,
            None,
            TeamAssignment::SelfAssign,
        );
        assert_eq!(modes_none.experience_mode, None);
        assert_eq!(modes_none.scoring_mode, Some("accuracy".to_string()));
        assert_eq!(modes_none.team_assignment, TeamAssignment::SelfAssign);
    }

    // ── no_teamless_connected guard (#952) ──────────────────────────────────

    #[test]
    fn no_teamless_connected_true_when_all_assigned_or_disconnected() {
        let players = vec![
            player(true, Some("red"), false),
            player(false, None, false), // disconnected — teamless is fine
            player(true, Some("blue"), true),
        ];
        assert!(no_teamless_connected(&players));
    }

    #[test]
    fn no_teamless_connected_false_when_a_connected_player_lacks_team() {
        let players = vec![player(true, Some("red"), false), player(true, None, false)];
        assert!(!no_teamless_connected(&players));
    }

    /// End-to-end guard (#952): confirmed-bypass start with 0/some/all
    /// teamless connected players across 2-4 pre-existing teams must leave
    /// zero teamless connected players once `plan_fill_teamless` is applied —
    /// mirrors the `register_start_game` wiring in `game_flow::mod`.
    #[test]
    fn auto_assign_at_start_guarantees_no_teamless_across_fairness_matrix() {
        let scenarios: Vec<Vec<(&str, Option<&str>)>> = vec![
            // all teamless, no pre-existing teams
            vec![
                ("1", None),
                ("2", None),
                ("3", None),
                ("4", None),
                ("5", None),
            ],
            // 2 pre-existing teams + some teamless
            vec![
                ("1", Some("red")),
                ("2", Some("blue")),
                ("3", None),
                ("4", None),
            ],
            // 3 pre-existing teams + one teamless
            vec![
                ("1", Some("red")),
                ("2", Some("blue")),
                ("3", Some("green")),
                ("4", None),
            ],
            // 4 pre-existing teams, none teamless (already OK, must stay no-op)
            vec![
                ("1", Some("red")),
                ("2", Some("blue")),
                ("3", Some("green")),
                ("4", Some("yellow")),
            ],
        ];

        for rows in scenarios {
            let snapshot: Vec<(String, bool, Option<String>)> = rows
                .iter()
                .map(|(id, t)| (id.to_string(), true, t.map(|s| s.to_string())))
                .collect();
            let changes = crate::socket::manager::balance_teams::plan_fill_teamless(&snapshot, 4);

            let mut players: Vec<Player> = rows
                .iter()
                .map(|(id, t)| {
                    let mut p = player(true, *t, false);
                    p.id = id.to_string();
                    p
                })
                .collect();
            for (id, team) in &changes {
                if let Some(p) = players.iter_mut().find(|p| &p.id == id) {
                    p.team_id = Some(team.clone());
                }
            }
            assert!(
                no_teamless_connected(&players),
                "scenario {:?} left a teamless connected player after auto-assign",
                rows
            );
        }
    }
}
