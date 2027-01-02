//! Guards the window, security, version and bundle settings that the specs rely
//! on.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use minisign_verify::{PublicKey, Signature};
use serde_json::Value;

fn load(name: &str) -> Value {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(name);
    let text = std::fs::read_to_string(&path).unwrap();
    serde_json::from_str(&text).unwrap()
}

fn main_window(config: &Value) -> &Value {
    &config["app"]["windows"][0]
}

#[test]
fn main_window_is_frameless() {
    assert_eq!(main_window(&load("tauri.conf.json"))["decorations"], false);
}

#[test]
fn default_window_is_transparent_hidden_and_not_always_on_top() {
    let window = main_window(&load("tauri.conf.json")).clone();
    assert_eq!(window["transparent"], true);
    // Off until the saved preference says otherwise (see `preferences.rs`).
    assert_eq!(window["alwaysOnTop"], false);
    // Shown by `window.rs` once the size and zoom are set, so nothing flashes.
    assert_eq!(window["visible"], false);
    assert_eq!(window["shadow"], false);
}

#[test]
fn opaque_fallback_stays_frameless_but_drops_transparency() {
    let window = main_window(&load("tauri.opaque.conf.json")).clone();
    assert_eq!(window["decorations"], false);
    assert_eq!(window["transparent"], false);
    assert_eq!(window["alwaysOnTop"], false);
    assert_eq!(window["visible"], false);
    assert_eq!(window["shadow"], false);
    // The `ink` tone behind the page, where transparency would have been.
    assert_eq!(window["backgroundColor"], "#1c211d");
}

/// Elepé creates its window itself, to see whether that fails: a window that
/// Tauri creates on its own ends a failed start in a panic. `--config` replaces
/// the whole list of windows, so both files must say it.
#[test]
fn neither_config_lets_tauri_create_the_window() {
    for name in ["tauri.conf.json", "tauri.opaque.conf.json"] {
        let config = load(name);
        assert_eq!(config["app"]["windows"].as_array().map(Vec::len), Some(1));
        assert_eq!(main_window(&config)["label"], crate::MAIN_WINDOW, "{name}");
        assert_eq!(main_window(&config)["create"], false, "{name}");
    }
}

#[test]
fn csp_only_allows_ipc_and_the_cover_cdn() {
    let config = load("tauri.conf.json");
    let csp = config["app"]["security"]["csp"].as_str().unwrap();
    assert!(csp.contains("connect-src ipc: http://ipc.localhost;"));
    assert!(csp.contains("img-src 'self' https://i.scdn.co"));
    assert!(
        !csp.contains("https://api.spotify.com"),
        "the webview must never call Spotify"
    );
}

#[test]
fn capabilities_grant_no_filesystem_shell_or_http_access() {
    let capability = load("capabilities/default.json");
    for permission in capability["permissions"].as_array().unwrap() {
        let name = permission.as_str().unwrap();
        assert!(
            !["fs:", "shell:", "http:"]
                .iter()
                .any(|p| name.starts_with(p)),
            "unexpected permission {name}"
        );
    }
}

fn granted_permissions() -> Vec<String> {
    load("capabilities/default.json")["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p.as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn the_webview_may_call_exactly_the_app_commands_besides_window_controls() {
    let mut app_permissions: Vec<_> = granted_permissions()
        .into_iter()
        .filter(|p| !p.starts_with("core:"))
        .collect();
    app_permissions.sort();

    assert_eq!(
        app_permissions,
        [
            "allow-album-sides",
            "allow-auth-delete-everything",
            "allow-auth-login",
            "allow-auth-login-cancel",
            "allow-auth-logout",
            "allow-auth-status",
            "allow-history-albums",
            "allow-history-recent",
            "allow-log-folder-open",
            "allow-preferences-get",
            "allow-preferences-set",
            "allow-privacy-page-open",
            "allow-release-notes-open",
            "allow-screen-failed",
            "allow-screen-ready",
            "allow-shelf-list",
            "allow-shelf-sync",
            "allow-spotify-album-open",
            "allow-spotify-dashboard-open",
            "allow-terms-of-use-open",
            "allow-turntable-choose-side",
            "allow-turntable-choose-track",
            "allow-turntable-drop-needle",
            "allow-turntable-eject",
            "allow-turntable-flip",
            "allow-turntable-lift-needle",
            "allow-turntable-load",
            "allow-turntable-state",
            "allow-update-check",
            "allow-update-news-seen",
            "allow-update-not-now",
            "allow-update-skip",
            "allow-update-start",
            "allow-update-state",
            "allow-volume-get",
            "allow-volume-set",
            "allow-window-sizes",
        ]
    );
}

/// The UI follows `auth://changed` and `turntable://state`. Without these
/// permissions Tauri silently rejects every `listen()` from the webview (found
/// in the first live run: the shelf never noticed the login). The webview may
/// listen, but never emit backend events itself.
#[test]
fn the_webview_may_listen_to_backend_events_and_use_only_window_controls() {
    let mut core_permissions: Vec<_> = granted_permissions()
        .into_iter()
        .filter(|p| p.starts_with("core:"))
        .collect();
    core_permissions.sort();

    assert_eq!(
        core_permissions,
        [
            "core:event:allow-listen",
            "core:event:allow-unlisten",
            "core:window:allow-close",
            "core:window:allow-minimize",
            "core:window:allow-start-dragging",
        ]
    );
}

#[test]
fn no_plugin_command_is_exposed_to_the_webview() {
    // The opener and updater plugins are used from Rust only. Granting the
    // first would let the page open arbitrary URLs, and granting the second
    // would let it install without the record being put back.
    assert!(
        !granted_permissions()
            .iter()
            .any(|p| p.starts_with("opener:") || p.starts_with("updater:")),
        "{:?}",
        granted_permissions()
    );
}

/// The code that builds the updater and the client it asks with.
const UPDATER_SOURCES: [(&str, &str); 3] = [
    ("update/mod.rs", include_str!("update/mod.rs")),
    ("update/plugin.rs", include_str!("update/plugin.rs")),
    ("lib.rs", include_str!("lib.rs")),
];

/// What code could say to set, over the settings, what an installed copy
/// trusts: the setters of the updater's builders and fields (2.14.1), and what
/// the builder of its client offers to relax the connection.
const LOOSENING: [&str; 12] = [
    "pubkey(",
    "endpoints(",
    "require_signed_version",
    "version_comparator(",
    "allow_downgrades",
    "danger",
    "add_root_certificate",
    "tls_certs_",
    "preconfigured",
    "proxy(",
    "https_only(false",
    "config_mut(",
];

/// The one allowed use: a test asks a server on this computer with no proxy.
const TEST_WITH_NO_PROXY: &str = "#[cfg(test)]
        let builder = if https_only {
            builder
        } else {
            builder.no_proxy()
        };";

/// What of [`LOOSENING`] the code of `source` says.
fn loosenings(source: &str) -> Vec<&'static str> {
    let source = source.replacen(TEST_WITH_NO_PROXY, "", 1);
    LOOSENING
        .into_iter()
        .filter(|name| source.contains(name))
        .collect()
}

