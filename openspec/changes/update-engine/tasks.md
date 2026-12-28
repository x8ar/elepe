# Tasks: Elepé can update itself (update-engine)

## SAFETY, read before any task

- Installers, uninstallers, `src-tauri/windows/check-installer.ps1` and programs built from the installer hooks **never run outside CI runners**. Building an installer is not running it.
- Never set `GITHUB_ACTIONS` or `RUNNER_ENVIRONMENT` by hand. The refusal step inside the workflow is the only place that blanks one.
- Never run `cmdkey`. The made-up login exists only inside the installer check on a runner.
- Tests never touch the real credential store, real data folders, the release address (`https://github.com/x8ar/elepe/releases/latest/download/latest.json`) or the release key. They use temporary folders, a local stand-in server, fakes and throwaway keys made for tests.
- **Only the maintainer makes and sees the release signing key.** An assistant never creates it, never asks for the private half or the password, and receives only public values. No secret value goes into a file, a log or a chat.
- No placeholder key is ever written into the settings, not even for one commit.
- **No phase before 13 may make any copy contact GitHub.**
- No test and no manual step may launch a downloaded or made-up file as a program.
- The maintainer's installed Elepé is never started or closed. A release build opens the real shelf: only the maintainer runs one.
- The repository is public: no path of a developer's computer and no user name in any file.

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 1,930 to 2,870 by the design forecast; two to three times that is likely (about 3,900 to 8,600). Tests included; `openspec/`, `Cargo.lock`, generated files and licence texts not counted |
| 400-line budget risk | High against 400. The maintainer's limit for this change is 800 per PR |
| Chained PRs recommended | Yes |
| Suggested split | 13 PRs, one per phase, in order; each has a planned place to split |
| Delivery strategy | ask-on-risk, settled by proposal decision 9: one after another into `main`, 800 per PR |
| Chain strategy | stacked-to-main |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

**Warning.** Earlier changes were written at two to three times their forecast. Treat every number as a floor. Use the split instead of cutting tests or comments. Both halves of a split pass the full checks, clippy included, on their own.

### Forecast per PR

| PR | Content | Forecast | At 3 times | If it heads past 800, split here (first half / second half) |
|---|---|---|---|---|
| 1 | Address in every failed-start box | 100-160 | 480 | Not expected. 1a: text and target (1.1, 1.2) / 1b: the ignored box test and docs (1.3) |
| 2 | Screen signals | 100-170 | 510 | 2a: Rust commands and log lines (2.1, 2.2) / 2b: UI signals (2.3, 2.4) |
| 3 | The box and the wait | 140-220 | 660 | 3a: pure state and heading as a value (3.2 to 3.5) / 3b: box, task and wiring (3.6, 3.7) |
| 4 | Machine and port in the core | 200-260 | 780 | 4a: versions, port, fake source, look rows (4.1 to 4.4) / 4b: choices, download and install rows (4.5, 4.6) |
| 5 | Release overlay and signed-version proof | 120-200 | 600 | 5a: overlay and signature reader (5.1 to 5.4) / 5b: the workflow step (5.5 to 5.7) |
| 6 | History that waits | 150-230 | 690 | 6a: queued writes and retry (6.1 to 6.4) / 6b: honest flush and exit (6.5, 6.6) |
| 7 | `PutAway` and the hold | 150-230 | 690 | 7a: the core command (7.1, 7.2) / 7b: driver and hold (7.3, 7.4) |
| 8 | `update.json`, look, download, limits | 200-260 | 780 | 8a: file and clock (8.1 to 8.6) / 8b: download and its limits (8.7 to 8.10) |
| 9 | Plugin adapter | 200-260 | 780 | 9a: dependency, licences, look and bad answers (9.1 to 9.5) / 9b: download, signatures, install (9.6 to 9.9) |
| 10 | Commands, event, bindings | 150-230 | 690 | 10a: DTOs and commands (10.1, 10.2) / 10b: event and UI client (10.3, 10.4) |
| 11 | The install step | 180-250 | 750 | 11a: the order and its stops (11.1, 11.2) / 11b: failures, closing, log (11.3 to 11.6) |
| 12 | One version over another in CI | 120-200 | 600 | 12a: the script / 12b: the workflow |
| 13 | Key, settings, wiring, docs | 120-200 | 600 | Code: never split, the engine turns on whole. Docs may follow in a second PR (13.11) |

### Suggested Work Units

| Unit | Goal | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|
| 1 | Every failed start names the download page | `cargo test -p elepe --lib start` | USER 1.4 | Revert the PR; text only |
| 2 | The screen says ready or failed | `cargo test -p elepe --all-features --locked` and `pnpm -C ui test` | Development copy, log line | Revert the PR |
| 3 | A blank screen ends in one box | `cargo test -p elepe --lib screen` | USER 3.8 | Revert the PR; signals stay, unused |
| 4 | The update rules, pure | `cargo test -p elepe-core --all-features update` | N/A: nothing uses it | Revert the PR |
| 5 | The signature carries the version | `cargo test -p elepe --lib config` | The `installer` CI job | Revert the PR; CI only |
| 6 | History is never dropped | `cargo test -p elepe --lib history` | N/A: needs a failing database; the tests are the proof | Revert the PR; no stored format changes |
| 7 | A guarded put-back | `cargo test --workspace --all-features --locked` | N/A: nothing sends it | Revert the PR |
| 8 | Looks and downloads, with limits | `cargo test -p elepe --lib update` | N/A: no source, so no request | Revert the PR |
| 9 | The adapter refuses everything bad | `cargo test -p elepe --lib update::plugin` | Local stand-in server inside the tests | Revert the PR; not registered |
| 10 | The screen can ask | `cargo test -p elepe --all-features --locked` and `pnpm -C ui test` | Development copy: state is `off` | Revert the PR |
| 11 | The order of an install | `cargo test -p elepe --lib update` | N/A: no source; real launch only in step 8 | Revert the PR |
| 12 | The listener's files survive | `cargo test -p elepe --lib config` | The `installer` CI job | Revert the PR; CI only |
| 13 | The engine is on | `cargo test --workspace --all-features --locked` | `installer` CI job; step 8 rehearsal | Revert this PR alone and the engine is off |

## How every phase works

