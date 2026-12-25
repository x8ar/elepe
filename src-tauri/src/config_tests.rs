//! Guards the window, security, version and bundle settings that the specs rely
//! on.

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
            "allow-auth-login",
            "allow-auth-logout",
            "allow-auth-status",
            "allow-history-albums",
            "allow-history-recent",
            "allow-log-folder-open",
            "allow-preferences-get",
            "allow-preferences-set",
            "allow-shelf-list",
            "allow-shelf-sync",
            "allow-turntable-choose-side",
            "allow-turntable-choose-track",
            "allow-turntable-drop-needle",
            "allow-turntable-eject",
            "allow-turntable-flip",
            "allow-turntable-lift-needle",
            "allow-turntable-load",
            "allow-turntable-state",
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
    // The opener plugin is used from Rust only; granting its permissions
    // would let the page open arbitrary URLs.
    assert!(
        granted_permissions()
            .iter()
            .all(|p| !p.starts_with("opener:")),
        "{:?}",
        granted_permissions()
    );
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
    assert_eq!(bundle["copyright"], "Copyright (c) 2026 x8ar");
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
