# Apply progress: local-log

Mode: Strict TDD. Delivery: stacked PRs to main. This record covers PR 0 (Phase 0), Phase 1, which is split in three PRs (1a, 1b and 1c), slices 2a, 2b, 2c and 2d of Phase 2, and Phases 3 to 6.

## Status

| Task | State |
|---|---|
| 0.1 Lock upgrade | Done |
| 0.2 Rechecks | Done: all three confirmed. One other premise changed, see "Finding for Phase 5" |
| 0.3 Gates, line count, commit | Done |
| 0.4 USER: procedure A | Done by the maintainer, see "0.4 Live check of the window" |
| 0.5 USER: push, PR 0, merge | Done: #101, merged 2026-12-21 |
| 1.1, 1.3, 1.9 Slice 1a, rejected refresh | Done, see "Slice 1a" |
| 1.11, 1.2, 1.12, 1.13 Slice 1b, login and logout wait | Done, see "Slice 1b" |
| 1.4, 1.5, 1.6 Slice 1c, single instance | Done, see "Slice 1c" |
| 1.7, 1.8, 1.10, 1.14, 1.15 USER | Done: see `tasks.md` |
| 2.1, 2.2, 2.9 Slice 2a, safe codes | Done, see "Slice 2a" |
| 2.10 USER: push, PR 2a, merge | Done: #146 |
| 2.3, 2.11, 2.4, 2.12 Slice 2b, safe lines | Done, see "Slice 2b" |
| 2.13 USER: push, PR 2b, merge | Done: #147 and #148. The maintainer accepted the size with the PRs |
| 2.5, 2.14, 2.6, 2.15 Slice 2c, new lines of login and client | Done, see "Slice 2c" |
| 2.16 USER: push, PR 2c, merge | Done: #149 and #150 |
| 2.17, 2.18, 2.19, 2.20, 2.7 Slice 2d, new lines of shell and player | Done, see "Slice 2d" |
| 2.8 USER: push, PR 2d, merge | Done: #151 and #152 |
| 3.1 to 3.5 Phase 3, field rules, layer, leak test | Done, see "Phase 3" |
| 3.6 USER: push, PR 3, merge | Done: #153 and #154. The maintainer accepted the size with the PRs |
| 4.1 to 4.6 Phase 4, writer, log turned on, docs | Done, see "Phase 4" |
| 4.7, 4.8 USER: procedure C; push, PR 4, merge | Done: #155 and #156. The maintainer accepted the size with the PRs |
| 5.1 to 5.6 Phase 5, panic hook and start failure box | Done, see "Phase 5" |
| 5.7, 5.8, 5.9 USER: procedures D and E; push, PR 5, merge | Done: #157 and #158. The maintainer accepted the size with the PRs |
| 6.1 to 6.5b Phase 6, the Settings key | Done, see "Phase 6" |
| 6.6, 6.7 USER: procedure F; push, PR 6, merge | Done: #159 and #160 |
| 7.1 USER: a day of use | Done, see "Procedure G, result" |
| 7.2 Gates and sdd-verify | Done, see `verify-report.md` |
| 7.3 Archive; 7.4 USER: push, PR, merge | Open |

## 0.1 Moved crates

Command: `cargo update -p tauri --precise 2.12.1`. It moved 62 names. One correction by hand followed (see "Pinned back"). `cargo metadata --locked` accepts the result and cargo does not rewrite it. No `Cargo.toml` changed.

| Crate | Old | New | Why it moved |
|---|---|---|---|
| tauri | 2.11.6 | 2.12.1 | The requested upgrade |
| tauri-runtime | 2.11.3 | 2.12.1 | tauri needs `~2.12.1` |
| tauri-runtime-wry | 2.11.4 | 2.12.1 | tauri needs `~2.12.1` |
| tauri-macros | 2.6.3 | 2.7.2 | tauri needs `~2.7.1` |
| tauri-codegen | 2.6.3 | 2.7.2 | tauri-macros needs `~2.7.2` |
| tauri-build | 2.6.3 | 2.7.2 | tauri needs `^2.7.1`. 2.7.1 would also satisfy it; the newest patch of that line was kept |
| tauri-utils | 2.9.3 | 2.10.1 | tauri needs `~2.10.1` |
| wry | 0.55.1 | 0.57.4 | tauri-runtime-wry needs `0.57` |
| tao | 0.35.3 | 0.37.3 | tauri-runtime-wry needs `0.37` |
| muda | 0.19.3 | 0.20.0 | tauri and tray-icon need `0.20` |
| tray-icon | 0.24.2 | 0.25.1 | tauri needs `0.25` (not built: the feature is off) |
| window-vibrancy | 0.6.0 | 0.8.1 | tauri needs `0.8.1` |
| keyboard-types | 0.7.0 | 0.8.3 | muda needs `0.8` |
| webview2-com, webview2-com-sys | 0.38.2 | 0.39.1 | tauri, the runtime and wry need `0.39` |
| windows | 0.61.3 | adds 0.62.2 | The new Tauri family needs `0.62`; the opener plugin stays on 0.61.3 |
| windows-collections, windows-future, windows-numerics, windows-threading | 0.2.0, 0.2.1, 0.2.0, 0.1.0 | add 0.3.2, 0.3.2, 0.3.1, 0.2.1 | Parts of `windows` 0.62 |
| windows-sys | 0.59.0 | removed (0.59 only) | No crate in the new graph needs it |
| dirs | 6.0.0 | 7.0.0 | tauri, tauri-build, tray-icon and wry need 7 |
| ndk-context | none | 0.1.1 | New in tao 0.37.3 |
| cargo_toml | 0.22.3 | 1.0.1 | tauri-build needs `1.0` |
| toml, toml_datetime | 0.9.12, 0.7.5 | removed (those versions) | The old `cargo_toml` family used them; 1.x versions already in the lock serve |
| json-patch | 3.0.1 | 4.2.0 | tauri-utils, tauri-build and tauri-codegen need 4 |
| jsonptr | 0.6.3 | 0.7.1 | json-patch 4.2.0 |
| brotli | 8.0.4 | 9.1.6 | tauri-utils and tauri-codegen need 9 |
| brotli-decompressor | 5.0.3 | 6.4.2 | brotli 9 |
| alloc-no-stdlib, alloc-stdlib | 2.0.4, 0.2.4 | 3.0.0, 0.3.0 | brotli 9 |
| urlpattern | 0.3.0 | 0.6.0 | tauri-utils needs `0.6` |
| unic-char-property, unic-char-range, unic-common, unic-ucd-ident, unic-ucd-version | 0.9.0 | removed | urlpattern 0.6.0 no longer needs them |
| infer | 0.19.0 | 0.22.0 | tauri-utils needs `0.22` |
| cfb | 0.7.3 | 0.14.0 | infer 0.22.0 |
| ctor | 0.8.0 | 1.0.15 | tauri-utils needs `1.0` |
| link-section | none | 0.19.5 | ctor 1.0.15 |
| ctor-proc-macro, dtor, dtor-proc-macro | 0.0.7, 0.3.0, 0.0.6 | removed | ctor 1.0.15 no longer needs them |
| dom_query | 0.27.0 | 0.28.0 and 0.30.1 | tauri-utils needs 0.28, wry needs 0.30 |
| html5ever | 0.38.0 | 0.39.0 and 0.40.1 | One for each dom_query |
| markup5ever | 0.38.0 | 0.39.0 and 0.40.0 | One for each html5ever |
| selectors | 0.36.1 | 0.38.0 and 0.41.0 | One for each dom_query |
| cssparser | 0.36.0 | 0.37.0 and 0.38.0 | One for each dom_query |
| cssparser-macros | 0.6.1 | 0.7.1 | cssparser 0.37 and 0.38 |
| servo_arc | 0.4.3 | adds 0.5.0 | selectors 0.41.0 |
| bit-set, bit-vec | 0.8.0 | add 0.11.1, 0.10.2 | dom_query 0.30.1 |
| phf, phf_codegen, phf_generator, phf_macros, phf_shared | 0.13.1 | add 0.14.0 | cssparser 0.38.0 and the newer web_atoms |
| web_atoms, string_cache, string_cache_codegen | 0.2.6, 0.9.0, 0.6.1 | add 0.3.0, 0.11.0, 0.11.2 | markup5ever 0.40.0 |

### Pinned back

The update also re-pointed 11 unchanged crates from `windows-sys` 0.61.2 to 0.60.2, with no requirement behind it: dirs-sys, errno, nu-ansi-term, quinn-udp, rustix, rustls-platform-verifier, socket2, tempfile, uds_windows, winapi-util, winreg. Those 11 entries were set back to 0.61.2 in `Cargo.lock`.

Other edge changes are cargo writing a version beside a name that now has two versions, and `objc2-app-kit` gaining `objc2-quartz-core` (macOS only).

### Duplicates, licences, Rust version

- Names with two versions that had one before (21): bit-set, bit-vec, cssparser, dom_query, html5ever, markup5ever, phf, phf_codegen, phf_generator, phf_macros, phf_shared, selectors, servo_arc, string_cache, string_cache_codegen, web_atoms, windows, windows-collections, windows-future, windows-numerics, windows-threading.
- Some duplicates ended: tauri-utils, `toml` 0.9, `toml_datetime` 0.7, `windows-sys` 0.59 and the `windows-targets` 0.52 family.
- Licences of the new packages: MIT, Apache-2.0, BSD-3-Clause and MPL-2.0 (cssparser and selectors, which were already in the lock under the same licence). No problem found.
- Highest `rust-version` among the new packages: 1.90 (the Tauri family, muda, tray-icon). The workspace has 1.95.