- One writer, tasks in order, one PR at a time into `main`. Nothing runs in parallel between PRs. USER steps 13.1 to 13.4 may be done at any time before phase 13.
- **TDD:** write the tests, run them, see them fail (RED) for the reason written in the task, write the code until they pass (GREEN), tidy. Record both outputs in `apply-progress.md`. A case that already passes is a guard: record that. A build failure from a missing name is a RED: record it. Test names may change; the cases may not.
- Tests ship in the same commit as their code. Each RED and GREEN pair is one Conventional Commit, with no AI attribution. Every commit passes `cargo test --workspace` and clippy by itself. Where a pair alone would warn about unused code or change a binding the UI does not follow, it goes in one commit with the pairs that complete it. Code that nothing calls until a later phase must not warn (public in the library, or a reasoned `expect`).
- Never edit `ui/src/ipc/bindings/` by hand: `cargo test` writes it.
- `pnpm -C ui test` runs alone, never beside a cargo command. A new worktree needs `pnpm install` and `pnpm -C ui build` once.
- **Full checks (the gate of each PR):**
  1. `cargo fmt --all --check`
  2. `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings`
  3. `cargo test --workspace --all-features --locked`
  4. `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'`
  5. `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`
  6. `pnpm -C ui notices:check` after a change to a `Cargo.toml` or a `package.json`
- **Line count:** added plus deleted from `git diff --numstat <base>...HEAD`, without `openspec/`, `Cargo.lock`, generated files and licence texts. The base is `main` after the previous merge. Count after each commit. Over 800: stop, report, use the split above.
- Each PR ends in a **STOP**. Push, pull request and merge are the maintainer's. The next phase starts from `main` after the merge.
- Tasks marked USER are the maintainer's. An agent ticks one only when the maintainer has given their word, and notes it there.
- **`client-id-setup` must be archived before the `local-log` delta of this change is merged into the main specs.** The delta starts from that change's text.
- Order that matters: 2 before 3; 4 before 8; 6 and 7 before 11; 8 before 9 and 10; 5 before 12 and 13.

## Phase 1: The address in every failed-start box (PR 1)

Serves: app-launch "What the box says", "The box opens what it names". Design decision 9. Ready to code now.

- [x] 1.1 RED: in the tests of `src-tauri/src/start.rs`: every failure except `Database(Newer)` holds, word for word, "You can download the newest version here:" and on the next line `https://github.com/x8ar/elepe/releases`, after the reason and before the folder, with a blank line around the pair; `Database(Newer)` keeps its text byte for byte and holds the address once; `DataFolder` has the reason and the two lines only; every box, with and without an identifier, links `releases`; `target("releases")` gives the fixed page for every failure and any other word still gives nothing. Change the expectations of `each_box_links_the_address_and_the_folder_it_names`, `any_other_word_gives_no_target`, `each_failure_says_why_and_where_the_log_is`, `each_database_failure_says_why_and_where_the_files_are`, `locked_and_held_share_a_text_and_only_newer_gives_the_address` and `with_no_data_folder_the_box_names_no_log`. Fails because only the newer database box has the address and `target` answers it for that case alone. Run `cargo test -p elepe --lib start`.
- [x] 1.2 GREEN: in `src-tauri/src/start.rs`, `body` adds the two lines for every failure but `Newer`, the link is `<a href="releases">`, `target` accepts `releases` for every failure; correct the doc comments of the module and of `RELEASES`. `src-tauri/src/start/dialog.rs` needs no change. Commit `feat: every failed start says where to download Elepé` (with 1.1).
- [x] 1.3 Check that `src-tauri/tests/start_box.rs` still shows each different text once, and add the line under "Unreleased" in `CHANGELOG.md`. Commit.
- [x] 1.4 USER: see the boxes. (Approved by the maintainer on 2026-12-28, from pictures of the 11 real boxes; the click on the address is covered as `apply-progress.md` says.) Run `cargo test -p elepe --test start_box -- --ignored`, read each box, try the address once. The words were approved on 2026-12-25; only a difference needs a new word. **Blocks the merge.**
- [x] 1.5 Full checks and line count; record both.

**STOP 1.** Safe to merge alone: text in an existing box only; nothing new is called, stored or sent.

## Phase 2: The screen says it is there (PR 2)

Serves: app-launch "A screen that does not appear or stops working" (signals); local-log (screen lines). Design decisions 8, 10, 11.

- [x] 2.1 RED: in the new `src-tauri/src/commands/screen.rs` tests: `screen_ready` and `screen_failed` take no argument, write one fixed line each (a failure as a warning) and answer nothing. In `src-tauri/src/config_tests.rs`: the exact command list holds `allow-screen-failed` and `allow-screen-ready`. In `src-tauri/tests/log_leaks.rs`: both flows write no planted value. Fails because the commands and permissions do not exist.
- [x] 2.2 GREEN: create `src-tauri/src/commands/screen.rs`; name it in `src-tauri/src/commands/mod.rs`, `src-tauri/build.rs` (`COMMANDS`), `src-tauri/src/lib.rs` (`generate_handler!`) and `src-tauri/capabilities/default.json`. Commit with 2.1.
- [x] 2.3 RED: create `ui/src/features/screen/screenSignals.test.tsx`: ready is sent after the first commit and not before; not sent when the drawn tree throws while drawing; an uncaught error sends failed with no text; a rejected call is swallowed; a second effect run (StrictMode) is harmless. In `ui/src/ipc/client.test.ts`: the two calls take no argument. Fails because neither the component nor the calls exist. No `requestAnimationFrame`.
- [x] 2.4 GREEN: create `ui/src/features/screen/ScreenReady.tsx` (beside `<App/>`, `useEffect`) and `ui/src/features/screen/screenSignals.ts`; add the calls in `ui/src/ipc/client.ts`; in `ui/src/main.tsx` render `ScreenReady` and pass `onUncaughtError` to `createRoot`. Commit with 2.3.
- [x] 2.5 Full checks and line count; record both.

**STOP 2.** Safe to merge alone: two signals that only write a log line; no box yet, no visual change.

## Phase 3: The box for a blank or broken screen (PR 3)

Serves: app-launch "A screen that does not appear or stops working", "The box opens what it names"; local-log (screen lines). Design decision 8.

