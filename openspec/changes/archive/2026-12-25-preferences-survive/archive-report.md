# Archive report: preferences-survive

Date: 2026-12-25. Artifact store: openspec. Change archived to `openspec/changes/archive/2026-12-25-preferences-survive/`.

## Shipped

- PR #173 (phases 1 and 2): each display choice is read on its own, and a save changes only the choices the listener changed. Commits `a051e1f`, `cc90348`.
- PR #174 (phases 3 to 6): a preferences file that is not understood is kept aside as `preferences.unreadable.json`, a held file gets a short wait, the log names the cases, and the docs are updated. Commits `92b25f5`, `bde34d7`, `a825410`, `127fd03`.

## Verdict

Pass with warnings, from `verify-report.md` (checked at `9f8eb90`): 0 critical, 2 warnings, 5 suggestions. All tasks in `tasks.md` are ticked, including the maintainer tasks 8.1 and 8.2.

The verify report lists 8.1 and 8.2 as pending. That was true when it was written. It is superseded by the tasks file and the launch facts: 8.1 was approved on 2026-12-25, and the live check (8.2) passed on 2026-12-25.

## Specs merged

| Main spec | Change | Requirements before to after | Scenarios before to after |
|-----------|--------|------------------------------|---------------------------|
| `openspec/specs/app-shell/spec.md` | MODIFIED "Display preferences persist"; ADDED "A save keeps what the listener did not change" and "A preferences file that is broken or cannot be read" | 25 to 27 | 188 to 216 (+28) |
| `openspec/specs/local-log/spec.md` | MODIFIED "Events that are recorded" | 10 to 10 | 28 to 34 (+6) |

Only the named requirements changed. Every other requirement block and the preface of both main specs are byte-identical to their state before the archive.

## Checks

From `verify-report.md` (at `9f8eb90`, Windows 11):

- `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo doc` with `RUSTDOCFLAGS='-D warnings'`: exit 0.
- `cargo test --workspace`: 1383 passed, 0 failed, 3 ignored.
- `pnpm -C ui typecheck` and `pnpm -C ui lint`: exit 0. `pnpm -C ui test`: 4873 passed, from an earlier run on the same UI code.

From `apply-progress.md`:

- The Windows-only `held` tests passed on Windows 11, 15 runs in a row.
- Live check (8.2, 2026-12-25) on the development copy built from `main` at `688cd06`, with its data backed up first. The accessible font, the 2x window and the CRT effect were in force at start. After a window size change the file held `"windowScale": null` and kept `"crt": "soft"`. The log had one line, `a saved display choice was not understood code=crt`. The data was restored and compared byte by byte with the backup.

## Known limits

From `verify-report.md`, as of verification time:

- W2: CI runs on Ubuntu only. The three held-file scenarios, the no-permission proxy, the refused rename and the `InUse` log line are proven only by Windows tests. Solved after the verification: since PR #175 CI runs them on Windows too.
- S1: "No permission to read" is proven with a folder in place of the file (error 5), not with a permission change.
- S2: the 250 ms limit is only loosely tested, and the file calls themselves are not bounded by it.
- S3: a file saved with a UTF-8 byte order mark is not understood. Read in the code, not run.
- S4: if the last rename fails after a broken file was kept aside, no `preferences.json` remains. No test covers it.
- S5: "Start and exit" has no test for the exit line. It predates this change.
- Not proven: the flush before the rename (`sync_all`) was checked by reading the code only. The verification itself ran nothing on Linux; CI did.

## Changes after verification

- Commit `77cd067` (the verify report commit) changed two lines of the app-shell delta: the wording of large window sizes (W1) and the crash exception (S4). The archived delta carries that wording, so the quotes in `verify-report.md` no longer match the delta text. The delta is current.
- The checks above ran at `9f8eb90`. Later commits on this branch, including the merge of `main` at `ae3bb34`, were not re-run by this archive.
- The live check result is recorded in `apply-progress.md` and committed in `08ce045`.

## Unfinished work

None. All tasks are ticked, and no verification finding is open except the known limits above.
