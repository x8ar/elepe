# Archive report: One identity on the machine, before the first installer (release-identity)

Archived on 2026-12-22. Moved to `openspec/changes/archive/2026-12-22-release-identity`.

## Specs merged

| Spec | Change | Requirements before | Requirements after | Scenarios before | Scenarios after |
| --- | --- | --- | --- | --- | --- |
| app-identity | new main spec, all ADDED | 0 | 8 | 0 | 18 |
| spotify-auth | "Secure token storage" replaced whole (MODIFIED) | 5 | 5 | 7 | 12 |

The other five main specs (album-shelf, app-shell, listening-history, side-packing, turntable-playback) are byte-identical to the pre-merge snapshot.

- `app-identity` is written with a title, `## Purpose` and `## Requirements`, like the other main specs. Its requirements: Application identifier; One local folder for the listener's files; Old folder is left alone; Development copy has its own identity; One version number; Installer type and scope; Product name and publisher; Product details.
- `spotify-auth`: no requirement title added or removed. The four requirements outside the delta are byte-identical. The modified requirement keeps its scenario "Restart" and adds five: The listener's entry keeps its name; A development copy has its own entry; A rejected token in one copy leaves the other logged in; Logging out in one copy leaves the other logged in; Repository tools use the development login.
- Scenarios lost: none. No "(Previously" note was added. The preambles are unchanged.
- Every delta requirement and every delta scenario is in the main specs byte for byte.
- The scenario "The accent fails the local test" is not in the deltas. It was removed before the archive, as the verify report records under "After the report".

Method: a Python script run with `-I`, kept in the session scratchpad outside the repository, compared the merged files with a snapshot of `openspec/specs/` taken before the merge.

## Mechanical readback

The change folder was snapshotted, then moved with `git mv` to the archive path. The `diff -r` output of the snapshot against the archived folder was empty (exit 0). This report was written after that readback. It is the only file added to the folder, and the second `diff -r` shows it as the only difference.

## Final state

State at close, from the sources in order of authority: the launch prompt for the archive, then the archived `tasks.md`, then the verify report.

- Tasks: 31 ticked, 0 unticked. Task 6.2 was ticked by this archive before the move. The N/A tasks (1.6, 4.1 to 4.3) are ticked as N/A on their own lines. No USER task is open.
- Verification: `verify-report.md` records PASS WITH WARNINGS (0 CRITICAL, 4 WARNING, 5 SUGGESTION). The warnings W1 to W4 and suggestions S1, S2 and S4 were settled in the deltas before the archive, as the verify report's "After the report" section records. S3 is a note on the scenario map and needs no change. S5 is recorded here, not as a blocker: the live results were taken on `main` at `df3be8c`, and later changes touched the same code (single instance, refresh handling, quota pauses). The tests of this change still pass, and the live checks were not repeated.

### What stays only in this archive

Rollback (`design.md`, Migration / Rollout):

- Before the data copy: revert the PRs. The old build reads the old folder, which nothing touched.
- After the data copy: revert the PRs and open the old build. It shows the data as it was on the day of the copy. To keep later plays: close Elepé, back up both folders, move the old set of database files aside, and copy the new set there with the D4 checks. The schema is the same.
- Login: the listener's entry never changed its name, so both directions work.
- Leftovers: `%LOCALAPPDATA%\x8ar.elepe.dev` and the `elepe-dev` entry can be deleted by hand.
- After 1.1.0 is published, there is no rollback of the identifier, the name, the publisher or the scope.

Settings that become permanent (`design.md`, section 5):

- Publisher and product name: the registry key `HKCU\Software\x8ar\Elepé`, which holds the install folder and is read by every later installer.
- Product name: the uninstall entry, the shortcut `Elepé.lnk` and the default install folder `%LOCALAPPDATA%\Elepé`.
- Identifier: the data folder, the AppUserModelID of the shortcuts, and what the uninstaller may delete.
- `installMode` (`currentUser`): the registry branch that later installers look in.
- No `startMenuFolder`: the shortcut's location. An update does not create shortcuts again.
- Not permanent: the texts, the home page, the languages, the compression, how WebView2 is installed, and the program's file name.

Keep, until 1.1.0 has been used for real (procedure D6):

- The old folder `%APPDATA%\dev.elepe.app`, the dated backup of it, and the copy of the 1.0.0 program.
- Never tick "Delete the application data" when uninstalling a test. After the data copy, that box deletes the real shelf.

Unchecked assumption:

- `pnpm tauri build --debug` makes a release copy, written to `target\debug\elepe.exe`. `design.md` marks this as inferred, and no live check covers it. The docs no longer state it (commit `49bbdd3`).

Follow-ups kept in `docs/roadmap.md`, from verify warning W4:

- After a successful login, the browser can show a refused connection at `/callback`, because the loopback listener closes after one request. For the Client ID and setup guide change.
- Uninstalling leaves the login entry `elepe` behind. For the uninstall page change.

Observation from 2026-12-21 (`apply-progress.md`, task 5.1): the listener was logged out once. The entry was gone, and the cause was not proven, because there is no log yet. The log and single-instance changes carry the follow-ups.

## Links and paths

- Fixed: `openspec/changes/local-log/proposal.md`, the paragraph "Avoiding a conflict with `release-identity`". Its "not archived yet" and its archiving-order sentence were no longer true. They now point to `openspec/changes/archive/2026-12-22-release-identity`. Its other mention of `release-identity` (name only, in the delivery note) is unchanged.
- No documentation and no code comment in the repository refers to the old folder path.
- Left unchanged, as archived files keep their bytes (the `player-read-pace` archive did the same):
  - `openspec/changes/archive/2026-12-22-release-identity/tasks.md`: four lines that name the old path `openspec/changes/release-identity/` as the source of their checks.
  - `openspec/changes/archive/2026-12-22-player-read-pace/tasks.md`, line 80: names the old path `openspec/changes/release-identity/tasks.md`. It now points nowhere.

## Files

- `openspec/specs/app-identity/spec.md`: new main spec.
- `openspec/specs/spotify-auth/spec.md`: "Secure token storage" replaced whole.
- `openspec/changes/archive/2026-12-22-release-identity/`: the moved change folder (`git mv`), with task 6.2 ticked before the move.
- `openspec/changes/archive/2026-12-22-release-identity/archive-report.md`: this report.
- `openspec/changes/local-log/proposal.md`: link and wording fix.