## 0.2 Rechecks against the 2.12.1 source

Paths are inside the cargo registry.

### 1. Plugins start in registration order inside build: confirmed

- `tauri-2.12.1/src/app.rs:1971-1972`: `Builder::plugin_boxed` calls `PluginStore::register`.
- `tauri-2.12.1/src/plugin.rs:881-886`: `register` drops a plugin of the same name and pushes to a `Vec`.
- `tauri-2.12.1/src/plugin.rs:907-916`: `initialize_all` iterates that `Vec` in order and stops at the first error.
- `tauri-2.12.1/src/app.rs:2607`, inside `build` (starts at 2408), calls `initialize_plugins` (`src/manager/mod.rs:473-478`).
- Core plugins are initialized just before (`app.rs:2552`, `2581`). Our `setup` and the windows come later, on the Ready event (`app.rs:1442-1443`, `2688-2698`).

### 2. The public webview version function: confirmed

- `tauri-2.12.1/src/lib.rs:207-209`: `pub use tauri_runtime_wry::webview_version;` under the `wry` feature.
- `tauri-runtime-wry-2.12.1/src/lib.rs:99`: `pub use wry::webview_version;`.
- `wry-0.57.4/src/lib.rs:2342-2343` and `src/webview2/mod.rs:2067-2070`: it calls `GetAvailableCoreWebView2BrowserVersionString`.
- The runtime decides "installed" with the same function: `tauri-runtime-wry-2.12.1/src/lib.rs:2783`.

### 3. Size of a window that was never created returns an error: confirmed

- `tauri-runtime-wry-2.12.1/src/lib.rs:1874-1875`: `inner_size` is a `window_getter!`.
- `lib.rs:195-210`: the getter sends the message, then `rx.recv()` maps a closed channel to `FailedToReceiveMessage`.
- `lib.rs:263-274`: on the main thread the message is handled at once.
- `lib.rs:3214-3234` and `3257-3258`: the size is sent only when the window is in the store. Otherwise the message and its sender are dropped, so the channel closes.

### Finding for Phase 5: `build()` now reports a failed window

Not one of the three marked points, but `design.md` says in "Corrections to the proposal" that `build()` can return `Ok` for a window that was never created. That was true in 2.11.4 (`tauri-runtime-wry` `lib.rs:4077-4084`, the error is only logged). It is not true in 2.12.1:

- `tauri-runtime-wry-2.12.1/src/lib.rs:319-335`: `create_window` now waits for the result and returns the error.
- `lib.rs:3980-3990`: the event loop sends `Ok` or `Err` back.
- `lib.rs:4534-4538` and `4601-4614`: window and webview errors both reach that result.

What it means:

- The design of section 7 still works. Step 3 (`build()`) now catches the failure, and step 4 becomes a second check.
- `"create": false` is still needed. With `true`, the error leaves Tauri's `setup` (`app.rs:2691-2692`) and Tauri panics (`app.rs:1443-1444`). So today a failed window now ends in a panic where 2.11.6 left a running process with no window.
- To decide before Phase 5: whether to keep step 4, and to correct the text of `design.md`.

## Behaviour changes in 2.12 near our code

- Window creation errors, above. No source change in this PR.
- New opt-in config `app.appDirectoriesOverride` (`tauri-2.12.1/src/path/mod.rs:397-413`). We do not set it, so `app_local_data_dir` (`src-tauri/src/identity.rs:59`) resolves as before (`src/path/desktop.rs:265-270`).
- `dirs` 6 to 7: on Windows only `preference_dir` changed (`src/win.rs:13`). We do not use it. `design.md` procedure E still names `dirs` 6.0.0.
- Line numbers cited in `design.md` moved: `webview_version` is now `lib.rs:209`, Tauri's setup panic `app.rs:1444`, the WebView2 box `tauri-runtime-wry` `lib.rs:4678-4693`.
- No deprecation or other compiler warning in our code (`clippy -D warnings` passes).
- Window behaviour under tao 0.37 and wry 0.57 is not covered by tests: procedure A (task 0.4) checks it.

## TDD cycle evidence

This phase adds no behaviour, so no test was written. The existing suite is the safety net.

| Task | Test file | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 0.1 | existing suite | 860 passed, 0 failed, 1 ignored before | N/A: lock only | 860 passed, 0 failed, 1 ignored after, same test names | N/A | N/A |
| 0.2 | N/A: source reading | N/A | N/A | N/A | N/A | N/A |
| 0.3 | existing suite | as 0.1 | N/A | all gates pass | N/A | N/A |

## Gates

Run one after another, debug profile, with a shared target folder. `--locked` was added to the cargo commands.

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass, no warnings |
| `cargo test --workspace` | Pass: 860 passed, 0 failed, 1 ignored, 25 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `ui` commands | Not run: `ui/` did not change. `pnpm install --frozen-lockfile` and `pnpm -C ui build` ran once to feed the Tauri crate |

Line count without `openspec/`, `Cargo.lock` and generated files: 0. `Cargo.lock` itself: 372 added, 226 removed.

## Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test --workspace`: exit 0, 860 passed, 0 failed, 1 ignored |
| Runtime harness | Procedure A, pending (USER, task 0.4). The app was not started |
| Rollback boundary | `Cargo.lock`; only before PR 1 |

## 0.4 Live check of the window (2026-12-21)

The maintainer used the development copy with Tauri 2.12.1 beside the release copy with 2.11.6 and reported that everything is fine, except one detail: the dark, square corners.

**The corners are not new.** The area outside the stepped corners is `ink` in both copies. The `body` background in `ui/src/styles/base.css` fills it since 2026-10-10, while the brand guide says it is transparent. The maintainer chose to fix it in a separate change after this PR.

**Solved later the same day: the exit below was caused by the test tool, not by Elepé.** The tool asked "the main window" of the process to close, and .NET sometimes picks tao's internal "Tao Thread Event Target" window, which is also marked visible. Closing that window breaks the event loop: the real window still goes away on the next close, but the process stays. Reproduced on purpose with both versions, 2.11.6 and 2.12.1; closing only the real window always ended the process. A person cannot reach that window. Two things to keep in mind: live checks must send the close to the window of class "Tauri Window", and a program that sends a close message to every window of the process (such as `taskkill` without `/F`) may leave it running. The text below is kept as it was written.

**One exit that did not finish, cause unknown.** After the maintainer's session, the copy got a close request. Its window went away, but the process kept running with no window and no CPU use, and it was ended by force. It was seen once and could not be repeated. Later closes, each with the process gone in about 0.1 s:

| What was done before closing | 2.12.1 | 2.11.6 |
|---|---|---|
| Nothing | 2 of 2 | 2 of 2 |
| Minimised, restored, raised | 3 of 3 | 3 of 3 |
| Pin, Settings, sizes, second monitor | 4 of 4 | 2 of 2 |
| Dragged by the top bar | 2 of 2 | 1 of 1 |
| Quick open and close | 12 of 12 | 12 of 12 |
| Left open for 11 minutes | 1 of 1 | not run |

In three of the four 2.12.1 runs with keys, and one of the two 2.11.6 runs, the script did not reach the sizes. Our own exit code waits at most 3 s twice, and the end of the event loop is the same in both versions of tao. It is not known whether 2.11.6 can do it too. If it happens again, do not end the process: take a dump first. It matters for PR 1, because a process left like this still holds the single instance lock.

## Phase 1 split (2026-12-21)

A first run built the token fix as one commit of 554 authored lines, past the 400 limit, and stopped before single instance. The maintainer chose three stacked PRs. The code was rebuilt from that commit on `origin/main` (`fffb33f`); the first build is kept in the local branch `backup/local-log-1-full`.

| Slice | Branch | Stacked on |
|---|---|---|
| 1a | `feat/local-log-1` | `main` |
| 1b | `feat/local-log-1b` | 1a |
| 1c | `feat/local-log-1c` | 1b |

## Slice 1a: a rejected refresh keeps a newer login

Code commit `f5da95c`.

### TDD cycle evidence

Safety net before any change (first build, same source): `cargo test -p elepe-spotify --test auth` 20 passed; `cargo test -p elepe` 388 passed.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 1.1 | `crates/elepe-spotify/tests/auth.rs` | Integration | 23 passed, 4 failed: the newer-token cases | 27 passed | rejected too, third token, empty store, network error, timeout, 429, 503 | Fixed clippy findings in the tests, still green |
| 1.3 | as above | N/A | as 1.1 | 27 passed | N/A | N/A |

The temporary-failure and empty-store cases passed before the change and are kept as guards. No test sleeps to order events: the token endpoint of these tests holds each request until the test answers it, the timeout case moves a paused clock, and every wait has a limit.

Deviation: the held refresh uses that small endpoint in the test instead of a wiremock delayed answer, so the order does not depend on timing. The helpers take what 1b needs (the browser behaviour and a forced refresh).

### Gates and line count

| Command (`--locked` on cargo) | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 867 passed, 0 failed, 1 ignored, 25 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |

