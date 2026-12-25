//! Confirmed answers since the last snapshot.
//!
//! Snapshots are written every five seconds, but a player sees the confirmation
//! at once. Each answer is appended here first, so a crash in between does not
//! lose it. The write reaches the kernel, not necessarily the disk: like the
//! periodic snapshot it survives the process, not a power failure.
use crate::state::snapshot::{answer_from_json, answer_to_json, snapshot_dir};
use crate::state::{AnswerWindow, Game};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tracing::warn;

/// A stalled disk must not keep the player from the confirmation for good.
const WRITE_DEADLINE: Duration = Duration::from_secs(2);

/// Appending and trimming exclude each other. Taken on blocking threads only.
static FILE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct JournaledAnswer {
    game_id: String,
    question_index: usize,
    /// Place in the submission order.
    position: usize,
    answer: serde_json::Value,
    window: AnswerWindow,
}

fn journal_file() -> PathBuf {
    snapshot_dir().join("answers-rust.jsonl")
}

impl JournaledAnswer {
    /// The answer `client_id` just gave to the open question. The caller holds
    /// the lock that recorded it.
    pub(crate) fn of(game: &Game, client_id: &str) -> Option<Self> {
        Some(Self {
            game_id: game.game_id.clone(),
            question_index: game.engine.current_question_index,
            position: game
                .engine
                .answer_order
                .iter()
                .position(|id| id == client_id)?,
            answer: answer_to_json(client_id, game.engine.current_answers.get(client_id)?),
            window: game.answer_window()?,
        })
    }

    /// Store the answer. Call it before the player gets the confirmation. A
    /// failure is only logged: the answer still counts while the server runs.
    pub(crate) async fn save(self) {
        let file = journal_file();
        let write = tokio::task::spawn_blocking(move || append(&file, &self));
        match tokio::time::timeout(WRITE_DEADLINE, write).await {
            Ok(Ok(Ok(()))) => {}
            Ok(Ok(Err(error))) => warn!("Answer not stored before its confirmation: {error}"),
            Ok(Err(error)) => warn!("Answer writer failed: {error}"),
            Err(_) => warn!("Answer not stored yet, confirming it anyway: the disk is slow"),
        }
    }
}

fn append(file: &PathBuf, entry: &JournaledAnswer) -> std::io::Result<()> {
    // The line break comes first, so a torn line cannot swallow the next one.
    let line = format!("\n{}", serde_json::to_string(entry)?);
    let _lock = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(file)?
        .write_all(line.as_bytes())
}

/// How much of the journal a snapshot covers that reads the games after this
/// call: an answer is in its game before it gets here.
pub(super) fn covered_len() -> u64 {
    fs::metadata(journal_file()).map_or(0, |meta| meta.len())
}

/// Drop the first `covered` bytes once their snapshot is in place. Blocking.
pub(super) fn trim(covered: u64) -> std::io::Result<()> {
    if covered == 0 {
        return Ok(());
    }
    let file = journal_file();
    let _lock = FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let content = fs::read(&file)?;
    let rest = content.get(covered as usize..).unwrap_or_default();
    let tmp = file.with_extension("jsonl.tmp");
    fs::write(&tmp, rest)?;
    fs::rename(&tmp, &file)
}

pub(super) async fn load() -> Vec<JournaledAnswer> {
    let content = match tokio::fs::read(journal_file()).await {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Vec::new(),
        Err(error) => {
            warn!("Failed to read the answer journal: {error}");
            return Vec::new();
        }
    };
    content
        .split(|byte| *byte == b'\n')
        .filter(|line| !line.is_empty())
        .filter_map(|line| match serde_json::from_slice(line) {
            Ok(entry) => Some(entry),
            Err(error) => {
                warn!("Skipping an incomplete answer journal line: {error}");
                None
            }
        })
        .collect()
}

/// Add the answers the snapshot of `game` missed. Only the question that waits
/// to be reopened takes them; the points of earlier ones are in the snapshot.
pub(super) fn restore(game: &mut Game, journal: &[JournaledAnswer]) {
    let Some(mut window) = game.interrupted_question else {
        return;
    };
    let mut missed: Vec<_> = journal
        .iter()
        .filter(|entry| {
            entry.game_id == game.game_id
                && entry.question_index == game.engine.current_question_index
        })
        .collect();
    missed.sort_by_key(|entry| entry.position);
    for entry in missed {
        if entry.window.elapsed_ms > window.elapsed_ms {
            window = entry.window;
        }
        let Some((client_id, answer)) = answer_from_json(&entry.answer) else {
            continue;
        };
        if game.players.iter().any(|p| p.client_id == client_id)
            && !game.engine.current_answers.contains_key(&client_id)
        {
            game.engine.answer_order.push(client_id.clone());
            game.engine.current_answers.insert(client_id, answer);
        }
    }
    game.interrupted_question = Some(window);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::tests::ConfigPathGuard;

    fn entry(position: usize) -> JournaledAnswer {
        JournaledAnswer {
            game_id: "game".into(),
            question_index: 0,
            position,
            answer: serde_json::Value::Null,
            window: AnswerWindow {
                elapsed_ms: 0,
                remaining_ms: 0,
            },
        }
    }

    #[tokio::test]
    async fn trimming_keeps_answers_that_arrived_during_the_snapshot() {
        let _guard = ConfigPathGuard::acquire().unwrap();
        entry(0).save().await;
        let covered = covered_len();
        // The process died in the middle of a line.
        fs::OpenOptions::new()
            .append(true)
            .open(journal_file())
            .unwrap()
            .write_all(b"\n{\"gameId\":")
            .unwrap();
        entry(1).save().await;

        trim(covered).unwrap();
        let positions: Vec<_> = load().await.iter().map(|entry| entry.position).collect();
        assert_eq!(positions, [1]);

        trim(covered_len()).unwrap();
        assert!(load().await.is_empty());
    }
}