/// The address, the key and the strict version check are those of the
/// settings, which the tests above read. No code may set them over.
#[test]
fn no_code_of_the_updater_loosens_what_a_copy_trusts() {
    for (name, source) in UPDATER_SOURCES {
        assert_eq!(loosenings(source), [""; 0], "{name}");
    }
}

#[test]
fn a_loosening_written_into_the_updater_code_is_found() {
    let altered = [
        (".pubkey(other)", "pubkey("),
        (".endpoints(addresses)?", "endpoints("),
        (".require_signed_version(false)", "require_signed_version"),
        (".default_version_comparator(any)", "version_comparator("),
        ("config.allow_downgrades = true;", "allow_downgrades"),
        ("config.dangerous_accept_invalid_certs = true;", "danger"),
        ("client.tls_danger_accept_invalid_hostnames(true)", "danger"),
        ("client.add_root_certificate(root)", "add_root_certificate"),
        ("client.tls_certs_only([root])", "tls_certs_"),
        ("client.use_preconfigured_tls(tls)", "preconfigured"),
        (".proxy(address)", "proxy("),
        ("builder.no_proxy()", "proxy("),
        ("client.https_only(false)", "https_only(false"),
        ("context.config_mut()", "config_mut("),
        // A second use is not the allowed one, nor is it without the test gate.
        (TEST_WITH_NO_PROXY, "proxy("),
    ];
    let (_, plugin) = UPDATER_SOURCES[1];
    for (line, found) in altered {
        let source = format!("{plugin}\n{line}\n");
        assert_eq!(loosenings(&source), [found], "{line}");
    }
    let ungated = plugin.replace("#[cfg(test)]\n        let builder", "let builder");
    assert_ne!(ungated, plugin);
    assert_eq!(loosenings(&ungated), ["proxy("]);
}

/// The names of the Tauri config files in the crate folder, found by listing it,
/// so that a new platform config is covered too.
fn tauri_configs() -> Vec<String> {
    std::fs::read_dir(env!("CARGO_MANIFEST_DIR"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .filter(|name| name.starts_with("tauri") && name.ends_with(".conf.json"))
        .collect()
}

#[test]
fn no_tauri_config_holds_a_version() {
    let configs = tauri_configs();
    assert!(configs.iter().any(|name| name == "tauri.conf.json"));
    for name in configs {
        assert_eq!(load(&name).get("version"), None, "{name} holds a version");
    }
}

#[test]
fn no_package_manifest_holds_a_version_and_every_crate_inherits_it() {
    for name in ["../package.json", "../ui/package.json"] {
        assert_eq!(load(name).get("version"), None, "{name} holds a version");
    }

    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut manifests: Vec<_> = std::fs::read_dir(root.join("../crates"))
        .unwrap()
        .map(|entry| entry.unwrap().path().join("Cargo.toml"))
        .collect();
    assert!(!manifests.is_empty(), "no crate was found");
    manifests.push(root.join("Cargo.toml"));

    for manifest in manifests {
        let text = std::fs::read_to_string(&manifest).unwrap();
        let inherits = text
            .lines()
            .skip_while(|line| line.trim() != "[package]")
            .skip(1)
            .take_while(|line| !line.starts_with('['))
            .any(|line| line.trim() == "version.workspace = true");
        assert!(inherits, "{} has its own version", manifest.display());
    }
}

#[test]
fn the_only_installer_is_nsis_for_the_current_user() {
    let bundle = load("tauri.conf.json")["bundle"].clone();

    assert_eq!(bundle["targets"], serde_json::json!(["nsis"]));
    assert_eq!(bundle["windows"]["nsis"]["installMode"], "currentUser");
}

#[test]
fn the_bundle_carries_the_publisher_and_product_details() {
    let bundle = load("tauri.conf.json")["bundle"].clone();

    // The publisher names a registry key: permanent once an installer is out.
    assert_eq!(bundle["publisher"], "x8ar");
    assert_eq!(bundle["copyright"], "Copyright (c) 2027 x8ar");
    assert_eq!(
        bundle["shortDescription"],
        "A retro desktop record player for Spotify"
    );
    assert_eq!(
        bundle["longDescription"],
        "Whole albums from your Spotify library, one side at a time."
    );
    assert_eq!(bundle["homepage"], "https://github.com/x8ar/elepe");
    assert_eq!(bundle["category"], "Music");
}

/// The product name is the installed name and permanent. The accent is written
/// as an escape: one code point, which no editor can swap for two by accident.
#[test]
fn the_product_and_both_windows_are_named_with_the_accent() {
    let config = load("tauri.conf.json");
    assert_eq!(config["productName"], "Elep\u{e9}");
    assert_eq!(main_window(&config)["title"], "Elep\u{e9}");
    assert_eq!(
        main_window(&load("tauri.opaque.conf.json"))["title"],
        "Elep\u{e9}"
    );
}

/// The identifier names the listener's folder on every installed machine, so it
/// never changes once an installer is out.
#[test]
fn the_identifier_is_the_released_one() {
    assert_eq!(load("tauri.conf.json")["identifier"], "x8ar.elepe");
}

/// A file of the repository, read as text.
fn repo_text(path: &str) -> String {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    std::fs::read_to_string(root.join(path)).unwrap()
}

/// Every workflow, by file name, with its comment lines left out.
fn workflows() -> Vec<(String, String)> {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    std::fs::read_dir(root.join(".github/workflows"))
        .unwrap()
        .map(|entry| {
            let name = entry.unwrap().file_name().into_string().unwrap();
            let text = repo_text(&format!(".github/workflows/{name}"))
                .lines()
                .filter(|line| !line.trim_start().starts_with('#'))
                .collect::<Vec<_>>()
                .join("\n");
            (name, text)
        })
        .collect()
}

/// The jobs of a workflow by name, each with its lines. A job starts at a key
/// indented by two spaces below `jobs:`.
fn jobs(workflow: &str) -> Vec<(&str, Vec<&str>)> {
    let mut jobs: Vec<(&str, Vec<&str>)> = Vec::new();
    for line in workflow.lines().skip_while(|line| *line != "jobs:").skip(1) {
        let key = line
            .strip_prefix("  ")
            .filter(|rest| !rest.starts_with(' '))
            .and_then(|rest| rest.strip_suffix(':'));
        if let Some(name) = key {
            jobs.push((name, Vec::new()));
        } else if let Some((_, lines)) = jobs.last_mut() {
            lines.push(line);
        }
    }
    jobs
}

/// The paths of one filter of the `changes` job.
fn filter_paths<'a>(workflow: &'a str, filter: &str) -> Vec<&'a str> {
    let key = format!("{filter}:");
    workflow
        .lines()
        .skip_while(|line| line.trim() != "filters: |")
        .skip_while(|line| line.trim() != key)
        .skip(1)
        .map_while(|line| line.trim().strip_prefix("- '")?.strip_suffix('\''))
        .collect()
}

