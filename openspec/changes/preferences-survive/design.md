# Design: Display choices that survive versions (preferences-survive)

Marks: **[V]** read in this repository or in the source of the locked crates. **[A]** assumption or estimate. **[U]** unknown, needs a test. Nothing was built or run for this design, and no real file of the program was opened.

## Corrections to the proposal

| The proposal says | What the code or a case shows | This design |
|---|---|---|
| The service remembers "what this session last read from or wrote to the file" | After a save that finds other values in the file, remembering those values would make the next save write the screen's defaults over them | It remembers the choices in force at the start, or at the last save that worked (decision 2) |
| "Not JSON" and "cannot be read" are two cases | `read_to_string` gives a read error for a file that is not UTF-8 [V], so such a file would never be saved again | Read bytes, then parse. Not UTF-8 is "not understood" |
| The broken file is **copied** aside | A copy can be cut short and needs its own flush | It is **renamed** aside. Same promise, fewer failures (decision 5) |
| Three source files | `InUse` needs the Windows error numbers | `io_code` in `storage.rs` changes too |
| 390 to 550 lines | More tests, and a leak test through the real wiring | 495 to 650 lines [A] |

## Technical Approach

All file work stays in `preferences.rs`. The service only remembers one more value. The domain core, the IPC and the screen do not change. No new dependency.

## Architecture Decisions

### 1. The struct is the list of choices

`Preferences` already turns into JSON with one key for each choice [V]. Reading, saving and the log all walk those keys, so no second list exists.

- **Reading.** For each key, an object with only that key and its value from the file is read as `Preferences`. `#[serde(default)]` fills the rest [V]. If it fails, that choice is not understood.
- **Saving.** `chosen` and `saved` are both turned into JSON objects and compared key by key.
- **The log** gets the key of our own struct, never one from the file.

To add a fifth choice: a field and its default in Rust. The compiler then asks for the default. TypeScript asks for it in `DEFAULT_PREFERENCES`, which has the type `Preferences` [V]. One test builds a `Preferences` with every choice different from its default, without `..`, and checks that each key differs from the default and comes back when another key is not understood. A new field breaks that test until it is added there.

| Rejected | Why |
|---|---|
| An enum of choices with a `match` for each step | Three more places to keep right |
| A macro that makes the struct | More code than it saves for four fields |
| One hand written line for each field | Easy to forget in the save |

**A whole number that fits no window size.** The spec reads -1 or a huge number as no choice, with no log line. They do not fit in `u32`, so before the check a whole number is brought to the nearest `u32`. It becomes 0 or the largest one, and `normalised` makes that none. A number in place of a switch is still not understood. A `deserialize_with` on the field was rejected: ts-rs 12.0.1 prints a build warning for it [V]. A later choice that may be negative must change this step.

### 2. What is remembered, and what counts as a change

The service holds two values: `current`, the choices in force, and `saved`, the choices in force at the start or at the last save that worked. **A choice changed when `chosen` and `saved` differ.** `saved` is set to `chosen` only after the save worked. What a save reads from the file never goes into `saved` or `current`.

The save writes a choice when it changed, or when the file lacks its key. A missing or broken file counts as an empty object, so all four go in with no special case.

| Case | What happens |
|---|---|
| `"crt": "soft"`, shown as on. The listener wants it on | There is nothing to press, so it is not a change and `soft` stays. Off writes `false`. On again writes `true` |
| Window size 7, another choice changes | Shown as automatic, and `saved` is automatic too. 7 stays. Choosing 2x replaces it |
| Not read at start, readable at the save | `saved` is the defaults. Only the choice just made goes in. The others stay in the file, also at later saves, and come back at the next start |
| Changed by hand while Elepé runs | The hand change stays, unless the listener changes that same choice. It shows at the next start |
| A save fails, then the listener goes back | `chosen` equals `saved` again, so nothing is pending. The file never had the first change |
| A save fails, then another choice changes | Both differ from `saved`, so both go out |
| Missing or broken at start, valid at the save | Same as "not read at start" |
| Good at start, missing at the save | A new file with the four in force |

Rejected: comparing with `current` (loses a failed save), and comparing with the file (turns a default shown on screen into a change).

### 3. Reading again at each save

It is needed, and it brings three cases:

| Since the start, the file | The save | On screen |
|---|---|---|
| Became broken | Goes to `preferences.unreadable.json`. The new file has the four choices **in force**, not the defaults | No change |
| Cannot be read, after the wait | Writes nothing, fails, stays pending | The new choice holds for the session |
| Has other values | They stay, except the choice that changed | No change until the next start |

