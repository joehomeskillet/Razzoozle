use sqlx::PgPool;
use std::collections::HashMap;

/// Get all global labels (admin-defined Fächer).
pub async fn get_labels(pool: &Option<PgPool>) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return vec![],
    };

    let rows: Vec<(i64, String, String)> =
        match sqlx::query_as("SELECT id, name, color FROM labels ORDER BY created_at ASC")
            .fetch_all(pool)
            .await
        {
            Ok(rows) => rows,
            Err(e) => {
                eprintln!("Failed to fetch labels: {}", e);
                return vec![];
            }
        };

    rows.into_iter()
        .map(|(id, name, color)| {
            serde_json::json!({
                "id": id,
                "name": name,
                "color": color,
            })
        })
        .collect()
}

/// Create a new global label. Returns label_id on success, or "name_exists" error if duplicate.
pub async fn create_label(pool: &Option<PgPool>, name: &str, color: &str) -> Result<i64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let result = sqlx::query_as::<_, (i64,)>(
        "INSERT INTO labels (name, color) VALUES ($1, $2) RETURNING id",
    )
    .bind(name)
    .bind(color)
    .fetch_one(pool)
    .await
    .map_err(|e| {
        if let sqlx::Error::Database(db_err) = &e {
            if db_err.code().as_deref() == Some("23505") {
                return "name_exists".to_string();
            }
        }
        e.to_string()
    })?;

    Ok(result.0)
}

/// Update a label (name and/or color). Returns rows_affected: 0 = not found.
pub async fn update_label(
    pool: &Option<PgPool>,
    label_id: i64,
    name: Option<&str>,
    color: Option<&str>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let (query, bind_name, bind_color) = if let (Some(n), Some(c)) = (name, color) {
        (
            "UPDATE labels SET name = $1, color = $2 WHERE id = $3",
            Some(n),
            Some(c),
        )
    } else if let Some(n) = name {
        ("UPDATE labels SET name = $1 WHERE id = $2", Some(n), None)
    } else if let Some(c) = color {
        ("UPDATE labels SET color = $1 WHERE id = $2", None, Some(c))
    } else {
        return Ok(0); // No update fields
    };

    let mut q = sqlx::query(query);
    if let Some(n) = bind_name {
        q = q.bind(n);
    }
    if let Some(c) = bind_color {
        q = q.bind(c);
    }
    q = q.bind(label_id);

    let result = q.execute(pool).await.map_err(|e| {
        if let sqlx::Error::Database(db_err) = &e {
            if db_err.code().as_deref() == Some("23505") {
                return "name_exists".to_string();
            }
        }
        e.to_string()
    })?;

    Ok(result.rows_affected())
}

/// Delete a label (cascades to all junction tables).
pub async fn delete_label(pool: &Option<PgPool>, label_id: i64) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let result = sqlx::query("DELETE FROM labels WHERE id = $1")
        .bind(label_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}