#[test]
fn the_toolchain_file_names_an_exact_version() {
    let file = repo_text("rust-toolchain.toml");
    let channel = file
        .lines()
        .find_map(|line| line.strip_prefix("channel = \"")?.strip_suffix('"'))
        .unwrap();
    let numbers: Vec<_> = channel.split('.').collect();

    assert!(
        numbers.len() == 3 && numbers.iter().all(|n| n.parse::<u32>().is_ok()),
        "{channel} is not X.Y.Z"
    );
}

#[test]
fn no_workflow_asks_for_a_rust_version() {
    for (name, text) in workflows() {
        assert!(!text.contains("rust-toolchain@"), "{name}");
        assert!(!text.contains("toolchain:"), "{name}");
    }
}

/// With no name, rustup installs what `rust-toolchain.toml` says. It comes
/// first, so that nothing is built or cached with another compiler.
#[test]
fn every_job_that_runs_cargo_installs_the_toolchain_first() {
    let mut cargo_jobs = Vec::new();
    for (name, text) in workflows() {
        for (job, lines) in jobs(&text) {
            let builds = |line: &&str| line.contains("cargo ") || line.contains("tauri build");
            let Some(first_build) = lines.iter().position(builds) else {
                continue;
            };
            let install = lines
                .iter()
                .position(|line| line.trim() == "run: rustup toolchain install");
            assert!(
                install.is_some_and(|install| install < first_build),
                "job {job} of {name}"
            );
            cargo_jobs.push(job.to_owned());
        }
    }

    for job in ["rust", "tauri-shell"] {
        assert!(cargo_jobs.iter().any(|name| name == job), "{job} not found");
    }
}

#[test]
fn a_change_of_the_rust_version_checks_the_shell() {
    let workflow = repo_text(".github/workflows/ci.yml");
    let shell = filter_paths(&workflow, "shell");

    assert!(shell.contains(&"src-tauri/**"), "{shell:?}");
    assert!(shell.contains(&"rust-toolchain.toml"), "{shell:?}");
}

/// A fixed image: a moving "latest" would change what is checked with no change
/// of ours.
#[test]
fn windows_is_checked_on_a_fixed_image() {
    let workflow = repo_text(".github/workflows/ci.yml");
    let windows = jobs(&workflow)
        .into_iter()
        .find_map(|(name, lines)| (name == "windows").then_some(lines));

    assert!(
        windows.is_some_and(|lines| lines.contains(&"    runs-on: windows-2025")),
        "no windows job on windows-2025"
    );
    for (name, text) in workflows() {
        assert!(!text.contains("windows-latest"), "{name}");
    }
}

const HOOKS: &str = "src-tauri/windows/hooks.nsh";
const TEXTS: &str = "src-tauri/windows/English.nsh";
const HOOKS_TEST: &str = "src-tauri/windows/hooks-test.nsi";
const INSTALLER_CHECK: &str = "src-tauri/windows/check-installer.ps1";
const SIGNATURE_CHECK: &str = "src-tauri/windows/check-signature.ps1";

/// The two lines that guard a deletion, the same ones the installer's template
/// puts around the data.
const DELETION_CONDITIONS: [&str; 2] = [
    "${If} $DeleteAppDataCheckboxState = 1",
    "${AndIf} $UpdateMode <> 1",
];

/// The lines of one macro of `hooks.nsh`, without their indentation.
fn hook_macro<'a>(hooks: &'a str, name: &str) -> Vec<&'a str> {
    let start = format!("!macro {name}");
    hooks
        .lines()
        .map(str::trim)
        .skip_while(|line| *line != start)
        .skip(1)
        .take_while(|line| *line != "!macroend")
        .collect()
}

#[test]
fn the_installer_settings_are_exactly_ours() {
    let config = load("tauri.conf.json");

    // Every key: so no template of our own and no rule that refuses a Windows
    // version.
    assert_eq!(
        config["bundle"]["windows"]["nsis"],
        serde_json::json!({
            "installMode": "currentUser",
            "installerHooks": "windows/hooks.nsh",
            "languages": ["English"],
            "customLanguageFiles": { "English": "windows/English.nsh" }
        })
    );
}

/// The names are the ones the app's own login and key are stored under, so they
/// cannot drift apart. The development login belongs to the developer.
#[test]
fn the_hook_deletes_the_released_login_and_key_and_no_other() {
    use crate::database_key::KEY_ACCOUNT;
    use elepe_spotify::auth::{DEVELOPMENT_KEYRING_SERVICE, KEYRING_ACCOUNT, KEYRING_SERVICE};
    let hooks = repo_text(HOOKS);
    let call = format!(
        "System::Call 'advapi32::CredDeleteW(w \"{KEYRING_ACCOUNT}.{KEYRING_SERVICE}\", i 1, i 0) i .r0 ?e'"
    );

    let key = format!(
        "System::Call 'advapi32::CredDeleteW(w \"{KEY_ACCOUNT}.{KEYRING_SERVICE}\", i 1, i 0)'"
    );

    assert_eq!(hooks.matches("CredDeleteW").count(), 2);
    for call in [call, key] {
        assert!(hooks.lines().any(|line| line.trim() == call), "{call}");
    }
    assert!(!hooks.contains(DEVELOPMENT_KEYRING_SERVICE));
}

#[test]
fn both_hooks_act_only_on_a_ticked_box_outside_an_update() {
    let hooks = repo_text(HOOKS);

    for name in ["NSIS_HOOK_PREUNINSTALL", "NSIS_HOOK_POSTUNINSTALL"] {
        let lines = hook_macro(&hooks, name);
        assert!(
            lines.windows(2).any(|pair| pair == DELETION_CONDITIONS),
            "{name}: {lines:?}"
        );
    }
}

