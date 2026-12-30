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
- **S6. Logging out** opens a short page with "Keep my shelf" and "Delete everything". The second also deletes the history and the copies of the database, and asks first. A login that Spotify ends deletes nothing. Its screens need the maintainer's approval before any code.
- **S7. Privacy and terms of use.** A page on GitHub, to be read before installing, linked from the release and from the app: what is kept, that GitHub sees the IP address when Elepé looks for updates, and Spotify when it loads covers.

Known and accepted by the maintainer or still open:
- The logo is only on the sleeve, so covers are also seen without it (their choice, 2026-12-30).
- Covers move in the flip, the load and the eject, which Spotify's design rules do not want. Proposed to stay as approved.
- The history is kept with no time limit (section 1.7 of `openspec/changes/first-installer/exploration.md`).

## Tasks

- [x] **T1** (S1 to S5) `feat/sleeve-spotify-mark`: the logo and its link. Inline.
- [x] **T2** An independent verifier over T1: a new command takes a value from the screen and opens a page (high risk, item 2).
- [x] **T3** USER (S1): live look at the logo on the real Elepé, and a press.
- [ ] **T4** (S6) Screens of the page when logging out, for approval.
- [ ] **T5** (S6) The page and the deletion. High risk, item 1.
- [ ] **T6** (S7) Read the clauses of the Terms word for word against the MIT licence, then the texts.

## Log

- **L1** (2026-12-30, maintainer, on starting step 9): "Sí, arrancá."
- 2026-12-30, on the logo: "Me preocupa tener que meter el logo y el enlace a la interfaz de manera forzada, rompiendo toda la estética que ya hicimos. [...] vamos a ver si tiene mi provisión visual. Si no, creo que habría que sacarlo, aunque esté mal". On the page: "Está bien esa página al cerrar sesión."
- 2026-12-30, five variants on the real screens. "Solo me gustó la D, solo en la funda, el estante y el deck quedan intactos. Solamente que le cambiaría algunas cosas, como que el logo está a punto de chocar con los bordes".
- 2026-12-30, three keys for the sleeve. "Vamos con el logo impreso en la funda sin tecla." Pictures in `C:/Users/Arnia/elepe-aside/spotify-mark-prototypes/`, source on the local branch `proto/spotify-mark`, never to merge.
- 2026-12-30, T1 written. The real screens match the approved picture at 2x, 3x and 4x in both faces, and the key rows did not grow.
- 2026-12-30, T2, first round: the command holds (only 22 letters and digits, on a fixed address; the refusal repeats nothing of the input). One blocker, S4: the error was cut on the back of the sleeve at 2x and 4x. It moves now. Tests added for it, for the key rows with the logo, and for the colour of each logo.
- 2026-12-30, T2, second round: pass, nothing new.
- 2026-12-30, T3, maintainer, on the real Elepé: the album opened in the Spotify desktop app and not in the browser, "mucho mejor". "De todo esto te doy el visto bueno".
- Known: at 1x, only used on a screen that fits nothing larger, the row on the back of the sleeve is wider than the card when the tracks are paged.
- Read at the source on 2026-12-30: the [design rules](https://developer.spotify.com/documentation/design) ask for 70 px for the logo and 21 px for the icon, black on light and white on dark, and allow "Open Spotify" as the words of a link.