308 authored lines (291 added, 17 deleted). `Cargo.lock` and `ui/` did not change.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-spotify --test auth`: 27 passed |
| Runtime harness | N/A: Spotify cannot be made to reject a token on demand. The app was not started |
| Rollback boundary | Commit `f5da95c`; no stored format changes |

## Slice 1b: login and logout wait for a refresh

Code commit `ccdc351`, on top of 1a. `git diff backup/local-log-1-full -- crates src-tauri` is empty after it.

### TDD cycle evidence

| Task | Test file | Layer | RED on 1a | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 1.11 login | `crates/elepe-spotify/tests/auth.rs` | Integration | 28 passed, 2 failed: both login races | 32 passed | old refresh rejected and accepted; login waiting for the browser | None needed |
| 1.11 logout | as above | Integration | Did not compile: `logout()` is not a future | 32 passed | refresh that succeeds and that fails, a queued request | None needed |
| 1.2 | `src-tauri/tests/logout.rs` | Integration | Did not compile: the fake's `async fn logout` does not match the trait | 1 passed | Single: one scenario | None needed |
| 1.12 | as above and the existing fakes | N/A | as above | workspace 873 passed | N/A | N/A |

How the login races fail on 1a, where `login` takes no gate:

- Accepted old refresh: the store holds the old refresh's rotated token instead of the login's.
- Rejected old refresh: the 1a rule keeps the login's token but the old request then tries it, and the test ends in its time limit, because that second request is never answered. With the gate the old refresh ends before the login saves.

Mutation check, on the same source: without the gate in `login` both login race tests fail; without the gate in `logout` both logout-during-refresh tests fail.

The one fixed wait (200 ms) in the login race tests gives a login without the gate time to save; it cannot fail a correct run.

Deviation: task 1.2 is in `src-tauri/tests/logout.rs`, not beside the command. A mock app in a unit test fails to load on Windows (`STATUS_ENTRYPOINT_NOT_FOUND`), because `build.rs` adds the common-controls manifest to integration tests only.

### Gates and line count

| Command (`--locked` on cargo) | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 873 passed, 0 failed, 1 ignored, 26 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |

246 authored lines (220 added, 26 deleted) against 1a. `Cargo.lock` and `ui/` did not change.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-spotify --test auth`: 32 passed; `cargo test -p elepe --test logout`: 1 passed |
| Runtime harness | Procedure C, pending (USER, task 1.14). The app was not started |
| Rollback boundary | Commit `ccdc351`; no stored format changes |

## Slice 1c: one running copy

Code commit `35c873d`, on top of 1b.

### Plugin source findings (`tauri-plugin-single-instance` 2.5.5)

Read before writing the slice. Paths are inside the cargo registry. Both points are confirmed.

The second copy reaches only the plugin's own window:

- `src/platform_impl/windows.rs:81` and `88-90`: the class (`-sic`), window (`-siw`) and mutex (`-sim`) names are built from the identifier.
- `windows.rs:92-95`: the named mutex tells whether a copy is running.
- `windows.rs:102`: `FindWindowW` with that class and that window name. No window is enumerated.
- `windows.rs:138-146`: the only message is `WM_COPYDATA`, sent to that handle. Nothing is broadcast, so tao's "Tao Thread Event Target" window gets nothing.
- `windows.rs:159-160`: the second copy cleans up and exits inside the plugin setup.

A development copy and a release copy do not block each other:

- `windows.rs:81`: the identifier is `app.config().identifier`, read when the plugin is set up.
- `tauri-2.12.1/src/manager/mod.rs:319` and `481-482`: that is the config of the context passed to `build`.
- `src-tauri/src/identity.rs:49-53` adds `.dev` to that context before the build (`src-tauri/src/lib.rs`, `context()`), so the names differ.

### Lock and features

| Crate | Change | Why |
|---|---|---|
| `tauri-plugin-single-instance` 2.5.5 | Added | The new dependency. The only new package |
| `elepe` | Depends on the plugin and, for tests, on `tracing-subscriber` 0.3.23 | `tracing-subscriber` was already locked |

No crate changed version. Cargo also re-pointed `muda`, `tray-icon` and `window-vibrancy` from `windows-sys` 0.60.2 to 0.61.2 with no requirement behind it; those three entries were set back to 0.60.2 and `cargo metadata --locked` accepts the lock. `Cargo.lock`: 18 lines added.

`cargo tree -p elepe -e features -i tauri-plugin-single-instance` shows the `default` feature only. The plugin depends on `serde`, `serde_json`, `tauri`, `thiserror`, `tokio`, `tracing` and `windows-sys`, not on `semver`, which only Tauri's own crates use. Its `semver` and `deep-link` features are off.

### TDD cycle evidence

Safety net: the gates of 1b on the same source, 873 passed.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 1.4 | `src-tauri/tests/second_launch.rs` | Integration | Did not compile: no `elepe_lib::instance` | 2 passed | no window yet and with a mock window; a cued record; the order of the three window calls | None needed |
| 1.5 | as above | Integration | as 1.4 | 2 passed; workspace 875 passed | N/A | N/A |

The mock runtime cannot show what a window was asked to do, so the order is tested through the `Raise` trait, and the callback's use of it on a real window is checked by procedure B.

Deviation: the test is in `src-tauri/tests/`, not in `instance.rs`, for the manifest reason given in 1b.

### Gates and line count

| Command (`--locked` on cargo) | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 875 passed, 0 failed, 1 ignored, 27 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |

199 authored lines (198 added, 1 deleted) against 1b. `ui/` did not change.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --test second_launch`: 2 passed |
| Runtime harness | Procedure B, pending (USER, task 1.7). The app was not started |
| Rollback boundary | Commit `35c873d` |

## Note on the live checks

Procedure C goes with 1b, which has no single instance guard yet. That the two identities still run side by side under the guard can only be seen on 1c, so it is worth repeating step 1 of procedure C during task 1.7.

## Slice 1c: check in the real window by the orchestrator (2026-12-21)

Development copy built from this branch, with a release copy without the guard open beside it. It does not replace procedure B, which is the maintainer's.

| Situation | Result |
|---|---|
| Second launch, window open | The second process ended in 0.8 s; the window was in front |
| Second launch, window minimised | The second process ended in 0.8 s; the window was restored and in front |
| Three launches at once | One copy running |
| First copy suspended | The second process ended by itself in 10 s; the first worked again once resumed |
| Close, then open again | It opens |
| Release copy beside it | Both ran; neither stopped the other |

## Slice 1c: live check by the maintainer (2026-12-21)

With a release build of this branch, the maintainer opened Elepé again with its window open, minimised and with a side playing, then closed it and opened it once more. They reported the expected behaviour in every step.

The hung copy (procedure B, step 5) and step 1 of procedure C were done by the orchestrator, not by the maintainer: a release copy and a development copy, both with the guard, ran side by side and neither stopped the other. Task 1.14 stays open because step 2 of procedure C waits for PR 4.

PR 1a is #103 and PR 1b is #104, both merged on 2026-12-21.

## Next

PR 1c is #105, merged on 2026-12-21.

## Slice 2a: a safe code for every error (2026-12-23)

Code commit `d373453`, on branch `feat/local-log-2`, from `main`. No log line was added or changed.

### Codes

| Type | Codes |
|---|---|
| `DomainError` | `InvalidSideLimit`, `PlanMismatch`, `EmptyAlbum`, `UnknownSide`, `BlankSide`, `UnknownTrack`, `InvalidTransition` |
| `PortErrorKind` | `Unauthorized`, `NoActiveDevice`, `PremiumRequired`, `RateLimited`, `QuotaExceeded`, `Network`, `Unsupported`, `NotFound`, `Storage`, `Unexpected` |
| `AuthError` | `MissingClientId`, `InvalidConfig`, `LoginInProgress`, `Bind`, `Browser`, `Timeout`, `StateMismatch`, `Denied`, `InvalidCallback`, `LoggedOut`, `Entropy`, `Network`, `Decode`, `Store`; for `Provider`: `invalid_request`, `invalid_client`, `invalid_grant`, `unauthorized_client`, `unsupported_grant_type`, `invalid_scope`, `provider_other` |
| `HttpError` | `Unauthorized`, `RateLimited`, `QuotaExceeded`, `NoActiveDevice`, `PremiumRequired`, `Unsupported`, `NotFound`, `Server`, `Api`, `Network`, `Decode`, `InvalidRequest`; `Token` gives the inner `AuthError` code |
| `StoreError` | `Sqlite`, `Migration`, `Corrupt`, `NotFound`, `Task` |

`HttpError::status()` is set for `Server` and `Api` only. The design's code table matches the enums; no variant was missing or extra.

### TDD cycle evidence

Safety net: the baseline on `main`, 1139 passed, 0 failed, 1 ignored.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 2.1 core | `error.rs`, `ports/error.rs` | Unit | `cargo test -p elepe-core --lib` did not compile: 2 errors, no method `code` on `DomainError` and `PortErrorKind` | Pass | Every variant; both waits, with and without | None needed |
| 2.1 spotify | `auth/error.rs`, `http/error.rs` | Unit | `cargo test -p elepe-spotify --lib` did not compile: 13 errors, no `code` on `AuthError` and `HttpError`, no `status`, and 6 type mismatches (`Unavailable` and `Token` held a `String`) | Pass | Six OAuth codes; four other provider texts; the token source keeps the code and not the text | None needed |
| 2.1 store | `db.rs` | Unit | `cargo test -p elepe-store --lib` did not compile: no method `code` on `StoreError` | Pass | Every variant, each holding planted text | None needed |
| 2.2 | as above | N/A | as 2.1 | `cargo test --no-fail-fast -p elepe-core -p elepe-spotify -p elepe-store`: 644 passed, 0 failed, 1 ignored | N/A | N/A |

### Deviations

- `AuthError::code()` matches the provider code as bytes, because a `const fn` cannot match on `str`.
- `provider_error_bodies_never_reach_error_messages` in `crates/elepe-spotify/tests/auth.rs` expected Spotify's `server_error` inside the token error. It is not one of the section 5.2 codes, so it now expects exactly `provider_other`. The task named only the test in `http/error.rs`.
- The `PortError` message and the `Display` text of the token errors now end in the code, not the inner text. The listener sees no change: `From<&PortError> for IpcError` never forwards the message. The existing log lines that print `%error` show the code until 2b.

### Gates and line count

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --locked --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --locked --workspace` | Pass: 1146 passed, 0 failed, 1 ignored, 28 result blocks |
| `cargo doc --locked --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 198 files, 4844 passed, 4 skipped |

`ui/`, `Cargo.lock` and the generated bindings did not change, so `ui` lint and typecheck were not run.

387 authored lines (374 added, 13 deleted). This is over the estimate of 230 to 290 and under 400; most of it is the code tables.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test --no-fail-fast -p elepe-core -p elepe-spotify -p elepe-store`: 644 passed, 0 failed, 1 ignored |
| Runtime harness | N/A: nothing writes the codes yet. The app was not started |
| Rollback boundary | Commit `d373453`; revert after 2b and later |

