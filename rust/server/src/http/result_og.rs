use axum::{
    extract::Path,
    http::StatusCode,
    response::{Html, IntoResponse, Response},
};
use std::sync::OnceLock;

use super::AppState;
use crate::db::get_result_by_id;

/// HTML-escape for safe injection into HTML attributes
fn esc_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Inject OG meta tags and title into HTML.
/// Uses `regex::NoExpand` so user-authored subjects with `$…` sequences are
/// treated as literals (not regex backreferences).
fn inject_og(html: &str, title: &str, desc: &str) -> String {
    let title_esc = esc_html(title);
    let desc_esc = esc_html(desc);

    static TAGS: OnceLock<[regex::Regex; 3]> = OnceLock::new();
    let tags = TAGS.get_or_init(|| {
        [
            r#"<meta property="og:title" content="[^"]*""#,
            r#"<meta property="og:description" content="[^"]*""#,
            r"<title>[^<]*</title>",
        ]
        .map(|pattern| regex::Regex::new(pattern).expect("static Open Graph pattern"))
    });
    let replacements = [
        // Replace og:title content attribute (full-match replace, no $1/$2)
        format!(r#"<meta property="og:title" content="{}""#, title_esc),
        // Replace og:description content attribute
        format!(r#"<meta property="og:description" content="{}""#, desc_esc),
        // Replace title element
        format!("<title>{}</title>", title_esc),
    ];
    let mut result = html.to_string();
    for (re, repl) in tags.iter().zip(replacements) {
        result = re
            .replace(&result, regex::NoExpand(repl.as_str()))
            .into_owned();
    }

    result
}

/// Read the same SPA shell as the other web routes.
async fn read_index_html() -> std::io::Result<String> {
    let dist = super::static_files::get_web_dist_path();
    tokio::fs::read_to_string(std::path::Path::new(&dist).join("index.html")).await
}

/// GET /r/:id — Open Graph unfurl for social media share previews
pub async fn handle_result_og(
    Path(id): Path<String>,
    axum::extract::State(state): axum::extract::State<AppState>,
) -> Result<impl IntoResponse, Response> {
    // Read base HTML (302 redirect if SPA shell missing)
    let mut html = match read_index_html().await {
        Ok(h) => h,
        Err(_) => {
            return Err((StatusCode::FOUND, [("Location", "/")]).into_response());
        }
    };

    // Try to load result and inject OG tags
    if let Some(result) = get_result_by_id(&state.db_pool, &id, None).await {
        if let Some(players) = result.get("players").and_then(|p| p.as_array()) {
            if let Some(first_player) = players.first() {
                let winner_name = first_player
                    .get("username")
                    .and_then(|u| u.as_str())
                    .unwrap_or("Ein Spieler");
                let points = first_player
                    .get("points")
                    .and_then(|p| p.as_i64())
                    .unwrap_or(0);
                let subject = result
                    .get("subject")
                    .and_then(|s| s.as_str())
                    .unwrap_or("Razzoozle");

                let title = format!("{} — {} gewinnt!", subject, winner_name);
                let desc = format!(
                    "{} gewinnt mit {} Punkten. Spiel selbst auf Razzoozle.",
                    winner_name, points
                );

                html = inject_og(&html, &title, &desc);
            }
        }
    }

    Ok((
        StatusCode::OK,
        [
            ("Content-Type", "text/html; charset=utf-8"),
            ("Cache-Control", "no-cache"),
        ],
        Html(html),
    ))
}

#[test]
fn cached_patterns_keep_result_text_literal_and_per_request() {
    let html = r#"<title>Old</title><meta property="og:title" content="Old"><meta property="og:description" content="Old">"#;
    let first = inject_og(html, "$1 & <A>", "\"$2\"");
    assert!(first.contains("<title>$1 &amp; &lt;A&gt;</title>"));
    assert!(first.contains(r#"property="og:title" content="$1 &amp; &lt;A&gt;""#));
    assert!(first.contains(r#"property="og:description" content="&quot;$2&quot;""#));
    let second = inject_og(html, "Next", "Another");
    assert!(second.contains("<title>Next</title>"));
    assert!(!second.contains('$'));
}