/// No is the answer when nobody chooses, and No unticks the box, so that the
/// template itself keeps everything.
#[test]
fn the_uninstaller_asks_in_the_approved_words_with_no_as_the_default() {
    let hooks = repo_text(HOOKS);
    let lines = hook_macro(&hooks, "NSIS_HOOK_PREUNINSTALL");
    let question = [
        "MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 \\",
        "\"Delete your shelf, listening history, settings and Spotify login from this computer?$\\r$\\n$\\r$\\nThis cannot be undone. Your library in Spotify does not change.$\\r$\\n$\\r$\\nChoose No to uninstall ${PRODUCTNAME} and keep them.\" \\",
        "/SD ${ELEPE_SILENT_ANSWER} IDYES elepe_delete_confirmed",
        "; No: untick the box, so that the template itself keeps everything.",
        "StrCpy $DeleteAppDataCheckboxState 0",
        "elepe_delete_confirmed:",
    ];

    assert!(
        lines.windows(question.len()).any(|part| part == question),
        "{lines:?}"
    );
    assert!(
        hooks
            .lines()
            .any(|line| line == "!define /ifndef ELEPE_SILENT_ANSWER IDNO")
    );
}

#[test]
fn a_login_that_windows_keeps_is_reported() {
    let hooks = repo_text(HOOKS);
    let lines = hook_macro(&hooks, "NSIS_HOOK_POSTUNINSTALL");

    for line in [
        "${If} $0 = 0",
        "${AndIf} $1 <> 1168",
        "\"${PRODUCTNAME} was uninstalled, but Windows did not let it delete your Spotify login.$\\r$\\n$\\r$\\nTo delete it yourself, open Credential Manager in Windows and remove spotify-refresh-token.elepe.\" \\",
        "/SD IDOK",
    ] {
        assert!(lines.contains(&line), "{line}: {lines:?}");
    }
}

/// The template says nothing when it cannot delete a file, and without the key
/// what stays could never be opened.
#[test]
fn the_hook_keeps_the_key_while_a_database_or_a_copy_is_left() {
    let hooks = repo_text(HOOKS);
    let lines = hook_macro(&hooks, "NSIS_HOOK_POSTUNINSTALL");
    let call = lines
        .iter()
        .position(|line| line.contains("database-key"))
        .expect("no deletion of the key");

    assert_eq!(
        lines[call - 3..call],
        [
            r#"${IfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\elepe.db""#,
            r#"${AndIfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\elepe.db-wal""#,
            r#"${AndIfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\backups\*.*""#,
        ]
    );
}

/// Our file replaces the packaging tool's whole one, so a name left out would be
/// an empty text on screen.
#[test]
fn the_installer_texts_are_complete_and_calm() {
    let file = repo_text(TEXTS);
    let texts: Vec<(&str, &str)> = file
        .lines()
        .map(|line| {
            line.strip_prefix("LangString ")
                .and_then(|rest| rest.split_once(" ${LANG_ENGLISH} "))
                .unwrap_or_else(|| panic!("not a text: {line}"))
        })
        .collect();
    let mut names: Vec<_> = texts.iter().map(|(name, _)| *name).collect();
    names.sort_unstable();
    names.dedup();

    assert_eq!(texts.len(), 27);
    assert_eq!(names.len(), 27, "a name is there twice");
    for (name, text) in [
        (
            "deleteAppData",
            "\"Also delete my shelf, history, settings and Spotify login\"",
        ),
        (
            "olderOrUnknownVersionInstalled",
            "\"An $R4 version of ${PRODUCTNAME} is installed. You do not need to uninstall it first. Either way, your shelf and history are kept unless you ask to delete them.\"",
        ),
        (
            "newerVersionInstalled",
            "\"A newer version of ${PRODUCTNAME} is installed. This older one may not be able to open your shelf. You do not need to uninstall first. Either way, your shelf and history are kept unless you ask to delete them.\"",
        ),
    ] {
        assert!(texts.contains(&(name, text)), "{name}");
    }
}

/// makensis and Windows would read any other letter in the machine's own code
/// page. The accent of the name comes from the installer itself.
#[test]
fn our_installer_files_are_ascii() {
    for path in [HOOKS, TEXTS, HOOKS_TEST, INSTALLER_CHECK, SIGNATURE_CHECK] {
        assert!(repo_text(path).is_ascii(), "{path}");
    }
}

/// Every release build shares the listener's login, so a script that deletes it
/// stops before it does anything else, anywhere but on a CI runner.
#[test]
fn the_installer_check_refuses_first_anywhere_but_on_a_ci_runner() {
    let script = repo_text(INSTALLER_CHECK);
    let code: Vec<_> = script
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .take(4)
        .collect();

    assert_eq!(
        code,
        [
            "if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted') {",
            "Write-Host 'Refusing to run: this check is only for a throwaway CI runner.'",
            "exit 3",
            "}",
        ]
    );
}

#[test]
fn the_hook_test_program_refuses_before_it_runs_a_hook() {
    let program = repo_text(HOOKS_TEST);
    let lines: Vec<_> = program.lines().map(str::trim).collect();
    let refusal = [
        "ReadEnvStr $0 GITHUB_ACTIONS",
        "${If} $0 != \"true\"",
        "SetErrorLevel 3",
        "Quit",
        "${EndIf}",
    ];
    let refused = lines
        .windows(refusal.len())
        .position(|part| part == refusal)
        .expect("no refusal");

    for name in ["NSIS_HOOK_PREUNINSTALL", "NSIS_HOOK_POSTUNINSTALL"] {
        let insert = format!("!insertmacro {name}");
        let inserted: Vec<_> = (0..lines.len()).filter(|&i| lines[i] == insert).collect();
        assert!(
            inserted.len() == 1 && inserted[0] > refused,
            "{name}: {inserted:?}"
        );
    }
}

/// The one workflow that a tag starts, and that may sign and draft a release.
const RELEASE: &str = "release.yml";