## Slice 2b: every existing line made safe (2026-12-23)

Two code commits on branch `feat/local-log-2b`, stacked on 2a. The first can be a PR by itself.

| Commit | Content |
|---|---|
| `ee1ae04` | Task 2.11: typed errors of the database and preferences, `io_code`, `ErrorCode::code()`, `DriverError::code()`, and the two lines that had to change with the types (`storage.rs`, the known path leak, and `lib.rs`, `manage_preferences`) |
| `6c9e3ad` | Tasks 2.3 and the rest of 2.4: the source test and every other line of the design table. No line was added |

### TDD cycle evidence

Safety net: `cargo test -q -p elepe` before any change, all passed (469 unit tests and the integration tests); workspace baseline 1146 passed, 0 failed, 1 ignored.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 2.11 codes and database | `storage.rs`, `commands/error.rs`, `runtime/tests.rs` | Unit | `cargo test -p elepe --lib` did not compile: 11 errors, no `code` on `ErrorCode`, `DriverError` and the error of `open_database` (a `String`), no `io_code`, no `OpenError` | Pass | Folder and database failures; all 24 codes; refusal and stopped driver | None needed |
| 2.11 preferences | `preferences/tests.rs` | Unit | 33 passed, 4 failed: `problem` held the file's name and the parser's or system's text | 476 lib tests passed | Not JSON, cut short, wrong types, cannot be opened | None needed |
| 2.3 and 2.4 | `src-tauri/tests/log_lines.rs` | Integration (reads sources) | 4 passed, 1 failed: 38 hits, listed below | 5 passed | Nine refused samples, seven accepted ones, comments, strings, characters, line numbers | Helpers return `io::Result` for clippy |
| 2.4 `outcome` | `runtime/history/tests.rs` | Unit | Did not compile: no function `outcome` | Pass | Three statuses | None needed |

The source test finds 61 log calls and requires 60. That the minimum is checked was seen by raising it to 1000: it failed with "only 61 log calls found".

### Hits of the source test on the lines before commit B

38 hits. With `storage.rs` (`%reason`) and `lib.rs` (`%problem`), fixed in commit A, the lines of the slice's base held 40.

```
src-tauri\src\album_check.rs:81 kind, :101 kind
src-tauri\src\commands\auth.rs:122 kind, :139 error
src-tauri\src\commands\preferences.rs:89 reason, :95 error
src-tauri\src\commands\shelf.rs:247 report, :252 kind
src-tauri\src\commands\turntable.rs:285 error
src-tauri\src\lib.rs:92 error
src-tauri\src\runtime\driver.rs:671 kind, :704 kind, :730 kind, :740 kind, :767 kind, :811 kind
src-tauri\src\runtime\history.rs:89 kind, :147 kind, :157 kind, :157 status
src-tauri\src\runtime\poller.rs:60 error, :75 kind
src-tauri\src\turntable_host.rs:34 error
src-tauri\src\window.rs:252 error, :264 error, :270 error, :276 error, :576 reason
crates\elepe-spotify\src\http\client.rs:269 path, :300 wait, :374 error, :374 delay, :406 path
crates\elepe-spotify\src\library.rs:223 album
crates\elepe-spotify\src\playback.rs:343 error, :363 error, :388 error, :420 error
```

The field `mode` of two lines in `playback.rs` has no sigil, so the test does not see it; it was dropped as the design says.

### Repeats of a failed request

"retrying Spotify call" is now a debug line with `code`, `status`, `wait_ms` and `retries`. "Spotify rate limit; waiting" stays a warning, as task 2.14 says a repeated background 429 keeps its own line.

Until 2c adds the warning for repeats that ran out, the HTTP client writes nothing at the shipped level for a network or server (5xx) failure. A caller's warning still covers a shelf sync, a recently-played poll, a play, a pause, a priming request and putting the player's settings back. No shipped line covers a failed player read (until 2d), the account name, an album check, the device list, a reset of the player modes or the read of where the needle landed.

### Deviations

- `ErrorCode::code()` is an exhaustive match that returns `&'static str`, not the debug name as a `String` (design section 4). The words are the same. The line of 2d needs no `.as_str()`.
- The listen status is written by `outcome()` in `runtime/history.rs`, one word for each variant.
- No test in this slice reads the new levels (login and logout at info, a repeat at debug) or field values. Task 2.5 guards the first in 2c.

### Gates and line count

Commit A, before committing: `cargo fmt --all --check` pass; `cargo clippy --workspace --all-targets -- -D warnings` pass; `cargo test --workspace` 1153 passed, 0 failed, 1 ignored.

At the end of the slice:

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 1159 passed, 0 failed, 1 ignored, 29 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 198 files, 4844 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |

`ui/`, `Cargo.lock` and the generated bindings did not change.

Authored lines outside `openspec/`: commit A 237 (214 added, 23 deleted); commit B 558 (503 added, 55 deleted), of which 370 are the source test; together against `feat/local-log-2`, 795 (717 added, 78 deleted). Commit B is over 400: the source test fails without the changed lines, so the two cannot be split into green commits. It needs the maintainer's acceptance as a size exception.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --test log_lines`: 5 passed |
| Runtime harness | N/A: no line is kept until PR 4. The app was not started |
| Rollback boundary | Commits `6c9e3ad` and `ee1ae04`; revert after 2c and later |

## Slice 2c: new lines of the login and the HTTP client (2026-12-23)

Two code commits on branch `feat/local-log-2c`, stacked on 2b. Together they pass 400 lines, so each can be a PR of its own.

| Commit | Content |
|---|---|
| `327f20e` | Login: the shared test log, tasks 2.5 and the `auth/mod.rs` part of 2.6 |
| `bc44e49` | HTTP client: task 2.14, the `client.rs` part of 2.6, and the source test's minimum from 60 to 65 (it finds 71 calls) |

### New lines

`elepe_spotify::auth`:

| Level | Text | Fields |
|---|---|---|
| info, once until a login is stored again | `no stored Spotify login` | none |
| warn | `Spotify rejected the refresh token; none is stored now` | none |
| warn | `the login could not be refreshed` | `code` |
| error | `the login could not be saved` | none |
| error | `the stored login could not be cleared` | none |

`elepe_spotify::http::client`:

| Level | Text | Fields |
|---|---|---|
| info | `Spotify did not accept the login; refreshing it` | none |
| warn | `Spotify did not accept the refreshed login` | none |
| warn | `Spotify rate limit; presses and reads wait` | `wait_ms` |
| warn | `Spotify rate limit; reads wait` | `wait_ms` |
| warn | `Spotify call failed after every retry` | `code`, `status` (only with an HTTP answer), `retries` |

### TDD cycle evidence

Safety net: `cargo test -p elepe-spotify` before any change, all passed (62 unit tests with 1 ignored, and the integration tests).

The test log is `Log` in `tests/common/mod.rs`: one global subscriber per test binary, only for the `elepe_spotify` target, down to trace, writing to a buffer of the test's thread. Tests compare whole lines, so level, sentence and field values are all checked. Lines written by tasks spawned on the test runtime are captured (the held refresh tests rely on it). `tests/redaction.rs` did not change and passes.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 2.5, 2.6 login | `tests/auth.rs` | Integration | 35 passed, 8 failed | 43 passed | Six refresh failures; save in login and refresh; clear in logout and refresh; two ways a login is stored | `stored_login`, `save_login`, `clear_login` |
| 2.14, 2.6 client | `tests/http.rs` | Integration | 46 passed, 4 failed | 50 passed | Press with and without a wait, player read, background; server and network | `refused_for` |

Guards that passed before the change: a rejected refresh that clears the login; one that keeps a newer login; login and logout at info; a request refused during a wait writes nothing; a repeated background 429 keeps its own line; a repeat that works leaves no kept line.

The new test files ran six more times in a row, and `tests/http.rs` once on one thread, all passing. The source test was seen to fail with its minimum at 1000: "only 71 log calls found".

### Notes

