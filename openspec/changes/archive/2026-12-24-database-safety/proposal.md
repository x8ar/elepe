# Proposal: A database that is never lost in silence (database-safety)

Marks: **[V]** read in this repository or in the source of the locked crates. **[A]** assumption, or arithmetic. **[U]** unknown, needs a test. Nothing was built or run for this proposal, and no real database was opened.

Versions read: `rusqlite` 0.40.2, `rusqlite_migration` 2.6.0, `libsqlite3-sys` 0.38.2 with SQLite 3.53.2 [V].

## Intent

From 1.1.0 on, people update Elepé on machines we cannot see. A schema change then runs on databases we cannot inspect or repair.

**Problem today:**

- A newer, a locked and a damaged database all give the same result. The log says `Sqlite` or `Migration`, and the window opens with "The local shelf could not be read or written." (`src-tauri/src/storage.rs`, `commands/error.rs`) [V]. A downgrade looks like lost data.
- Nothing copies the database before a schema change (`crates/elepe-store/src/db.rs`) [V].
- The test file "as 1.0.0 left it" is built from the live migration scripts with `include_str!` (`crates/elepe-store/tests/migrations.rs`) [V]. If someone edits a released script, the test changes with it and still passes.

**Success:** a listener whose database cannot be used reads what happened, what to do and where the file is. Every schema change leaves a checked copy of the database as it was before.

## Where things stand

- **The current schema is 3, and no migration is pending.** There are three scripts, and 1.0.0 already wrote schema 3 [V].
- **So for listeners the copy will not run until the first change that adds script 004.** Until then only tests prove it, in two ways:
  - A schema 2 file, which only development builds ever wrote, opened by the real program. That is one real pending migration through the real code.
  - The schema 3 fixture, opened with an extra invented script that exists only in the test.
- **A failed migration already undoes itself.** All pending scripts and the version number go in one transaction (`goto_up`) [V]. The copy protects against something else: a migration that succeeds and does the wrong thing.

## Scope

### In Scope

1. Each reason a database cannot be opened, told apart, with its own code in the log.
2. A box with a clear text for each reason, naming the folder. Elepé then closes (decision 1).
3. A checked copy before a schema change on an existing database.
4. Frozen fixtures of released schemas, from schema 3, and tests that catch an edited released script.
5. Updated specs, `docs/development.md`, `docs/roadmap.md` and a changelog line.

### Out of Scope

- Any new migration.
- "Start again", restoring a copy from inside the app, and repairing a damaged file.
- `preferences.rs` (see "Preferences").
- Uninstall, the updater, and deleting data on disconnect. The last one must also delete the copies: noted for that change.

## Capabilities

### New Capabilities

- `database-safety`: which failures are told apart, what is never changed or deleted, the copy before a schema change, and the fixtures of released schemas.

### Modified Capabilities

- `app-launch`:
  - "A failed start is visible" says today that a database that cannot be opened MUST NOT show the box, and has a scenario for it. Both change.
  - "What the box says": for these failures the box names the data folder, which holds the log folder.
- `listening-history`: "Persistence and migrations" gains the copy before a schema change.
- `local-log`: "Events that are recorded" gains the copy and the schema change, and no longer lists the database among the failures the app survives.

## Approach

### Order of an open

1. **Look before opening.** If `elepe.db` is missing or empty but `elepe.db-wal` has content, stop as damaged. SQLite deletes that `-wal` file when the database has no pages (`pagerOpenWalIfPresent`) [V], and recent rows may be only there.
2. **Open and read the schema version.** Today `journal_mode = WAL` is set first [V]. It moves after this check, so a newer database is not asked to change.
3. **Newer than the program:** stop.
4. **Read only:** stop. On Windows, SQLite falls back to read only when it may not write (`winOpen`) [V]. Today such a file can open as if all were well, and then every write fails [A].
5. **Older, with a schema:** make the copy, check it, then migrate.
6. **New, or already current:** go on as today. No copy.

### How each case is told apart

