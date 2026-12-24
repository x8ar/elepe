# Design: A database that is never lost in silence (database-safety)

Marks: **[V]** read in this repository or in the source of the locked crates. **[A]** assumption, or arithmetic. **[U]** unknown, needs a test. Nothing was built or run for this design, and no real database was opened. Numbers after `sqlite3.c` are lines of the copy bundled in `libsqlite3-sys` 0.38.2 (SQLite 3.53.2).

## Corrections to the proposal

| Proposal | What the source shows | Effect |
|---|---|---|
| "Opened read only" means no permission | Not always. When the read-write open is refused for any reason, `winOpen` checks only that the file exists, and opens it read only **without a retry** (54221-54278) [V]. A program that holds the file but lets others read it, as a backup or an antivirus may do, gives the same result | We ask Windows ourselves before SQLite opens anything (decision 4) |
| "Held by another program" shows as `CannotOpen` | Only when reading is refused too [V] | Same |
| Moving `journal_mode` after the version check keeps a newer database unchanged | Not enough. Closing the last connection folds the `-wal` into `elepe.db` and deletes it (69943-70007) [V] | The open turns that off until it has succeeded (decision 3) |
| "The design may hold the write lock" between copy and migration | A transaction cannot hold it: `VACUUM INTO` (161463) and `goto_up` both refuse to run inside one [V] | Exclusive locking mode (decision 6) |
| Four PRs, 2 and 4 at 300 to 390 lines | With the Windows look and the crash tests, both pass 400 [A] | Six PRs (question 1) |

## Technical Approach

The store does everything that concerns the file: it looks, opens, copies, migrates and gives a failure one of nine names. The shell does what concerns the listener: it turns the name into a text, shows the existing box and closes.

`elepe-core` does not change. No port talks about opening a database, and the core has nothing to decide here. `src-tauri` already depends on `elepe-store` as the place where the adapters are put together [V], so a public enum of the store may cross that line.

## Architecture Decisions

### 1. One enum for the case, one word for the cause

New module `crates/elepe-store/src/open.rs`:

- `OpenFailure`: `Newer`, `Locked`, `Held`, `Damaged`, `NoPermission`, `DiskFull`, `CopyFailed`, `UpdateFailed`, `Other`. Its `code()` is the word for the log.
- `OpenError { failure, kind }`. `kind` is the name of the SQLite or system error, such as `CannotOpen` or `PermissionDenied`. It never keeps the error itself, because `rusqlite_migration` errors hold SQL text and system errors may hold a path [V].

`Database::open` returns `Result<Self, OpenError>`. `open_in_memory` and all queries keep `StoreError`.

| Cause | Ordinary open | Making the copy | Migrating an existing database |
|---|---|---|---|
| `DatabaseBusy`, `DatabaseLocked` | `Locked` | `Locked` while taking the hold, then `CopyFailed` | `UpdateFailed` |
| `NotADatabase`, `DatabaseCorrupt` | `Damaged` | `Damaged` when it is the source, else `CopyFailed` | `UpdateFailed` |
| `DiskFull`, system "storage full" | `DiskFull` | `DiskFull` | `UpdateFailed` |
| `ReadOnly`, `CannotOpen` | Look at the files again (decision 4) | `CopyFailed` | `UpdateFailed` |
| Windows 32 or 33 | `Held` | `CopyFailed` | none |
| `PermissionDenied` | `NoPermission` | `CopyFailed` | none |
| Anything else | `Other` | `CopyFailed` | `UpdateFailed` |

Creating the tables of a **new** database counts as an ordinary open: there is no old file to say "it is as it was before" about.

| Alternative | Why not |
|---|---|
| Add variants to `StoreError` | Every query would then carry cases that only the open can give |
| Put the enum in the core | The core would name SQLite's problems with no rule of its own about them |
| Classify in `src-tauri` | The shell would need `rusqlite` |

### 2. Order of the open

1. Create the data folder (shell, classified with the same function).
2. **Leftover log.** `elepe.db` missing or of zero bytes, and `elepe.db-wal` longer than zero bytes: `Damaged`. Nothing is opened.
3. **Look at the files** (decision 4). Keep the answer.
4. Open with SQLite. Before the first read: a 5 s busy timeout, and `SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE` on.
5. Read `user_version`. Above ours: `Newer`. This comes before any answer from step 3 is used, so a newer database that can only be read is still called newer.
6. Use the answer of step 3, and check `is_readonly`. Not writable: stop.
7. Number below zero: `Damaged`. Read `sqlite_schema`: this finds a broken schema, and tells a new database from an existing one.
8. Older, or number 0 with tables in it: close, run the update (decision 6), then start the ordinary open again.
9. New or current: `journal_mode = WAL`, `foreign_keys`, `to_latest`, then `NO_CKPT_ON_CLOSE` off, so that a normal close behaves as today.