- [x] 3.1 MEASURE (design item 6, needs PR 2): on the development copy, from a cold start, take the time between the start line and the ready line of the log; repeat three times, on a slow machine too if there is one. Record it in `apply-progress.md`. **Under 10 s:** keep 20 s. **10 s or more:** stop and ask the maintainer for a longer wait; never shorter than 20 s. The first run after installing cannot be measured here (no installer runs outside CI): record it as a check of the step 8 rehearsal.
- [x] 3.2 RED: create `src-tauri/src/screen.rs` tests for the pure state: the wait is 20 ticks of one second counted from the showing of the window and a test holds the number, not lower than 20; ready before the end gives no box; no signal gives one box at 20, not at 19; ready while a wait box is open means "stay" at closing; failed means "close" at closing, also after ready, also while a wait box is open; at most one box per run; a failure after a box was shown gives none; a tick after a long sleep counts as one; a development identity is never armed. Fails because the module is empty.
- [x] 3.3 GREEN: the state in `src-tauri/src/screen.rs`. Commit with 3.2 and the callers of 3.7, or keep it warning free.
- [x] 3.4 RED: in `src-tauri/src/start.rs` tests: a box value with heading, text and links; the screen box is exactly "Elepé could not show its screen.", "Download the newest version and install it over this one. Your shelf and history are kept." and `https://github.com/x8ar/elepe/releases`; no folder, no internal text; its plain form has the same words; `releases` opens the page and `folder` opens nothing; every failed-start text is unchanged since phase 1. Fails because the heading is fixed to "Elepé could not start."
- [x] 3.5 GREEN: in `src-tauri/src/start.rs` and `src-tauri/src/start/dialog.rs` take heading, text and links as a value for both boxes. The design calls the value `Notice`, but a trait `Notice` already exists in `start.rs`: use another name (for example `BoxContent`). Update `src-tauri/tests/start_box.rs` to show the screen box too. Commit.
- [x] 3.6 RED: in `src-tauri/src/screen.rs` tests with paused time and a fake notice and fake exit: the box runs off the main thread and a late ready is still taken; closing a failed or unanswered box calls exit once with code 0; closing after a late ready calls nothing; closing Elepé before 20 s shows no box; a start that already failed shows none; the two log lines are fixed sentences. Fails because nothing drives the state.
- [x] 3.7 GREEN: the task in `src-tauri/src/screen.rs`; armed in `src-tauri/src/lib.rs` after `start::window_shown()` for the release identity only; `src-tauri/src/commands/screen.rs` feeds it; exit goes through `AppHandle::exit(0)` so the normal goodbye runs; `src-tauri/tests/log_leaks.rs` covers both lines. Commit with 3.6.
- [x] 3.8 USER: (approved by the maintainer on 2026-12-28, from a picture of the real box) see the screen box with `cargo test -p elepe --test start_box -- --ignored`, read it and try the address. The words were approved on 2026-12-25. **Blocks the merge.**
- [x] 3.9 Docs: `CHANGELOG.md` line. Full checks and line count; record both.

**STOP 3.** Safe to merge alone: works with no network and no updater; a development copy is not armed; a screen that draws in time changes nothing.

## Phase 4: The rules in the core (PR 4)

Serves: app-update "Only a higher version is offered", "Not now and skip this version", "Nothing is installed without a yes", "One update at a time", "Never while a side plays" (at the yes). Design decision 1.

- [x] 4.1 RED: create `crates/elepe-core/src/update/tests.rs`: a version text over 32 characters or not semver is `BadAnswer`; `1.10.0` is higher than `1.1.0`; an equal or lower version from the source is "nothing higher"; an older offer is dropped by it. Fails because the module does not exist.
- [x] 4.2 GREEN: create `crates/elepe-core/src/update/mod.rs` and `crates/elepe-core/src/update/source.rs` (`Problem`, `Package`, `Progress`, `UpdateSource` with look, download, install); register in `crates/elepe-core/src/lib.rs`; add `semver` to `Cargo.toml` and `crates/elepe-core/Cargo.toml`; add `crates/elepe-core/src/testing/update.rs` (fake source that counts calls) in `crates/elepe-core/src/testing/mod.rs`.
- [x] 4.3 RED: the look rows of the design table: any phase but downloading and installing goes to looking; offered; skipped and put off are not offered automatically and are offered when asked for; an automatic failure keeps the previous phase and sets no problem; an asked failure sets one; a look due during a download or install waits. Fails because no transition exists.
- [x] 4.4 GREEN: the look transitions in `crates/elepe-core/src/update/mod.rs`. Commit 4.1 to 4.4.
- [x] 4.5 RED: the choice rows: update with no side goes to downloading; with a side playing stays offered with `SidePlaying` and nothing is downloaded; a second update answers `UnderWay`; a stale version answers `NoOffer`; not now and skip go to idle; download done goes to installing; a failure or refusal returns to offered with its problem and keeps no bytes; a failed update is never started again without a new choice. A choice that names the offered version while a look is running counts as from offered (the design table is silent; record it). Property test: no event sequence installs without a choice of that version. Fails because the choices do not exist.
- [x] 4.6 GREEN: the transitions. Commit with 4.5.
- [x] 4.7 Full checks, `pnpm -C ui notices:check`, line count; record them.

**STOP 4.** Safe to merge alone: pure code that nothing calls; no request is possible.

## Phase 5: Release overlay and proof of the signed version (PR 5)

Serves: release-build "Only a release build needs the signing key", "CI proves that the signature carries the version". Design decision 6, section 12.

- [x] 5.1 RED: in `src-tauri/src/config_tests.rs`: `bundle.createUpdaterArtifacts` is on in `src-tauri/tauri.release.conf.json` and absent from every other config; no config holds a `plugins.updater` section or a key. Fails because the overlay does not exist (the absence half is a guard).
- [x] 5.2 GREEN: create `src-tauri/tauri.release.conf.json`. Commit with 5.1.
- [x] 5.3 RED: in `src-tauri/src/config_tests.rs`, Windows only, run `src-tauri/windows/check-signature.ps1` on made-up signature files in a temporary folder: the right version passes; no version and another version fail; a file that does not decode fails. Fails because the script does not exist. The script only reads text and is safe to run anywhere; keep it ASCII.
- [x] 5.4 GREEN: create `src-tauri/windows/check-signature.ps1`: decode the `.sig`, read `version:` in the trusted comment, compare with the root `Cargo.toml`. Read the exact form of that comment in the CLI source at 2.12.1 first. Commit with 5.3.
- [x] 5.5 RED: in `src-tauri/src/config_tests.rs`: the `installer` job makes a throwaway key in `RUNNER_TEMP` with a random password, masks it, builds with the overlay, runs the signature check and deletes the key; no workflow reads a secret; `the_workflows_upload_and_publish_nothing` still holds. Fails because the workflow has no such step.
- [x] 5.6 GREEN: in `.github/workflows/ci.yml`. Mask before first use; send the output of the key generation to nowhere; delete the key in a step that always runs. Exact signer flags are checked at that moment. If the CLI asks for a public key when the overlay is on, the temporary config made on the runner carries the **throwaway** public key; nothing is committed. Commit with 5.5.
- [x] 5.7 MEASURE (design items 3 and 5), on the CI run of this PR: does `tauri build` write `version:`; size of the installer; time of the job. Read the whole log for a key or password. Record all in `apply-progress.md`. **Version present:** done. **Absent or different:** in this order, (a) sign as a separate step given the version, (b) a newer Tauri tool, (c) **stop: USER decision** on the fallback (strict option off), which changes spec, setting and test together. **Job near 15 minutes or more:** the second build of phase 12 runs on `main` and on demand only.
- [x] 5.8 Full checks and line count; record both.

