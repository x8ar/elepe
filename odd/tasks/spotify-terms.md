# Spotify's logo and link, the page when logging out, and privacy (step 9 of 1.1)

Objective: the affordable parts of Spotify's terms, which bind existing apps from 2027-01-07, without breaking the look of Elepé.
Branches: one after another into `main`, under 800 authored lines each. The art and the live checks are the maintainer's.
Tests: `cargo test --workspace --all-features --locked`, `pnpm -C ui test`, and the gates of `docs/development.md`. Test first.

## Specs

- **S1. The logo on the sleeve.** Spotify's full logo, printed with no key around it, at the right end of the key row of the open sleeve (white) and of the back of the sleeve (black). The shelf, the deck and the top bar do not change.
- **S2. The official file.** Never redrawn, recoloured or pixelated. At least 70 px wide at every window size: 20 px high at 2x, 24 at 3x, 28 at 4x, in device pixels and not in art pixels, so that it keeps its air.
- **S3. The link.** Pressing it opens that album on `open.spotify.com` in the browser. The screen sends the album and never an address; the backend builds it, and refuses what is not a Spotify ID.
- **S4. A browser that does not open** is told in the line of the artists, "The browser did not open", which blinks as the other errors do. Another press clears it. On the back of the sleeve it moves where it does not fit (2x and 4x).
- **S5. The question on the back of the sleeve** takes the whole key row, so the logo is not there while it is asked.
- **S6. Logging out** opens a short page with "Keep my shelf" and "Delete everything". The second also deletes the history and the copies of the database, and asks first. A login that Spotify ends deletes nothing. Its screens need the maintainer's approval before any code. In detail:
  - The login goes last, so a failure or a close half way leaves the listener connected, to ask again. The page then says "Not everything was deleted. Try again."
  - The record goes back first, also while a side plays. Nothing read from Spotify is stored after the deletion.
  - No row can be read in the file afterwards, and the covers the web view kept go too.
  - The Client ID, the display preferences, the update choices, the log and the quota pauses stay.
- **S7. Privacy and terms of use.** A page on GitHub, to be read before installing, linked from the release and from the app: what is kept, that GitHub sees the IP address when Elepé looks for updates, and Spotify when it loads covers.
- **S8. Terms of use.** A page of its own, apart from `LICENSE`, which stays plain MIT: the minimum that section V of Spotify's terms asks for. The listener agrees to it before connecting. The app asks on a page before the guide, "Before you start", with a key for each text and "I agree". It shows while there is no Client ID and nobody agreed since the start; nothing is written. "Spotify Client ID" in Settings does not go around it. A browser that does not open is told there, and does not stop the listener.

Known and accepted by the maintainer or still open:
- The logo is only on the sleeve, so covers are also seen without it (their choice, 2026-12-30).
- Covers move in the flip, the load and the eject, which Spotify's design rules do not want. They stay as approved, and the maintainer takes the risk (2026-12-30).
- The history is kept with no time limit (section 1.7 of `openspec/changes/first-installer/exploration.md`).
- "Keep my shelf" keeps personal data after a disconnection, and so does a login that ends at Spotify. Appendix A (5.3) asks to delete it within five days. The maintainer keeps both and takes the risk (2027-01-01): the data is only on the listener's computer and the listener chooses. Spotify confirms that reading nowhere.
- `elepe.db` was not encrypted, and Annex II asks for encryption at rest. Done apart, in `odd/tasks/database-encryption.md`.

## Tasks

- [x] **T1** (S1 to S5) `feat/sleeve-spotify-mark`: the logo and its link. Inline.
- [x] **T2** An independent verifier over T1: a new command takes a value from the screen and opens a page (high risk, item 2).
- [x] **T3** USER (S1): live look at the logo on the real Elepé, and a press.
- [x] **T4** (S6) Screens of the page when logging out, for approval.
- [x] **T5** (S6) The page and the deletion. High risk, items 1 and 4. Three pull requests, because together they pass 800 lines:
  - [x] a. The deletion in the store.
  - [x] b. The command, and the gate that holds back what is being stored.
  - [x] c. The page.
  - [x] d. An independent verifier over the three.
  - [x] e. USER: live look on the development copy, and a deletion there.
- [x] **T6** (S7) Read the clauses of the Terms word for word against the MIT licence, then the texts.
- [x] **T7** (S8) The page before the guide, in one pull request with the texts of T6.
  - [x] a. Drawings, for approval.
  - [x] b. The page, and the command that opens both texts.
  - [x] c. USER: live look on the development copy, with no Client ID. The two links answer only once the texts are in `main`.

## Log