#[test]
fn only_the_release_workflow_uploads_and_it_leaves_a_draft() {
    for (name, text) in workflows() {
        if name != RELEASE {
            assert!(!text.contains("upload-artifact"), "{name}");
            assert!(!text.contains("gh release"), "{name}");
            assert!(!text.contains("contents: write"), "{name}");
        }
    }

    let release = repo_text(".github/workflows/release.yml");
    assert!(release.contains("\non:\n  push:\n    tags: ['v*']\n\n"));
    assert!(release.contains("\npermissions: {}\n"));
    let commands: Vec<_> = release
        .lines()
        .filter(|line| line.contains("gh release"))
        .map(str::trim)
        .collect();
    assert_eq!(
        commands,
        [
            "if gh release view \"$TAG\" > /dev/null 2>&1; then",
            "gh release create \"$TAG\" --draft --prerelease --verify-tag --title \"Elepé $VERSION\" --notes-file release/notes.md \\",
        ]
    );
    assert_eq!(release.matches("contents: write").count(), 1);
}

#[test]
fn the_installer_is_built_and_checked_on_windows() {
    let workflow = repo_text(".github/workflows/ci.yml");
    let installer = jobs(&workflow)
        .into_iter()
        .find_map(|(name, lines)| (name == "installer").then_some(lines))
        .expect("no installer job");

    for line in [
        "    runs-on: windows-2025",
        "    if: github.event_name != 'pull_request' || needs.changes.outputs.packaging == 'true'",
        "        run: ./src-tauri/windows/check-installer.ps1",
    ] {
        assert!(installer.contains(&line), "{line}");
    }
    assert!(workflow.lines().any(|line| line == "  workflow_dispatch:"));
    assert!(
        workflow
            .lines()
            .any(|line| line.trim() == "packaging: ${{ steps.filter.outputs.packaging }}")
    );
}

#[test]
fn a_change_of_the_packaging_builds_the_installer() {
    let workflow = repo_text(".github/workflows/ci.yml");
    let packaging = filter_paths(&workflow, "packaging");

    for path in [
        "src-tauri/tauri*.conf.json",
        "src-tauri/windows/**",
        "src-tauri/icons/**",
        "src-tauri/build.rs",
        "Cargo.toml",
        "Cargo.lock",
        "pnpm-lock.yaml",
        "rust-toolchain.toml",
        ".github/workflows/ci.yml",
    ] {
        assert!(packaging.contains(&path), "{path}: {packaging:?}");
    }
}

/// A third condition on the deletion of the data would leave it apart from the
/// one of the login.
#[test]
fn the_installer_check_allows_no_third_condition() {
    let script = repo_text(INSTALLER_CHECK);
    let pattern = r"'\$\{If\} \$DeleteAppDataCheckboxState = 1\s+\$\{AndIf\} \$UpdateMode <> 1(?!\s*\$\{(?:And|Or)[A-Za-z]*\})'";

    assert!(
        script.lines().any(|line| line.trim() == pattern),
        "{pattern}"
    );
}

/// The Windows job lints with these settings, so a change to them runs it.
#[test]
fn a_change_of_the_lint_settings_checks_the_shell() {
    let workflow = repo_text(".github/workflows/ci.yml");
    let shell = filter_paths(&workflow, "shell");

    assert!(shell.contains(&"clippy.toml"), "{shell:?}");
}

/// A run of `main` that a newer push cancels, or replaces while it waits, would
/// leave a change of the program unchecked: the newer one only looks at its own
/// push.
#[test]
fn only_a_newer_push_to_a_pull_request_cancels_a_run() {
    let workflow = repo_text(".github/workflows/ci.yml");

    for line in [
        "  group: ci-${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
        "  cancel-in-progress: true",
    ] {
        assert!(workflow.lines().any(|found| found == line), "{line}");
    }
}

/// A missing resource stops every build, and with a map each file gets exactly
/// the name given here, beside the program.
#[test]
fn the_notices_and_the_licence_ship_beside_the_program() {
    assert_eq!(
        load("tauri.conf.json")["bundle"]["resources"],
        serde_json::json!({
            "../THIRD-PARTY-NOTICES.txt": "THIRD-PARTY-NOTICES.txt",
            "../LICENSE": "LICENSE.txt"
        })
    );
    assert!(repo_text("LICENSE").contains("MIT License"));
}

#[test]
fn a_change_of_a_shipped_text_is_checked() {
    let workflow = repo_text(".github/workflows/ci.yml");

    for (filter, paths) in [
        (
            "shell",
            &["about.toml", "LICENSE", "THIRD-PARTY-NOTICES.txt"][..],
        ),
        ("packaging", &["LICENSE", "THIRD-PARTY-NOTICES.txt"][..]),
    ] {
        let listed = filter_paths(&workflow, filter);
        for path in paths {
            assert!(listed.contains(path), "{filter} has no {path}: {listed:?}");
        }
    }
}

#[test]
fn the_installer_check_looks_for_both_texts() {
    let script = repo_text(INSTALLER_CHECK);
    let lines: Vec<_> = script.lines().map(str::trim).collect();

    assert!(
        lines.contains(
            &"foreach ($name in 'elepe.exe', 'uninstall.exe', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt') {"
        ),
        "the two texts are not looked for"
    );
    assert!(
        script.contains("Get-FileHash -LiteralPath (Join-Path $repo 'LICENSE')"),
        "LICENSE.txt is not compared with LICENSE"
    );
}

/// The settings of a release build, used with `--config`. No other build reads
/// them.
const RELEASE_OVERLAY: &str = "tauri.release.conf.json";

/// Signed update files need the signing key, so only the release overlay asks
/// for them: every other build works with no key at all.
#[test]
fn only_the_release_overlay_asks_for_signed_update_files() {
    assert_eq!(
        load(RELEASE_OVERLAY),
        serde_json::json!({ "bundle": { "createUpdaterArtifacts": true } })
    );
    let configs = tauri_configs();
    assert!(configs.iter().any(|name| name == RELEASE_OVERLAY));
    for name in configs.iter().filter(|name| *name != RELEASE_OVERLAY) {
        assert_eq!(
            load(name)["bundle"].get("createUpdaterArtifacts"),
            None,
            "{name}"
        );
    }
}

/// The one address every installed copy asks. It can never change once a
/// version is published.
const RELEASE_ADDRESS: &str = "https://github.com/x8ar/elepe/releases/latest/download/latest.json";

/// A file of `tests/fixtures`, byte for byte. All of them are public.
fn fixture(name: &str) -> String {
    repo_text(&format!("src-tauri/tests/fixtures/{name}"))
}

/// The public half of the release key, as the tool wrote it.
const RELEASE_KEY: &str = "release-key.pub";