**STOP 5.** Safe to merge alone: CI and a release-only overlay; ordinary builds need no key; no copy gains any behaviour.

## Phase 6: History that waits until it is written (PR 6)

Serves: app-update "The record is put back and the history written first". Design decision 4.

- [x] 6.1 Guard: run `cargo test -p elepe --lib history` and record the count.
- [x] 6.2 RED: in `src-tauri/src/runtime/history/tests.rs` with the `Flaky` log: a failed write stays queued with its original times; later writes of the same placement wait behind it and keep order; other placements go on; it is tried again on the next event and on a flush, and written once. Change `a_failed_start_loses_that_side_and_the_next_side_opens_the_listen`, `a_failed_side_does_not_stop_the_album_from_being_completed` and `hearing_in_full_after_a_lost_start_still_records_the_album` to the new behaviour, with new names. Fails because `Recorder` logs and drops a failed write.
- [x] 6.3 GREEN: the queue in `src-tauri/src/runtime/history.rs`. Commit with 6.2.
- [x] 6.4 Check that a failing write is logged by its kind only and not once per retry in a tight loop, with a case in `src-tauri/src/runtime/history/tests.rs`.
- [x] 6.5 RED: in the same tests: `flush` answers whether the queue is empty; `flush_within` is false after a failed write and on a stuck log, true when all is written. Fails because `flush` answers once events are handled.
- [x] 6.6 GREEN: `src-tauri/src/runtime/history.rs`; the exit warning in `src-tauri/src/lib.rs` then tells the truth. `src-tauri/tests/log_leaks.rs` stays green. Commit.
- [x] 6.7 Full checks and line count; record both.

**STOP 6.** Safe to merge alone: better on its own; a failed write is now kept instead of lost. Accepted: a write that can never succeed will block updates until Elepé is opened again.

## Phase 7: `PutAway` and the hold (PR 7)

Serves: app-update "Never while a side plays", "The record is put back and the history written first", "A failed update leaves Elepé usable". Design decision 4.

- [x] 7.1 RED: in `crates/elepe-core/src/turntable/tests/commands.rs` and `tests/properties.rs`: `Command::PutAway` is refused while playing and changes nothing; in every other state (nothing on, cued, needle up, runout) it gives the same state and effects as `Eject`; the property tests include it. Fails because the command does not exist.
- [x] 7.2 GREEN: `crates/elepe-core/src/turntable/types.rs` and `crates/elepe-core/src/turntable/machine.rs`. Commit with 7.1.
- [x] 7.3 RED: in `src-tauri/src/runtime/tests/side.rs` (or a new `runtime/tests/put_away.rs`) with `FakePlayback` and paused time: a playing side answers `SidePlaying` with no call to Spotify; a drop or a load queued after the put-back is refused with `InvalidTransition`; `Eject` passes during the hold; the hold ends when its owner ends, times out or panics; a request whose owner gave up does nothing; after a stop the next load works; a Spotify error still leaves the record put back. Fails because `put_away` and `Hold` do not exist.
- [x] 7.4 GREEN: `Hold`, `PutAwayError` and `DriverHandle::put_away` in `src-tauri/src/runtime/driver.rs`, the driver keeping a `Weak`. Commit with 7.3.
- [x] 7.5 Full checks and line count; record both.

**STOP 7.** Safe to merge alone: nothing sends the request, so the hold is never on.

## Phase 8: `update.json`, the clock, look and download (PR 8)

Serves: app-update "A development copy never looks", "When Elepé looks", "Looks and downloads end", "Not now and skip", "What is remembered", "Nothing is installed without a yes", "One update at a time", "Closing Elepé during an update"; local-log. Design decisions 1, 2, 3, 11.

- [x] 8.1 RED: create `src-tauri/src/update/file.rs` tests in temporary folders: every row of design decision 2 (missing with no line; unknown keys kept; a value of the wrong kind absent while the other holds; not JSON renamed to `update.unreadable.json` before the next save; unreadable or held never replaced; failed save keeps the choice for the run). Warnings with `kind` for not read, not understood (a wrong value too, as the local-log delta asks), kept aside and not saved. Fails because the module does not exist.
- [x] 8.2 GREEN: `src-tauri/src/update/file.rs` on `JsonFile` (`src-tauri/src/json_file.rs`), `src-tauri/src/update/mod.rs`, `pub mod update` in `src-tauri/src/lib.rs`. No database use.
- [x] 8.3 RED: create `src-tauri/src/update/service.rs` tests with `FakeClock`, the fake source and paused time: one look 10 s after the window is shown and none before; a wake each minute; due at 24 h of wall clock time, also across a jump as after sleep; a `lastCheck` in the future is due and is overwritten; `lastCheck` is written when a look starts; a failed look counts and is not repeated in a loop; not now is never written and returns after a restart of the service; skip survives it; with **no source** there is no timer, no file write and every request answers `Off`, also after more than 24 h. Fails because there is no service.
- [x] 8.4 GREEN: the clock and the requests in `src-tauri/src/update/service.rs`. Commit 8.1 to 8.4.
- [x] 8.5 RED: the limit of a look: 15 s, held by a test; a source that never answers ends as `TimedOut`, playback and service untouched, a later look works; an asked look returns offer, up to date or a fixed code. Log lines: each look ends with one fixed `code` (`Offer`, `UpToDate`, `Skipped`, `PutOff` for a version put off by "not now", or the problem), never a version or address. Fails because a look has no limit and writes no line.
- [x] 8.6 GREEN: `src-tauri/src/update/service.rs`; widen `src-tauri/src/log/fields.rs` only if a code does not fit a word. Commit.
- [x] 8.7 RED: the download limits: 10 min in all, 30 s with no new bytes, 200 MiB announced or received; each ends as failed with its code, drops the future, keeps no bytes and allows a new attempt; no download without a choice; after a failure nothing starts by itself, also after a restart; two presses give one download; a daily look waits; progress is published at most four times a second. Fails because nothing watches the download.
- [x] 8.8 GREEN: one loop fed by the progress channel in `src-tauri/src/update/service.rs`, with the end-of-download line (`Done` or the problem). Commit with 8.7.
- [x] 8.9 RED then GREEN: closing during a look or a download does not wait for it, runs nothing, leaves no file; a new service offers the version as new. `UpdateService::close()` in `src-tauri/src/update/service.rs`. Add the service flows with a fake source to `src-tauri/tests/log_leaks.rs`. Commit.
- [x] 8.10 Full checks and line count; record both.