- "No stored login" is remembered in an `AtomicBool` that is read and written under the refresh gate. It is reset by a login and also when the check finds a token, so a token stored by another running copy counts.
- A store that cannot be read writes no line here; the background check writes its own (2b).
- The 401 lines carry no field. Nothing the listener sees changed, and no request was added, removed or moved.
- While the access token is expired and Spotify accounts cannot be reached, every request tries a refresh and writes "the login could not be refreshed". The design table lists that warning without "once", but its "Lines per hour" arithmetic does not count it. Check G or slice 2d should look at it.

### Gates and line count

Commit `327f20e`, before committing: `cargo fmt --all --check` pass; `cargo clippy --workspace --all-targets -- -D warnings` pass; `cargo test --workspace` 1170 passed, 0 failed, 1 ignored.

At the end of the slice:

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 1177 passed, 0 failed, 1 ignored, 29 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 198 files, 4844 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |

`ui/`, `Cargo.lock` and the generated bindings did not change.

Authored lines outside `openspec/`: `327f20e` 384 (373 added, 11 deleted); `bc44e49` 218 (215 added, 3 deleted); together against `feat/local-log-2b`, 602 (588 added, 14 deleted).

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-spotify --test auth --test http --test redaction`: 43, 50 and 2 passed |
| Runtime harness | N/A: no line is kept until PR 4. The app was not started |
| Rollback boundary | `bc44e49` alone, or with `327f20e`; revert after 2d and later |

## Slice 2d: new lines of the shell and the player (2026-12-23)

Two code commits on branch `feat/local-log-2d`, stacked on 2c. Together they pass 400 lines, so each can be a PR of its own.

| Commit | Content |
|---|---|
| `7b0e70b` | Shell: tasks 2.17 and 2.18, and the test log moved to `src-tauri/src/test_log.rs` |
| `3344389` | Player: tasks 2.19 and 2.20 |

### New lines

| Level | Target | Text | Fields |
|---|---|---|---|
| warn | `elepe_lib::commands::error` | `a command failed` | `code` |
| error | `elepe_lib` | `Spotify could not be set up` | `code` |
| info | `elepe_lib` | `Elepé closed` | none |
| warn, once until a poll answers | `elepe_lib::runtime::driver` | `the player could not be read` | `kind` |
| info | `elepe_lib::runtime::driver` | `the player can be read again` | none |
| warn | `elepe_lib::runtime::driver` | `a failed pause will not be tried again` | none |
| info | `elepe_lib::runtime::driver` | `a failed pause is no longer owed` | none |

### Events of the spec and their lines

The list is "Events that are recorded" in `specs/local-log/spec.md`.

| Event | Line | Since |
|---|---|---|
| Start line, with version, copy and Windows version | **No line yet.** It is written by the log plugin | Phase 4 (4.3, 4.4) |
| Exit line on a normal close | `Elepé closed` | 2d |
| Each login and each logout | `login completed`, `logged out` | 2b (raised to info) |
| No stored login | `no stored Spotify login` | 2c |
| Each clear of the stored token, and each rejected refresh, also when kept | `Spotify rejected the stored refresh token; clearing it`, `Spotify rejected an old refresh token; trying the newer one`, `Spotify rejected an old refresh token; keeping the newer one`, `Spotify rejected the refresh token; none is stored now`. A clear by logout is the `logged out` line | 1a, 2c |
| A refresh that fails for another reason | `the login could not be refreshed`, `code` | 2c |
| Failure to save or clear the stored token | `the login could not be saved`, `the stored login could not be cleared` | 2c |
| 401, the refresh that follows, a second refusal | `Spotify did not accept the login; refreshing it`, `Spotify did not accept the refreshed login` | 2c |
| Stored session not readable by the background check | `the session could not be read; not polling recently-played`, `code` | 2b |
| Each command of the screen that fails | `a command failed`, `code` | 2d |
| Failure at start: Spotify setup | `Spotify could not be set up`, `the Spotify client could not be built`, `code` | 2d, 2b |
| Failure at start: database | `the database could not be opened`, `code` | 2b |
| Failure at start: preferences | `the display preferences were not read`, `kind` | 2b |
| History not written before the close | `the listening history was not written before the app closed` | earlier |
| Second launch | `Elepé was opened again` | 1c |

Only the start line has none, and it belongs to Phase 4.

### Errors that are built and dropped

`ShelfService::session` was the only place. It now asks the backend itself and makes an `IpcError` only for an error it returns. Every other `IpcError` in `src-tauri/src` is returned to the screen (checked: `commands/auth.rs`, `history.rs`, `preferences.rs`, `shelf.rs`, `turntable.rs`, `volume.rs`). `From<&DriverError>` for a refusal calls the `DomainError` conversion, so it writes once, and a copy writes nothing.

An offline start still writes `a command failed` when the screen's `auth_status` fails with `Network`: that command does return an error to the screen. Only the shelf's own check writes nothing.

### TDD cycle evidence

Safety net: `cargo test -p elepe` before any change, 477 unit tests and every integration test passed.

The test log is now `Log` in `src-tauri/src/test_log.rs`: one global subscriber for the unit test binary, only for the `elepe_lib` target, down to trace, with `lines`, `shipped` and `lines_with`. It replaces the one in `runtime/tests/faults.rs`; the existing driver tests changed only by the import.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 2.17, 2.18 | `commands/error.rs`, `commands/shelf/tests.rs`, `runtime/poller/tests.rs` | Unit | 475 passed, 5 failed | 483 passed | Every way an error is made; offline start, offline sync, another session failure, a refresh that stops part-way | None needed |
| 2.19, 2.20 | `runtime/tests/faults.rs` | Unit | 485 passed, 5 failed | 490 passed | Two spells of failed reads; landing and owed reads; lift and runout | `note_unpaused` |

The offline start was seen to fail on its own trap: with the warning in `IpcError::new` and `session` unchanged, 478 passed and 2 failed. The offline start wrote `a command failed code="Network"`, and the offline sync wrote it twice.

Guards that passed before the change: the offline start (without the warning); the poller's warning (2b); a quota refusal writes only its own line; a clean side and a pause that arrives write nothing; a failed landing read writes nothing.

No automated test covers `Spotify could not be set up` or `Elepé closed` (`lib.rs`): the first needs an app handle inside a private function, the second the run event. The leak test of Phase 3 and check C (4.7) are the places for them.

The new and existing unit tests ran six more times in a row and once on one thread, all passing. `tests/log_lines.rs` passes; its minimum stays at 65.

### Gates and line count

Commit `7b0e70b`, before committing: `cargo fmt --all --check` pass; `cargo clippy --workspace --all-targets -- -D warnings` pass; `cargo test --workspace` 1183 passed, 0 failed, 1 ignored.

At the end of the slice:

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 1190 passed, 0 failed, 1 ignored, 29 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 198 files, 4844 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |

`ui/`, `Cargo.lock` and the generated bindings did not change.

Authored lines outside `openspec/`: `7b0e70b` 331 (256 added, 75 deleted); `3344389` 175 (173 added, 2 deleted); together against `feat/local-log-2c`, 506 (429 added, 77 deleted).

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe`: 490 unit tests and every integration test passed |
| Runtime harness | N/A: no line is kept until PR 4. The app was not started |
| Rollback boundary | `3344389` alone, or with `7b0e70b`; revert after PR 3 and later |

### Notes

- "The player could not be read" stays said until a poll answers, also across records. A second fault with no good poll in between writes no new line.
- A read of the volume that fails writes `a command failed`, also when the screen shows nothing for it (a refusal because of a wait). The fader asks on mount, focus, a change of record and a drop, and not while logged out.
- No poll, pause, announcement, message or binding changed.

## Phase 3: field rules, layer and leak test (2026-12-23)

Two code commits on branch `feat/local-log-3`, stacked on 2d. Each passes the gates and can be a PR of its own.

| Commit | Content |
|---|---|
| `f7c5e32` | Tasks 3.1 and 3.2: `log/mod.rs`, `log/fields.rs`, `log/layer.rs`, and `tracing-subscriber` as a dependency |
| `f8f9674` | Tasks 3.3 and 3.4: `tests/log_leaks.rs`, and `wiremock` as a dev-dependency |

Nothing installs the layer, so no line is kept yet.

### Field rules

A value is written only when its name is listed and it has that name's shape. Otherwise the line holds `name=(withheld)`.

| Names | Allowed value |
|---|---|
| `kind`, `code`, `outcome`, `copy` | Text of 1 to 32 ASCII letters and `_` |
| `status`, `count`, `retries`, `wait_ms`, `requested`, `found`, `total`, `added`, `removed`, `fetched`, `left_out` | Recorded as a whole number. Digits in a string are withheld |
| `side` | One ASCII letter |
| `version`, `windows` | Text of 1 to 32 ASCII letters, digits, `.`, `+` and `-` |

Also withheld: every other name, booleans, floats, bytes and values recorded as errors. A field with no value (`None`) is not written. The sentence is the `message` recorded as formatted text; a string passed as `message` is treated as an unlisted field. Only targets that start with `elepe` are taken, from `LEVEL` (information) up.

Every field written by the log calls in our sources was compared with the list by hand. All are on it except `method` and `headers`, which only the request trace of the HTTP client has. They stay off the list: the trace is below every level the log is kept at.

### TDD cycle evidence