- **L1** (2026-12-30, maintainer, on starting step 9): "Sí, arrancá."
- 2026-12-30, on the logo: "Me preocupa tener que meter el logo y el enlace a la interfaz de manera forzada, rompiendo toda la estética que ya hicimos. [...] vamos a ver si tiene mi provisión visual. Si no, creo que habría que sacarlo, aunque esté mal". On the page: "Está bien esa página al cerrar sesión."
- 2026-12-30, five variants on the real screens. "Solo me gustó la D, solo en la funda, el estante y el deck quedan intactos. Solamente que le cambiaría algunas cosas, como que el logo está a punto de chocar con los bordes".
- 2026-12-30, three keys for the sleeve. "Vamos con el logo impreso en la funda sin tecla." Pictures in `C:/Users/Arnia/elepe-aside/spotify-mark-prototypes/`, source on the local branch `proto/spotify-mark`, never to merge.
- 2026-12-30, T1 written. The real screens match the approved picture at 2x, 3x and 4x in both faces, and the key rows did not grow.
- 2026-12-30, T2, first round: the command holds (only 22 letters and digits, on a fixed address; the refusal repeats nothing of the input). One blocker, S4: the error was cut on the back of the sleeve at 2x and 4x. It moves now. Tests added for it, for the key rows with the logo, and for the colour of each logo.
- 2026-12-30, T2, second round: pass, nothing new.
- 2026-12-30, T3, maintainer, on the real Elepé: the album opened in the Spotify desktop app and not in the browser, "mucho mejor". "De todo esto te doy el visto bueno".
- 2026-12-30, maintainer, on the covers that move: "las portadas las dejamos como están, asumo el riesgo".
- 2026-12-30, T4, maintainer, on two drawings of the first page: "Me gusta la A, vamos con esa": one sentence, then the two keys. Pictures in `C:/Users/Arnia/elepe-aside/log-out-prototypes/`. Proposed with them and not objected to: the Client ID and the display preferences are kept by "Delete everything".
- 2026-12-30, T5 written. The tests of the store and of the page were seen failing first; those of the command were seen failing by taking away, one by one, the gate, the eject and the wait for the history.
- 2026-12-30, T5, verifier, first round: one blocker, a double click on "Delete everything" skipped the question and deleted, because "Yes, delete" comes under the pointer. The second click of a double one does nothing now. Also fixed from its advisories: an album check that ended late is forgotten, a failure is told also when the login ends meanwhile, and the history is read again after a failure. No deadlock found.
- 2026-12-30, T5, second round: pass. Left for T5e: a double click in the real web view, and whether the covers go. Known and small: when only the covers fail, a late album check is not forgotten until the next try works.
- Paused here by the maintainer. All of T5 is in local commits on `feat/log-out-page`, not pushed. T5e and the three pull requests (#254, #255, #256) followed on 2027-01-01.
- 2027-01-01, T5e, maintainer, on the real Elepé, with a double click and then a deletion while a side played: "Vi todo lo que tenía que ver en cada paso". Their files were compared with a copy made before: no row, no text of the listener, no cover in the cache of the web view and no development login were left. The Client ID, the preferences and the login of the release copy stayed.
- 2027-01-01, maintainer, on the words of the question: "cannot be brought back" was not exact, because a new login reads the last 50 plays again. Now "Your shelf and history will be deleted. Spotify keeps your albums and latest plays." ("Dale, va ese"). It fits at 2x, 3x and 4x in both fonts.
- Known: Tauri does not say whether the web view really forgot the covers. In T5e it did. After a new login Spotify's last 50 plays are read again, so a part of the history comes back.
- Known: with the login ended by Spotify, the page cannot be reached until the listener connects again.
- Known: at 1x, only used on a screen that fits nothing larger, the row on the back of the sleeve is wider than the card when the tracks are paged.
- Read at the source on 2026-12-30: the [design rules](https://developer.spotify.com/documentation/design) ask for 70 px for the logo and 21 px for the icon, black on light and white on dark, and allow "Open Spotify" as the words of a link.
- 2027-01-01, T6, the clauses, read in full in the Developer Terms of 2026-12-08, with their appendix, and in the Policy. MIT does not collide: it covers Elepé's code, and what Spotify forbids is about its own platform, service, content and marks. Those rights cannot be sublicensed, so the README now says that the logo and the covers are outside the licence. New against the exploration: the agreement that users must accept (S8), and the encryption at rest.
- 2027-01-01, maintainer, on the two texts: "Dale, apruebo". On the drawings, in `C:/Users/Arnia/elepe-aside/terms-prototypes/`: "Prefiero la B", a page of its own, for its look.
- 2027-01-01, T7b written, tests first. The real page matches the drawing at 2x, 3x and 4x in both fonts, except that its keys are 1 to 8 px wider, as the app rounds them to its grid. The terms now say "By pressing I agree" in place of "By connecting". Installed copies hold both addresses, so neither file can ever be moved; a test watches it.
- 2027-01-01, T7c, maintainer, on the real Elepé: "Lo veo bien. [...] El resto lo veo bien". They also propose Elepé's logo on "Welcome to Elepé". It is a change of its own, with drawings first.
- 2027-01-01, the logo on "Welcome to Elepé", a small change of its own on `feat/welcome-logo`. The maintainer chose "Welcome to" with the small logo in the place of the name (drawing 2 of round 4: the 24 px app icon, unchanged) and nothing under it. The real page is pixel for pixel the drawing at 2x, 3x and 4x in both fonts. The maintainer saw it in the real Elepé: "Lo veo bien".
- 2027-01-01, on the same branch, at the request of the maintainer: "I agree" leaves the bottom of "Before you start" and stands right under "Terms of use" and "Privacy", 4 art px below them. This replaces its place in drawing B. It also takes a light face (`mist`), so that it does not look like the two that only open a text.
