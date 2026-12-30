# Release workflow and rehearsal (step 8 of 1.1)

Objective: a tag builds, signs and drafts a release that installed copies can update to, proven with real downloads before 1.1.0.
Branches: one after another into `main`, under 800 authored lines each. The rehearsal happens in `x8ar/elepe-rehearsal`, never in `x8ar/elepe`.
Tests: `pnpm -C ui test` (the scripts are in `ui/scripts/release`), the CI gates, and the rehearsal itself. Test first.

## Specs

- **S1. The tag starts it.** Pushing `vX.Y.Z` starts the workflow. It stops, with the reason, unless the tag is the version of `Cargo.toml`, the commit is in `main`, CI passed on it, and `CHANGELOG.md` has that version with its date. "(not released yet)" stops it.
- **S2. The key is seen by one job.** The installer is built with no secret. Another job, in the protected environment `release`, only signs the finished file, with the version. It installs no other package and runs no build. The key is never printed or kept in an artifact.
- **S3. Checked before it is offered.** The signature is verified with the public key of `tauri.conf.json`, over the bytes to be published, and has to carry the version. A wrong key, version or byte stops the release.
- **S4. ASCII names.** The installer is published as `Elepe_X.Y.Z_x64-setup.exe`, and `latest.json` has that address. Its `version`, `pub_date` and `windows-x86_64` entry are what the updater reads.
- **S5. A draft, never a release.** The workflow leaves a draft with the installer, its signature, `latest.json` and that version's part of the changelog. It is marked as a pre-release, so publishing it offers it to nobody yet. The maintainer publishes it. A release that exists is never overwritten.
- **S6. The rehearsal.** In the scratch repository, with a throwaway key: one version updates to the next with a real download, Elepé reopens and nothing plays; then the cases of "Still to prove by hand" in `docs/development.md`. A person does them, in Windows Sandbox or a second Windows account, never in the maintainer's own session.
- **S7. The checklist.** `docs/development.md` has the steps of a release, those of the maintainer among them: the environment with its reviewer, the two secrets, immutable releases, prerelease first and then latest.

- **S8. Beta by hand.** A pre-release is the same files; "latest" ignores it, so nobody is offered it. The maintainer installs it by hand and then sets it as latest. No setting in the app.

## Tasks

- [x] **T1** (S1, S3, S4) The script: checks of the tag, notes, signature and `latest.json`. Inline.
- [x] **T2** (S1 to S5, S7) The workflow and the documentation. Inline.
- [x] **T3** (S2 to S5) The workflow run for real in the scratch repository, two versions. Inline.
- [x] **T4** An independent verifier over T1 and T2 (high risk, items 2 and 5).
- [x] **T5** USER (S6): the update by hand, on a clean Windows. Approved on 2026-12-29.
- [x] **T7** (S6) The rest of "Still to prove by hand": a launch that an antivirus or Smart App Control blocks, a full disk, closing right after the yes.
- [x] **T8** A change of the signing key, with installed copies. Done on 2026-12-29.
- [x] **T6** USER (S7): the two secrets in the `release` environment of `x8ar/elepe`, the environment itself and immutable releases. Done on 2026-12-30.

## Log