Safety net: the workspace baseline of 2d, 1190 passed, 0 failed, 1 ignored.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 3.1, 3.2 rules | `log/fields.rs` | Unit | With `allows` returning true: 7 of 7 failed | 7 passed | Each shape with accepted and refused values; numbers against text | A table of names and shapes |
| 3.1, 3.2 layer | `log/layer.rs` | Unit, scoped subscriber | With a layer that writes nothing: 9 of 11 failed. The two that passed expected an empty result | 11 passed | Times, levels, targets, errors, wrong shapes, `None` | One assertion made exact |
| 3.3, 3.4 leaks | `tests/log_leaks.rs` | Integration | The two planted leaks below | 1 passed in 2.6 s | Five flows | Planted values found are listed once |

`log_lines.rs` failed once on the new unit tests (`version` printed with `%` in `log/layer.rs`); the test now passes it with `display(..)`.

Stability: the whole `elepe` library tests ran 30 times and the `log::` tests 100 times, all passing. The leak test ran 30 times, all passing.

### The leak caught, twice

Both changes were made in `storage.rs`, with the reason text as the code had it before 2b (`error.to_string()`), run with `cargo test -p elepe --test log_leaks`, and undone.

| Run | Change | Result |
|---|---|---|
| A | `%reason` added as a field | FAILED, "values withheld": both database lines ended in `reason=(withheld)` |
| B | `{reason}` in the message | FAILED, "planted values": `Planted Listener` and the test's temporary folder. The line read `the database could not be opened database error: unable to open database file: <temporary folder>\Planted Listener\elepe\elepe.db code=Sqlite` |

Only the database file case quotes the path: the system's text for a folder that cannot be made holds none. After `git checkout`, `storage.rs` had the same SHA-1 as before and `git diff HEAD` was empty for it.

### What the leak test covers

Planted: access and refresh token, authorization code, Client ID, account name, a Windows path with a user name, album, track and device ID, title, artist, and at run time the login `state`, the PKCE challenge and the test's temporary folder. Each is searched as written, debug-escaped, with `/`, and URL-encoded in two ways.

It runs every variant of `AuthError`, the variants of `HttpError` that hold text and the `StoreError` variants that can be built here (`Corrupt`, `NotFound`, `Task`; `Sqlite` comes from the real database flow), two `DomainError` variants, and the login, shelf, playback and database flows over the real adapters and a local server. It reads 32 expected lines back.

Not covered: the PKCE verifier; `StoreError::Migration`; the two `lib.rs` lines (Spotify setup, exit); the window, preferences and history recorder lines; the rarer player, quota and login lines. No real leak was found, and no production line was changed for the test.

The playback flow moves a clock of the test 6 s ahead instead of waiting for the owed pause, and drives the driver directly to reach `DriverHandle::settled`.

### Dependencies

`tracing-subscriber` 0.3.23 with `default-features = false`, `registry` and `std`. The version was already in the lock. In the shipped Windows build four crates are new: `tracing-subscriber`, `sharded-slab`, `thread_local` and `lazy_static`. None can use the network. `cargo tree -e normal,features` shows no `fmt`, `env-filter` or `tracing-log`. `wiremock` 0.6.5 is a dev-dependency only. The only change in `Cargo.lock` is `wiremock` in the list of `elepe`.

### Deviations

- A value recorded as an error is always withheld. The design sends it through the word check, which one plain word would pass.
- A string passed as `message` is not the sentence.
- `layer(sink, level)` takes the level, so the leak test can ask for debug; the app passes `LEVEL`. The sink is the trait `LineSink`, one line without a line break.

### Notes for Phase 4

- The writer implements `LineSink` and adds the line break. The layer does not remove line breaks from a sentence; all sentences are our own literals.
- A new line must pass a code or a number: an error value is never written.
- Pointing the leak test at the real files (4.3) replaces its in-memory `Log`.

### Gates and line count

Commit `f7c5e32`, before committing: `cargo fmt --all --check` pass; `cargo clippy --workspace --all-targets -- -D warnings` pass; `cargo test --workspace` 1208 passed, 0 failed, 1 ignored.

At the end of the phase:

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 1209 passed, 0 failed, 1 ignored, 30 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 198 files, 4844 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |

`ui/` and the generated bindings did not change.

Authored lines outside `openspec/` and `Cargo.lock`: `f7c5e32` 571 (571 added, 0 deleted); `f8f9674` 776 (776 added, 0 deleted); together against `feat/local-log-2d`, 1347. Both commits are over 400 and above the estimate of 320 to 390 for PR 3. More than half of the first is tests, and the second is one test file. They need the maintainer's acceptance as a size exception.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --test log_leaks`: 1 passed; `cargo test -p elepe --lib log::`: 18 passed |
| Runtime harness | N/A: nothing is installed yet. The app was not started |
| Rollback boundary | `f8f9674` alone, or with `f7c5e32`; revert after PR 4 and later |

## Phase 4: writer, the log turned on, docs (2026-12-23)

Two code commits on branch `feat/local-log-4`, stacked on phase 3. Each passes the gates and can be a PR of its own.

| Commit | Content |
|---|---|
| `bce2927` | Tasks 4.1 and 4.2: `log/writer.rs`. Nothing installs it yet |
| `d6b8abc` | Tasks 4.3 to 4.5: the plugin and the start line in `log/mod.rs`, its place in `lib.rs`, `windows-version`, the leak test over the real files, the docs |

### What was built

- Files in `logs` inside the data folder of the running copy: `elepe.log`, `elepe.1.log` (newer) and `elepe.2.log` (oldest), none over 524,288 bytes. A line is cut at 1,024 bytes on a character boundary, plus its line break. CR and LF inside a line become spaces.
- The plugin `elepe-log` is registered after single instance and before the opener. Its setup takes `identity::data_dir`, installs the subscriber with `set_global_default` and writes `Elepé started version= copy= windows=`. When there is no data folder, or something already took the lines, there is no log and the start goes on.
- A line written by the start line test on this machine:

```text
2026-12-23T18:52:27.827Z INFO Elepé started version=1.0.0 copy=release windows=10.0.26300.10251
```

### Failures

| Case | Behaviour | Test |
|---|---|---|
| Folder missing | Created when the log opens, and again at a line | Yes |
| A file where the folder should be | Left as it is; lines are lost and counted | Yes |
| `elepe.log` read-only | Lines lost and counted; the next write that works adds `WARN log lines were lost count=N` before its line | Yes |
| A rename refused (folder in the way, file held) | The line is lost and counted, nothing grows or is overwritten, the whole rotation is tried again at the next line. A shorter line that still fits the current file is written there | Yes |
| Only the first rename worked | The next try finds no `elepe.1.log` and goes on | Yes |
| Disk full or any other write error | Ignored; the file is opened again at the next line and its size read from the disk. Part of a line can stay, and the next line then follows it on the same row | No: cannot be produced |
| Process killed | The line is already with Windows | Yes, a child process |

The writer never panics on a failure and never calls `tracing`.

### TDD cycle evidence

Safety net: the workspace baseline of phase 3, 1209 passed, 0 failed, 1 ignored.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 4.1, 4.2 writer | `log/writer.rs` | Unit, `tempfile` | Over a writer that writes nothing: 14 failed, 2 passed (the child helper, which does nothing on its own, and the file in the way, which writing nothing satisfies) | 16 passed | Limits, both renames, held files, read-only, restart, threads, kill | `open` uses the same `reopen` as a line |
| 4.3, 4.4 start line and order | `log/mod.rs`, `tests/log_leaks.rs` | Unit, integration | Stubs: the start line and plugin order tests failed, and the leak test found no line in `logs`. The data folder test passed: it is a guard | 37 `log::` tests and the leak test passed | Both copies | None needed |

Two test expectations were wrong in the first RED run (the sort order of the three file names) and were corrected before the writer was written.

Stability: `cargo test -p elepe --lib log::writer` 30 of 30, then `log::` 25 of 25 and `--test log_leaks` 25 of 25, all passed.

### The expectation of the database flow

`EXPECTED` held "... code=" and "... code=Sqlite", so the second satisfied the first. `database_flow` now returns both whole lines, the first with the kind the system gives for that folder (`AlreadyExists` here). With the call for the blocked folder removed, the test failed with that line missing; the file was then restored.

The leak test also fails now on any line of 1,024 bytes or more, since a cut part could hide a planted value.

### No real folder in tests

`log::plugin` is used only in `run()` (searched in `src-tauri`), and `run()` is called only by `main.rs`. Tests build mock apps and never register it. The writer, start line and leak tests use `tempfile` folders, and the child process gets one in an environment variable. The app was not started.

### Dependencies

`windows-version` 0.1.7, Windows only. It was already in the lock through `tao` and `tauri`; the only change in `Cargo.lock` is its name in the list of `elepe`. No new crate enters the build.

### Deviations

- The writer has no inherent `line` method: `line` is its `LineSink` method.
- The count of lost lines is written before the next line, not after it.
- The read-only case marks `elepe.log`, not the folder: on Windows the mark of a folder stops nothing.
- Outside Windows the start line has no `windows` field.

### Gates and line count

Commit `bce2927`, before committing: `cargo fmt --all --check` pass; `cargo clippy --workspace --all-targets -- -D warnings` pass; `cargo test --workspace` 1225 passed, 0 failed, 1 ignored.

At the end of the phase:

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 1228 passed, 0 failed, 1 ignored, 30 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 4844 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |

