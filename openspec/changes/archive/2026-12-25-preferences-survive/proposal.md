# Proposal: Display choices that survive versions (preferences-survive)

Marks: **[V]** read in this repository. **[A]** assumption or estimate. **[U]** unknown, needs a test. Nothing was built or run for this proposal, and no real file of the program was opened.

## Intent

`preferences.json` holds four choices: always on top, accessible font, the CRT effect and the window size. The roadmap promises that an older or newer file never resets them. Today that is not true:

- **One bad value resets everything.** The file is read as a whole, so one value of the wrong type gives the defaults for all four (`src-tauri/src/preferences.rs`) [V]. Two tests pin this [V].
- **The next change makes it permanent.** The defaults are in memory, and a change in Settings writes all four over the file [V].
- **A good file can be lost too.** If it could not be read at start, the next save replaces it the same way [V].
- **A save drops what it does not know.** Only the four known keys are written, so a key from a newer version disappears [V].

1.1.0 is the first installed version. What it does with the file of a later version cannot be fixed afterwards, so this ships before it.

**Success:** a choice changes only when the listener changes it.

## Scope

### In Scope

1. Reading value by value.
2. Saving only what the listener changed, over what the file holds at that moment.
3. Never replacing a file that could not be read, and keeping aside one that is not understood (decision 2).
4. A short wait when another program holds the file, and a flush to disk before the rename.
5. Log lines for each case, two spec deltas, the roadmap line, `docs/development.md` and a changelog line.

### Out of Scope