**STOP 8.** Safe to merge alone: no copy builds the service and no real source exists, so no request can be made.

## Phase 9: The plugin adapter (PR 9)

Serves: app-update "What a look sends", "Only a higher version is offered", "Only a correctly signed file is run", "A failed update leaves Elepé usable"; local-log. Design decisions 3, 5, 6, "What the source of the plugin says".

- [x] 9.1 MEASURE (design item 4): pin `tauri-plugin-updater = "=2.14.1"` with default features off (no `zip`, keep its TLS) in `src-tauri/Cargo.toml`; build against tauri 2.12.1; run `pnpm -C ui notices:check`. If the version moved, read its source again first. **Builds and licences pass:** go on. **Does not build:** stop and report. **A new licence:** **USER decision** before `about.toml` changes.
- [x] 9.2 MEASURE (design items 1 and 2), with a scratch test that is not committed, against a local server: does the plugin load with no config section; does dropping the download close the connection. **No section fails:** the plugin is registered only in phase 13, and the tests give it a test section. **Connection stays open:** set a limit on the client through `configure_client`, and record it. **Cannot replace `on_before_exit`:** stop, the design is revised.
- [x] 9.3 Update `Cargo.lock`, `about.toml` if approved and `THIRD-PARTY-NOTICES.txt` (generated by `pnpm -C ui notices`). Keep `reqwest` at the plugin's major version (0.13).
- [x] 9.4 RED: create `src-tauri/src/update/plugin/tests.rs` (unit tests, so the plain HTTP test constructor stays inside the crate), local server: not found, not JSON, no version, no file address, no signature, no entry for this system, a version too long or not semver, equal and lower, `1.10.0` offered, a never-answering server; the release constructor refuses a file address that is not HTTPS and builds its client with `https_only`, so a redirect cannot leave HTTPS; the requests hold no Elepé version, identifier, token, Client ID or listener data in address, headers or body; an unknown error becomes `Unknown` and its text goes nowhere. Fails because there is no adapter.
- [x] 9.5 GREEN: create `src-tauri/src/update/plugin.rs`, look part, always from `app.updater_builder()`; it keeps the plugin's `Update` between look and download and refuses another version. Commit with 9.3.
- [x] 9.6 RED: download, in the same tests, with a throwaway key made by the test (add the test-only signing crate under `dev-dependencies`): the right file gives a `Package`; another key, no signature, one changed byte, a cut file, a signature without a version, and a signature for `1.0.0` offered as `1.3.0` are each refused with their code and give no package; a dropped connection allows a new attempt. Fails because download is missing.
- [x] 9.7 GREEN: the download part with `requireSignedVersion` set by the test config. Commit.
- [x] 9.8 RED then GREEN: install. Our own `on_before_exit` writes one fixed line and does **not** call the default cleanup; a test calls that function alone and reads the line. An install that fails returns `NotSaved` or `NotLaunched` and never panics. **Before writing a test that calls the plugin's `install`, find in its source a way that cannot launch anything and cannot end the test process.** If there is none, do not write it: record the gap for the step 8 rehearsal. Commit.
- [x] 9.9 RED then GREEN: in the adapter tests with `src-tauri/src/test_log.rs`: a marker in the answer, the file address and the error text of a look, a download and an install appears in no log line, and each has a line with a fixed code. Commit.
- [x] 9.10 Full checks, `pnpm -C ui notices:check`, line count; record them.

**STOP 9.** Safe to merge alone: the plugin is not registered and `PluginSource` is built only by tests, which talk to the local machine.

## Phase 10: Commands, event and bindings (PR 10)

Serves: app-update "What the screen can ask and learn", "A development copy never looks". Design decisions 7, 10.

- [x] 10.1 RED: create `src-tauri/src/commands/update.rs` tests: `update_state`, `update_check`, `update_start`, `update_not_now`, `update_skip` answer as the design table; a choice takes only a version; with no source every request answers `off` and nothing is sent, downloaded or run; an offer made before anyone listens is in `update_state`. In `src-tauri/src/config_tests.rs`: the five permissions in the exact list, and `no_plugin_command_is_exposed_to_the_webview` refuses `updater:` too (guard). Fails because the commands do not exist.
- [x] 10.2 GREEN: create `src-tauri/src/commands/update.rs`; the four places (`src-tauri/build.rs`, `src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`, `src-tauri/src/config_tests.rs`) and `src-tauri/src/commands/mod.rs`; `UpdateSnapshot` and `UpdateAnswer` with ts-rs; manage the service in `src-tauri/src/lib.rs` **with no source for every copy**. Commit with the generated bindings.
- [x] 10.3 RED: in `ui/src/ipc/client.test.ts` and `ui/src/ipc/events.test.ts`: the five calls and `update://state`; in the service tests: every change emits the snapshot, progress at most four times a second. Fails because the calls and the event do not exist.
- [x] 10.4 GREEN: `ui/src/ipc/client.ts`, `ui/src/ipc/events.ts`, the emit in `src-tauri/src/commands/update.rs`. No component uses them and no `package.json` gains the plugin's package. Commit.
- [x] 10.5 Full checks and line count; record both.

**STOP 10.** Safe to merge alone: every request answers `off`; the screen looks as before and has no updater permission.

## Phase 11: The install step (PR 11)

