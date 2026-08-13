//! Domain types for database models (WP-2a).
//!
//! Defines strong types for database enums and domain concepts.
//! Implements Postgres enum mappings for sqlx.

use sqlx::{postgres::PgTypeInfo, Type};

/// Quiz visibility enumeration (WP-2a: ADR §4.1).
/// Controls who can read quiz metadata, answers, solutions, etc.
///
/// - `Private`: Only quiz owner (teacher) can access.
/// - `Org`: All members of the organization can read.
/// - `Link`: Accessible via shared capability token (high entropy, e.g., 48-bit UUID).
/// - `Public`: Globally readable (no authentication required).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, sqlx::Type)]
#[sqlx(rename_all = "lowercase")]
pub enum QuizVisibility {
    #[sqlx(rename = "private")]
    Private,
    #[sqlx(rename = "org")]
    Org,
    #[sqlx(rename = "link")]
    Link,
    #[sqlx(rename = "public")]
    Public,
}

impl QuizVisibility {
    /// Parse visibility from a string (case-insensitive).
    /// Defaults to `Org` for unknown values (safe default for current behavior).
    pub fn from_str(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "private" => Self::Private,
            "link" => Self::Link,
            "public" => Self::Public,
            _ => Self::Org, // Default: org-level (matches current behavior)
        }
    }

    /// Convert visibility to a string for database storage and logging.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Private => "private",
            Self::Org => "org",
            Self::Link => "link",
            Self::Public => "public",
        }
    }
}

impl std::fmt::Display for QuizVisibility {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}
