//! Data types for class management operations.
//! This module contains pure data types (structs, enums, constants) without DB access logic.

/// Max IDs accepted per class bulk request (matches users/results bulk cap).
pub const BULK_MAX_IDS: usize = 200;

/// One id that could not be updated/deleted (missing / not owned).
/// Wire reason is always `"not_found"` so ownership is never leaked.
#[derive(Debug, serde::Serialize)]
pub struct ClassFailedEntry {
    pub id: i64,
    pub reason: &'static str,
}

/// Outcome of a class bulk op. Shape matches results bulk + contract freeze.
#[derive(Debug, serde::Serialize)]
pub struct ClassBulkResult {
    pub succeeded: Vec<i64>,
    pub failed: Vec<ClassFailedEntry>,
}

/// One id that could not be updated/deleted (missing / not owned).
/// Wire reason is always `"not_found"` so ownership is never leaked.
#[derive(Debug, serde::Serialize)]
pub struct StudentFailedEntry {
    pub id: i64,
    pub reason: &'static str,
}

/// One id skipped on bulk assign (already enrolled in target class).
#[derive(Debug, serde::Serialize)]
pub struct StudentSkippedEntry {
    pub id: i64,
    pub reason: &'static str,
}

/// Outcome of a student bulk op (setActive / delete / remove).
#[derive(Debug, serde::Serialize)]
pub struct StudentBulkResult {
    pub succeeded: Vec<i64>,
    pub failed: Vec<StudentFailedEntry>,
}

/// Outcome of bulk assign: succeeded / already-member skipped / not-found failed.
#[derive(Debug, serde::Serialize)]
pub struct StudentBulkAssignResult {
    pub succeeded: Vec<i64>,
    pub skipped: Vec<StudentSkippedEntry>,
    pub failed: Vec<StudentFailedEntry>,
}

/// Wave-1 §B: students in `class_id` scoped to `owner_id` (class.owner_id).
/// Returns `[{id, displayName}]` shape via `ClassStudentBrief` — never PIN.
#[derive(Debug, Clone)]
pub struct ClassStudentBrief {
    pub id: i64,
    pub display_name: String,
}