Serves: app-update "Never while a side plays", "The record is put back and the history written first", "A failed update leaves Elepé usable", "Closing Elepé during an update"; local-log. Design decisions 4, 5.

- [x] 11.1 RED: in `src-tauri/src/update/service.rs` tests with a fake source, driver on `FakePlayback`, the recorder and paused time: the order is put-back and settled (10 s together), no pause waiting for a retry, history flush (5 s), closing flag, install on a blocking thread; side playing at the yes and a needle drop during the download both give `SidePlaying`, no installer, and nothing installs when the side ends; needle up writes the play before install; nothing on the platter still flushes; silence and `PauseWillRetry` give `PlayerSilent`; a history that fails gives `HistoryNotWritten` with the writes still queued; a Spotify error goes on to install; a drop or load before the installer starts no side. Fails because installing does nothing.
- [x] 11.2 GREEN: the install step in `src-tauri/src/update/service.rs`, holding the `Arc<Hold>` for its whole length. Commit with 11.1.
- [x] 11.3 RED: failures: a fake install that returns `NotLaunched` or `NotSaved` leaves the service `offered` with that problem, the hold gone, a record loadable and playable, and a new try possible; no retry by itself. Then `close()` at every step (before put-back, during it, during the flush, right before launch) runs no installer. Fails because the problem and the flag are not handled.
- [x] 11.4 GREEN: in `src-tauri/src/update/service.rs`; in `src-tauri/src/lib.rs` the exit handler calls `UpdateService::close()` first. Commit with 11.3.
- [x] 11.5 RED then GREEN: log order for an installed update (look, download, installer start), one fixed code for each refusal or failure, no address or path; extend `src-tauri/tests/log_leaks.rs` with the install flows. Commit.
- [x] 11.6 Full checks and line count; record both.

**STOP 11.** Safe to merge alone: no copy has a source, so no offer can exist and the step cannot start.

## Phase 12: One version over another in CI (PR 12)

Serves: release-build "One version over another is checked in CI"; app-update "The install is passive and keeps the listener's files". Design section 12.

- [x] 12.1 RED: in `src-tauri/src/config_tests.rs`: the `installer` job builds a second installer with a higher version given by a file made in `RUNNER_TEMP`; `check-installer.ps1` runs it with `/P /UPDATE` and without `/R`; it plants a marker, `preferences.json`, `update.json`, `spotify.json`, the database, a log file and the made-up login, and asserts each unchanged and the program's version is the higher one; the refusal outside hosted runners stays the first step; nothing is uploaded. Fails because none of this is there.
- [x] 12.2 GREEN: `src-tauri/windows/check-installer.ps1` (ASCII). **Never run it locally.** It never starts the installed program.
- [x] 12.3 GREEN: `.github/workflows/ci.yml`: keep the first installer aside before the second build. Commit with 12.1 and 12.2.
- [x] 12.4 RED then GREEN: in the script, after the update, a self-check that removes a planted file and requires the "kept" assertion to fail, and requires the version assertion to fail for the old number; a config test holds that the self-check exists. It proves the two failing scenarios of release-build.
- [x] 12.5 MEASURE (design item 5), on the CI run: time of the whole job. **Under 15 min:** it may run on pull requests too. **Otherwise:** the second build and its check run on `main` and on demand only. Record it. Read the CI output for a key or password.
- [x] 12.6 Full checks and line count; record both.
- [x] 12.7a RED then GREEN: added in this phase, since 3 of about 48 CI runs hung for 5 minutes at "install /P over it". In `check-installer.ps1`, a program that passes its limit has its process tree and the texts of its windows printed before it is stopped, also an uninstaller that goes on in its copy; the limit is 90 s; no retry. Config tests hold it.
- [x] 12.7b RED then GREEN: the passive install over a copy says `/P /UPDATE`, as every update does; the plain `/P` over the same version, which runs the old uninstaller, is gone (design section 12). Commit with 12.7a.

**STOP 12.** Safe to merge alone: CI only; nothing reopens, so no release copy starts on the runner.

## Phase 13: The key, the settings and the engine turned on (PR 13)

Serves: app-update "What every installed copy trusts is fixed", "A development copy never looks", "When Elepé looks". Design decisions 6, 7.

Steps 13.1 to 13.4 are the maintainer's and can be done any day before this phase, once the test text of 13.0 has been written (it is committed with 13.6). An assistant gives the exact commands at that moment, after checking them against the tool's version.

- [x] 13.0 Write the small public test text `src-tauri/tests/fixtures/release-key-check.txt` (one fixed line). Check that `.gitattributes` keeps its bytes as written.
- [x] 13.1 USER: **make the key.** On your own computer, in a folder outside the repository, run the command you are given. It asks for a password: choose a long one and type it yourself. You get two files: the private key (secret, never send or copy it into the project) and the public key (its name ends in `.pub`, not secret).
- [x] 13.2 USER: **make two copies** of the private key: one in a private cloud folder that you share with nobody, in an account with two-step verification, and one on your phone, moved by cable. Keep the password only on paper, twice, in two different places, never beside a copy and never in a photo. (Changed by the maintainer on 2026-12-28; before, two offline copies.)
- [x] 13.3 USER: **check each copy.** From the first copy, and then from the second, sign the test file with the command you are given, typing the password. Each must finish with no error and make a `.sig` file. If one fails, make that copy again. If you lose the key or the password, installed copies can never be updated.
- [x] 13.4 USER: **hand over two public things:** what the `.pub` file holds, and the `.sig` file made from the test text. Nothing else, and never the private key or the password.
- [x] 13.5 RED: in `src-tauri/src/config_tests.rs`: the section `plugins.updater` has exactly the address, `pubkey`, `requireSignedVersion: true` and `windows.installMode: "passive"`, and no other key; a changed or empty key, another address, the strict option off or absent and any relaxing setting fail; the key equals `src-tauri/tests/fixtures/release-key.pub`; the committed signature `src-tauri/tests/fixtures/release-key-check.txt.sig` verifies the committed text with that key (verification crate under `dev-dependencies`). Fails because there is no section.
- [x] 13.6 GREEN: add both fixtures from 13.4 and the section to `src-tauri/tauri.conf.json`, all in one commit with 13.5.
- [x] 13.7 RED: `source_for(identity)` gives no source for development and one for release; the plugin is registered only for release; the service timer starts after the window is shown. Fails because every copy gets no source.
- [x] 13.8 GREEN: `src-tauri/src/lib.rs` (and `src-tauri/src/update/mod.rs`). Commit with 13.7. Do not start a release copy to try it.
- [x] 13.9 On the CI run: ordinary builds still need no private key; the signed-version proof and the version-over-version check still pass with the real public key in the settings. If the build refuses the throwaway key against it, the temporary config on the runner overrides the public key with the throwaway one.
- [x] 13.10 Check the threat rows marked N/A on the whole change and record it: no file is classified or run by its path; no Git command is run; nothing reads or makes commits; nothing pushes; nothing opens or changes a pull request.
- [x] 13.11 Docs: `docs/development.md` (how updates work, the key and its copies, strict signed versions and the fallback, the accepted temporary file risk, the installer left in the temporary folder, what step 8 and step 9 must carry: rehearsals, launch blocked by an antivirus, `/R` reopening, first run after installing, privacy note about the IP address) and `CHANGELOG.md`.
- [x] 13.12 Full checks, `pnpm -C ui notices:check`, line count; check every row of the coverage table against its test; record all.

