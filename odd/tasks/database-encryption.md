# Encryption of the shelf and history (before 1.1.0)

Objective: `elepe.db` and its copies are encrypted on disk, as Annex II of Spotify's Developer Terms asks ("where stored, at rest"), before the first installer gives files without encryption to anybody.
Branches: one after another into `main`, under 800 authored lines each.
Tests: `cargo test --workspace --all-features --locked` and the gates of `docs/development.md`. Test first.
Risk: items 1 (stored data), 2 (secrets) and 5 (dependencies, CI, uninstaller). An independent verifier goes over it.

## What was found (2027-01-01)

- 1.1.0 reads only `%LOCALAPPDATA%\x8ar.elepe`, never the folder of 1.0.0. **The conclusion drawn from that was wrong:** the changelog of 1.1.0 tells who comes from 1.0.0 to copy their `elepe.db` there by hand, so listeners can have a file without encryption. S7 was changed for it.
- The pinned `rusqlite` 0.40.2 offers SQLCipher 4.14.0 behind a feature, with OpenSSL built from source. On Windows it has no other source of cryptography.
- That SQLCipher carries SQLite 3.51.3. Today's build has 3.53.2, so SQLite goes back two minor versions.
- `VACUUM INTO` gives the copy the key of its source (read in the source of SQLCipher, not run yet).
- Two encrypted copies of the same rows are expected to differ in every byte, because each file has its own salt and each page a random vector. `kept_already` in `backup.rs` compares bytes, so an update that fails on every start would leave one more copy each time.
- A wrong key and a broken file give the same SQLite error, "not a database".

## Specs

- **S1. What is encrypted.** `elepe.db`, its write log and every copy in `backups`, with SQLCipher and its defaults. SQLite's temporary data stays in memory. The preferences, the Client ID, the log and the covers of the web view are not part of this.
- **S2. The key.** 32 random bytes made on this computer, used as a raw key. It is kept in the OS credential store in an entry of its own, one for each copy of Elepé, beside the login and never in the same entry. It is never logged, shown or written to a file, and its `Debug` prints nothing of it.
- **S3. A first start.** With no database and no key, the key is saved and read back before the database is made.
- **S4. A key that is missing.** With a database and no key, or with a credential store that does not answer, Elepé does not start, changes no file and makes no new key. The start box has its own words for it, and the log its own code. Its text needs the maintainer's approval.
- **S5. Copies.** A copy opens with the same key, so going back by hand still works. An update that fails on every start still keeps one copy: the comparison is of the contents and no longer of the bytes.
- **S6. Deleting.** "Delete everything" leaves the key, which then opens an empty database. "Log out" never touches it. Uninstalling with the box ticked deletes the key too; without it, both the file and the key stay.
- **S7. Files without encryption.** (Changed on 2027-01-01.) The changelog tells who comes from 1.0.0 to copy their `elepe.db` by hand. The first start that finds a file without encryption encrypts it: the new file is read back and held against the old one, row by row, and takes its place in one rename. At every moment the file under that name is whole, so a cut at any step loses nothing. No readable file is left there. The old folder of 1.0.0 is never touched.
- **S8. Texts.** `docs/privacy.md` says that the files are encrypted, where the key is, and what that does not protect from. `docs/development.md` says how to open a database by hand, what the build needs, and that the files are of no use without the key.

## What it protects, and what it does not

It protects a file that leaves the computer: a backup, a synced folder, a disk read elsewhere. It does not protect from a program that runs as the listener, which can ask Windows for the key as Elepé does.

The price: without the key, the history is lost. A new Windows installation, or the folder copied to another computer, is such a case. The shelf comes back from Spotify, and only the last 50 plays of the history do.

## Not chosen

- **Encrypting columns in our code:** SQLite keeps the indexes, the sizes and the structure in sight, every query changes, and the cryptography would be ours to get right.
- **Leaving it to BitLocker or Windows:** Elepé can neither turn it on nor know that it stays on.
- **Keeping the old file beside the new one:** it would leave readable what the terms ask to encrypt, and "Delete everything" would have to know it.

## Tasks

- [ ] **T0** USER: approve this design, and Strawberry Perl on the maintainer's computer. OpenSSL needs a full Perl to build, and the one of Git lacks modules for it.
- [x] **T1** A trial outside the repository, before any change: it builds here; a database, its write log and a `VACUUM INTO` copy show no known text and open only with the key; the time of a clean build and the size of the program, before and after. If one fails, stop and come back to the design.
- [x] **T2** (S1, S5) The store takes a key, and its tests with it. SQLCipher and OpenSSL enter the third-party notices, and CI builds on both systems.
- [x] **T3** (S2, S3, S4, S6) The key in the credential store, the start box, the uninstaller.
- [x] **T4** (S7) The conversion, tried on invented data. First a tool, now in the app's own start.
- [x] **T5** An independent verifier over T2 to T4.
- [x] **T6** (S8) The texts.
- [ ] **T7** USER: open both copies on the real Elepé, which converts them, with a copy of their folders made before.

## Open


- The history has no time limit, and section IV.3.1 says "You may not store Spotify Content indefinitely". Encryption does not change that.

## Log

- 2027-01-01, maintainer: approved bringing this design, before 1.1.0 and with no code.
- 2027-01-01, maintainer: approved the design and Strawberry Perl. The installer of Perl waits for the permission of Windows, which only they can give, so the builds here used the portable edition of the same version, in a temporary folder.
- T1: it builds on Windows with MSVC. No known text in the database, its write log or a `VACUUM INTO` copy, all three open only with the key, and two copies of the same rows differ. A clean release build went from 28 s to 10 min 52 s, and the program from 1.9 to 4.9 MB, in a trial with nothing but SQLite. Later builds do not repeat it.
- T2 to T4, found by the tests: SQLCipher answers `PRAGMA page_size` with a text, and SQLite makes an attached file only if the connection may make one. The tests of the deletion look for words in the bytes, so they use a database with no encryption, or they would pass whatever was left.
- Not run here: the uninstaller's check, which only a CI runner may do, and the builds on Ubuntu.
- T5, verifier, by reading: no blocker. Fixed from its advisories: the tool asked for a key before it knew that the file was plain, copies with no database did not count as something the key must open, the uninstaller deleted the key also when a file had stayed, the way back from a rename that fails had no test, no deletion ran on an encrypted database, and two sentences of the docs were not exact. Accepted: a credential that roams between work computers. The tool is not safe against a power cut between its renames; the way back is written down. If the app is to convert files by itself, that has to be solved first.
- The first commit has 884 authored lines, over the 800 of a pull request. It needs the maintainer's word, or a split.
- After the fixes: 1825 Rust tests and clippy pass. The program of the uninstaller's check compiles and was not run.
- 2027-01-01, maintainer: approved that the app converts an old file by itself. The tool was removed. Tests end the process after each of its four steps, and the next start finds every row.
- T5, second round, over the conversion: no blocker. Fixed: a file held for a moment was taken for one with no key, a stranger's file in `backups` could stop every start, the uninstaller did not look at the write log, and the changelog did not say what to do with the files of a version already opened. Accepted: another SQLite program that writes to the old file in the instant before the rename.
- 2027-01-01, maintainer: two pull requests, merged one right after the other, and the first may pass 800 lines: `feat/encrypt-database`, then `feat/database-encryption` with the conversion, the uninstaller and the texts.
- 2027-01-01, maintainer, on the words of the start box for S4: "Approved".