A program that writes between our read and our rename loses its change. That is a few milliseconds, and only one copy of Elepé runs [V], so there is no file lock.

A save with no change still writes the file. The screen has no key that does this, so a check for it is not worth its code.

### 4. The wait

- **250 ms in all**, for one load or one save. One deadline is shared by its read, write and renames. A new try starts every 25 ms, and never after the deadline.
- **Errors 32 and 33** (`in_use`): for reading, for the temporary file and for the renames.
- **Error 5** only for the renames. Windows may give it when another program holds the target [U]. A read or a write with error 5 fails at once.
- The numbers mean other things on Linux, so the check has `cfg!(windows)`, as in `open.rs` [V].

`when_free` in `elepe-store` is private and tied to its own errors [V]. Sharing 10 lines would need a public function in the database crate, so `preferences.rs` has its own.

**The thread.** `preferences_set` is a plain command, so tauri-macros 2.7.2 calls it in place, with no task [V]. Tauri 2.12.1 calls the handler inside the request of the webview, and wry 0.57.4 runs that inside WebView2's own event [V]. WebView2 raises events on the thread that made the webview, here the main thread [A]. The start also reads the file on the main thread, inside `setup` [V], with the window hidden.

**What waits.** The service lock is held during the save, so `preferences_get` and a second `preferences_set` wait for it. They run on the same thread, so the real cost is the main thread: moving the window and the answers to other commands wait too. That is 250 ms at most plus the flush, a few ms on most disks [A]. Music, the turntable driver and the poller run on other threads [A].

| Rejected | Why |
|---|---|
| An async command | Pin and size would change off the main thread, for a rare quarter of a second |
| Dropping the lock before the save | Two saves could end in the wrong order |

### 5. The order of the write

1. Make the folder, read the file, build the new content.
2. Write `preferences.json.tmp` and `sync_all` it.
3. Only if the old file was not understood: rename it to `preferences.unreadable.json`, and log it.
4. Rename the temporary file to `preferences.json`.

| Crash after | `preferences.json` | Next start |
|---|---|---|
| Part of 2, or all of it | The old one, whole | Old choices. A `.tmp` is left |
| 3 | Not there. The broken one is whole under its new name | Defaults, as the broken file would give |
| 4 | The new one | New choices |

If step 3 fails, the save fails and the broken file is still in its place. If step 4 fails after step 3, the next save finds no file and writes the four in force.

**The `.tmp` file.** Nothing reads it, and the next save writes over it. No code removes it.

**Why rename and not `fs::copy` for step 3.** A rename is one step: no half copy, no second flush, and an earlier kept file is replaced only by a whole one. A copy cut short would destroy the earlier one first. `fs::copy` also copies the read-only mark, which could block the next copy [A]. The price is the second row of the table above, which costs nothing.

### 6. The log

All four are `WARN`. The names `kind` and `code` are already on the list in `log/fields.rs` as words of letters [V], so the list does not change. Neither name takes a value from the file.

```text
WARN the display preferences were not read kind=InvalidData
WARN a saved display choice was not understood code=crt
WARN the display preferences were not understood and were kept aside
WARN the preferences could not be saved kind=InUse
```

- `code` is `alwaysOnTop`, `accessibleFont`, `crt` or `windowScale`. One line for each choice, only at start.
- `kind` comes from `io_code`, which now answers `InUse` for 32 and 33. The line for the log folder shares `io_code` and gains the same word.
- The third line is written in `save`, right after step 3, because step 4 can still fail. The other three stay with the callers, as today [V].

`log_lines.rs` passes: fixed sentences, no `%` or `?`.

### 7. The comment of the type

The comment of `Preferences` says that unknown keys are ignored. It gains that a value not understood gives the default, and that a save keeps both. `cargo test -p elepe` then writes `Preferences.ts` again, and only its comment changes. It goes in the **same commit** as the Rust change, never edited by hand: CI fails when the two differ [V].

## Data Flow

    start:  file -> read -> each key alone -> Preferences -> window, fit, service (current = saved)
                                           -> not understood, problem -> log

    change: screen -> set -> window -> current -> save(chosen, saved)
                                                  read again -> merge -> .tmp -> (aside) -> rename
                             works: saved = chosen        fails: log, error, saved stays

## Interfaces