/// Whether the updater section of `config` is exactly ours. Nothing else may be
/// in it, so that no setting that relaxes the transport or the signature check,
/// or allows a lower version, can be there, whatever its name.
fn trusts_only_ours(config: &Value) -> bool {
    config["plugins"]["updater"]
        == serde_json::json!({
            "endpoints": [RELEASE_ADDRESS],
            "pubkey": fixture(RELEASE_KEY),
            "requireSignedVersion": true,
            "windows": { "installMode": "passive" },
        })
}

#[test]
fn the_settings_trust_the_release_address_and_key_and_nothing_else() {
    let config = load("tauri.conf.json");

    assert!(
        trusts_only_ours(&config),
        "{:?}",
        config["plugins"]["updater"]
    );
}

/// The check above is worth what it refuses: each copy of the settings here
/// differs from the committed one in one way.
#[test]
fn any_other_updater_section_is_refused() {
    let config = load("tauri.conf.json");
    assert!(trusts_only_ours(&config), "nothing to alter");
    let altered = |alter: &dyn Fn(&mut serde_json::Map<String, Value>)| {
        let mut copy = config.clone();
        alter(copy["plugins"]["updater"].as_object_mut().unwrap());
        copy
    };
    let set = |key: &str, value: Value| {
        altered(&|section| {
            section.insert(key.to_owned(), value.clone());
        })
    };
    let without = |key: &str| {
        altered(&|section| {
            section.remove(key);
        })
    };
    let other_key = fixture(RELEASE_KEY).replacen('R', "S", 1);
    assert_ne!(other_key, fixture(RELEASE_KEY));
    let cases = [
        ("another key", set("pubkey", other_key.into())),
        ("an empty key", set("pubkey", "".into())),
        ("no key", without("pubkey")),
        (
            "another address",
            set(
                "endpoints",
                serde_json::json!(["https://example.invalid/l"]),
            ),
        ),
        (
            "a second address",
            set(
                "endpoints",
                serde_json::json!([RELEASE_ADDRESS, "https://example.invalid/l"]),
            ),
        ),
        ("no address", without("endpoints")),
        ("strict off", set("requireSignedVersion", false.into())),
        ("strict absent", without("requireSignedVersion")),
        (
            "another install mode",
            set("windows", serde_json::json!({ "installMode": "quiet" })),
        ),
        ("no install mode", without("windows")),
        (
            "arguments for the installer",
            set(
                "windows",
                serde_json::json!({ "installMode": "passive", "installerArgs": ["/X"] }),
            ),
        ),
        (
            "plain HTTP",
            set("dangerousInsecureTransportProtocol", true.into()),
        ),
        (
            "any certificate",
            set("dangerousAcceptInvalidCerts", true.into()),
        ),
        (
            "any host name",
            set("dangerousAcceptInvalidHostnames", true.into()),
        ),
        ("lower versions", set("allowDowngrades", true.into())),
        ("another spelling", set("allow-downgrades", true.into())),
        ("a key of no one", set("somethingNew", false.into())),
    ];
    for (case, copy) in cases {
        assert!(!trusts_only_ours(&copy), "{case}");
    }
}

/// `--config` and the files of one system are merged over the base one, so no
/// other committed config may say anything about updates.
#[test]
fn only_the_base_settings_hold_the_updater_section_and_the_key() {
    let configs = tauri_configs();
    assert!(configs.iter().any(|name| name == "tauri.conf.json"));
    for name in configs.iter().filter(|name| *name != "tauri.conf.json") {
        let config = load(name);
        assert_eq!(config["plugins"].get("updater"), None, "{name}");
        assert!(!config.to_string().contains("pubkey"), "{name} holds a key");
    }
}

/// A key that the maintainer's copies cannot sign for would leave every
/// installed copy without updates. The maintainer signed a small text with the
/// real key; this checks it with the key in the settings, as the plugin checks
/// a file. A placeholder, a throwaway or a mistyped key cannot pass.
#[test]
fn the_key_in_the_settings_is_the_one_the_maintainer_signs_with() {
    let text = |encoded: &str| String::from_utf8(STANDARD.decode(encoded).unwrap()).unwrap();
    let config = load("tauri.conf.json");
    let key = config["plugins"]["updater"]["pubkey"].as_str().unwrap();
    let key = PublicKey::decode(&text(key)).unwrap();
    let signature = Signature::decode(&text(&fixture("release-key-check.txt.sig"))).unwrap();
    let signed = fixture("release-key-check.txt");

    key.verify(signed.as_bytes(), &signature, true).unwrap();

    // The check can fail, and the public signature can never be offered as an
    // update: a copy that asks for signed versions refuses one without.
    assert!(
        key.verify(format!("{signed}.").as_bytes(), &signature, true)
            .is_err()
    );
    assert!(!signature.trusted_comment().contains("version:"));
}

/// Reads the signature of a made-up file with `check-signature.ps1`, in the
/// Windows PowerShell that every Windows has.
#[cfg(windows)]
mod signature_check {
    use std::process::{Command, Output};

    use base64::Engine;

    /// The version of the root `Cargo.toml`, which this crate inherits.
    const VERSION: &str = env!("CARGO_PKG_VERSION");

    /// A signature file as the Tauri CLI writes it: the base64 of the four
    /// lines of minisign, with this trusted comment and no real signature.
    fn signature(trusted_comment: &str) -> String {
        let text = format!(
            "untrusted comment: signature from tauri secret key\n\
             made-up signature\n\
             trusted comment: {trusted_comment}\n\
             made-up global signature\n"
        );
        base64::engine::general_purpose::STANDARD.encode(text)
    }

    fn comment(version: &str) -> String {
        format!("timestamp:1\tfile:Elep\u{e9}_{VERSION}_x64-setup.exe\tversion:{version}")
    }

