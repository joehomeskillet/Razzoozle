//! Visible chunk length, matching packages/common/src/utils/mathText.ts.
use super::{is_blank, trim_js};
use regex::Regex;
use std::sync::LazyLock;

pub(super) fn chunk_fits(mut text: &str) -> bool {
    let mut length = 0;
    while let Some((prefix, rest)) = text.split_once(r"\(") {
        length += prefix.chars().count();
        if length > 40 {
            return false;
        }
        // An oversized opener can still be followed by a valid formula.
        if let Some((tex, suffix)) = rest.split_once(r"\)") {
            if tex.encode_utf16().take(513).count() <= 512 {
                length += if is_blank(tex) {
                    tex.chars().count() + 4
                } else {
                    plain_tex(tex).chars().count()
                };
                text = suffix;
                continue;
            }
        }
        length += 2;
        text = rest;
    }
    length + text.chars().count() <= 40
}

fn plain_tex(tex: &str) -> String {
    static TOKEN: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)\\(?:[a-zA-Z]+|.)|.").unwrap());
    let tokens: Vec<_> = TOKEN.find_iter(tex).map(|m| m.as_str()).collect();
    let mut rest = tokens.as_slice();
    let mut plain = String::new();
    while !rest.is_empty() {
        plain += &atom(&mut rest);
    }
    if is_blank(&plain) {
        plain = tex.replace('\\', "");
        if is_blank(&plain) {
            return "?".into();
        }
    }
    trim_js(&plain).into()
}

#[test]
fn formula_chunk_uses_the_same_plain_length_and_utf16_cutoff() {
    assert!(chunk_fits(&format!(r"\({}x\)", " ".repeat(511))));
    assert!(!chunk_fits(&format!(r"\({}😀\)", " ".repeat(511))));
    assert!(!chunk_fits(&format!(r"\({}\)", "^".repeat(512))));
    assert_eq!(
        plain_tex(r"\sqrt{\frac{x+1}{2}} \le 10^{-3} \cdot \pi"),
        "√((x+1)/2) ≤ 10⁻³ · π"
    );
}

fn grouped(value: String) -> String {
    static SIMPLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[\p{L}\p{N}.]+$").unwrap());
    if SIMPLE.is_match(&value) {
        value
    } else {
        format!("({value})")
    }
}

fn argument(tokens: &mut &[&str]) -> String {
    while tokens.first().is_some_and(|t| is_blank(t)) {
        *tokens = &tokens[1..];
    }
    match tokens.first() {
        None | Some(&"}") => String::new(),
        _ => atom(tokens),
    }
}

fn atom(tokens: &mut &[&str]) -> String {
    let token = tokens[0];
    *tokens = &tokens[1..];
    match token {
        "{" => {
            let mut group = String::new();
            while !tokens.is_empty() && tokens[0] != "}" {
                group += &atom(tokens);
            }
            if !tokens.is_empty() {
                *tokens = &tokens[1..];
            }
            group
        }
        "^" => {
            let power = argument(tokens);
            let digits = power.strip_prefix(['+', '-']).unwrap_or(&power);
            if !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) {
                power
                    .chars()
                    .map(|c| match c {
                        '+' => '⁺',
                        '-' => '⁻',
                        _ => "⁰¹²³⁴⁵⁶⁷⁸⁹".chars().nth(c as usize - '0' as usize).unwrap(),
                    })
                    .collect()
            } else {
                format!("^{}", grouped(power))
            }
        }
        r"\frac" => format!(
            "{}/{}",
            grouped(argument(tokens)),
            grouped(argument(tokens))
        ),
        r"\sqrt" => format!("√{}", grouped(argument(tokens))),
        r"\cdot" => "·".into(),
        r"\times" => "×".into(),
        r"\div" => "÷".into(),
        r"\pm" => "±".into(),
        r"\le" | r"\leq" => "≤".into(),
        r"\ge" | r"\geq" => "≥".into(),
        r"\ne" | r"\neq" => "≠".into(),
        r"\pi" => "π".into(),
        r"\text" => String::new(),
        _ => token.strip_prefix('\\').unwrap_or(token).into(),
    }
}
