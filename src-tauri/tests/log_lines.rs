//! Reads our own source and refuses log lines that could carry personal data:
//! a `{` in a message, which looks like a fixed sentence once it is written,
//! and `%` or `?` on a field, which print a value's whole text. An error's
//! text can hold a path, a name or a reply, so a line writes a code.
//!
//! The source is `src-tauri/src` and every `crates/*/src`. The examples print
//! to a terminal and are not read.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// The macros that write a log line.
const MACROS: [&str; 6] = ["trace", "debug", "info", "warn", "error", "event"];

/// The only fields that may be printed with `%` or `?`: a side letter, an HTTP
/// method and redacted headers.
const PRINTED_FIELDS: [&str; 3] = ["side", "method", "headers"];

/// Fewer calls than this means that the search is broken, not that the app
/// stopped logging.
const FEWEST_CALLS: usize = 60;

#[derive(Debug, PartialEq)]
enum Token {
    Word(String),
    /// The inside of a string literal, as written.
    Text(String),
    Mark(char),
}

/// What a source file gave: how many log calls, and what is wrong with them,
/// each with its line number.
#[derive(Debug, Default)]
struct Found {
    calls: usize,
    hits: Vec<(usize, String)>,
}

/// The source as tokens with their line numbers, without comments.
fn tokens(source: &str) -> Vec<(usize, Token)> {
    let chars: Vec<char> = source.chars().collect();
    let at = |index: usize| chars.get(index).copied().unwrap_or('\0');
    let mut found = Vec::new();
    let mut line = 1;
    let mut index = 0;
    while index < chars.len() {
        let start = index;
        let first = at(index);
        if first == '/' && at(index + 1) == '/' {
            while index < chars.len() && at(index) != '\n' {
                index += 1;
            }
        } else if first == '/' && at(index + 1) == '*' {
            index += 2;
            let mut depth = 1;
            while index < chars.len() && depth > 0 {
                if at(index) == '/' && at(index + 1) == '*' {
                    depth += 1;
                    index += 2;
                } else if at(index) == '*' && at(index + 1) == '/' {
                    depth -= 1;
                    index += 2;
                } else {
                    index += 1;
                }
            }
        } else if first == '"' {
            index += 1;
            while index < chars.len() && at(index) != '"' {
                index += if at(index) == '\\' { 2 } else { 1 };
            }
            let inside = chars[start + 1..index.min(chars.len())].iter().collect();
            found.push((line, Token::Text(inside)));
            index += 1;
        } else if first == '\'' && (at(index + 1) == '\\' || at(index + 2) == '\'') {
            // A character, such as '{' or '"'. A lifetime is not one.
            index += 2;
            while index < chars.len() && at(index) != '\'' {
                index += 1;
            }
            index += 1;
        } else if first.is_alphanumeric() || first == '_' {
            while at(index).is_alphanumeric() || at(index) == '_' {
                index += 1;
            }
            let word: String = chars[start..index].iter().collect();
            let mut hashes = 0;
            while at(index + hashes) == '#' {
                hashes += 1;
            }
            if matches!(word.as_str(), "r" | "br" | "cr") && at(index + hashes) == '"' {
                let open = index + hashes + 1;
                let mut end = open;
                while end < chars.len()
                    && !(at(end) == '"' && (1..=hashes).all(|step| at(end + step) == '#'))
                {
                    end += 1;
                }
                let inside = chars[open..end.min(chars.len())].iter().collect();
                found.push((line, Token::Text(inside)));
                index = end + 1 + hashes;
            } else {
                found.push((line, Token::Word(word)));
            }
        } else {
            if !first.is_whitespace() {
                found.push((line, Token::Mark(first)));
            }
            index += 1;
        }
        let end = index.min(chars.len());
        line += chars[start..end].iter().filter(|c| **c == '\n').count();
    }
    found
}