| Case | How it is known | Reliable? |
|---|---|---|
| Newer | Schema number above ours: `pending_migrations` is negative [V] | Yes, if every schema change raises the number |
| Locked by SQLite | `DatabaseBusy` or `DatabaseLocked`, after the 5 s wait already set [V] | Yes |
| Held by another program without sharing | SQLite says only `CannotOpen` [V]. We then try to open the file ourselves and read Windows' own reason (codes 32 and 33) | Yes [A], test on Windows |
| No permission | The folder or file error is `PermissionDenied`, or the database opened read only | Yes [A], test on Windows |
| Damaged | `NotADatabase` or `DatabaseCorrupt`, a schema number below zero, or step 1 | Only what the open reads, see below |
| Full disk | `DiskFull` | Partly. SQLite can report a general I/O error instead [A]. That gets the general text |
| Anything else | All other codes | General text |

The opening itself reads almost nothing, so these errors can come from the first question asked, not from `Connection::open`. The whole sequence is classified, not one call.

### What damage is not seen at start

- Found: a file that is not a database, a broken header, a broken schema, and the leftover `-wal` of step 1.
- **Not found:** a damaged page in a table or index that the start does not read. It shows up on a later query, and the screen says "The local shelf could not be read or written.", as today.
- Not found: an empty file with no `-wal`. It looks the same as a first start that was cut short, so it is treated as new, as today.
- Not found: a value that is wrong but well formed.

`PRAGMA quick_check` reads the whole file, so its cost grows with the history. For a database of a few MB it should be well under a second [A], and it must be measured on fixtures of 5 and 50 MB. Recommended: run it only around a schema change (decision 4).

### The copy

- **How:** `VACUUM INTO`, which reads through SQLite and so includes rows that are only in the `-wal` file. It keeps the schema number [V]. It cannot run inside a transaction [V], so it comes just before the migration.
- **Where:** a `backups` folder inside the data folder. Same disk, so the last rename is one step, and one place to look.
- **Name:** `elepe-schema-3-20270110T101500Z.db`: the schema it holds and the time in UTC. An existing copy is never overwritten. A plain rename on Windows replaces the target, so the name is checked first.
- **Checked before use:** it is written under an unfinished name, opened again, passed through `quick_check`, compared by schema number, flushed to disk and only then given its final name. The migration starts after that.

| Crash during | What is left | Next start |
|---|---|---|
| Copying | The database untouched, one unfinished file | Removes that unfinished file and starts over |
| Between copy and migration | The database untouched, one finished copy | Migrates again |
| The migration | SQLite undoes it. One finished copy | Migrates again |
| After it | The new schema and the copy | Opens normally |

- **If the copy fails:** stop, change nothing, say why (decision 3).
- **How many:** all are kept (decision 2). An unfinished file is ours, not a copy the listener can use, so removing it does not break "never deletes".
- **Repeated failures:** each new try could add a copy. The new one may be dropped only when it is identical to one already kept. The design settles how this is compared.
- **Disk cost:** each copy is about the size of the database or smaller. A few hundred albums and a year of plays should be a few MB [A]. The schema has changed three times in all, so copies are few.

### What the listener sees

**The system box, then Elepé closes** (decision 1). Going on without the database offers almost nothing [V]:

- The shelf cannot be listed or refreshed, so no record can be put on the platter.
- Nothing is written to the history. Spotify keeps only the last 50 plays, so a listener who goes on for days loses the older ones for good.

The box, its "only one per start" rule and `%LOCALAPPDATA%` in place of the user's folder already exist in `src-tauri/src/start.rs` [V]. The five texts already approved do not change.

**Proposed texts.** Each starts with "Elepé could not start." and ends with the closing lines. A development copy shows its own folder.

| Case | Text |
|---|---|
| Newer | Your shelf and history were saved by a newer version of Elepé. Install the newest version to open them: https://github.com/x8ar/elepe/releases |
| Locked | Another program is using the file with your shelf and history. Close that program and open Elepé again. If this keeps happening, restart your computer. |
| Damaged | The file with your shelf and history is damaged and cannot be read. Make a copy of the folder below before you try to fix anything. |
| No permission | Windows does not let Elepé read or change the file with your shelf and history. |
| Full disk | There is no space left on the disk. Free some space and open Elepé again. |
| Copy failed | This version needs to update the file with your shelf and history, and it could not make a copy first. The update was not made. |
| Update failed | The file with your shelf and history could not be updated for this version. It is as it was before. |
| Anything else | The file with your shelf and history could not be opened. |