**STOP 13.** Safe to merge alone: the engine turns on whole, with the real key. Until step 8 publishes, the address answers "not found" and an automatic look says nothing. Step 7 shows nothing yet, and the 1.1.0 gate keeps any installer from being given out. Rollback: revert this PR alone.

## Spec coverage

"Existing" is a test already in the repository that must stay green. "Step 7", "step 8" and "gate" (the 1.1.0 full chain gate of the proposal) mark what this change cannot prove alone.

### app-update

| Requirement and scenario | Proof |
|---|---|
| **A development copy never looks** | 8.3, 10.1, 13.7 |
| Runs for a long time | 8.3, 13.7 |
| A request in a development copy | 10.1 |
| **When Elepé looks** | 8.3, 8.5, 13.7 |
| A start | 8.3, 13.7; step 8 |
| No internet | 8.3 (look off the start path), 8.5; step 8 by hand |
| A day later | 8.3 |
| The clock is set back | 8.3 |
| A failed look on request | 8.5, 10.1 |
| **Looks and downloads end** | 8.5, 8.7 |
| An answer that never comes | 8.5, 9.4 |
| An endless download | 8.7 |
| **What a look sends** | 9.4 |
| The requests are observed | 9.4; step 8 |
| **Only a higher version is offered** | 4.1, 9.4 |
| A higher version | 4.1, 9.4 |
| The same or a lower version | 4.1, 9.4 |
| Missing or wrong `latest.json` | 9.4 |
| A file address without HTTPS | 9.4 |
| **Not now and skip this version** | 4.3, 4.5, 8.3; step 7 (the three keys) |
| Not now | 4.3, 8.3 |
| A skipped version stays skipped | 4.3, 8.3 |
| A higher version after a skip | 4.3 |
| Asking by hand after a skip | 4.3, 10.1 |
| **What is remembered** | 8.1 |
| A first start | 8.1, 8.3 |
| A broken file | 8.1 |
| One value that is not understood | 8.1, 8.3 |
| A file from a later version | 8.1 |
| The save fails | 8.1 |
| **Nothing is installed without a yes** | 4.5, 8.7 |
| An offer is left alone | 4.5, 8.7 |
| A failure is not repeated by itself | 4.5, 8.7, 11.3 |
| **Only a correctly signed file is run** | 9.6, 13.5 |
| A wrong signature | 9.6 |
| A signature without a version | 9.6 |
| A signed version that differs | 9.6; 5.7; step 8 |
| A file cut short | 9.6 |
| **What every installed copy trusts is fixed** | 13.5; gate (release build matches the key) |
| The address is edited | 13.5 |
| The key is edited or removed | 13.5 |
| Strict signed versions turned off | 13.5 |
| A relaxing setting is added | 13.5 |
| **One update at a time** | 4.5, 8.7 |
| Two presses | 4.5, 8.7 |
| A daily look during a download | 4.3, 8.7 |
| **Never while a side plays** | 7.3, 11.1 |
| A side plays at the yes | 4.5, 11.1 |
| A side starts during the download | 11.1 |
| A needle drop during the install step | 7.3, 11.1 |
| **The record is put back and the history written first** | 6.2, 6.5, 7.3, 11.1 |
| Needle up | 11.1 |
| Nothing on the platter | 11.1 |
| The history cannot be written | 6.5, 11.1 |
| Spotify does not answer | 11.1 |
| Spotify answers with an error | 7.3, 11.1 |
| **The install is passive and keeps the listener's files** | 12.1, 13.5 |
| From one version to the next | 12.1 to 12.3 (files); step 8 and gate (question-free, reopens, nothing plays) |
| **A failed update leaves Elepé usable** | 9.8, 11.3 |
| The installer does not launch | 11.3; step 8 by hand |
| A full disk | 9.8, 11.3; step 8 by hand |
| The internet drops during a download | 8.7, 9.6 |
| **Closing Elepé during an update** | 8.9, 11.3 |
| Closed during a download | 8.9 |
| **What the screen can ask and learn** | 10.1 to 10.4; step 7 |
| The screen is ready after the offer | 10.1 |
| Nothing visible in this change | 10.4; step 7 |
| The screen's permissions | 10.1 |

### release-build

| Requirement and scenario | Proof |
|---|---|
| **Only a release build needs the signing key** | 5.1, 5.5, 13.9 |
| A build with no key | 5.1; the CI `tauri-shell` and `windows` jobs, 13.9 |
| The CI output | 5.5, 5.7, 12.5 |
| **CI proves that the signature carries the version** | 5.3 to 5.7 |
| The version is in the signature | 5.7 |
| The version is missing or different | 5.3 |
| Nothing leaves the runner | 5.5 (existing upload test) |
| **One version over another is checked in CI** | 12.1 to 12.3 |
| The listener's files survive | 12.1, 12.2 |
| An update that loses a file | 12.4 |
| The program is not replaced | 12.4 |

### app-launch