    /// Runs the script on a folder with these signature files.
    fn check(files: &[&str]) -> Output {
        let folder = tempfile::tempdir().unwrap();
        for (number, content) in files.iter().enumerate() {
            std::fs::write(folder.path().join(format!("{number}.exe.sig")), content).unwrap();
        }
        let script =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("windows/check-signature.ps1");
        Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
            ])
            .arg("-File")
            .arg(script)
            .arg("-Folder")
            .arg(folder.path())
            // Started from PowerShell 7, its module path breaks the older one.
            .env_remove("PSModulePath")
            .output()
            .unwrap()
    }

    #[track_caller]
    fn assert_fails(files: &[&str], says: &str) {
        let output = check(files);
        let text = String::from_utf8_lossy(&output.stdout);
        assert_eq!(output.status.code(), Some(1), "{text}");
        assert!(text.contains(says), "{says}: {text}");
    }

    #[test]
    fn the_version_of_the_workspace_passes() {
        let output = check(&[&signature(&comment(VERSION))]);

        let text = String::from_utf8_lossy(&output.stdout);
        let errors = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(0), "{text}{errors}");
        assert!(text.contains(&format!("version:{VERSION}")), "{text}");
    }

    #[test]
    fn a_signature_without_a_version_fails() {
        let bare = "timestamp:1\tfile:setup.exe";

        assert_fails(&[&signature(bare)], "holds no version");
    }

    #[test]
    fn another_version_fails() {
        for other in ["0.0.1", &format!("{VERSION}0"), &format!("{VERSION}-rc.1")] {
            assert_fails(&[&signature(&comment(other))], "another version");
        }
    }

    #[test]
    fn a_file_that_does_not_decode_fails() {
        for content in ["not base64 at all", "", "aGVsbG8="] {
            assert_fails(&[content], "cannot be read");
        }
    }

    #[test]
    fn there_must_be_exactly_one_signature_file() {
        let good = signature(&comment(VERSION));

        assert_fails(&[], "expected one signature file");
        assert_fails(&[&good, &good], "expected one signature file");
    }
}

/// The lines of the `installer` job, without their indentation.
fn installer_job() -> Vec<String> {
    let workflow = workflows()
        .into_iter()
        .find_map(|(name, text)| (name == "ci.yml").then_some(text))
        .unwrap();
    jobs(&workflow)
        .into_iter()
        .find_map(|(name, lines)| (name == "installer").then_some(lines))
        .expect("no installer job")
        .into_iter()
        .map(|line| line.trim().to_owned())
        .collect()
}

/// The place of the one line that holds `part`.
#[track_caller]
fn only_line(lines: &[String], part: &str) -> usize {
    let found: Vec<_> = (0..lines.len())
        .filter(|&i| lines[i].contains(part))
        .collect();
    assert_eq!(found.len(), 1, "{part}: {found:?}");
    found[0]
}

const SIGNED_BUILD: &str = "tauri build --ci --config src-tauri/tauri.release.conf.json";
const SECOND_BUILD: &str = "tauri build --ci --config \"$second/version.conf.json\" -- --locked";

/// Its version is given on the runner, since no committed setting holds one. The
/// first installer is moved aside, so that each folder holds one.
#[test]
fn the_installer_job_builds_a_second_installer_of_a_higher_version() {
    let job = installer_job();

    let first = only_line(&job, SIGNED_BUILD);
    let aside = only_line(
        &job,
        "mv target/release/bundle/nsis \"$RUNNER_TEMP/elepe-first-installer\"",
    );
    let folder = only_line(&job, "second=\"$RUNNER_TEMP/elepe-second-version\"");
    let file = only_line(
        &job,
        "printf '{\"version\":\"999.0.0\"}\\n' > \"$second/version.conf.json\"",
    );
    let second = only_line(&job, SECOND_BUILD);
    let check = only_line(&job, "run: ./src-tauri/windows/check-installer.ps1");

    assert!(first < aside && aside < second, "not kept aside in time");
    assert!(folder < file && file < second);
    assert!(second < check);
}

/// Every file of the listener, and the login, before an installer of a higher
/// version runs as an update runs it, and each of them unchanged after it.
#[test]
fn the_installer_check_keeps_the_listeners_files_over_a_higher_version() {
    let script = repo_text(INSTALLER_CHECK);
    let lines: Vec<_> = script.lines().map(str::trim).collect();

    for name in [
        "marker.txt",
        crate::preferences::FILE_NAME,
        crate::update::file::FILE_NAME,
        crate::client_id::FILE_NAME,
        crate::storage::DATABASE_FILE,
        "logs/elepe.log",
        "backups/elepe-schema-1-0Z.db",
    ] {
        assert!(
            script.contains(&format!("'{name}'")),
            "{name} is not planted"
        );
    }
    for part in [
        "Join-Path $env:RUNNER_TEMP 'elepe-first-installer'",
        "Join-Path $env:RUNNER_TEMP 'elepe-second-version/version.conf.json'",
        "[semver]$secondVersion -gt [semver]$version",
        "Invoke-Program $secondInstaller @('/P', '/UPDATE')",
    ] {
        assert!(script.contains(part), "{part}");
    }
    let update = lines
        .iter()
        .position(|line| line.contains("Invoke-Program $secondInstaller"))
        .unwrap();
    for line in [
        "Assert-Version $secondVersion $step",
        "Assert-Unchanged $step",
    ] {
        assert!(lines[update..].contains(&line), "{line}");
    }
    let unchanged = script_function(&script, "Assert-Unchanged");
    assert!(
        unchanged.iter().any(|line| line.contains("Get-FileHash"))
            && unchanged.contains(&"Assert-Kept $After"),
        "{unchanged:?}"
    );
    // The program's own version: the registry is written even if it was kept.
    let version = script_function(&script, "Assert-Version");
    assert!(
        version
            .iter()
            .any(|line| line.contains("VersionInfo.ProductVersion")),
        "{version:?}"
    );
}

/// A started release copy would open the shelf and contact the real address.
#[test]
fn the_installer_check_never_starts_the_program() {
    let script = repo_text(INSTALLER_CHECK);

    assert!(!script.contains("'/R'"), "asks to reopen");
    assert!(!script.contains("Start-Process"));
    for line in script
        .lines()
        .filter(|line| line.contains("Invoke-Program"))
    {
        assert!(!line.contains("elepe.exe"), "{line}");
    }
}

/// The key that signs in CI is made for the run and thrown away with it. Its
/// password is masked before it is used, and lives in one step only.
#[test]
fn the_installer_is_signed_with_a_key_made_for_the_run_and_deleted() {
    let job = installer_job();

    let random = only_line(&job, "password=$(openssl rand -hex 32)");
    assert_eq!(job[random + 1], "echo \"::add-mask::$password\"");
    let folder = only_line(&job, "keys=\"$RUNNER_TEMP/elepe-throwaway-key\"");
    let generate = only_line(&job, "tauri signer generate");
    assert_eq!(
        job[generate],
        "pnpm tauri signer generate --ci -p \"$password\" -w \"$keys/key\" >/dev/null 2>&1"
    );
    // The signed build: it takes the release overlay and the throwaway public key.
    let build = only_line(&job, SIGNED_BUILD);
    assert_eq!(
        job[build],
        "pnpm tauri build --ci --config src-tauri/tauri.release.conf.json --config \"$keys/public.conf.json\" -- --locked"
    );
    assert_eq!(
        job[build - 2..build],
        [
            "TAURI_SIGNING_PRIVATE_KEY=\"$keys/key\" \\",
            "TAURI_SIGNING_PRIVATE_KEY_PASSWORD=\"$password\" \\",
        ]
    );
    assert!(folder < generate && random < generate && generate < build);
    // One step: from the password to the build no other one starts.
    assert!(
        !job[random..build].iter().any(|line| line.starts_with("- ")),
        "the password leaves its step"
    );
    for line in &job {
        assert!(!line.contains("GITHUB_ENV"), "{line}");
        assert!(!line.contains("GITHUB_OUTPUT"), "{line}");
    }

    let delete = only_line(&job, "run: rm -rf \"$RUNNER_TEMP/elepe-throwaway-key\"");
    assert_eq!(
        job[delete - 3..delete],
        [
            "- name: Delete the throwaway key",
            "if: always()",
            "shell: bash"
        ]
    );
    assert!(only_line(&job, SECOND_BUILD) < delete);
}