```rust
pub struct Loaded {
    pub preferences: Preferences,
    /// The keys of the choices whose value was not understood.
    pub not_understood: Vec<String>,
    /// The kind of failure, when the file as a whole could not be used.
    pub problem: Option<String>,
}

impl PreferencesFile {
    pub fn load(&self) -> Loaded;
    /// Writes what differs between `chosen` and `saved` over what the file holds now.
    pub fn save(&self, chosen: &Preferences, saved: &Preferences) -> io::Result<()>;
    /// Outside: could not be read. Inside: not understood. A missing file is an empty object.
    fn read(&self, deadline: Instant) -> io::Result<serde_json::Result<Map<String, Value>>>;
}

/// Behind the lock of the service. `PreferencesService::new` keeps its signature.
struct Choices { current: Preferences, saved: Preferences }

// storage.rs
pub(crate) fn in_use(error: &io::Error) -> bool; // 32 and 33, Windows only
```

The heart of the save:

```rust
let before = keyed(saved);
for (key, value) in keyed(chosen) {
    if !held.contains_key(&key) || before.get(&key) != Some(&value) {
        held.insert(key, value);
    }
}
```

`serde_json` sorts the keys, because `preserve_order` is off [V], so the order in the file changes. A number too long for 64 bits may lose digits [A]. The spec allows both.

## File Changes

| File | Action | Description |
|---|---|---|
| `src-tauri/src/preferences.rs` | Modify | Read by key, save by difference, wait, flush, keep aside |
| `src-tauri/src/preferences/tests.rs` | Modify | New cases. Two pinned tests change on purpose. `save` calls gain an argument |
| `src-tauri/src/commands/preferences.rs` | Modify | `Choices`, and `saved` moves only after a save that worked |
| `src-tauri/src/commands/preferences/tests.rs` | Modify | The cases of decision 2 |
| `src-tauri/src/lib.rs` | Modify | One log line for each choice not understood |
| `src-tauri/src/storage.rs` | Modify | `in_use`, and `InUse` in `io_code`, with a test |
| `src-tauri/tests/preferences.rs` | Modify | The new argument, and a start with one value not understood |
| `src-tauri/tests/log_leaks.rs` | Modify | A flow for the preferences, and its header comment |
| `ui/src/ipc/bindings/Preferences.ts` | Regenerate | Comment only |
| `docs/roadmap.md`, `docs/development.md`, `CHANGELOG.md` | Modify | The promise, the kept file, one line for listeners |

## Testing Strategy

Every failure has a real cause. Shipped code gets no feature, no `cfg(test)` branch and no public function for tests.

| Layer | What | How |
|---|---|---|
| File, both systems | Each choice not understood alone, whole numbers out of range, unknown and missing keys, not JSON, cut short, not an object, not UTF-8, older file | Write the file, then load or save |
| File, both systems | Cannot be read | A folder in place of the file |
| File, both systems | The write fails | A folder in place of the `.tmp`, as today [V] |
| File, both systems | Keeping aside fails | A folder with a file inside, named `preferences.unreadable.json`. The broken file must be unchanged |
| File, both systems | Broken twice | The kept file holds the second content |
| Service, both systems | Every row of decision 2, and what is in force after each | Real files and the fake window |
| Service, both systems | Not read at start, then readable | The folder is replaced by a good file before the save |
| Wiring | A start with one value not understood | Mock app, as today [V] |
| Leak test | The four lines, with planted names and values in the file, under a folder named like a listener | Mock app and `manage_preferences`, exact lines |
| Windows only, `cfg(windows)` tests | Held and let go after 100 ms, at load and at save | `share_mode(0)` and a thread, as in `backup/tests.rs` [V] |
| Windows only | Held longer than the wait: `InUse`, same bytes after | `share_mode(0)` |
| Windows only | Readable, but the rename is refused, then let go | `share_mode` for reading and writing, not for deleting. This also answers the [U] about error 5 |

CI runs on Ubuntu only [V]. The Windows tests run in `cargo test -p elepe` on a Windows machine, and that result goes in the apply progress. On Linux a rename that fails after a good read has no simple cause, so only Windows covers it. No test can show the flush. It is checked by reading the code.

## Threat Matrix

N/A. No routing, shell, subprocess, VCS or PR automation, executable-file classification or process integration.

## Delivery

One PR. Authored lines outside `openspec/`, additions plus deletions, without the generated file [A]:

| Part | Lines |
|---|---|
| Code | 160-210 |
| Tests | 320-415 |
| Docs and changelog | 15-25 |
| **Total** | **495-650**, under the limit of 800 |

## Migration / Rollout

None. The name and the format of the file stay, so the old code reads it after a revert.

## Risks

| Risk | Mitigation |
|---|---|
| Windows refuses a rename with an error other than 5, 32 or 33 | The Windows test shows it. The save then fails at once and stays pending |
| A slow disk makes the flush felt on the main thread | Rare, and only on a key press in Settings or on the pin |

## Open Questions

None for the maintainer.