fn nesting(token: &Token) -> isize {
    match token {
        Token::Mark('(' | '[' | '{') => 1,
        Token::Mark(')' | ']' | '}') => -1,
        _ => 0,
    }
}

/// The arguments of a call whose opening bracket is `tokens[0]`.
fn arguments(tokens: &[(usize, Token)]) -> Vec<&[(usize, Token)]> {
    let mut found = Vec::new();
    let mut depth = 0;
    let mut start = 1;
    for (index, (_, token)) in tokens.iter().enumerate() {
        depth += nesting(token);
        let ends_call = depth == 0;
        if ends_call || (depth == 1 && *token == Token::Mark(',')) {
            if index > start {
                found.push(&tokens[start..index]);
            }
            start = index + 1;
        }
        if ends_call {
            break;
        }
    }
    found
}

/// Where the `=` between a field's name and its value is, if there is one.
fn assignment(argument: &[(usize, Token)]) -> Option<usize> {
    let mark = |index: usize| match argument.get(index) {
        Some((_, Token::Mark(mark))) => Some(*mark),
        _ => None,
    };
    let mut depth = 0;
    (0..argument.len()).find(|&index| {
        depth += nesting(&argument[index].1);
        depth == 0
            && mark(index) == Some('=')
            && mark(index + 1) != Some('=')
            && !matches!(
                index.checked_sub(1).and_then(mark),
                Some('=' | '!' | '<' | '>')
            )
    })
}

fn written(tokens: &[(usize, Token)]) -> String {
    tokens
        .iter()
        .map(|(_, token)| match token {
            Token::Word(word) => word.clone(),
            Token::Text(text) => text.clone(),
            Token::Mark(mark) => mark.to_string(),
        })
        .collect()
}

/// Whether a message holds a `{` of its own, not one of a `\u{..}` escape.
fn formats(message: &str) -> bool {
    message.replace("\\u{", "").contains('{')
}

/// What is wrong with one argument of a log call, if anything.
fn fault(argument: &[(usize, Token)]) -> Option<String> {
    let is_sigil =
        |token: Option<&(usize, Token)>| matches!(token, Some((_, Token::Mark('%' | '?'))));
    // The field's name, when its value is printed with a sigil.
    let printed = if is_sigil(argument.first()) {
        Some(written(&argument[1..]))
    } else if let Some(equals) = assignment(argument) {
        is_sigil(argument.get(equals + 1)).then(|| written(&argument[..equals]))
    } else {
        return match argument {
            [(_, Token::Text(message))] if formats(message) => {
                Some(format!("formatted message \"{message}\""))
            }
            _ => None,
        };
    };
    printed
        .filter(|name| !PRINTED_FIELDS.contains(&name.as_str()))
        .map(|name| format!("printed value of `{name}`"))
}

fn check(source: &str) -> Found {
    let tokens = tokens(source);
    let mut found = Found::default();
    for (index, window) in tokens.windows(3).enumerate() {
        let [(_, Token::Word(name)), (_, Token::Mark('!')), (_, open)] = window else {
            continue;
        };
        if !MACROS.contains(&name.as_str()) || nesting(open) != 1 {
            continue;
        }
        found.calls += 1;
        for argument in arguments(&tokens[index + 2..]) {
            if let Some(reason) = fault(argument) {
                found.hits.push((argument[0].0, reason));
            }
        }
    }
    found
}

fn rust_files(dir: &Path, files: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            rust_files(&path, files)?;
        } else if path.extension().is_some_and(|extension| extension == "rs") {
            files.push(path);
        }
    }
    Ok(())
}

/// The `src` folders of our crates.
fn source_folders(root: &Path) -> io::Result<Vec<PathBuf>> {
    let mut folders = vec![root.join("src-tauri").join("src")];
    for entry in fs::read_dir(root.join("crates"))? {
        let source = entry?.path().join("src");
        if source.is_dir() {
            folders.push(source);
        }
    }
    Ok(folders)
}