A failure at any step drops the connection with the setting still on. So **no failed open folds or deletes a `-wal`**.

**Can a first start that was cut short be called damaged?** No [V, by reading]:

- A new `elepe.db` is empty. The change to WAL writes page 1 through the ordinary rollback journal and syncs it (`OP_JournalMode` 104529-104621, `sqlite3BtreeSetVersion` 84637, synchronous FULL by default 18468-18471).
- The first byte of `-wal` is written later, by the first transaction in WAL mode (`walFrames` 71474).

| Cut at | What is left | Next start |
|---|---|---|
| Before page 1 | Empty `elepe.db`, no `-wal` or an empty one | New |
| While writing page 1 | Empty or partial `elepe.db` and a rollback journal | SQLite undoes it, then new |
| After it | `elepe.db` with content, any `-wal` | Ordinary open, or an update from number 0 with no tables: new |

What is left: a disk that says it saved and did not, and a person who deletes only `elepe.db` to start again. The second one gets the "damaged" box, and the files are still there. The docs will say that the three files move together, and "delete my data" must delete them together.

### 3. A newer database

| File | After a start with a newer database |
|---|---|
| `elepe.db` | Same bytes |
| `elepe.db-wal` | Same bytes. If there was none, an empty one may appear (`sqlite3WalOpen` opens it with create) [V] |
| `elepe.db-shm` | May be created or rebuilt. It is an index of the `-wal` and holds no data [V] |

One exception: if a program died in the middle of a write in rollback mode, SQLite undoes that write before it can read (`sqlite3PagerSharedLock` 64859) [V]. Elepé always uses WAL, so this only concerns a first start or another tool.

| Alternative | Why not |
|---|---|
| `immutable=1` | Ignores the `-wal`, so it can read an old number |
| Read the number from the file header ourselves | A second reader of the format, and the header may be behind the `-wal` |
| Open read only | Can fail where the ordinary open works, and still needs `-shm` |

### 4. Locks and permissions: look before SQLite does

Before SQLite opens anything, the store opens each file for reading and writing with the standard library, and closes it again: `elepe.db` (created when missing, as SQLite does), and `-wal` and `-shm` when they exist.

- **Windows 32 or 33:** another program holds it. Try again every 250 ms, for 5 s in all, then `Held`.
- **`PermissionDenied`:** `NoPermission`, at once.
- **A folder in place of `elepe.db`:** `Other`. It is checked by itself, because Windows answers "access denied" for it.

When the look ends badly, SQLite still gets one try, only to read the number (step 5). If it cannot be read, the answer of the look stands.

When SQLite says `CannotOpen` or `ReadOnly`, or opens read only, after a clean look: drop the connection and look again within the same 5 s. This look also opens a missing `-wal` with create, when `elepe.db` is not empty, because a folder that refuses new files stops SQLite there. That gives `NoPermission`. If all is still well, `CannotOpen` becomes `Other` and read only becomes `NoPermission`.

**Yes to a retry.** A scanner or backup that touches the file for a moment is common, and SQLite does not retry the read-write open. The bound is 5 s, the same as the wait for a lock.