| Requirement and scenario | Proof |
|---|---|
| **A screen that does not appear or stops working** | 2.1 to 2.4, 3.2 to 3.7 |
| The screen appears | 2.3, 3.2 |
| The screen never appears | 3.2, 3.4, 3.6 |
| A slow computer | 3.2, 3.6 |
| The screen fails later | 2.3, 3.2, 3.6 (exit runs the normal goodbye; history covered by existing exit tests) |
| Several failures | 3.2 |
| No internet | 3.4 (the box uses no network); USER 3.8 |
| A development copy | 3.2 |
| Closed before the wait ends | 3.6 |
| **What the box says** | 1.1, 1.2 |
| Content of the box | 1.1; USER 1.4 |
| The folder is usable | Existing (`the_folder_of_the_box_is_the_folder_of_the_log`) |
| A database failure names the data folder | 1.1 |
| A development copy names its own folder | 1.1 |
| A newer database says where to get the program | 1.1 |
| Every other failed start has the download lines | 1.1 |
| The rest of the texts is unchanged | 1.1 |
| **The box opens what it names** | 1.1, 3.4 |
| The releases page | 1.1, 3.4; USER 1.4, 3.8 |
| The folder | Existing (`a_link_word_gives_its_fixed_target`) |
| Links cannot be shown | Existing (plain box tests), 3.4 |

### local-log

| Requirement and scenario | Proof |
|---|---|
| **What the log never holds** | 2.1, 8.9, 9.9, 11.5 |
| A database that cannot be opened; A reply that cannot be read; A request that names an album; A failed login; A refused text | Existing |
| A failed update | 8.9, 9.9, 11.5 |
| **Privacy is checked by a test** | 8.9, 9.9, 11.5 |
| Clean log | 2.1, 3.7, 8.9, 9.9, 11.5 |
| A leak is caught | Existing |
| **Events that are recorded** | 2.1, 3.7, 8.1, 8.5, 8.8, 9.8, 11.5 |
| Start and exit; Login, logout and lost login; A failed command; A token that cannot be saved; A database failure names its case; A schema change is recorded | Existing |
| Preferences that are not read; A saved choice that is not understood; A broken file kept aside; Preferences that are not saved; Nothing from the file reaches the log; Normal differences between versions | Existing |
| A check and a cancel; A Client ID file that fails | Existing |
| An update that is installed | 9.8, 11.5 |
| A screen that does not appear | 3.6 |

The MUST lines on update file warnings are proven by 8.1; the exit line rule (installer line or exit line) by 9.8 and 11.5.

## Threat matrix

| Threat (design) | RED tests | Production |
|---|---|---|
| Documentation-like paths; Git repository selection; Commit state; Push state; PR commands | N/A in the design; confirmed by 13.10 | None |
| Forged, missing or foreign signature | 9.6 | 9.7 |
| Old signed file offered as new | 9.6 | 9.7, 13.6 |
| Signature without a version | 9.6, 5.3 | 9.7, 13.6 |
| Lower or equal version | 4.1, 9.4 | 4.2, 9.5 |
| Endless, huge or silent transfer | 8.7 | 8.8 |
| Malformed answer | 9.4 | 9.5 |
| Redirect to plain HTTP | 9.4 | 9.5 |
| Page in the webview tries to update | 10.1 | 10.2 |
| Two updates at once | 4.5, 8.7 | 4.6, 8.8 |
| Needle drop between check and install | 7.3, 11.1 | 7.4, 11.2 |
| Launch blocked by an antivirus | 11.3; by hand in step 8 | 9.8, 11.4 |
| Closing during any step | 11.3 | 11.4 |
| Temporary file replaced before launch | None: accepted by the design | 13.11 records the acceptance |
| Development copy contacts the address | 8.3, 13.7 | 8.4, 13.8 |
| Placeholder or wrong public key | 13.5 (and 5.1 until then) | 13.6 |
| Key in CI output | 5.5; output read in 5.7 and 12.5 | 5.6 |

## Scenarios and MUSTs without full automated proof

- The real launch, the end of the process, the reopening with `/R` and "nothing plays" afterwards: step 8 rehearsal and the gate.
- A real download from GitHub, an antivirus that blocks, a full disk on a real machine, a clean machine: step 8 by hand.
- How the boxes look: USER 1.4 and 3.8.
- The notice, its keys and what the listener is told: step 7.

## Points where the specs, the design and the code differ

The tasks follow the choice written here. Points 1, 2, 3, 7 and 8 were settled on 2026-12-25 in the spec and the design, which now say the same.

1. **"Not now" and a look asked for.** The spec drops the offer for the rest of the run; the design table offers it again on an asked look. Tasks follow the design (4.3).
2. **A value of the wrong kind in `update.json`.** The design keeps the other value and says nothing about a warning or keeping the file aside; the spec asks a file that is not understood to be kept aside, and local-log asks for a warning. Tasks keep the other value and warn (8.1); only a file that is not JSON is renamed.
3. **A put-off version in an automatic look** has no log code in the design; local-log asks for one. Tasks add `PutOff` (8.5).
4. **A choice while a look runs** is not in the design table. Tasks treat it as from "offered" (4.5).
5. **`Notice`** is both the design's new value and an existing trait in `start.rs` (3.5).
6. **Plain HTTP in tests only** means the adapter's tests are unit tests, not tests under `src-tauri/tests/` as the design's file list suggests; its log leaks are checked there (9.9).
7. **The design's install test with a fake launcher path** is not proven possible; 9.8 forbids it unless nothing can launch.
8. **The public test signature** is still an open question in the design; these tasks take it as yes (13.0 to 13.5).

## Phase 14: after the verification

Findings W1 and S1 of `verify-report.md`.

- [x] 14.1 RED: `src-tauri/src/screen.rs`, `src-tauri/src/start.rs` and `src-tauri/tests/second_launch.rs`: a second launch while the box is open raises the box and not the window; a box due and not yet seen is waited for; one closed before it is seen is looked for no longer; with no box the window comes forward; only a visible dialog of this process is a box.
- [x] 14.2 GREEN: the box is marked open from when it is due until it is closed, `Notice::raise` brings it forward on Windows, and `instance::come_forward` chooses between it and the window. Commit.
- [x] 14.3 RED: `src-tauri/src/config_tests.rs`: code that sets over the settings what a copy trusts is found in altered copies of the updater sources.
- [x] 14.4 GREEN: the guard reads `update/mod.rs`, `update/plugin.rs` and `lib.rs`, with the test-only `no_proxy` as the one exception. Commit.
- [x] 14.5 `design.md` and the `app-launch` delta: the exception of a second launch, as a MODIFIED "What a second launch does".
- [ ] 14.6 USER: by hand, on a release copy whose screen does not appear: open Elepé again while the box is open and see the box come forward with focus, also from behind other windows and with "always on top" chosen.
