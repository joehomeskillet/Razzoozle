use super::super::super::HandlerCtx;
use super::super::config_helper;
use super::{validate_theme, LogoDrafts, THEME_SAVE_LOCK};
use crate::db;
use chrono::Utc;
use razzoozle_protocol::constants;
use socketioxide::extract::{Data, SocketRef};
use std::fs;
use std::path::Path;

/// Load current theme from disk for revision snapshot
pub(super) fn load_current_theme() -> Option<serde_json::Value> {
    let theme_path = Path::new("config/theme/theme.json");
    if theme_path.exists() {
        if let Ok(content) = fs::read_to_string(theme_path) {
            if let Ok(theme) = serde_json::from_str(&content) {
                return Some(theme);
            }
        }
    }
    None
}

/// Save theme revision snapshot before overwriting (to database).
async fn save_theme_revision(
    current_theme: serde_json::Value,
    ctx: &HandlerCtx,
) -> Result<(), String> {
    // Create new revision with timestamp-based ID
    let timestamp_ms = Utc::now().timestamp_millis();
    let id = format!("rev-{}", timestamp_ms);
    let created_at = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);

    let revision = serde_json::json!({
        "id": id,
        "createdAt": created_at,
        "theme": current_theme
    });

    // Persist to database
    db::insert_theme_revision(&ctx.db_pool, &revision, &created_at).await
}

/// SET_THEME must not own the skeleton enable-flags: `customCssEnabled` /
/// `customJsEnabled` belong exclusively to set_skeleton_asset / reset_skeleton,
/// which flip the flag and write/delete the file together. A theme save carrying
/// a stale flag (from a client store that hasn't seen a reset) would otherwise
/// desync the flag from disk — and a true flag with no file makes every client
/// inject /theme/skeleton.{css,js} and 404 (#235). Clamp both flags to actual
/// file presence so the flag ⟺ file invariant holds on every persist/broadcast.
fn clamp_skeleton_flags(theme: &mut serde_json::Value, skeleton_dir: &Path) {
    if let Some(obj) = theme.as_object_mut() {
        obj.insert(
            "customCssEnabled".to_string(),
            serde_json::json!(skeleton_dir.join("skeleton.css").exists()),
        );
        obj.insert(
            "customJsEnabled".to_string(),
            serde_json::json!(skeleton_dir.join("skeleton.js").exists()),
        );
    }
}

/// Apply theme: validate, save revision (if existing theme), persist to disk, and mirror to DB.
/// Returns the persisted theme on success, or an error message on failure.
pub async fn apply_theme(
    payload: &serde_json::Value,
    ctx: &HandlerCtx,
) -> Result<serde_json::Value, String> {
    let drafts = THEME_SAVE_LOCK.lock().await;
    save_theme(payload, ctx, &drafts).await
}

async fn save_theme(
    payload: &serde_json::Value,
    ctx: &HandlerCtx,
    drafts: &LogoDrafts,
) -> Result<serde_json::Value, String> {
    // Validate theme payload structure and field types
    validate_theme(payload)?;
    super::validate_saved_logo(payload)?;

    // Clamp the skeleton enable-flags to on-disk file presence (see above): the
    // clamped copy is what we persist, broadcast, and return.
    let mut theme = payload.clone();
    clamp_skeleton_flags(&mut theme, Path::new("config/theme"));

    // Capture current theme and save as revision BEFORE overwriting
    let mut revisions = db::list_theme_revisions(&ctx.db_pool).await;
    if let Some(current_theme) = load_current_theme() {
        if let Err(e) = save_theme_revision(current_theme, ctx).await {
            return Err(format!("Revision save failed: {}", e));
        }
    }

    // Persist to disk — MANAGER.GET_THEME reads this exact file, so
    // writing it keeps the read/write round-trip consistent (a reload or a
    // fresh GET_THEME must see the theme this handler just saved).
    let theme_dir = std::path::Path::new("config/theme");

    if !theme_dir.exists() {
        if let Err(e) = fs::create_dir_all(theme_dir) {
            return Err(format!("Failed to save theme: {}", e));
        }
    }

    let theme_json = match serde_json::to_string_pretty(&theme) {
        Ok(s) => s,
        Err(e) => {
            return Err(format!("Failed to save theme: {}", e));
        }
    };

    if let Err(e) = fs::write(theme_dir.join("theme.json"), theme_json) {
        return Err(format!("Failed to save theme: {}", e));
    }

    // Mirror to DB (additive; keeps the themes table in sync for future
    // DB-only reads). The file write above is the source of truth for
    // GET_THEME, so a DB hiccup (or no pool configured) must not fail the
    // save — just log it and continue.
    if let Err(e) = db::upsert_theme(&ctx.db_pool, &theme).await {
        eprintln!("apply_theme — DB mirror failed (non-fatal): {}", e);
    } else if let (Some(pool), Some(oldest)) = (&ctx.db_pool, revisions.pop()) {
        // The revision limit can retire the oldest snapshot only after a successful save.
        let mut retired = oldest["theme"].clone();
        if let Some(logo) = retired["logo"].as_str() {
            if drafts
                .get(logo)
                .is_some_and(|draft| draft.strong_count() > 0)
                || super::game_may_use_background(logo)
            {
                retired["logo"] = serde_json::Value::Null;
            }
        }
        match db::delete_unreferenced_backgrounds(pool, &retired).await {
            Ok(files) => {
                for name in files {
                    let _ = fs::remove_file(Path::new("config/media/backgrounds").join(name));
                }
            }
            Err(e) => tracing::warn!("Could not clean up retired backgrounds: {e}"),
        }
    }

    Ok(theme)
}