Closing lines:

> Elepé did not delete anything. Your files are in this folder:
> %LOCALAPPDATA%\x8ar.elepe

The log gets a fixed sentence and one word for the case, such as `Newer` or `Damaged`. No path.

### Programs older than the database

- **1.0.0 cannot be changed.** With a newer database it opens its window, shows the vague message and leaves the rows alone, because the migration library refuses (`DatabaseTooFarAhead`) [V].
- It should rarely happen. 1.0.0 keeps its files in another folder, `%APPDATA%\dev.elepe.app`, so it meets a newer database only if someone copies one there by hand [V, from the docs].
- **1.1.0 is the first version that can say it properly.** Whatever it does with a newer database is what those copies will always do.

### Fixtures

- **Form:** one text file per schema, `crates/elepe-store/tests/fixtures/schema-3.sql`. It holds the full schema, invented rows in every table and the schema number. Text can be reviewed in a public repository, and `*.db` is ignored by git [V].
- **How it is made:** the code at the `v1.0.0` tag creates an empty database in a temporary folder, its schema is written out, and invented rows are added by hand. No real data at any point. The roadmap asks for "a real database": this keeps the real schema and leaves out the personal rows.
- **Limit:** the test rebuilds the file with today's SQLite, so it is not byte for byte what 1.0.0 wrote.
- **What stops an edit to a released script:**
  - Each fixture, once opened, must end with the same schema as a new database. An edited script changes only the new one, so the test fails.
  - A fingerprint of each released script is kept in a test, for changes that do not touch the schema.
  - Every schema from 3 up to the one before the newest must have a fixture, or the test fails.
- Someone can still edit a script and its test together. Only review stops that.

### Preferences

`preferences.rs` does what the exploration says: one value of the wrong type gives the defaults for everything, and two tests pin it [V]. It is worse than it looks. The defaults stay in memory, and the next change in Settings writes them over the file [V], so the good choices are lost for good.

**Recommendation: its own small change, before 1.1.0** (decision 5). It shares no code with this one, touches another spec and can be reverted alone. It must not slip past 1.1.0, because later versions may write values that 1.1.0 does not understand.

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `crates/elepe-store/src/db.rs` | Modified | Order of the open, kinds of failure |
| `crates/elepe-store/src/` (backup module) | New | The copy and its check |
| `crates/elepe-store/tests/` | New and modified | Fixtures, frozen scripts, failures |
| `src-tauri/src/storage.rs` | Modified | `open` returns the failure. The four "unavailable" stand-ins go |
| `src-tauri/src/start.rs`, `lib.rs` | Modified | New reasons for the box |
| `src-tauri/tests/` (`start_box`, `log_leaks`, `idle_launch`, `second_launch`) | Modified | New texts, codes and the new `open` |
| `docs/`, `CHANGELOG.md` | Modified | Backups, the box, and the roadmap's rule on copies |

No UI, IPC or schema change.

## Slices

Authored lines outside `openspec/`, additions plus deletions, tests included [A]. Stacked to main, in this order.

| PR | Content | Lines | Stands alone because | Rollback |
|---|---|---|---|---|
| 1 | Schema 3 fixture and frozen scripts | 180-250 | Tests only | Revert |
| 2 | Failures told apart, order of the open, codes in the log | 300-390 | The log is precise, the screen is as today | Revert |
| 3 | The box, and Elepé closes | 280-380 | The listener sees the reason | Revert: the window opens as before |
| 4 | The copy before a schema change | 300-390 | Uses the reasons and the box of 2 and 3 | Revert, only while no script 004 exists |