#[test]
fn no_log_line_formats_its_message_or_prints_a_value() -> io::Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("the workspace folder");
    let folders = source_folders(root)?;
    assert!(folders.len() >= 4, "our crates were not found: {folders:?}");

    let mut calls = 0;
    let mut hits = Vec::new();
    for folder in folders {
        let mut files = Vec::new();
        rust_files(&folder, &mut files)?;
        assert_ne!(files.len(), 0, "no source in {}", folder.display());
        files.sort();
        for file in files {
            let source = fs::read_to_string(&file)?;
            let found = check(&source);
            calls += found.calls;
            let name = file.strip_prefix(root).unwrap_or(&file).display();
            hits.extend(
                found
                    .hits
                    .into_iter()
                    .map(|(line, reason)| format!("{name}:{line}: {reason}")),
            );
        }
    }

    assert!(
        calls >= FEWEST_CALLS,
        "only {calls} log calls found, expected {FEWEST_CALLS} or more"
    );
    assert!(
        hits.is_empty(),
        "{} unsafe log values:\n{}",
        hits.len(),
        hits.join("\n")
    );
    Ok(())
}

#[test]
fn the_check_refuses_formatted_messages_and_printed_values() {
    for (source, expected) in [
        (
            r#"warn!("no album {id}");"#,
            r#"formatted message "no album {id}""#,
        ),
        (
            r#"tracing::warn!("no album {}", id);"#,
            r#"formatted message "no album {}""#,
        ),
        (
            "info!(count, r#\"album \"{id}\"\"#);",
            r#"formatted message "album "{id}"""#,
        ),
        (r#"warn!(%error, "failed");"#, "printed value of `error`"),
        (r#"warn!(?wait, "waiting");"#, "printed value of `wait`"),
        (
            r#"debug!(path = %request.path, "sent");"#,
            "printed value of `path`",
        ),
        (
            r#"tracing::event!(Level::WARN, kind = ?error.kind, "failed");"#,
            "printed value of `kind`",
        ),
        (
            "tracing::error!(\n    // %commented\n    %error,\n    \"failed\"\n);",
            "printed value of `error`",
        ),
        (r"trace![url = %url];", "printed value of `url`"),
    ] {
        let found = check(source);
        assert_eq!(found.calls, 1, "{source}");
        let reasons: Vec<_> = found.hits.iter().map(|(_, reason)| reason).collect();
        assert_eq!(reasons, [expected], "{source}");
    }
}

#[test]
fn the_check_lets_safe_lines_through() {
    for source in [
        r#"warn!("the player did not pause");"#,
        r#"info!(side = %side, "did it stop? (is crossfade on?)");"#,
        r#"debug!(method = %request.method, headers = %redact::headers(built.headers()), "sent");"#,
        r#"info!(requested = requested + 1, found, "another track");"#,
        r#"warn!(code = error.code(), retries = *retries, "failed");"#,
        r#"info!("Elep\u{e9} was opened again");"#,
        r#"debug!(same = a == b, "compared");"#,
    ] {
        let found = check(source);
        assert!(found.hits.is_empty(), "{source}: {:?}", found.hits);
    }
}

#[test]
fn the_check_counts_calls_and_not_what_only_looks_like_one() {
    let source = r#"
        // warn!("{commented}")
        /* error!("{commented}") */
        #[error("the store said {0}")]
        let quote = '"';
        let text: &'static str = "info!(\"{}\")";
        format!("{x}");
        warn!("one");
        tracing::info!(
            "two"
        );
    "#;

    let found = check(source);

    assert_eq!(found.calls, 2);
    assert!(found.hits.is_empty(), "{:?}", found.hits);
}

#[test]
fn a_hit_names_the_line_of_the_value() {
    let found = check("fn x() {\n    warn!(\n        %error,\n        \"failed\"\n    );\n}\n");

    assert_eq!(found.hits, [(3, "printed value of `error`".to_owned())]);
}