**Time.** A clean open adds three file opens. The usual worst cases are about 5 s for `Locked` and 6.4 s for `Held` (5 s, plus SQLite's own 1.4 s on the last try). Nothing is on the screen during that time, as today with a lock.

The handles are closed before SQLite opens, because on Unix closing a second handle later would drop SQLite's locks.

### 5. A current database on a full disk

This path does no test write, makes no `backups` folder and cleans nothing. It asks SQLite for the same things as today, so nobody is locked out by a new check.

- If the working files exist, or can be made, it opens. Reading works, and a later write fails on screen, as today.
- If SQLite cannot make `-shm`, no query works today either. Now the box says so: `DiskFull` when the system says it, otherwise `Other`, because SQLite may report a general I/O error there (`winShmMap`) [V].

### 6. The copy and the update

New module `crates/elepe-store/src/backup.rs`. One fresh connection does the whole update, with `NO_CKPT_ON_CLOSE` on.

1. **Hold the file.** `PRAGMA main.locking_mode = EXCLUSIVE` before the first read, then `BEGIN EXCLUSIVE; COMMIT`. In this mode SQLite keeps the lock after the transaction ends (61765), so no other program can read or write until this connection closes [V]. Refused after 5 s: `Locked`. `main.` matters: without it the mode would also apply to the file that `VACUUM INTO` attaches.
2. Read the number again. Another program may have changed it before the hold.
3. **Check the source:** `quick_check(1)` (decision 7).
4. Create `backups`. Remove our own unfinished file from an earlier try.
5. `VACUUM INTO 'backups/elepe-unfinished.db'`. It reads through SQLite, so it includes rows that are only in the `-wal`, and keeps the number [V].
6. **Check the copy:** open it read only, `quick_check(1)` says `ok`, same number. Close, then `sync_all`.
7. **Keep it:** reuse an identical one, or rename to a free name (below).
8. `to_latest` on the same connection. All scripts and the number go in one transaction [V].
9. Close, and start the ordinary open. The exclusive connection cannot go back to normal, because its `-wal` index is in its own memory [V].

| Alternative for the hold | Why not |
|---|---|
| `BEGIN IMMEDIATE` around everything | `VACUUM` and `goto_up` refuse to run inside a transaction |
| A second connection that holds the lock | It must let go for the migration, which leaves the gap we want to close |
| Compare `PRAGMA data_version` | Sees a change, does not stop it |

**Names.** `elepe-schema-3-20270110T101500Z.db`, from the existing `UtcMillis::to_rfc3339` [V]. If the name is taken, add `-2`, `-3` and so on. A rename on Windows replaces the target, so the name is checked first. That is safe here: one running copy of Elepé, and the file is held. Nothing depends on the order of the times, so a clock that goes back only changes how the names sort.

**Unfinished file.** One fixed name, `elepe-unfinished.db`, and its `-journal`. They are removed by exact name, only when a copy is about to be made. No pattern is ever used to delete.

A remove or rename refused with 32 or 33 is retried like in decision 4: scanners like new files.

**Repeated failures.** After its check, the new copy is compared **byte for byte** with each finished copy of the same schema number and the same length. If one is equal, the unfinished file is removed and the old copy serves. The rule is safe whatever `VACUUM` does: equal bytes are an identical copy. If `VACUUM` ever gave different bytes for the same content, the only cost would be one more copy. A test pins that two failed updates leave one copy.

| Alternative | Why not |
|---|---|
| Compare rows | More code, and a mistake there throws a copy away |
| Skip the copy when a recent one exists | "Recent" does not prove "same" |
| Keep a hash beside each copy | One more file that can be wrong |

**Log.** `elepe-store` gains `tracing` 0.1.44, already used by the other crates [V], and writes two lines: "a copy of the database was made before a schema change" with `outcome=New` or `outcome=Reused`, and "the database schema was updated". The log layer already lets `elepe_store` through, and `tests/log_lines.rs` already reads every crate [V].

### 7. Damage found before an update

`quick_check` on the source does not say `ok`: `Damaged`. No copy, no migration, and Elepé closes. A copy of a damaged file would look like a safe one.

- This closes out someone whose Elepé worked yesterday with one bad page. It follows from decisions 3a and 4a of the proposal.
- The approved text says the file "is damaged and cannot be read". Here part of it can still be read. The advice, copy the folder first, is right. Recommended: keep the text.
- `quick_check` also reports rows that break `NOT NULL` or `CHECK` (146708) [V]. SQLite enforces both on every write, so only damage or another tool gives them.

### 8. What ends the process

The order in `lib.rs` stays: single instance, log, data folder, hidden window, database, Spotify. A test pins it [V]. The window is created with `visible: false` and shown only at the end [V], so nothing flashes.

- `storage::open` returns `Result<Storage, OpenFailure>` and writes the line with the case. On an error, `lib.rs` calls `start::fail(StartFailure::Database(failure), &identifier)`.
- `start::fail` keeps its rule of one box, logs "Elepé could not start" with `code=Database`, and ends the process.
- `text()` uses the new closing lines and the data folder for `Database(_)`. The five approved texts do not change.
- `Locked` and `Held` share one text and keep two words in the log.

**Second launch while the box is open.** The second process sends a message to the first one and ends [V]. The main thread of the first one is waiting for the box and does not read messages, so the callback that shows the window does not run [A]. The box is on its own thread [V]. This is a check for the maintainer.

**What goes away:** `UnavailableShelf`, `UnavailableListens`, `UnavailablePlays`, `UnavailablePauses`, the private `OpenError` of `storage.rs`, and the test `an_unusable_location_reports_storage_errors_instead_of_stopping_the_app`. `io_code` stays, others use it [V].

**Who else opens the storage** [V]: the tests `idle_launch`, `second_launch` and `log_leaks`, and the unit tests of `storage.rs`. No example does.

**"Elepé did not delete anything" stays true.** The only file removed is our own unfinished copy.

### 9. Fixtures and frozen scripts

`crates/elepe-store/tests/fixtures/schema-3.sql` holds, in this order, the `CREATE` texts as `sqlite_schema` stores them, invented rows in all six tables, and `PRAGMA user_version = 3`.

**How it is made, once:** a throwaway worktree at tag `v1.0.0`, a temporary folder, a database created by that code, and its `sqlite_schema.sql` texts written out. The rows are written by hand.

**Tests:**

- The fixture, opened by the real `Database::open`, ends with the same `(type, name, tbl_name, sql)` list as a new database, and with every row. It replaces `release_1_0_0_file`, which uses the live scripts [V].
- SHA-256 of **every** script, the newest one too, kept in the test. A comment says a value may change only if the script was never released. `sha2` 0.11 becomes a dev-dependency, already in `Cargo.lock` [V].
- A script in the folder with no fingerprint fails. A schema from 3 to the one before the newest with no fixture fails. Today that list is empty, and the schema 3 file is required by name.

**Line endings.** `.gitattributes` says `* text=auto eol=lf` [V], so every checkout has LF. The test does not normalise: other line endings would also change the `CREATE` text that SQLite stores.

**Limits.** Someone can change a script and its fingerprint together. The scripts at `v1.0.0` equal today's (checked with `git diff`).

### 10. The seam for tests

`Database::open(path)` calls a private `open_with(path, migrations, patience)`. It passes the shipped migrations and the 5 s. Unit tests inside the crate pass a list with one invented script more, or a short wait. No public function, no feature and no `cfg` in shipped code.

Failures come from real causes:

| Failure | How |
|---|---|
| Copy cannot be written | A file named `backups` in the way |
| Update fails | An invented script with a bad statement after a good one |
| Disk full | An invented script that sets `PRAGMA max_page_count` and then inserts: SQLite's real `SQLITE_FULL` |
| Process ends during the update | `M::up_with_hook` that calls `abort` in a child process of the test binary, as the panic tests of the shell do |
| Process ends while copying | A partial `elepe-unfinished.db` left by hand |
| Damage | Random bytes, a broken header, a file cut short, a number of -1 |
| Lock | A second real connection |

### Tried on invented databases

A throwaway script on Windows, with Python's SQLite 3.50.4 and not the bundled 3.53.2, so the Rust tests must still prove each point:

- With `NO_CKPT_ON_CLOSE` on, opening, reading the number and closing left `elepe.db` and `-wal` with the same bytes.
- In exclusive locking mode, another process was refused before `VACUUM INTO`, after it and after the migration.
- Two copies of the same content had the same bytes. A copy held the rows that were only in the `-wal`, and the old number.
- A plain open of an empty database beside a `-wal` with content deleted that `-wal`.

### 11. Links in the box

Added on 2026-12-24, after the maintainer read the real boxes and asked for the releases address to be a link. They saw a link and a button side by side and chose the link.

- The box becomes Windows' task dialog (`TaskDialogIndirect` with hyperlinks): "Elepé could not start." is its heading, and the releases address and the folder are links. Every start box uses it, so they all look alike.
- A click opens the releases page in the browser, or the folder in the file manager. The box stays open. A click that fails does nothing: the address and the folder can still be read.
- A link carries a fixed word (`releases`, `folder`), never an address or a path. The code turns the word into its target, and any other word opens nothing.
- `unsafe_code` is forbidden in the workspace, and stays so. `winsafe` 0.0.29 (MIT) gives a safe call. It is pinned to an exact version, because it is before 0.1.
- The task dialog needs version 6 of the common controls, which the app asks for in its manifest. **If it cannot be shown, the plain message box of today is shown** with the same words. A failed start is never silent.

| Alternative | Why not |
|---|---|
| A button "Open download page" through `rfd` | Shown to the maintainer, who prefers the link |
| Our own `unsafe` call | Breaks a rule of the workspace for one box |

## Data Flow

```
lib.rs setup
  main_window (hidden)
  storage::open(data_dir) ------------------- Err(OpenFailure)
     create folder                                   |
     Database::open                          log: code=<case> kind=<cause>
        leftover -wal?                               |
        look at files (wait up to 5 s)       start::fail(Database(case))
        SQLite, read number                    one box, data folder
        newer? read only? damaged?             exit
          |                |
     new or current      older
          |                |
          |          backup: hold, check source, VACUUM INTO,
          |                  check copy, keep, migrate, close
          |                |
          +<---- ordinary open again
          |
     Ok(Storage) -> Spotify -> poller -> window shown
```

## File Changes

| File | Action | PR | Description |
|---|---|---|---|
| `crates/elepe-store/tests/fixtures/schema-3.sql` | Create | 1 | Frozen schema 3 |
| `crates/elepe-store/tests/migrations.rs` | Modify | 1 | Uses the fixture |
| `crates/elepe-store/tests/released_schemas.rs` | Create | 1 | Schema comparison, fingerprints, guards |
| `crates/elepe-store/src/open.rs` | Create | 2, 3 | Order, cases (2), look and retry (3) |
| `crates/elepe-store/src/db.rs`, `lib.rs`, `migrations/mod.rs` | Modify | 2 | `open` goes to the new module, exports |
| `src-tauri/src/storage.rs` | Modify | 2, 4 | Case in the log (2), returns the failure and loses the stand-ins (4) |
| `src-tauri/src/start.rs`, `lib.rs` | Modify | 4 | `StartFailure::Database`, texts, closing |
| `src-tauri/tests/log_leaks.rs` | Modify | 2, 4 | New words, then the new return type |
| `src-tauri/tests/{start_box,idle_launch,second_launch}.rs` | Modify | 4 | New texts, new return type |
| `crates/elepe-store/src/backup.rs` | Create | 5, 6 | Hold, copy, check, name (5), reuse (6) |
| `crates/elepe-store/Cargo.toml` | Modify | 1, 5 | `sha2` for tests, `tracing` |
| `docs/development.md` | Modify | 1, 4, 6 | Fixtures, a start that fails, backups and going back |
| `docs/roadmap.md` | Modify | 6 | All copies are kept |
| `CHANGELOG.md` | Modify | 4, 6 | The box, the copy |

No UI, IPC, core or schema change.

## Interfaces

```rust
// elepe-store, public
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenFailure {
    Newer, Locked, Held, Damaged, NoPermission, DiskFull, CopyFailed, UpdateFailed, Other,
}
impl OpenFailure {
    pub const fn code(self) -> &'static str;
}

pub struct OpenError { /* failure, kind */ }
impl OpenError {
    pub fn failure(&self) -> OpenFailure;
    pub fn kind(&self) -> &str; // letters only, never a path
    pub fn from_folder(error: &std::io::Error) -> Self;
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, OpenError>;
}

// elepe-store, private
struct Patience { total: Duration, step: Duration }
fn open_with(path: &Path, migrations: &Migrations<'_>, patience: Patience) -> Result<Database, OpenError>;

// src-tauri
pub fn open(dir: &Path) -> Result<Storage, OpenFailure>;
enum StartFailure { /* the five of today */ Database(OpenFailure) }
```

Log lines: `the database could not be opened code=Newer kind=...`, then `Elepé could not start code=Database`. For `Newer`, `Damaged` by our own checks and `Held` by our own look, `kind` repeats the nearest plain word (`Version`, `Check`, `Sharing`).

## Testing Strategy

Strict TDD: each test fails first, and ships in the same commit as its code.

| Where | What |
|---|---|
| Linux CI and Windows | Newer (also with rows only in `-wal`: same bytes after), number -1, random bytes, broken header, leftover `-wal` beside a missing and an empty file, first start cut short, SQLite lock held and released in time, folder in place of the file, every case word, box texts, log lines, fixtures, copy, name taken, reuse, copy and update failures, the four crash rows of the proposal |
| Linux CI only | Folder and file with no write permission through `chmod` (skipped for root) |
| Windows only, `#[cfg(windows)]`, run by hand until a Windows job exists | File held with no sharing, and held with reading allowed: both `Held`. Held for 300 ms: opens normally. Read-only attribute: `NoPermission`. Newer and read only: `Newer`. The same for `-wal` and `-shm` |
| By hand, measured in PR 6 | Time of check and copy on invented databases of 5 and 50 MB |
| USER | The nine cases in the real box with the ignored `start_box` test. One start of a development copy with an invented newer file, with a second launch while the box is open |

Every failure test also asserts that all rows, the number and the list of files are as before.

## Threat Matrix

The change ends the process from a new place. It runs no shell and no other program outside the tests.

| Boundary | Applicability | Design response | Planned RED tests |
|---|---|---|---|
| Documentation-like paths | N/A: no file is classified or run | None | None |
| Git repository selection | N/A: no git | None | None |
| Commit state | N/A: no git | None | None |
| Push state | N/A: no git | None | None |
| PR commands | N/A: no PR automation | None | None |
| Process end at start | Applicable | One box, then `exit(1)`, never a half-open app. No failed open changes the files | Box text for each case; files the same after each case; order of `lib.rs` |
| Process killed while updating | Applicable | One transaction, checked copy first, one unfinished name | Child process that aborts; partial unfinished file |
| Deleting files in the listener's folder | Applicable | Exact names only, never a pattern | A file with a similar name in `backups` is still there |
| Values in the log and the box | Applicable | Only fixed words cross from the store | `log_leaks` with a planted path and SQL |

## PR Slices

Stacked to main, in this order. Authored lines outside `openspec/`, additions plus deletions, tests included [A].

| PR | Content | Lines | Tests that fail first | Rollback |
|---|---|---|---|---|
| 1 | Schema 3 fixture, fingerprints, guards | 220-300 | Fixture missing, fingerprint missing | Revert, tests only |
| 2 | Cases, order of the open, leftover `-wal`, no fold on failure, words in the log | 300-380 | Newer keeps its bytes, leftover `-wal`, number -1 | Revert |
| 3 | Look before SQLite, retry, `Held` and `NoPermission`, Windows tests | 200-280 | Held with reading allowed, released in time | Revert |
| 4 | The box, Elepé closes, stand-ins removed | 300-390 | Texts, `storage::open` returns the failure | Revert: the window opens as before |
| 5 | Hold, source check, copy, copy check, name, update through it, log lines | 320-400 | Copy with rows from `-wal`, copy failure stops the update | Revert, only while no script 004 exists |
| 6 | Reuse, crash tests, measuring, docs | 230-320 | Two failed updates leave one copy | Revert |

Total: 1,570 to 2,070. PRs 2 and 3 change only the log, plus one thing: a database that can only be read opened its window with data before, and between PR 3 and PR 4 it shows the vague message. Nothing is released in between.

## Migration / Rollout

No data changes format. Listeners get the box and the new order in 1.1.0. The copy runs for the first time with script 004, so PRs 5 and 6 must be in before it.

Going back after a bad migration, for `docs/development.md`: close Elepé, move `elepe.db`, `elepe.db-wal` and `elepe.db-shm` away **together**, copy the file from `backups` as `elepe.db`, and open a version that reads that schema. An old `-wal` left beside the restored file is the one dangerous mistake here.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Windows behaves differently from the source reading | Medium | Windows tests by hand in PR 3, before the box of PR 4 makes a mistake costly |
| A slow lock leaves the screen empty for 5 to 7 s | Low | Bounded. The box then explains |
| A program that only reads the database stops an update | Low | True text: close it and try again. Only with an update pending |
| Power is lost just after the rename and the name is undone | Very low [A] | The copy is synced first, so at worst it is there under the unfinished name and the next start makes a new one, unless the migration was already saved. Standard Rust cannot sync a folder on Windows |
| SQLite reports a general I/O error for a full disk during the copy | Low | The text is then "copy failed", which is still true |

## Open Questions

For the maintainer:

- [x] **1. Six PRs in place of four?** Yes, settled on 2026-12-24. Later that day the limit went up to 800 lines, so the six slices ship as four PRs: 1, 2 with 3, 4, and 5 with 6. Two of the four would pass 400 lines. The content is the same.
- [x] **2. No space for the copy: "copy failed" or "full disk"?** "Full disk", settled on 2026-12-24: its text is true there and tells the listener to free some space.

To settle while building:

- [x] Do the scripts at `v1.0.0` equal today's? Yes, checked with `git diff`.
- [ ] Time of `quick_check` and of the copy on 5 and 50 MB. PR 6.