Authored lines outside `openspec/` and `Cargo.lock`: `bce2927` 539 (538 added, 1 deleted); `d6b8abc` 292 (255 added, 37 deleted); together against `feat/local-log-3`, 831 (793 added, 38 deleted). The estimate for PR 4 was 310 to 390. The first commit is over 400, mostly tests, and needs the maintainer's acceptance as a size exception.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe`: 566 passed, 0 failed |
| Runtime harness | Procedure C (USER, task 4.7). The app was not started here |
| Rollback boundary | `d6b8abc` alone turns the log off again; with `bce2927` it removes the writer. Files left behind are harmless |

### Procedure C as built (task 4.7)

1. Close every copy of Elepé. Run `pnpm tauri build --no-bundle` and start `target\release\elepe.exe` (release copy, real shelf).
2. Run `pnpm tauri dev`. Both windows are open. Do not play from both.
3. `%LOCALAPPDATA%\x8ar.elepe\logs\elepe.log` and `%LOCALAPPDATA%\x8ar.elepe.dev\logs\elepe.log` each gained one `Elepé started` line, with `copy=release` and `copy=development`, the version and the Windows version.
4. Start `target\release\elepe.exe` again: the window comes forward, the release log gains `Elepé was opened again` and no start line. Start `target\debug\elepe.exe` by hand while `pnpm tauri dev` runs: the same in the development log.
5. Close both through their windows. The last line of each log is `Elepé closed`. Stopping `pnpm tauri dev` from the terminal, or its restart after a source change, leaves no exit line.
6. Read both logs: no names, paths, IDs or `spotify:`.

### Procedure C, live (tasks 1.14 and 4.7, 2026-12-23)

Release and development copies built from `6c2fedb`, open at the same time. The maintainer closed both windows and approved the result.

| Check | Result |
|---|---|
| Each copy writes only to its own log | Yes: `copy=release` and `copy=development`, one start line each |
| A second launch of each copy | The second process ended; the running copy wrote "Elepé was opened again" and no second start line |
| Exit | Both logs end with "Elepé closed" |
| Personal data | None: no name, path, ID, address or `(withheld)` |

### Notes for Phase 5

- The layer takes its sink by value. The panic hook needs the same writer, so it must be shared (an `Arc` with a `LineSink` implementation) and kept in a static set by the plugin.
- `line_from_panic` can `try_lock` the state (taking a poisoned one) and call `Writer::write`. That still does file calls, renames included, which the 100 ms limit does not cover.


## Phase 5: panic hook and start failure box (2026-12-23)

Three code commits on branch `feat/local-log-5`, stacked on phase 4. Each passes its checks.

| Commit | Content |
|---|---|
| `27484a3` | Tasks 5.1 and 5.2: `log/panic.rs`, `line_from_panic` in `log/writer.rs`, the hook as the first line of `run()`. Can be a PR of its own |
| `6686713` | Tasks 5.3 and 5.4: `start.rs`, `"create": false`, the window created in `setup`, `rfd`. A PR of its own, with the next commit |
| `88b8428` | Task 5.5: `tests/start_box.rs` |

### What was built

- A panic writes `<time> ERROR panic at <place>:<line number>`, and `: <message>` when the message is a fixed string (cut at 200 bytes, control characters replaced by spaces). Lines written by the tests:

```text
2026-12-23T20:23:46.730Z ERROR panic at src-tauri/src/log/panic.rs:248: a fixed message in a task
2026-12-23T20:23:47.776Z ERROR panic at src-tauri/src/log/panic.rs:254
```

- The place is the folder before the last `src` and what follows. It is `unknown` with no `src`, when the folder before `src` is a home folder (right below `Users` or `home`), and when a `target` folder comes after that `src`. A dependency with no `src` of its own gives its crate folder.
- The hook takes the writer from a static that the log sets, goes around `tracing`, tries the writer's lock for 100 ms at most, then calls the previous hook, then the box for a panic on the main thread.
- The box: `start::fail` for a build error, a missing data folder, a missing web runtime and a window that cannot be created; the hook for a panic on the main thread. One flag, spent by the first box and closed once the window is shown. The box is shown on a thread of its own while the main thread waits.

The texts (title `Elepé`, `<identifier>` is `x8ar.elepe` or `x8ar.elepe.dev`). Every one ends with:

```text
The log is in this folder:
%LOCALAPPDATA%\<identifier>\logs
```

| Failure | First lines |
|---|---|
| Build error, panic | `Elepé could not start.` / `Something went wrong while it was starting.` |
| Data folder | `Elepé could not start.` / `The folder for its data could not be found.` |
| Web runtime, window | `Elepé could not start.` / `Its window could not be opened. The Microsoft Edge WebView2 Runtime may be missing or damaged.` |

### Window creation: what was checked in the 2.12.1 source and in our code

- Tauri's own `setup` creates each window with `WebviewWindowBuilder::from_config(..).build()` on the main thread before it calls ours (`app.rs:2691-2697`), and skips those with `create` false. We make the same call, so label, size, transparency or background colour, decorations, resizable, shadow, hidden, always on top and title come from the same settings. Capabilities apply by the label `main`.
- A creation on the main thread is handled at once and its error returned (`tauri-runtime-wry` `lib.rs`, `send_user_message`, `create_window`).
- WebView2: the runtime shows its own box in release builds only when a webview is created with no runtime (`lib.rs:4678`). We ask `webview_version` first, so ours is the only one.
- Order: the window is still created before the database, Spotify and the managed state, so the page loads during the same work as before. The page's commands are delivered by the main thread, which is in `setup` until the state is managed.
- Second launch during the start: its callback finds no window while the window is being built and only writes its line, as before.
- Preferences, `Fit`, zoom and the window events use the window that was created, in the same order as before.
- `tauri.opaque.conf.json` replaces the whole list of windows, so it sets `create` false too. There is no other config file. A config test holds both.
- No test builds a window from our config: `idle_launch`, `second_launch`, `preferences` and `drop_needle_args` use mock contexts and make their own.

### TDD cycle evidence

Safety net: the workspace baseline of phase 4, 1228 passed, 0 failed, 1 ignored.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 5.1, 5.2 | `log/panic.rs`, `log/writer.rs` | Unit, child processes | Stubs: 11 failed, 38 passed | 49 `log::` tests passed | Registry, git, workspace and standard library paths; unsafe places; task, thread, locked writer, no log | None needed |
| 5.2 order | `log/mod.rs` | Unit, source | With the line removed from `lib.rs`: failed | Passed | N/A | N/A |
| 5.3, 5.4 | `start.rs`, `config_tests.rs` | Unit | Stubs: 13 failed, 15 passed | 31 passed | Every failure and both identifiers; each window step; two failures; main and other thread; after shown; no identifier | None needed |
| 5.5 | `tests/start_box.rs` | Integration, ignored | N/A: it is a manual test | Compiled and skipped | N/A | N/A |

"A panic after the window is shown shows no box" passed against the stub, which shows nothing: it is a guard.

Stability: `start::`, `log::` and `config_tests` 30 of 30 runs, and all of `-p elepe` 20 of 20, none failed.

No test shows a real box, launches the app or opens a real data folder. The panic tests run in child processes with temporary folders.

### Gates and line count

Commit `27484a3`: fmt and clippy passed; `cargo test --workspace` 1241 passed, 0 failed, 1 ignored. Commit `6686713`: fmt and clippy passed; 1254 passed, 0 failed, 1 ignored.

At the end of the phase:

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 1254 passed, 0 failed, 2 ignored, 31 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 198 files, 4844 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |

Authored lines outside `openspec/` and `Cargo.lock`: `27484a3` 529 (514 added, 15 deleted); `6686713` 543 (521 added, 22 deleted); `88b8428` 38 (38 added); together against `feat/local-log-4`, 1106 (1071 added, 35 deleted). The estimate for PR 5 was 310 to 390. More than half is tests. Both large commits need the maintainer's acceptance as size exceptions.

### Dependencies

`rfd` 0.18.0 with default features off, Windows only. It is the only crate that enters the shipped Windows build (`cargo tree -p elepe --target x86_64-pc-windows-msvc -e normal`, before and after). It depends on `log`, `raw-window-handle` and `windows-sys` 0.61, all already there, and calls `MessageBoxW`: nothing in it uses the network. `Cargo.lock` gains `rfd` and `objc2-uniform-type-identifiers` (macOS only). Cargo also re-pointed `muda`, `tray-icon` and `window-vibrancy` to `windows-sys` 0.61.2; they were set back to 0.60.2, as in slice 1c, and `cargo metadata --locked` accepts the lock.

### Deviations

- The place is also `unknown` for a home folder or a `target` folder, and a dependency with no `src` gives its crate folder. The design names only the `src` rule.
- A panic before the settings are read has no identifier: the box then names no folder.
- A panic writes its own line only, not a "could not start" line too, because the hook never goes through `tracing`.
- The box test shows the three different texts, not one box for each of the five failures.
- `setup` no longer skips the preferences and the window when there is no window `main`: that is now a start failure.

### Cases where the box points to a log with no line about it

