//! WP-N4: Manager recap builder — superlatives from recap_stats/question_stats
//! WP-H gap 1: per-player recap builder (myRecap + highlight) — the shape
//! Node actually sends to PLAYERS on FINISHED (game-recap.ts's `perPlayer`),
//! distinct from the manager's full superlatives list.

use crate::state::{GameState, RecapStat};
use razzoozle_protocol::results_display::{
    HardestQuestion, ManagerRecap, MyRecap, PlayerRecap, RecapHighlight, Superlative,
    SuperlativeKey,
};
use std::{cmp::Ordering, collections::HashMap};

/// One awarded superlative plus the client_id of the player who won it (empty
/// for hardest_question, which is quiz-level, not player-attributable).
type AwardedSuperlative = (String, Superlative);

impl GameState {
    fn unique_award(
        &self,
        key: SuperlativeKey,
        better: Ordering,
        metric: impl Fn(&str, &RecapStat) -> Option<i64>,
    ) -> Option<AwardedSuperlative> {
        let mut best = None;
        let mut tied = false;
        for (cid, stat) in &self.recap_stats {
            let Some(value) = metric(cid, stat) else {
                continue;
            };
            match best {
                Some((_, _, previous)) if value == previous => tied = true,
                Some((_, _, previous)) if value.cmp(&previous) != better => {}
                _ => {
                    best = Some((cid, stat, value));
                    tied = false;
                }
            }
        }
        let (cid, stat, value) = best.filter(|_| !tied)?;
        Some((
            cid.clone(),
            Superlative {
                key,
                winner_name: stat.username.clone(),
                winner_player_id: None,
                winner_avatar: None,
                value: value as f64,
            },
        ))
    }

    /// Compute shared final ranks + the ordered list of (client_id, Superlative) awards + the
    /// hardest-question detail. Shared by build_manager_recap (which only
    /// needs the Superlative list) and build_player_recap (which additionally
    /// needs the client_id to find each player's own highlight — Node parity:
    /// game-recap.ts's `highlightByClient`, first award won per client wins).
    /// Port of Node's game-recap.ts:26-242.
    fn compute_recap_parts(
        &self,
    ) -> (
        HashMap<String, i32>,
        Vec<AwardedSuperlative>,
        Option<HardestQuestion>,
    ) {
        let final_ranks = self.ranks_by_client();

        let mut awards: Vec<AwardedSuperlative> = Vec::new();

        awards.extend(self.unique_award(
            SuperlativeKey::FastestFinger,
            Ordering::Less,
            |_, stat| stat.fastest_ms,
        ));

        let count_awards: [(SuperlativeKey, fn(&RecapStat) -> i64); 6] = [
            (SuperlativeKey::MostCorrect, |stat| i64::from(stat.correct)),
            (SuperlativeKey::MostWrong, |stat| i64::from(stat.wrong)),
            (SuperlativeKey::LongestStreak, |stat| {
                i64::from(stat.peak_streak)
            }),
            (SuperlativeKey::BiggestClimber, |stat| {
                i64::from(stat.best_climb)
            }),
            (SuperlativeKey::LuckyGuesser, |stat| {
                if stat.lucky_guess {
                    i64::from(stat.correct)
                } else {
                    0
                }
            }),
            (SuperlativeKey::MostAchievements, |stat| {
                stat.achievement_ids.len() as i64
            }),
        ];
        for (key, count) in count_awards {
            awards.extend(self.unique_award(key, Ordering::Greater, |_, stat| {
                let value = count(stat);
                (value > 0).then_some(value)
            }));
        }

        awards.extend(self.unique_award(
            SuperlativeKey::ComebackKid,
            Ordering::Greater,
            |cid, stat| {
                let climb = stat.worst_rank_ever - final_ranks.get(cid)?;
                (climb > 0).then_some(i64::from(climb))
            },
        ));

        // hardest_question: min correct% over question_stats (floor: total > 0)
        // Quiz-level, not player-attributable — tagged with an empty client_id
        // so it never becomes anyone's `highlight`.
        let hardest_question = self
            .question_stats
            .iter()
            .filter(|(_, q)| q.total > 0)
            .map(|(&idx, q)| {
                let pct = (q.correct as f64 / q.total as f64 * 100.0).round() as i32;
                (pct, idx)
            })
            .min()
            .map(|(pct, idx)| HardestQuestion {
                question_index: idx,
                correct_pct: pct as f64,
            });

        if let Some(hq) = &hardest_question {
            awards.push((
                String::new(),
                Superlative {
                    key: SuperlativeKey::HardestQuestion,
                    winner_name: format!("#{}", hq.question_index + 1),
                    winner_player_id: None,
                    winner_avatar: None,
                    value: hq.correct_pct,
                },
            ));
        }

        (final_ranks, awards, hardest_question)
    }

    /// Build manager recap from accumulated recap_stats and question_stats.
    /// Port of Node's game-recap.ts:26-242.
    pub fn build_manager_recap(&self, include_winner_ids: bool) -> ManagerRecap {
        let (_final_ranks, awards, hardest_question) = self.compute_recap_parts();
        ManagerRecap {
            superlatives: awards
                .into_iter()
                .map(|(client_id, mut award)| {
                    if include_winner_ids {
                        award.winner_player_id = self.result_player_ids.get(&client_id).cloned();
                    }
                    award
                })
                .collect(),
            hardest_question,
        }
    }

    /// Build ONE player's own end-of-game recap card (WP-H gap 1): their
    /// accumulated stats (myRecap) plus the single superlative they won, if
    /// any (highlight — the FIRST award in priority order, matching Node's
    /// `highlightByClient`). Returns `None` when the client never had a
    /// recap_stats entry (never played a scored round) — Node parity:
    /// game-recap.ts's `ctx.recapStats.has(player.clientId) ? ... : undefined`.
    pub fn build_player_recap(&self, client_id: &str) -> Option<PlayerRecap> {
        let stat = self.recap_stats.get(client_id)?;
        let (final_ranks, awards, _hardest_question) = self.compute_recap_parts();

        // First award (in priority/push order) this client_id won becomes
        // their phone highlight — hardest_question is tagged with an empty
        // client_id above and can never match here.
        let highlight = awards
            .iter()
            .find(|(cid, _)| cid == client_id)
            .map(|(_, s)| RecapHighlight {
                key: s.key.clone(),
                value: s.value,
            });

        let scored_questions = stat.answered + stat.missed;
        let accuracy_pct = if scored_questions > 0 {
            (stat.correct as f64 / scored_questions as f64 * 100.0).round() as i32
        } else {
            0
        };

        Some(PlayerRecap {
            my_recap: MyRecap {
                rank: Some(final_ranks.get(client_id).copied().unwrap_or(0)),
                accuracy_pct,
                correct: stat.correct,
                wrong: stat.wrong,
                partial: (stat.partial > 0).then_some(stat.partial),
                missed: stat.missed,
                fastest_ms: stat.fastest_ms,
                peak_streak: stat.peak_streak,
                achievements: stat.achievement_ids.clone(),
            },
            highlight,
        })
    }
}
