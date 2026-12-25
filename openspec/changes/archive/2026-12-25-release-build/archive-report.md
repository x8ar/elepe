# Archive report: release-build

Date: 2026-12-25. Artifact store: openspec. Change archived to `openspec/changes/archive/2026-12-25-release-build/`.

## Shipped

- PR #175: Rust pinned to one exact version; CI checks Windows.
- PR #176: the uninstall box and its second question; the Spotify login is removed only on a confirmed deletion; the installer job in CI; the uninstall docs.
- PR #177: the third-party notices generator and the generated `THIRD-PARTY-NOTICES.txt`.
- PR #178: the installer ships the notices and the licence files.
- PR #180: the notices list what the installer carries, the licence texts of the installer parts, a notices test, a CI run for every push to `main`, the deletion-condition check and the clippy lint, the release-build records, and the fixes of the verify findings.

## Verdict

Pass with warnings, from `verify-report.md` at verification time: 0 critical, 5 warnings, 7 suggestions. Per the launch facts, the findings were fixed in PR #180 (commits `07bc46b`, `9181703`, `37b41f6`). This archive did not re-run the checks or re-check each finding.

## Specs changed

| Main spec | Change | Requirements before to after | Scenarios before to after |
|-----------|--------|------------------------------|---------------------------|
| `openspec/specs/app-identity/spec.md` | MODIFIED "Development copy has its own identity" (adds the installer and uninstaller check exception) | 8 to 8 | 18 to 18 |
| `openspec/specs/spotify-auth/spec.md` | MODIFIED "Secure token storage" (adds the uninstaller exception and one scenario) | 5 to 5 | 21 to 22 (+1) |
| `openspec/specs/uninstall/spec.md` | New capability | new, 11 requirements | new, 25 scenarios |
| `openspec/specs/release-build/spec.md` | New capability | new, 10 requirements | new, 22 scenarios |

Only the named requirements changed in the two existing specs. The native composition left out the blank line before the next requirement in both files; it was restored, and nothing else was added. The merge was proved by a script that rebuilds each expected file from the HEAD version and compares bytes.

## Checks

From `verify-report.md` (at verification time, Windows 11):

- `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings`: exit 0.
- `cargo test --workspace --all-features --locked`: 1403 passed, 0 failed, 3 ignored.
- `pnpm -C ui test`, alone, with `ELEPE_BROWSER`: 199 files, 4904 passed, 4 skipped.

From `apply-progress.md`:

- The installer and uninstaller checks by hand: H9, H11 and H13 passed on 2026-12-25 in a second local Windows account.
- A machine run on a temporary branch, never merged (run 51756365361), drove the real installers on a throwaway runner: 0 failures.
- The CI run on `main` started by hand (run 51757560975) was green and the `installer` job ran.

## Open tasks

- 8.8 (GitHub rule that `main` needs the checks) and 8.9 (checks H1 to H13 before 1.1.0) are open and were not ticked.
- Both moved to `openspec/changes/first-installer/exploration.md`, section 11, with the path of their steps in this archive (phase 8 of `tasks.md`) and the list of H checks still for a person.
- Task 8.5 is ticked, but `apply-progress.md` leaves H1, H3 to H8, H10 and H12 for a person, and H2 to be looked at, with H6 only in part. These are carried by 8.9.

## Known limits

- The text for a login that Windows does not delete was read in the code, never run: no test case made Windows refuse.
- The installer and uninstaller behaviour on a real machine is proven only by the checks above; the open H checks are not done.
- Test counts are from verification time and were not re-run by this archive.
