use lazy_static::lazy_static;
use razzoozle_protocol::theme::{CharacterMode, MotionMode, SoundMode};
use regex::Regex;
use serde::Deserialize;

lazy_static! {
    // Hex color pattern: #xxx or #xxxxxx (3 or 6 hex digits)
    static ref HEX_COLOR_REGEX: Regex = Regex::new(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$").unwrap();
    // Theme asset path pattern: /theme/{name}
    static ref THEME_PATH_REGEX: Regex = Regex::new(r"^/theme/[\w.-]+$").unwrap();
    // Segment pattern for media paths: [A-Za-z0-9_.-]+
    static ref SEGMENT_REGEX: Regex = Regex::new(r"^[A-Za-z0-9_.-]+$").unwrap();
}

/// Validate hex color format (3 or 6 hex digits)
fn is_valid_hex_color(color: &str) -> bool {
    HEX_COLOR_REGEX.is_match(color)
}

/// Validate asset path: must match /theme/{name} or /media/{segments}
/// Each segment must be non-empty, not ".", not "..", and match [A-Za-z0-9_.-]+
fn is_safe_asset_path(value: &str) -> bool {
    // Check /theme/{name} pattern
    if THEME_PATH_REGEX.is_match(value) {
        return true;
    }

    // Check /media/{segments} pattern
    if !value.starts_with("/media/") {
        return false;
    }

    value["/media/".len()..].split('/').all(|segment| {
        !segment.is_empty() && segment != "." && segment != ".." && SEGMENT_REGEX.is_match(segment)
    })
}

/// Validate the theme payload structure and field types
pub fn validate_theme(payload: &serde_json::Value) -> Result<(), String> {
    if !payload.is_object() {
        return Err("Theme must be an object".to_string());
    }

    let obj = payload.as_object().unwrap();

    // Validate designVersion like themeValidator does (a safe integer or absent):
    // with any other value, null included, every client drops the whole design.
    if let Some(version) = obj.get("designVersion") {
        let whole = |v: f64| v.fract() == 0.0 && v.abs() <= 9_007_199_254_740_991.0;
        if !version.as_f64().is_some_and(whole) {
            return Err("errors:theme.invalidStyle".to_string());
        }
    }

    if obj
        .get("soundMode")
        .is_some_and(|mode| SoundMode::deserialize(mode).is_err())
        || obj
            .get("motionMode")
            .is_some_and(|mode| MotionMode::deserialize(mode).is_err())
        || obj
            .get("characterMode")
            .is_some_and(|mode| CharacterMode::deserialize(mode).is_err())
    {
        return Err("errors:theme.invalidMode".to_string());
    }

    // Keep accepting both stored values. The client validator drops this field.
    if let Some(style) = obj.get("style") {
        if let Some(s) = style.as_str() {
            if s != "flat" && s != "glass" {
                return Err("errors:theme.invalidStyle".to_string());
            }
        } else {
            return Err("errors:theme.invalidStyle".to_string());
        }
    }

    // Validate colorPrimary: hex color
    if let Some(color) = obj.get("colorPrimary") {
        if let Some(c) = color.as_str() {
            if !is_valid_hex_color(c) {
                return Err("errors:theme.invalidColor".to_string());
            }
        } else {
            return Err("errors:theme.invalidColor".to_string());
        }
    } else {
        return Err("errors:theme.missingColorPrimary".to_string());
    }

    // Validate colorSecondary: hex color
    if let Some(color) = obj.get("colorSecondary") {
        if let Some(c) = color.as_str() {
            if !is_valid_hex_color(c) {
                return Err("errors:theme.invalidColor".to_string());
            }
        } else {
            return Err("errors:theme.invalidColor".to_string());
        }
    } else {
        return Err("errors:theme.missingColorSecondary".to_string());
    }

    // Validate colorText: hex color (optional, has default)
    if let Some(color) = obj.get("colorText") {
        if let Some(c) = color.as_str() {
            if !is_valid_hex_color(c) {
                return Err("errors:theme.invalidColor".to_string());
            }
        } else {
            return Err("errors:theme.invalidColor".to_string());
        }
    }

    // Validate answerColors: 4-element array of hex colors
    if let Some(colors) = obj.get("answerColors") {
        if let Some(arr) = colors.as_array() {
            if arr.len() != 4 {
                return Err("errors:theme.invalidAnswerColors".to_string());
            }
            for color in arr.iter() {
                if let Some(c) = color.as_str() {
                    if !is_valid_hex_color(c) {
                        return Err("errors:theme.invalidColor".to_string());
                    }
                } else {
                    return Err("errors:theme.invalidColor".to_string());
                }
            }
        } else {
            return Err("errors:theme.invalidAnswerColors".to_string());
        }
    } else {
        return Err("errors:theme.missingAnswerColors".to_string());
    }

    // Validate answerTextColor: hex color (optional, has default)
    if let Some(color) = obj.get("answerTextColor") {
        if let Some(c) = color.as_str() {
            if !is_valid_hex_color(c) {
                return Err("errors:theme.invalidColor".to_string());
            }
        } else {
            return Err("errors:theme.invalidColor".to_string());
        }
    }

    // Validate accentColor: hex color (optional, has default)
    if let Some(color) = obj.get("accentColor") {
        if let Some(c) = color.as_str() {
            if !is_valid_hex_color(c) {
                return Err("errors:theme.invalidColor".to_string());
            }
        } else {
            return Err("errors:theme.invalidColor".to_string());
        }
    }

    // Validate radius: number 0-40 (optional, has default)
    if let Some(r) = obj.get("radius") {
        if let Some(num) = r.as_u64() {
            if num > 40 {
                return Err("errors:theme.invalidRadius".to_string());
            }
        } else {
            return Err("errors:theme.invalidRadius".to_string());
        }
    }

    // Validate scrim: number 0-100 (optional, has default)
    if let Some(s) = obj.get("scrim") {
        if let Some(num) = s.as_u64() {
            if num > 100 {
                return Err("errors:theme.invalidScrim".to_string());
            }
        } else {
            return Err("errors:theme.invalidScrim".to_string());
        }
    }

    // Validate appTitle: string or null (optional)
    if let Some(title) = obj.get("appTitle") {
        if !title.is_null() && !title.is_string() {
            return Err("errors:theme.invalidAppTitle".to_string());
        }
        if let Some(s) = title.as_str() {
            // Characters, not bytes. "ä" is one character and two bytes.
            if s.chars().count() > 40 {
                return Err("errors:theme.invalidAppTitle".to_string());
            }
        }
    }

    // Validate logo: string or null (optional), must be safe asset path if string
    if let Some(logo) = obj.get("logo") {
        if let Some(logo_str) = logo.as_str() {
            if !is_safe_asset_path(logo_str) {
                return Err("errors:theme.invalidAsset".to_string());
            }
        } else if !logo.is_null() {
            return Err("errors:theme.invalidLogo".to_string());
        }
    }

    // Validate showBranding: boolean (optional, has default)
    if let Some(show) = obj.get("showBranding") {
        if !show.is_boolean() {
            return Err("errors:theme.invalidShowBranding".to_string());
        }
    }

    // Validate backgrounds: object with optional auth, managerGame, playerGame fields
    if let Some(backgrounds) = obj.get("backgrounds") {
        if let Some(bg_obj) = backgrounds.as_object() {
            for (key, value) in bg_obj.iter() {
                if key != "auth"
                    && key != "managerGame"
                    && key != "playerGame"
                    && key != "animated"
                    && key != "animatedCss"
                {
                    // Unknown background field, but don't fail hard — just ignore
                    continue;
                }
                if key == "auth" || key == "managerGame" || key == "playerGame" {
                    if let Some(asset_str) = value.as_str() {
                        if !is_safe_asset_path(asset_str) {
                            return Err("errors:theme.invalidAsset".to_string());
                        }
                    } else if !value.is_null() {
                        return Err("errors:theme.invalidAsset".to_string());
                    }
                }
            }
        } else {
            return Err("errors:theme.invalidBackgrounds".to_string());
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_theme;

    fn with_title(title: &str) -> serde_json::Value {
        serde_json::json!({
            "colorPrimary": "#112233",
            "colorSecondary": "#445566",
            "answerColors": ["#111111", "#222222", "#333333", "#444444"],
            "appTitle": title,
        })
    }

    // theme.test.ts in packages/common has the same cases for themeValidator.
    #[test]
    fn design_version_is_a_whole_number_or_absent() {
        let with_version = |version: &str| {
            let mut theme = with_title("Version");
            theme["designVersion"] = serde_json::from_str(version).unwrap();
            validate_theme(&theme)
        };
        assert!(validate_theme(&with_title("Version")).is_ok());
        for version in ["2", "3", "2.0"] {
            assert!(with_version(version).is_ok(), "{version}");
        }
        for version in ["null", "\"2\"", "2.5", "true", "[2]", "1e300"] {
            assert_eq!(
                with_version(version),
                Err("errors:theme.invalidStyle".to_string()),
                "{version}"
            );
        }
    }

    #[test]
    fn r5a_app_title_counts_characters() {
        let forty: String = "ä".repeat(40);
        assert!(
            validate_theme(&with_title(&forty)).is_ok(),
            "40 umlauts are 40 characters and 80 bytes"
        );
        let forty_one: String = "ä".repeat(41);
        assert!(validate_theme(&with_title(&forty_one)).is_err());
    }

    #[test]
    fn theme_accepts_only_known_modes() {
        for (field, values) in [
            ("motionMode", ["off", "calm", "normal"]),
            ("soundMode", ["off", "quiet", "normal"]),
            ("characterMode", ["off", "reduced", "full"]),
        ] {
            let mut theme = with_title("M007");
            assert!(validate_theme(&theme).is_ok());
            for value in values {
                theme[field] = serde_json::json!(value);
                assert!(validate_theme(&theme).is_ok());
            }
            for value in [
                serde_json::json!("unknown"),
                serde_json::Value::Null,
                serde_json::json!(true),
            ] {
                theme[field] = value;
                assert_eq!(
                    validate_theme(&theme),
                    Err("errors:theme.invalidMode".into())
                );
            }
        }
    }
}