/// Cached clients drop fields they do not know. A reset explicitly clears the character
/// choice, and revision restores bypass this step so they restore exactly what was stored.
fn keep_omitted_settings(theme: &mut serde_json::Value, stored: Option<serde_json::Value>) {
    let Some(theme) = theme.as_object_mut() else {
        return;
    };
    let reset = theme.remove("resetCharacterMode") == Some(serde_json::Value::Bool(true));
    let Some(stored) = stored else {
        return;
    };
    for key in ["designVersion", "characterMode"] {
        if key == "characterMode" && reset {
            continue;
        }
        if let Some(value) = stored.get(key) {
            theme.entry(key).or_insert_with(|| value.clone());
        }
    }
}

pub(super) fn register_set_theme(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::SET_THEME, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(mut payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let drafts = THEME_SAVE_LOCK.lock().await;
                let _user = match ctx.require_admin().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, "").ok();
                        return;
                    }
                };

                keep_omitted_settings(&mut payload, load_current_theme());
                let result = save_theme(&payload, &ctx, &drafts).await;
                drop(drafts);
                match result {
                    Ok(theme) => {
                        socket
                            .emit(constants::manager::SET_THEME_SUCCESS, &theme)
                            .ok();

                        socket
                            .broadcast()
                            .emit(constants::manager::THEME, &theme)
                            .ok();

                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Err(error) => {
                        socket.emit(constants::manager::THEME_ERROR, &error).ok();
                    }
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::clamp_skeleton_flags;
    use crate::socket::manager::public::get_default_theme;
    use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
    use razzoozle_protocol::constants::manager as events;
    use serde_json::json;
    use std::fs;
    use std::path::PathBuf;

    // Unique scratch dir under the OS temp dir (no tempfile dep in the tree).
    fn scratch(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "razzoozle_clamp_{}_{}_{}",
            tag,
            std::process::id(),
            nanos
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn flag(v: &serde_json::Value, key: &str) -> Option<bool> {
        v.get(key).and_then(|f| f.as_bool())
    }

    /// The handlers read and write config/ below the working directory.
    struct WorkingDir(PathBuf, PathBuf);

    impl WorkingDir {
        fn scratch(tag: &str) -> Self {
            let dirs = Self(std::env::current_dir().unwrap(), scratch(tag));
            fs::create_dir_all(dirs.1.join("config/theme")).unwrap();
            std::env::set_current_dir(&dirs.1).unwrap();
            dirs
        }
    }

    impl Drop for WorkingDir {
        fn drop(&mut self) {
            std::env::set_current_dir(&self.0).ok();
            fs::remove_dir_all(&self.1).ok();
        }
    }

    #[tokio::test]
    async fn a_save_by_an_old_client_keeps_newer_settings_in_the_stored_design() {
        let _dir = WorkingDir::scratch("version");
        let (client, socket, ctx, server) =
            connect_with_role(1, "admin", "old-client", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        super::super::register(&socket, ctx.clone());
        super::super::public::register(&socket, ctx.clone());
        let store = |theme: &serde_json::Value| {
            fs::write("config/theme/theme.json", theme.to_string()).unwrap();
        };
        let save_and_reload = |theme: serde_json::Value| {
            let client = &client;
            async move {
                client.emit(events::SET_THEME, theme).await;
                let reply = client.poll_events().await;
                assert!(
                    reply
                        .iter()
                        .any(|(name, _)| name == events::SET_THEME_SUCCESS),
                    "{reply:?}"
                );
                client.emit(events::GET_THEME, json!(null)).await;
                let reply = client.poll_events().await;
                let (_, theme) = reply
                    .into_iter()
                    .find(|(name, _)| name == events::THEME)
                    .unwrap();
                theme
            }
        };

        // The old colour was chosen after the redesign; the old client drops the version.
        let mut chosen = get_default_theme();
        chosen["colorPrimary"] = json!("#7c3aed");
        store(&chosen);
        let mut from_old_client = chosen.clone();
        from_old_client["appTitle"] = json!("Neu");
        from_old_client
            .as_object_mut()
            .unwrap()
            .remove("designVersion");
        let reloaded = save_and_reload(from_old_client.clone()).await;
        assert_eq!(reloaded["appTitle"], "Neu");
        assert_eq!(reloaded["colorPrimary"], "#7c3aed");
        assert_eq!(reloaded["designVersion"], 2);

        // A revision of the old design stays one, whatever it replaces.
        let restored = super::apply_theme(&from_old_client, &ctx).await.unwrap();
        assert_eq!(restored.get("designVersion"), None);

        // Nothing to keep: the stored design is an old one, too.
        let reloaded = save_and_reload(from_old_client).await;
        assert_eq!(reloaded.get("designVersion"), None);
        // A current client brings its own version.
        assert_eq!(save_and_reload(chosen).await["designVersion"], 2);

        let mut chosen = get_default_theme();
        chosen["characterMode"] = json!("reduced");
        store(&chosen);
        let mut from_old_client = get_default_theme();
        from_old_client["appTitle"] = json!("School");
        let reloaded = save_and_reload(from_old_client.clone()).await;
        assert_eq!(reloaded["characterMode"], "reduced");
        assert_eq!(reloaded["appTitle"], "School");

        let mut reset = get_default_theme();
        reset["resetCharacterMode"] = json!(true);
        let reloaded = save_and_reload(reset).await;
        assert_eq!(reloaded.get("characterMode"), None);
        assert_eq!(reloaded.get("resetCharacterMode"), None);
        assert_eq!(
            save_and_reload(from_old_client.clone())
                .await
                .get("characterMode"),
            None
        );

        assert_eq!(save_and_reload(chosen).await["characterMode"], "reduced");
        let restored = super::apply_theme(&from_old_client, &ctx).await.unwrap();
        assert_eq!(restored.get("characterMode"), None);
    }

    #[tokio::test]
    async fn saving_an_existing_svg_logo_still_works() {
        let _dir = WorkingDir::scratch("svg-logo");
        let (_client, _socket, ctx, server) =
            connect_with_role(1, "admin", "svg-logo", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        fs::write("config/theme/school.svg", "<svg/>").unwrap();
        let mut theme = get_default_theme();
        theme["logo"] = json!("/theme/school.svg");

        super::apply_theme(&theme, &ctx).await.unwrap();

        let stored: serde_json::Value =
            serde_json::from_str(&fs::read_to_string("config/theme/theme.json").unwrap()).unwrap();
        assert_eq!(stored["logo"], "/theme/school.svg");
        assert_eq!(
            fs::read_to_string("config/theme/school.svg").unwrap(),
            "<svg/>"
        );
    }

    #[test]
    fn true_flags_clamped_to_false_when_files_absent() {
        let dir = scratch("absent");
        let mut theme = json!({ "customCssEnabled": true, "customJsEnabled": true });
        clamp_skeleton_flags(&mut theme, &dir);
        assert_eq!(flag(&theme, "customCssEnabled"), Some(false));
        assert_eq!(flag(&theme, "customJsEnabled"), Some(false));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn true_flags_stay_true_when_files_present() {
        let dir = scratch("present");
        fs::write(dir.join("skeleton.css"), b":root{}").unwrap();
        fs::write(dir.join("skeleton.js"), b"// noop").unwrap();
        let mut theme = json!({ "customCssEnabled": true, "customJsEnabled": true });
        clamp_skeleton_flags(&mut theme, &dir);
        assert_eq!(flag(&theme, "customCssEnabled"), Some(true));
        assert_eq!(flag(&theme, "customJsEnabled"), Some(true));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn flags_track_files_independently() {
        // Mirrors the live orphan (#235): css file present, js file absent —
        // a sent customJsEnabled=true must not survive without skeleton.js.
        let dir = scratch("mixed");
        fs::write(dir.join("skeleton.css"), b":root{}").unwrap();
        let mut theme = json!({ "customCssEnabled": false, "customJsEnabled": true });
        clamp_skeleton_flags(&mut theme, &dir);
        assert_eq!(flag(&theme, "customCssEnabled"), Some(true));
        assert_eq!(flag(&theme, "customJsEnabled"), Some(false));
        fs::remove_dir_all(&dir).ok();
    }
}