/// Set labels for an entity (quiz, media, or catalog). Replace-set semantics: delete all existing, insert new.
/// `entity_type`: "quizz", "media", or "catalog"
/// `label_ids`: the new set of label IDs (may be empty)
pub async fn assign_labels(
    pool: &Option<PgPool>,
    entity_type: &str,
    entity_id: &str,
    label_ids: &[i64],
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let table = match entity_type {
        "quizz" => "quiz_labels",
        "media" => "media_labels",
        "catalog" => "catalog_labels",
        _ => return Err("invalid entity_type".to_string()),
    };

    let (_, entity_col) = (
        match entity_type {
            "quizz" => ("quiz_id", "quiz_id"),
            "media" => ("media_id", "media_id"),
            "catalog" => ("catalog_id", "catalog_id"),
            _ => ("id", "id"),
        },
        match entity_type {
            "quizz" => "quiz_id",
            "media" => "media_id",
            "catalog" => "catalog_id",
            _ => "id",
        },
    );

    // Begin transaction
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // Two full replacements of one catalog entry must not both insert. Lock the
    // parent row in this transaction so the second waits until the first commits.
    // Quizzes and media stay unlocked: other handlers already lock those rows.
    if entity_type == "catalog" {
        sqlx::query_scalar::<_, String>("SELECT id FROM catalog_entries WHERE id = $1 FOR UPDATE")
            .bind(entity_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    // Delete existing assignments
    let delete_query = format!("DELETE FROM {} WHERE {} = $1", table, entity_col);
    sqlx::query(&delete_query)
        .bind(entity_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

    #[cfg(test)]
    if entity_type == "catalog" {
        pause_overlapping_catalog_replace().await;
    }

    // Insert new assignments (skip if empty)
    if !label_ids.is_empty() {
        let insert_query = format!(
            "INSERT INTO {} ({}, label_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            table, entity_col
        );
        for label_id in label_ids {
            sqlx::query(&insert_query)
                .bind(entity_id)
                .bind(label_id)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}

/// Carry labels from one quiz to another (on rename). Moves all labels from old_id to new_id,
/// but ONLY if old_id is owned by the caller (IDOR hardening).
/// No-op if old_id == new_id or old_id doesn't exist or is not owned by caller.
/// `me`: None = admin (moves any labels); Some(id) = only if old quiz is owned by caller.
pub async fn carry_over_quiz_labels(
    pool: &Option<PgPool>,
    old_id: &str,
    new_id: &str,
    me: Option<i64>,
) -> Result<(), String> {
    if old_id == new_id {
        return Ok(()); // No-op if IDs are the same
    }

    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    // Scoped UPDATE: only move labels if old_id quiz belongs to the caller
    // Admin (me=None) can move any quiz's labels; users (me=Some) only their own
    sqlx::query(
        "UPDATE quiz_labels SET quiz_id = $1 WHERE quiz_id = $2 \
         AND EXISTS (SELECT 1 FROM quizzes q WHERE q.id = $2 AND ($3::bigint IS NULL OR q.owner_id = $3))"
    )
    .bind(new_id)
    .bind(old_id)
    .bind(me)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(())
}

/// Fetch label IDs for multiple media assets in a single batch query.
/// Returns a HashMap mapping media_id -> Vec<i64> of label IDs.
pub async fn get_media_label_ids_batch(
    pool: &Option<PgPool>,
    media_ids: &[&str],
) -> HashMap<String, Vec<i64>> {
    let pool = match pool {
        Some(p) => p,
        None => return HashMap::new(),
    };

    if media_ids.is_empty() {
        return HashMap::new();
    }

    let rows: Vec<(String, i64)> = match sqlx::query_as(
        "SELECT media_id, label_id FROM media_labels WHERE media_id = ANY($1) ORDER BY media_id, label_id ASC"
    )
    .bind(media_ids)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("Failed to fetch media label IDs batch: {}", e);
            return HashMap::new();
        }
    };

    let mut result = HashMap::new();
    for (media_id, label_id) in rows {
        result
            .entry(media_id)
            .or_insert_with(Vec::new)
            .push(label_id);
    }

    result
}

/// Check if a quiz is visible/owned by the user.
/// `me`: None = admin (sees all); Some(id) = only own.
pub async fn quiz_is_visible(pool: &Option<PgPool>, quiz_id: &str, me: Option<i64>) -> bool {
    let pool = match pool {
        Some(p) => p,
        None => return false,
    };

    match sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM quizzes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2))"
    )
    .bind(quiz_id)
    .bind(me)
    .fetch_optional(pool)
    .await
    {
        Ok(Some(exists)) => exists,
        _ => false,
    }
}

/// Check if media is visible/owned by the user.
pub async fn media_is_visible(pool: &Option<PgPool>, media_id: &str, me: Option<i64>) -> bool {
    let pool = match pool {
        Some(p) => p,
        None => return false,
    };

    match sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM media_assets WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2))"
    )
    .bind(media_id)
    .bind(me)
    .fetch_optional(pool)
    .await
    {
        Ok(Some(exists)) => exists,
        _ => false,
    }
}

