# Archive report: client-id-setup

Date: 2026-12-25. Artifact store: openspec. Change archived to `openspec/changes/archive/2026-12-25-client-id-setup/`.

## Shipped

- Pull requests #190 to #209 built the change on the `feat/client-id-*` branches: the Client ID file, the pauses, the port, the ask, the change of Client ID, the stored login, the check with Spotify, the words, the pages, the guide, the box, the help pages, the release rule and the Settings row.
- PR #210 (`fix/failed-logout`) corrected the four warnings of the verify report and the suggestions S1, S3, S4 and S5.

## Verdict

`verify-report.md` at verification time (tip `df06dae`): pass with warnings, 0 critical, 4 warnings, 5 suggestions.

- W1 (Legibility), W2 (start page way back) and W3 (first read with no key) were corrected in the delta specs. W1 is a MODIFIED "Legibility" in the `app-shell` delta.
- W4 (a failed log out) was corrected in code, tests and the approved text, in PR #210 (commits 008512d and 0bba443).
- S1, S3, S4 and S5 were corrected. S2 was not changed: it follows the spec and the design.

The verify report was left as it was written. Its section "Corrections after this report" records the corrections above.

## Checks

From `verify-report.md`, section "Checks on 0bba443" (the latest recorded evidence, on `main`):

- `cargo fmt --all --check`, `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings`, `cargo doc` with `-D warnings`, `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui tokens:check`, `art:check` and `notices:check`: pass.
- `cargo test --workspace --all-features --locked`: 1549 passed, 0 failed, 3 ignored.
- `pnpm -C ui test` (alone, Chrome): 207 files passed, 5401 tests passed, 4 skipped.

This archive did not re-run any check.

## Specs changed

| Main spec | Change | Requirements before to after |
|-----------|--------|------------------------------|
| `openspec/specs/app-identity/spec.md` | MODIFIED "One local folder for the listener's files", "Development copy has its own identity" | 8 to 8 |
| `openspec/specs/app-shell/spec.md` | ADDED "What the session screen shows", "A login that ends with a record on the platter", "Spotify Client ID row in Settings"; MODIFIED "Legibility" | 27 to 30 |
| `openspec/specs/local-log/spec.md` | MODIFIED "What the log never holds", "Privacy is checked by a test", "Events that are recorded" | 10 to 10 |
| `openspec/specs/spotify-auth/spec.md` | MODIFIED "PKCE login", "Configurable client ID", "Refresh" | 5 to 5 |
| `openspec/specs/turntable-playback/spec.md` | MODIFIED "A pause that does not arrive" | 18 to 18 |
| `openspec/specs/spotify-setup/spec.md` | New capability, copied from the delta | 0 to 24 (new) |

Method: the five existing specs were composed with the native `gentle-ai sdd-archive-compose` command. `spotify-setup` was copied mechanically from its delta. A script then compared the merged files with the pre-merge specs: every MODIFIED and ADDED requirement is byte-equal to its delta text, and every other requirement is unchanged in place.

One normalization: the composed `app-shell` spec ended with an extra blank line after its last requirement. It was trimmed to a single final newline. This is the only byte difference from the delta text, and it lies outside any requirement.

The `app-identity` delta has one line before its first requirement that names the change `release-build`. It is a note for the archive and was not carried into the main spec. No delta contains a "(Previously: ...)" note.

## Open tasks

Per `tasks.md`: 89 of 95 tasks are ticked and 6 are open. None was ticked or unticked by this archive. The open tasks, all for the maintainer:

- 7.1 (USER): live check of the clipboard in a release build, in the second Windows account. The development copy passed on 2026-12-25. Blocks 7.4 per `tasks.md`.
- 9.7 (USER): the changelog lines are approved. The Settings row pressed while logged out has no record and goes to the hand checks before 1.1.0.
- 10.1 (USER): Narrator on the development copy.
- 10.2 (USER): R8, a person who does not program goes from a first start to the shelf, or decide to skip it and record that.
- 10.3 (USER, optional): whether the client secret also has 32 letters and numbers, answered yes or no only. The secret is never sent.
- 10.4 (USER, optional): one login with a second account that is not on the app's list.

## Known limits

- Open suggestion S2, not changed: a client secret of the accepted shape is saved in `spotify.json` and sent in the authorize address when the check is inconclusive, because "anything else" saves and goes on.
- The app was not started and nothing was sent to Spotify in the verify run. Real Spotify answers, a real browser, the real clipboard, Narrator, the installer and the upgrade of a real release copy rest on the maintainer's checks.
- The verify report lists weak or missing proof, among them the app closed while waiting and two copies at once in one process. It is recorded there and not repeated here.