- **L1** (2026-12-29, maintainer, on creating `x8ar/elepe-rehearsal`, public and only for the rehearsal): "Dale, te autorizo."
- 2026-12-29, measured in the scratch repository: GitHub stores `Elepé_0.0.1_x64-setup.txt` as `Elepe_0.0.1_x64-setup.txt`, and the address with the accent answers 404. A `latest.json` with the name the build gives would break every update.
- `tauri build` runs the UI build with its own environment, so signing there would show the key to every build package. `tauri signer sign --app-version` signs a finished file instead (Tauri CLI 2.12.1).
- T1 done in `7f1cf32`: 21 tests, each file seen to fail first for want of its script.
- 2026-12-29, scratch repository: the tag `v1.3.0` over version 1.1.0 stopped in the first job, with the reason, and nothing was built.
- 2026-12-29, T4: the verifier found S1 and S7 not met, and S2 to S5 met by reading. Fixed: CI in `main` could pass with the shell and Windows jobs skipped, so they always run there; the script did not compare the id of the key, as the updater does; the version of the built file was not checked; artifacts lasted 7 days, now 30; the guide did not say what to do with a half-made draft, nor that approving gives the key to the workflow of that tag. The first and the half-made draft were not reproduced: they come from reading the workflow and the source of `gh`.
- 2026-12-29: the CI of #245 failed on two guards of `config_tests.rs`, "no workflow reads a secret" and "the workflows upload and publish nothing". They stay for every other workflow. For `release.yml` they now fix what it may do: the two secrets in the `sign` job only, a tag as its one start, and a draft. Both were seen to fail with the key in the build and with no `--draft`.
- 2026-12-29, T3: `v1.1.0` in the scratch repository went from tag to draft in 7 minutes, with its checks passed, the key masked in the log and the ASCII address in `latest.json`. Published there, the address of the settings answers and the installer downloads whole. That run is of the workflow before the fixes of T4.
- 2026-12-29, T2 and T3 closed: every check of #245 passed. The fixed workflow took `v1.2.0` from tag to a draft marked as a pre-release. In the scratch repository, T5 has `v1.1.0` to install and `v1.2.0` to be offered.
- 2026-12-29, scratch repository: with `v1.2.0` published as a pre-release, the address of the updates went on offering 1.1.0. Set as latest, it still said 1.1.0 five seconds later and 1.2.0 at the next look, within two minutes.
- 2026-12-29, T5, the maintainer, in Windows Sandbox (10.0.26100): "Sí, hice todo y la verdad es que todo aprobado, no me dio error. Lo único que no pude hacer es hacerlo de que no me deje instalar mientras el lado sonaba porque no tenía abierto Spotify ahí y no me dejaba darle play. [...] Entonces démoslo por aprobado todo, pero de ahí el resto funciona."
- T5, what was recorded there: the installer was the published file, by its hash. The first screen was ready 6 s after the start, of the 20 s allowed. The update was offered 10 s later. After the yes, 1.1.0 ended at 05:25:43 and 1.2.0 started at 05:25:45 by itself; its own look said it was up to date.
- Not seen on a real copy: the refusal while a side plays, since the Sandbox had no Spotify device. Only the automatic tests cover it. For the same reason, "nothing plays" after the update was seen with no device to play on.
- 2026-12-29, T7, change of key, the maintainer: "Va". Found while planning it: with one address, a copy that misses the transition release refuses every later one. So the transition release also moves to `latest-2.json`, and `latest.json` stays on it for good. Nothing is needed in 1.1.0 for that.
- In the scratch repository, `v1.3.0` is the bridge and `v1.4.0` is signed with the new key only. With the published files: a 1.1.0 is offered 1.3.0 and its key accepts it; its key refuses 1.4.0; a 1.3.0 is offered 1.4.0 and accepts it. Checked with the script, not yet with installed copies.
- 2026-12-29, T8, the maintainer, after doing it in Windows Sandbox: "Listo." Recorded there: 1.1.0 updated to 1.3.0 (05:54:58) and 1.3.0 to 1.4.0 (05:55:22), each open again by itself in about 2 s, no error in the log, and 1.4.0 said it was up to date.
- 2026-12-29, how the maintainer's copy follows a pre-release. Asked with two ways, by hand (recommended) or a local setting: "Vamos con lo que recomendes vos". So S8, and the roadmap says it. The cost, told before: that copy does not try the update notice before the others.
- 2026-12-30, T7, the maintainer, in Windows Sandbox: "Listo, todo funcionó como lo esperabamos." Recorded there: with 1 MB free, `NotSaved`; with programs in the temporary folder forbidden, `NotLaunched`, twice; the same copy of Elepé went on through all of it. With everything back to normal, a yes and a close right after ended in 1.3.0, open by itself.
- What T7 did not cover: the block was a denied permission, not a real antivirus nor Smart App Control, and no slow disk was tried.
- 2026-12-30, T6, the maintainer: "Dale, te autorizo. Hace todo hasta el paso donde tengo que cargar la clave, la contraseña y los comandos, eso lo hacemos mañana a primera hora." Done in `x8ar/elepe` and read back: the environment `release`, with `x8ar` as required reviewer, only for tags `v*`, with no way around for administrators; and immutable releases. It holds no secret yet.
- Tried in the scratch repository with `v0.0.2`: a published pre-release is immutable, its file could not be replaced, and it could still be set as latest. Then `v1.4.0` was set as latest again.
- 2026-12-30, T6 closed by the maintainer ("Dale, marcala."), who loaded both secrets in a terminal of their own. The names were read back. The password opened the key file in a test signature and was then uploaded from the same variable, and the key id of that signature is the one of `plugins.updater.pubkey`. The stored values cannot be read back, so the first real signature is what proves them.