#[test]
fn the_installer_job_checks_the_signed_version() {
    let job = installer_job();

    let check = only_line(&job, "check-signature.ps1");
    assert_eq!(
        job[check],
        "run: ./src-tauri/windows/check-signature.ps1 -Folder \"$env:RUNNER_TEMP/elepe-first-installer\""
    );
    assert!(only_line(&job, SIGNED_BUILD) < check);
}

/// The release key is never in CI. Only the job that signs a release reads it,
/// in the environment that the maintainer approves, and it builds nothing.
#[test]
fn only_the_job_that_signs_a_release_reads_the_key() {
    for (name, text) in workflows() {
        if name != RELEASE {
            assert!(!text.contains("secrets"), "{name}");
            continue;
        }
        for (job, lines) in jobs(&text) {
            let secrets: Vec<_> = lines
                .iter()
                .filter(|line| line.contains("secrets"))
                .map(|line| line.trim())
                .collect();
            if job != "sign" {
                assert!(secrets.is_empty(), "{job}: {secrets:?}");
                continue;
            }
            assert_eq!(
                secrets,
                [
                    "TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}",
                    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}",
                ]
            );
            assert!(lines.contains(&"    environment: release"));
            assert!(
                !lines
                    .iter()
                    .any(|line| line.contains("build") && !line.contains("needs:"))
            );
        }
        // None outside the jobs either.
        assert_eq!(text.matches("secrets").count(), 2);
    }
}

/// The lines of one function of a script, without their indentation, up to the
/// brace that closes it.
fn script_function<'a>(script: &'a str, name: &str) -> Vec<&'a str> {
    let start = format!("function {name}");
    script
        .lines()
        .skip_while(|line| !line.starts_with(&start))
        .skip(1)
        .take_while(|line| *line != "}")
        .map(str::trim)
        .collect()
}

/// An update always says `/UPDATE`. Without it, a passive install over the same
/// version runs the old uninstaller, which no update does.
#[test]
fn the_installer_check_installs_over_the_way_an_update_does() {
    let script = repo_text(INSTALLER_CHECK);
    let lines: Vec<_> = script.lines().map(str::trim).collect();

    for line in [
        "foreach ($mode in @{ Flag = '/S'; Over = @('/S') }, @{ Flag = '/P'; Over = @('/P', '/UPDATE') }) {",
        "@{ Name = \"install $($mode.Over) over it\"; Arguments = $mode.Over }",
    ] {
        assert!(lines.contains(&line), "{line}");
    }
}

/// A box that nobody can close must fail the run soon, and say what it was.
#[test]
fn a_program_that_does_not_end_is_described_before_it_is_stopped() {
    let script = repo_text(INSTALLER_CHECK);
    assert!(
        script
            .lines()
            .any(|line| line == "$processLimitMs = 90 * 1000"),
        "another limit"
    );

    let run = script_function(&script, "Invoke-Program");
    let place = |part: &str| {
        run.iter()
            .position(|line| line.contains(part))
            .unwrap_or_else(|| panic!("no {part}: {run:?}"))
    };
    let described = place("Write-Stuck $process.Id");
    assert!(place("WaitForExit($processLimitMs)") < described);
    assert!(described < place("$process.Kill($true)"));
    assert!(place("$process.Kill($true)") < place("did not end in time"));

    // The uninstaller goes on in a copy, which has a limit of its own.
    let wait = script_function(&script, "Wait-Uninstalled");
    assert!(
        wait.iter().any(|line| line.starts_with("Write-Stuck ")),
        "{wait:?}"
    );
}

/// Describing what is stuck reads names and window texts only, and nothing in it
/// may take the place of the failure it describes.
#[test]
fn describing_a_stuck_program_never_hides_the_failure() {
    let script = repo_text(INSTALLER_CHECK);
    let body = script_function(&script, "Write-Stuck");

    assert_eq!(body.first(), Some(&"try {"), "{body:?}");
    assert!(
        body.iter().any(|line| line.starts_with("catch {")),
        "{body:?}"
    );
    assert!(
        !body.iter().any(|line| line.contains("CommandLine")),
        "{body:?}"
    );
    // Compiled on every run, so that it cannot break unseen until a hang.
    assert!(
        script.lines().any(|line| line.starts_with("Add-Type ")),
        "the window reader is not compiled at the start"
    );
}

/// A check that cannot fail proves nothing, so the run takes a planted file
/// away, rewrites it and asks for the old number, and each must be refused.
#[test]
fn the_installer_check_proves_that_its_update_checks_can_fail() {
    let script = repo_text(INSTALLER_CHECK);
    let lines: Vec<_> = script.lines().map(str::trim).collect();
    let after_update = lines
        .iter()
        .position(|line| line.contains("Invoke-Program $secondInstaller"))
        .unwrap();
    let after = &lines[after_update..];

    for line in [
        "Remove-Item -LiteralPath $file",
        "Assert-Refused { Assert-Unchanged 'a removal' } '*preferences.json is gone*'",
        "Set-Content -LiteralPath $file -Value 'rewritten'",
        "Assert-Refused { Assert-Unchanged 'a rewrite' } '*preferences.json changed*'",
        "Assert-Refused { Assert-Version $version 'the update' } \"the program is version $secondVersion, not $version*\"",
    ] {
        assert!(after.contains(&line), "{line}");
    }
    // Only the expected failure counts: any other one is a failure of its own.
    let refused = script_function(&script, "Assert-Refused");
    assert!(
        refused.contains(
            &"Assert-That ($said -clike $Expected) \"the check said '$said', not '$Expected'\""
        ),
        "{refused:?}"
    );
}