- A build error or a panic before the log plugin has run: nothing is recorded, by design. The folder may be empty or hold earlier runs.
- No data folder: there is no log at all. The box named a folder at first; since the live check it gives only the reason.
- A log that cannot be written: the folder holds no new line.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib -- start:: log:: config_tests`: 77 passed |
| Runtime harness | Procedures D and E (USER, tasks 5.7 and 5.8). The app was not started here |
| Rollback boundary | `88b8428` and `6686713` remove the box and give the window back to Tauri; `27484a3` removes the panic lines. The log still works |

### Procedures D and E, live (tasks 5.7 and 5.8, 2026-12-23)

Run with a development copy in the release profile, where Tauri's own box is compiled too. The maintainer approved the result from captures.

| Check | Result |
|---|---|
| Start with no WebView2 to find (override variable, one process) | One box, `code=WebRuntime` in the log after the start line, no process left |
| Box in front of other windows | Yes when started from a script that had the focus. When started from a background terminal it was not the foreground window |
| Normal start | Window of 600x900 with the same window styles as the build before this phase |
| Texts | Approved, with one change: with no data folder the box names no log. RED first: `with_no_data_folder_the_box_names_no_log` failed on the old text |

### Procedure D as built (task 5.7)

1. Close every copy of Elepé. Open a new PowerShell in the worktree.
2. `$env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER = (New-Item -ItemType Directory -Force "$env:TEMP\elepe-no-webview").FullName`
3. `pnpm tauri dev`. One box titled `Elepé` appears with the WebView2 reason and `%LOCALAPPDATA%\x8ar.elepe.dev\logs`.
4. Paste that folder into Explorer. The last line of `elepe.log` is `ERROR Elepé could not start code=WebRuntime` (or `code=Window`).
5. Close the box. No `elepe.exe` is left in Task Manager.
6. Close that terminal, delete the empty folder, and run `pnpm tauri dev` in a new one: the window opens as before, at its usual size and place.

That WebView2 obeys the variable is still unproven. If the window opens as usual, stop and report it.

### Procedure E as built (task 5.8)

`cargo test -p elepe --test start_box -- --ignored --nocapture` in the worktree. Three boxes appear one after another, with the released identifier. It starts no app.

## Phase 6: the Settings key (2026-12-23)

Two commits on branch `feat/local-log-6`, stacked on phase 5. Each passes its checks, so they can be one PR or two. They went as #159 and #160.

| Commit | Content |
|---|---|
| `2e1a36e` | Tasks 6.1 and 6.2: `log_folder_open` |
| `3b22fca` | Tasks 6.3 and 6.4: the key, the failure line, docs |

### What was built

- `commands/log.rs`: `LogFolderService` holds `log::folder(data_dir)` of the running copy and a `FolderOpener`. It makes the folder when missing, then opens it. `FileManager` calls `tauri_plugin_opener::open_path`; tests use a fake, so no real folder was opened. `setup` in `lib.rs` registers the service.
- The command takes no argument. The one new permission is `allow-log-folder-open`; the webview has no opener permission. The bindings did not change.
- A failure answers `UNEXPECTED`, "Log folder did not open.", and writes two lines that say different things: `the log folder did not open kind="..."` (design "New lines"), then the `a command failed code="Unexpected"` of every failed command. Neither holds a path.
- Settings: "Open log folder" under the session block, above "Close", signed in or not, then a `role="status"` paragraph one line high (`min-height: 1lh`). It shows "Log folder did not open" until the next press or until the panel closes. A failure that arrives after either is dropped.
- Rows with a session: 166 art px (2x and 4x, pixel), 175 (2x and 4x, accessible), 121 (3x, pixel), 130 (3x, accessible), in a box of 267, as in the design table and as measured in Chrome. Signed out, in the same order: 130, 137, 95, 102. Nothing overflows. The panel and the earlier keys did not move: before and after differ only in the rows of the new key.

### TDD cycle evidence

Safety net: the baseline of phase 5, cargo 1255 passed, 0 failed, 2 ignored; UI 4844 passed, 4 skipped.

| Task | Test file | Layer | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|
| 6.1, 6.2 | `commands/log.rs`, `config_tests.rs`, `tests/log_folder.rs`, `commands/error.rs` | Unit, IPC | Stubs: 4 `commands::log` cases, the permission list and the IPC case failed | Passed | Missing and existing folder; a refusing opener; a file in the way; extra arguments | Clippy: a redundant closure in the IPC test |
| 6.3, 6.4 | `client.test.ts`, `SettingsView.test.tsx`, `TopBarContainer.test.tsx`, `settingsLayout.test.ts`, `settings.css.test.ts` | Unit, component | 29 failed in 5 files | 4870 passed, 4 skipped | Signed in and out; click, Enter, Space; late and superseded failures; three ways to close; every scale and face | None needed |

The cases for the width of the label and the one line of the failure text passed against the old code: they are guards. Existing tests changed because the design adds a key and a second status: the row totals, the tab order, the two queries for the window size announcement, and the props in `closeKeys.test.tsx`.

### Gates and line count

Commit `2e1a36e`: fmt and clippy passed; `cargo test --workspace` 1260 passed, 0 failed, 2 ignored.

At the end of the phase:

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | Pass: 1260 passed, 0 failed, 2 ignored, 32 result blocks |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings` | Pass |
| `pnpm -C ui test` with `ELEPE_BROWSER` set to Chrome | Pass: 198 files, 4870 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check`, `build` | Pass |

Authored lines outside `openspec/`: `2e1a36e` 292 (288 added, 4 deleted); `3b22fca` 360 (332 added, 28 deleted); against `feat/local-log-5`, 652 (620 added, 32 deleted). The estimate for PR 6 was 160 to 230. Most of it is tests. Each commit is within 400; together they are not.

### Deviations

- The IPC case for extra arguments is in `src-tauri/tests/log_folder.rs`, because only integration tests can start a mock app on Windows.
- `FileManager` calls the opener's free function `open_path`, which takes a path, not `app.opener().open_path`, which takes a string.

### Captures

Chrome with a mocked backend and invented records, outside the repository: 2x, 3x and 4x, both faces, signed in and out, with and without the failure line, and over a loaded record, plus `settings-log.png` (3x, before, after, failure). The app was not started.

### Work unit evidence

| Evidence | 6a | 6b |
|---|---|---|
| Focused test | `cargo test -p elepe --lib -- commands::log commands::error config_tests` and `--test log_folder`: passed | `vitest run src/ipc/client.test.ts src/features/window`: passed within the full suite |
| Runtime harness | Procedure F (USER). The real opener and the permission have run in no app yet | Captures in the browser harness, then procedure F (USER) |
| Rollback boundary | Revert `2e1a36e` after `3b22fca`; the folder opens by hand | Revert `3b22fca` |

### Live check so far, and the place of the key (2026-12-23)

- Development copy, signed out, no record: one press on the key opened `%LOCALAPPDATA%\x8ar.elepe.dev\logs` itself in Explorer, and the panel did not change.
- The maintainer saw two places and chose the bottom of the panel, right above "Close": next to "Log out" a slip would log the listener out. Built in task 6.5b, below.

### Task 6.5b: the key above "Close" (`8d688b4`)

- The one `margin-top: auto` of the panel went from "Close" to the log key, so the key, its failure row and "Close" rest on the bottom together. The order of the rows, the tab order and the row totals did not change.
- RED: 3 failed (the style rule, and the end of the panel signed in and signed out). GREEN: the full UI suite, 198 files, 4872 passed, 4 skipped. `lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check` and `build` pass. No Rust file changed, so the cargo gates were not run again.
- Measured in Chrome with a mocked backend, 30 captures (2x, 3x, 4x, both faces; signed in, signed out, each with the failure line, and over a record): nothing overflows, and every row keeps its place when the failure line shows.
- Authored lines: 34 (26 added, 8 deleted).

### Procedure F, result (2026-12-23)

Development copy, signed out, no record, with the key in its final place:

- Keyboard: Tab reaches the key. Enter, then Space, each opened one Explorer window on `%LOCALAPPDATA%\x8ar.elepe.dev\logs`; the panel stayed open.
- Failure, with a file in the place of `logs`: "Log folder did not open" showed. Only its row changed in the picture, focus stayed on the key, and no Explorer window opened. The folder was put back afterwards, its log unchanged (same hash).
- Over a loaded record: not checked live, because that copy is not signed in. The captures of 6.5b show it.
- The maintainer approved the label, the place and the failure line.

### Procedure F as built (task 6.6)

1. In the worktree, `pnpm tauri dev`. With no record, open Settings and press "Open log folder". Explorer shows the inside of `%LOCALAPPDATA%\x8ar.elepe.dev\logs` (not its parent with `logs` selected), the panel stays open and nothing plays.
2. Put a record on and repeat. Then with the keyboard only: Tab to the key, press Enter, then Space.
3. To see the failure line in the app (development copy only), close it, then in PowerShell: `$d="$env:LOCALAPPDATA\x8ar.elepe.dev"; Rename-Item "$d\logs" logs.kept; New-Item -ItemType File "$d\logs"`. Start it, press the key: the line shows and nothing moves. Close it, then `Remove-Item "$d\logs"; Rename-Item "$d\logs.kept" logs`. That run writes no log.
4. Approve the label, its place and the line.

### Procedure G, result (task 7.1, 2026-12-23)

- Release copy built from merged `main` (`db4012d`). The maintainer listened with it for about an hour and forty minutes, then closed it.
- The log of that run has two lines: the start line (version, copy, Windows version) and "Elepé closed". It holds no album, artist or track name, no `spotify:` text and no `(withheld)`.
- Nothing failed in the run, so it does not show how the log tells a failure in real use. That was seen only in the forced cases of procedures D, E and F.
- Traffic was not captured. That nothing sends the log rests on reading the code (`verify-report.md`).
- The maintainer found one fault outside this change: the display goes on showing the previous track for 15 to 25 s after the next one starts. It comes from the read pace, not from the log, and goes in its own change.