- New choices, and any change on screen or in IPC.
- A version number inside the file, backups of it, or repairing broken JSON.
- Telling the listener that a save failed (see "On screen").
- The database, the login and the uninstaller.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-shell`: "Display preferences persist" gains reading value by value, what a save keeps, and what happens to a file that is broken or could not be read. Its current scenarios stay.
- `local-log`: "Events that are recorded" gains a saved choice that was not understood and a file kept aside, with no value, no path and no key name taken from the file.

## Approach

### Reading

The file is read as a JSON object, and each of the four values is then understood on its own.

| The file | In memory | At the next save |
|---|---|---|
| Missing | Defaults | A new file with all four |
| A key is missing | Default for that one | The key is added |
| A value is not understood (`"crt": "soft"`) | Default for that one, the others stay | The value stays, unless the listener changes that choice |
| Window size outside 2x to 4x | Automatic, as today [V] | Same as above |
| An unknown key | Not used | It stays |
| Not JSON, cut short, or not an object | Defaults, as today [V] | Kept aside, then a new file with all four |
| Exists but cannot be read | Defaults for this session | Read again. If it still cannot be read, nothing is written |

### Saving

The service remembers what this session last read from or wrote to the file. A save then:

1. Reads the file again.
2. Changes only the choices that differ from what is remembered, and adds missing keys.
3. Writes the result. Only when that works does it update what is remembered.

This one rule covers three cases:

- **Newer, older, newer again.** 1.1.0 opens a file with `"crt": "soft"` and a key it does not know. The listener pins the window. Only `alwaysOnTop` changes, and the newer version finds the other two as it left them.
- **Not read at start.** The defaults are in force, but they are not changes. If the file can be read at the next save, only the choice just made goes in. The others come back at the next start, not in the middle of a session, so the window does not jump.
- **A failed save.** The change stays pending and goes out with the next one. Comparing only with the choices in force would lose it.

No IPC change is needed. The screen always sends all four choices [V], and the backend can tell which one changed. Meaning is kept, not the exact text: spacing, key order and the way a number is written may change [A].

**No version number.** Reading value by value does not need one. It asks one thing of later versions: the file stays a JSON object, and a key never changes its meaning. A new meaning gets a new key.

### A file that is not understood at all

Recommended: before the new file is written, the old one is copied to `preferences.unreadable.json` in the same folder. If the copy fails, the save fails and nothing is lost.

For four choices the value is small. But a file edited by hand with one comma too many falls here, and it costs a few lines to respect "Elepé never deletes what is the listener's". There is one copy only, so a second broken file replaces the first.

### A file held by another program

- **How long to wait:** up to 250 ms in all, in short steps, for Windows errors 32 and 33. The database waits 5 s [V], which is too long here. The start still has the window hidden at this point [V], and `preferences_set` is a plain command [V], which Tauri runs on the main thread [A].
- **Why wait at all:** without it, someone who needs the accessible font could get a whole session without it because of one moment.
- **After the wait:** defaults for this session, and the rule above protects the file.
- No permission is not a moment, so reading does not wait for it.

### Is `save` as safe as its comment says?

Partly, and the rest belongs here because it is the same promise in the same function.

- **A crash of the program:** yes. The write goes to a temporary file and is then renamed [V].
- **A power cut:** no. Nothing flushes the temporary file [V], so the rename may reach the disk before the content and leave an empty or damaged file [A]. `sync_all` before the rename fixes this.
- **A scanner holding the file during the rename:** the rename can fail. The old file stays, but the choice lasts only for this session [A]. The same short wait covers it, and here it includes error 5, which Windows may give for this case [U]. After that, the change is pending.

### The log

| Case | Line | Extra |
|---|---|---|
| File not read or not JSON | "the display preferences were not read", as today [V] | The kind of error. `InUse` for errors 32 and 33 |
| One value not understood | "a saved display choice was not understood" | Which of our four choices, a fixed word from the code |
| File kept aside | "the display preferences were not understood and were kept aside" | None |
| Save failed | "the preferences could not be saved", as today [V] | The kind of error |

Missing or unknown keys, and a size outside 2x to 4x, write nothing. They are normal between versions.

### On screen

Nothing. The effect is visible at once, one key puts it right, and a message about a file would worry more than help. It would also need new text and a place in Settings.

One thing to know: a failed save is already silent today. The backend answers "Your display preferences could not be saved.", and the preferences store discards it (`preferencesStore.ts`) [V]. This change makes that rarer but does not show it.

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `src-tauri/src/preferences.rs` | Modified | Reading, saving, short wait, flush, copy aside |
| `src-tauri/src/commands/preferences.rs` | Modified | Remembers what the file last held |
| `src-tauri/src/lib.rs` | Modified | `manage_preferences` logs each case |
| Tests of the three | Modified | Two pinned tests change on purpose: the wrong types, and the size the file cannot hold |
| `ui/src/ipc/bindings/Preferences.ts` | Regenerated | Only its comment, if the comment of the Rust type changes. No type change |
| `docs/roadmap.md`, `docs/development.md`, `CHANGELOG.md` | Modified | The promise as it now works, the extra file, one line for listeners |

No new dependency: `serde_json` is already there [V].

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Settings shows a default while the file keeps a value this version does not understand | Low | Wanted: the newer version needs it. Any change of that choice replaces it |
| Windows gives other errors than expected | Medium | CI runs on Ubuntu only [V], so the tests with a held file are run on Windows by hand |
| The wait or the flush makes a key feel slow | Low | 250 ms at most for the wait, and only when the file is held or refused. The flush is usually a few ms [A] |
| A later version changes the meaning of a key | Low | The rule goes in the spec |

**One-way door, once 1.1.0 is out:** how it treats values and keys of later versions.

## Rollback Plan

Before 1.1.0: revert the PR. The file keeps its name and format, so the old code reads it, with its old limits. `preferences.unreadable.json` can stay, nothing reads it.

After 1.1.0: fix forward with a higher version.

## Forecast

Authored lines outside `openspec/`, additions plus deletions [A]:

| Part | Lines |
|---|---|
| Code | 150-210 |
| Tests | 230-320 |
| Docs and changelog | 10-20 |
| **Total** | **390-550** |

One PR, under the limit of 800.

## Decisions for the maintainer

**Settled on 2026-12-24: 1a and 2a.** The design corrects some details of this proposal, listed at its top. A value that is not understood stays until the listener changes that very choice, and a file that is not understood at all is kept aside before a new one is written.

1. **What happens to a value this version does not understand when the listener changes another choice?** This cannot be changed for 1.1.0 once it is installed.
   - a. It stays in the file until the listener changes that very choice. **(Recommended)** Going back to the newer version finds it again.
   - b. The default replaces it. The file always matches the screen, but a choice is lost.
2. **What happens to a file that is not understood at all?**
   - a. The next save keeps one copy aside, `preferences.unreadable.json`. **(Recommended)** Few lines, and nothing of the listener's disappears unless a second broken file replaces that copy.
   - b. The next save replaces it, as today. Less code, and at worst four keys to press again.

Settled here, with the reasons above: unknown keys stay, a file that could not be read is never replaced, the wait is 250 ms, the flush is included, there is no version number, and nothing is shown on screen.

## Success Criteria

- [ ] With one value not understood, the other three are in force, for each of the four.
- [ ] After changing another choice, an unknown key and a value not understood are still in the file.
- [ ] Changing the choice that was not understood replaces its value.
- [ ] A good file that could not be read at start keeps its other choices after a save, and is unchanged if it still cannot be read.
- [ ] A choice whose save failed is written by the next save that works.
- [ ] A file that is not JSON, is cut short or is not an object gives the defaults, and a save treats it as decision 2 says.
- [ ] A file held for less than the wait is read and saved normally, tested on Windows.
- [ ] No value, path or key name from the file reaches the log.
- [ ] Files from before the window size choice still read as today.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