**Total: 1,060 to 1,410 lines, not the 350 to 500 of the exploration.** That estimate left out the tests for each failure on Windows, the crash cases of the copy, and about 130 lines of stand-ins and their test that PR 3 removes.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| **A copy that closes at start cannot update itself.** The updater lives inside the app. A release with a bad migration would leave people needing a manual download | Low, high cost | Fixtures and beta before stable. The updater change must decide whether it looks for a new version before opening the database |
| A healthy database is called damaged and Elepé refuses to open | Low | Only SQLite's own damage codes and the two exact cases above count. Everything else gets the general text |
| Windows cases behave differently from the source reading | Medium | CI runs on Ubuntu only [V], so these tests must run on Windows by hand until the release build change adds a Windows job |
| A slow copy leaves the screen empty | Low | A few MB. Measured in PR 4 |
| Copies hold the listening history too | Certain | They stay in the data folder. The "delete on disconnect" change must include them |
| Another program writes between the copy and the migration | Very low | One running copy per Windows session. The design may hold the write lock |

**One-way doors, once 1.1.0 is out:**

- What 1.1.0 does with a newer database, and its download address in the box.
- Schema 3 must be readable forever, and its script never edited.
- Every schema change must raise the number. If one does not, older programs cannot tell.
- A copy that was not made before a migration cannot be made later. So the copy must ship before, or together with, script 004.

The place, names and number of copies can change later.

## Rollback Plan

Before 1.1.0: revert the PRs, newest first. Nothing stored changes format, and any copies already made are plain databases that can stay.

After 1.1.0: fix forward with a higher version. To go back after a bad migration, a listener closes Elepé, puts aside `elepe.db`, `elepe.db-wal` and `elepe.db-shm` together, and copies the file from `backups` as `elepe.db`. It needs a program that reads that schema. `docs/development.md` will say so.

## Dependencies

- None on other open changes. No new runtime crate is expected. The script fingerprint may use `sha2`, already in `Cargo.lock` [V], for tests only.
- **USER checks:** the texts, seen in the real box with the existing ignored test, and one start of a development copy with an invented newer file.

## Decisions for the maintainer

**Settled on 2026-12-24: 1a, 2a, 3a, 4a, 5a and 6a, with four PRs stacked to main.** The design later split them into six, also settled that day. The closing line changed from "Nothing was deleted." to "Elepé did not delete anything.", because another program may have deleted a file. The options stay below as the record.

1. **When the database cannot be used, does Elepé close or go on?**
   - a. Show the box and close. **(Recommended)** There is nothing to play without a shelf, and nothing is lost unnoticed.
   - b. Open the window with a message inside. The updater could still run there later, but it needs a new screen with approved art.
2. **How many copies are kept?** The roadmap says a copy is kept "until the new version has opened once". That means deleting it, and a bad migration may be noticed days later.
   - a. All of them, and the roadmap line changes. **(Recommended)** A few MB for each schema change.
   - b. The two newest. Elepé then deletes older copies by itself.
   - c. As the roadmap says.
3. **If the copy cannot be made, does the update of the database go on?**
   - a. No. Say why and close. **(Recommended)** Nothing changes, but Elepé does not open until it is solved.
   - b. Yes, without a copy.
4. **When is the whole file checked for damage?**
   - a. Only around a schema change. **(Recommended)** Every start stays fast. Damage in a page that is not read appears later, as today.
   - b. At every start. Found sooner, but slower as the history grows, and one bad page would close an Elepé that otherwise works.
5. **Where do the preferences go?**
   - a. A small change of their own, before 1.1.0. **(Recommended)**
   - b. A fifth PR here.
6. **Are the texts approved, with the download address in the "newer" one?**
   - a. Yes, with the address. **(Recommended)** That listener needs a download, and the repository keeps its name forever.
   - b. Yes, without the address.
   - c. With changes.

## Success Criteria

- [ ] Newer, locked, held by another program, damaged, no permission and full disk each give their own code and text in tests. The Windows cases are run on Windows.
- [ ] After each failure, every row and the schema number are as before, and no file of the listener is gone.
- [ ] A leftover `-wal` beside a missing or empty database is still there after a start.
- [ ] The schema 3 fixture opens at the newest schema with every row.
- [ ] Editing a released script makes a test fail.
- [ ] A schema change on an existing database leaves one checked copy with the old schema and every row, including rows that were only in the `-wal` file.
- [ ] No copy is made for a new database or one already current.
- [ ] A copy that fails, or a crash at each step of the table, leaves the database usable.
- [ ] No path or user name reaches the log.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