/// Check if catalog entry is visible/owned by the user.
pub async fn catalog_is_visible(pool: &Option<PgPool>, catalog_id: &str, me: Option<i64>) -> bool {
    let pool = match pool {
        Some(p) => p,
        None => return false,
    };

    match sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM catalog_entries WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2))"
    )
    .bind(catalog_id)
    .bind(me)
    .fetch_optional(pool)
    .await
    {
        Ok(Some(exists)) => exists,
        _ => false,
    }
}

/// Set labels for a class. Replace-set semantics: delete all existing, insert new.
/// `label_ids`: the new set of label IDs (may be empty).
/// UNIQUE(class_id, label_id) is enforced by schema; ON CONFLICT DO NOTHING absorbs input dupes.
pub async fn set_class_labels(
    pool: &Option<PgPool>,
    class_id: i64,
    label_ids: &[i64],
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    match sqlx::query("DELETE FROM class_labels WHERE class_id = $1")
        .bind(class_id)
        .execute(&mut *tx)
        .await
    {
        Ok(_) => (),
        Err(e) => {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    }

    if !label_ids.is_empty() {
        for label_id in label_ids {
            match sqlx::query(
                "INSERT INTO class_labels (class_id, label_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            )
            .bind(class_id)
            .bind(label_id)
            .execute(&mut *tx)
            .await
            {
                Ok(_) => (),
                Err(e) => {
                    let _ = tx.rollback().await;
                    return Err(e.to_string());
                }
            }
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}

/// Check if a class is visible/owned by the user.
/// `me`: None = admin (sees all); Some(id) = only own.
pub async fn class_is_visible(pool: &Option<PgPool>, class_id: i64, me: Option<i64>) -> bool {
    let pool = match pool {
        Some(p) => p,
        None => return false,
    };

    match sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM classes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2))",
    )
    .bind(class_id)
    .bind(me)
    .fetch_optional(pool)
    .await
    {
        Ok(Some(exists)) => exists,
        _ => false,
    }
}

/// Test-only pause between the catalog delete and insert. The first caller
/// waits; the second records that it already deleted and continues. Absent
/// unless a test arms it, so production assigns are unchanged.
#[cfg(test)]
mod overlap {
    use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    struct Gate {
        entered: AtomicBool,
        release: AtomicBool,
        second_deleted: AtomicBool,
        arrived: AtomicU8,
    }

    static GATE: Mutex<Option<Arc<Gate>>> = Mutex::new(None);

    pub(super) struct Arm(Arc<Gate>);

    impl Arm {
        pub(super) fn new() -> Self {
            let gate = Arc::new(Gate {
                entered: AtomicBool::new(false),
                release: AtomicBool::new(false),
                second_deleted: AtomicBool::new(false),
                arrived: AtomicU8::new(0),
            });
            *GATE.lock().expect("overlap gate") = Some(gate.clone());
            Self(gate)
        }

        pub(super) fn entered(&self) -> bool {
            self.0.entered.load(Ordering::SeqCst)
        }

        pub(super) fn second_deleted(&self) -> bool {
            self.0.second_deleted.load(Ordering::SeqCst)
        }

        pub(super) fn release(&self) {
            self.0.release.store(true, Ordering::SeqCst);
        }
    }

    impl Drop for Arm {
        fn drop(&mut self) {
            self.0.release.store(true, Ordering::SeqCst);
            *GATE.lock().expect("overlap gate") = None;
        }
    }

    pub(super) async fn pause() {
        let gate = GATE.lock().expect("overlap gate").clone();
        let Some(gate) = gate else {
            return;
        };
        let n = gate.arrived.fetch_add(1, Ordering::SeqCst);
        if n == 0 {
            gate.entered.store(true, Ordering::SeqCst);
            while !gate.release.load(Ordering::SeqCst) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        } else {
            gate.second_deleted.store(true, Ordering::SeqCst);
        }
    }
}

#[cfg(test)]
async fn pause_overlapping_catalog_replace() {
    overlap::pause().await;
}

#[cfg(test)]
mod tests {
    /// Replace-set call sequence: set → change → empty. Without a pool each step errors
    /// (same no-pool style as other db modules; live DB covered by gate/integration).
    #[tokio::test]
    async fn set_class_labels_replace_set_sequence_without_pool() {
        assert!(super::set_class_labels(&None, 1, &[10, 20]).await.is_err());
        assert!(super::set_class_labels(&None, 1, &[30]).await.is_err());
        assert!(super::set_class_labels(&None, 1, &[]).await.is_err());
    }

    /// UNIQUE(class_id, label_id): duplicate label_ids in the input slice are accepted at the
    /// API boundary (DB absorbs via ON CONFLICT DO NOTHING). No panic / type error.
    #[tokio::test]
    async fn set_class_labels_unique_pair_accepts_duplicate_input() {
        assert!(super::set_class_labels(&None, 1, &[5, 5, 5]).await.is_err());
    }

    #[tokio::test]
    async fn class_is_visible_without_pool_returns_false() {
        assert!(!super::class_is_visible(&None, 1, Some(1)).await);
        assert!(!super::class_is_visible(&None, 1, None).await);
    }

    /// Two overlapping full replacements must leave one set, not their union.
    /// Without the catalog row lock both deletes land before either insert.
    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn overlapping_catalog_label_replacements_keep_one_set() {
        let url = std::env::var("DATABASE_URL")
            .or_else(|_| std::env::var("TEST_DATABASE_URL"))
            .expect("set disposable test DATABASE_URL");
        std::env::set_var("DATABASE_URL", &url);
        assert_eq!(crate::migrate::execute_migrate().await, 0);
        let connection = sqlx::PgPool::connect(&url).await.unwrap();
        let pool = Some(connection.clone());
        let name = format!("rr5-{}", uuid::Uuid::new_v4());
        let user = crate::db::users::create_user(&connection, &name, "test-only", "user")
            .await
            .unwrap();
        let entry = crate::db::insert_catalog_entry(
            &pool,
            &serde_json::json!({
                "question": "RR5?",
                "answers": ["a"],
                "solutions": [0],
                "time": 20,
                "cooldown": 5
            }),
            "manual",
            chrono::Utc::now(),
            Some(user),
        )
        .await
        .unwrap();
        let first_label = super::create_label(&pool, &format!("{name}-a"), "teal")
            .await
            .unwrap();
        let second_label = super::create_label(&pool, &format!("{name}-b"), "teal")
            .await
            .unwrap();

        let gate = super::overlap::Arm::new();
        let first = tokio::spawn({
            let pool = pool.clone();
            let entry = entry.clone();
            async move {
                super::assign_labels(&pool, "catalog", &entry, &[first_label])
                    .await
                    .unwrap();
            }
        });
        for _ in 0..300 {
            if gate.entered() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert!(gate.entered(), "first replacement did not reach the pause");

        let second = tokio::spawn({
            let pool = pool.clone();
            let entry = entry.clone();
            async move {
                super::assign_labels(&pool, "catalog", &entry, &[second_label])
                    .await
                    .unwrap();
            }
        });
        for _ in 0..200 {
            if gate.second_deleted() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        gate.release();
        first.await.unwrap();
        second.await.unwrap();

        let stored: Vec<i64> = sqlx::query_scalar(
            "SELECT label_id FROM catalog_labels WHERE catalog_id = $1 ORDER BY label_id",
        )
        .bind(&entry)
        .fetch_all(&connection)
        .await
        .unwrap();

        crate::db::delete_catalog_entry(&pool, &entry, None)
            .await
            .unwrap();
        for label_id in [first_label, second_label] {
            sqlx::query("DELETE FROM labels WHERE id = $1")
                .bind(label_id)
                .execute(&connection)
                .await
                .unwrap();
        }
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user)
            .execute(&connection)
            .await
            .unwrap();

        assert_eq!(stored, vec![second_label]);
    }
}
