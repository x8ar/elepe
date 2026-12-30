# Update notice and "what's new" (step 7 of 1.1)

Objective: show the update engine on the screen: that a version is ready, the three choices, the progress, the failures, and what changed after an update.
Branches: one after another into `main` (`feat/update-news`, then the ones in Tasks). Pull requests under 800 authored lines, merged when CI is green.
Tests: `cargo test --workspace --all-features --locked`, `pnpm -C ui test`, and the gates of `docs/development.md`. Test first.

## Specs

- **S1. The key.** While a version is on offer, downloading or installing, the top bar shows a fifth key at the left of the gear: 9 x 9, the look of the others but light, with an arrow down. After an update it shows an "i" instead, until the listener opens the news. An update on offer goes before the news.
- **S2. The word.** The first time the key shows in a run, "Update" (or "What's new") stands beside it for 8 seconds: drawn by hand, 7 art px capitals, smaller than the wordmark. It blinks twice, slowly, in the first 4 seconds, stays 4 more and goes. Only the word blinks. With reduced motion it does not blink. With the accessible font it uses that face, also smaller than the wordmark.
- **S3. The notice.** The key opens a page over the device, on the Settings rect: "New version ready", the version, "Elepé closes, updates and opens again by itself. Your shelf and history are kept.", and the keys "Update now" (light), "Not now", "Skip this version" and "Close". "Not now" hides the key until the next run, "Skip this version" until a higher version, "Close" keeps it.
- **S4. While a side plays**, a yes is answered with "A side is playing. Lift the needle, then update." Nothing is downloaded.
- **S5. Progress.** "Getting it ready" with a bar, "4 of 10 MB" when the size is known, and "Elepé will close and open again by itself."; then "Updating", with no Close key.
- **S6. Failures** take the place of the text on a dark band, and the three choices stay:
  - no answer, too slow, bad answer, too large: "The new version did not arrive. Check your internet and try again."
  - signature or version: "The new version failed its safety check. Nothing was changed."
  - Spotify silent: "Spotify did not answer. Try again in a moment."
  - history not written: "Your history could not be saved, so Elepé did not update. Try again."
  - installer not saved, not started, anything else: "The update could not start. Check your disk space and try again."
- **S7. Settings** has a row "Updates" with the installed version. It opens a page with "You have the newest version.", "Looking for a new version..." or "GitHub did not answer.", then "Elepé asks GitHub when you open it and once a day." and the keys "Look now", "What's new" and "Close". With a version on offer the row is light, says "New: 1.2.0" and opens the notice.
- **S8. What's new.** A page with the version and at most four short points, shipped inside each version. After an update it is offered once, until it is opened. Never after a first install.
- **S10. Settings in groups** (2026-12-29). Three groups with one same space between them: Settings, the account (or "Spotify") and "Elepé", which holds "Updates" and "Open log folder". One line under them says why the Client ID waits or that the log folder did not open.
- **S11. Full notes.** "What's new" has the key "Full notes on GitHub", which opens the release of the installed version in the browser. When the browser does not open, the page says so.
- **S12. Errors blink.** Wherever Elepé tells of a failure, its text blinks twice in its first 4 seconds and stays: updates, Settings, shelf, sleeve, history, display and the connection. Nothing else changes. Hints and waits do not blink, and nothing does with reduced motion.
- **S9.** Nothing opens by itself, nothing scrolls, everything fits at 2x, 3x and 4x in both faces, and the keyboard and a screen reader reach all of it. Escape closes the page.

Assumptions (mine, not asked for word by word):
- A development copy does not look for updates: its page says "This copy does not look for updates." and has no "Look now".
- Before the first look, or after "Not now", the Updates page shows only the line about GitHub.
- A version that ships no news of its own shows no "i" key.
- The four points of 1.1.0 are the draft the maintainer saw on 2026-12-29.

## Tasks

- [x] **T1** (S8) `feat/update-news`: the engine remembers the version whose news were seen; `news` in the snapshot; `update_news_seen`. Inline. RED 4 failed (`service::tests::news`), GREEN 117 passed; full Rust run, clippy, fmt and doc pass.
- [x] **T2** (S1, S2) `feat/update-key-art`: four frames of the title bar sheet, the small lettering. Inline. RED seen for the filled arrow and for the width of the sheet in `topBar.css`.
- [x] **T3** (S3 to S8) `feat/update-pages`: store, texts and the pages, not reachable yet. Inline. RED: the modules did not exist; GREEN: the full UI suite, lint and typecheck pass.
- [x] **T4** (S1, S2, S7, S9) `feat/update-bar-word`, then `feat/update-key`: the key, the word, the Settings row and the wiring in `App`; changelog and `docs/development.md`. Inline. RED 14 failed (`App.updates.test.tsx`), GREEN: the full UI suite, lint, typecheck and the asset checks pass.
- [x] **T5** USER: live look at the finished screens. (The maintainer, 2026-12-29: "El resto aprobado"; then, on the blink, "no pude ver literalmente el parpadeo [...] Pero está bien [...] Vamos para adelante".)
- [x] **T7** (S10 to S12) The maintainer's first round of T5. Inline. RED 30 failed (S10, S11), then 9 (S12). An independent verifier looked at it, because it adds a command of the screen (high risk, item 3): the command stood; what blinked did not, see the log.
- [x] **T6** An independent verifier over the whole feature: it is part of what reaches installed copies (high risk, item 5). One blocker, fixed; see the log.

## Log

- **L1** (2026-12-29, maintainer, after round 3 of the prototypes): "Vamos con eso".
- 2026-12-29, round 1: "Está bien la A como concepto, pero no me gustó tanto el prototipo. Quizás podamos hacer el update más como un botón que sea más o menos las mismas características de los otros botones, pero si quieres lo podemos dejar en blanco, distinto [...] El resto lo veo todo bien por ahora."
- 2026-12-29, round 2: "Lo veo bien, solo cambiaría un poco más el tamaño de la letra para hacerlo un poquito más pequeño [...] estaría bien que parpadeen de vez en cuando para que capten la atención del usuario y después desaparezcan."
- The pictures are in the maintainer's own folder and the prototype on the local branch `proto/update-notice`, which is never merged.
- Two blinks within 4 seconds, and not more: accessibility guidance asks that nothing blinks for more than 5 seconds with no way to stop it.
- T1: 1.1.0 itself has to write the version it was opened with, or the update to the next one could not tell an update from a first install.
- T2: the word is live text in a small font built from pixel glyphs, as the plate counter is, so it stays real text and can be translated once its letters are drawn. The two keys are four new frames of the `titlebar` sheet; the nine old frames did not change. The sheet waited for the maintainer's `art:approve`.
- 2026-12-29, the maintainer approved the `titlebar` sheet with one change: "Que la punta de la flecha esté rellena". The third row of the arrow is now full (2 more pixels in each of its two frames); nothing else moved.
- T3: the 13 approved pages were drawn from the real components in headless Chrome, at 2x, 3x and 4x in both faces: the 78 pictures are the same as the approved ones, pixel for pixel. The harness was the one of the prototype and is not committed.
- T3: when nobody can say whether a side plays, `update_start` fails and nothing starts: the notice then says "Spotify did not answer. Try again in a moment."
- T4: the small font of T2 is gone. Windows smooths text of that size until each stroke is half a dot wider, so the word did not look like the approved one. It is drawn in dots, as in the prototype, and is live text only in the accessible face.
- T4: at 3x the wordmark is smaller in art px than at 2x and 4x, so a word with capitals of 7 art px would be larger than it. A dot of the word is therefore two dots of the wordmark at every scale: 1 art px at 2x and 4x, as approved, and less at 3x. To be looked at in T5.
- T4: the real app was drawn in headless Chrome at 2x, 3x and 4x. Settings, the lit row, the notice and the Updates page are the approved pictures pixel for pixel, in both faces. In the pixel face the bar is too at 2x and 4x, but for the filled arrow.
- T4: a page opened from Settings goes back to Settings, and the news opened from the Updates page go back to it.
- 2026-12-29, the maintainer, on the smaller word at 3x (round 4): "Sí, excelente".
- T6, the verifier's blocker: after the news were left for the Updates page, the gear opened Settings with focus on the Updates row and not on the heading. Fixed, with its test.
- T6, advisories fixed: the gear and the key no longer close "Updating"; a second refusal because a side plays replaces "Spotify did not answer"; the changelog no longer says that an update waits.
- T6, left as they are: in development only, React's strict mode puts focus on the heading of Settings and not on the Updates row when a page closes; if an automatic look takes the offer back while its key has focus, focus is lost; no word shows for an offer found by "Look now", whose page is already open.
- 2026-12-29, T5, round 1, the maintainer: "no quiero que open log folder esté ahí [...] hay que agrupar esas cosas en un solo panel"; the release of GitHub from "What's new", if it says more than the page (it does); a sign for errors. "El resto aprobado."
- 2026-12-29, on three signs for errors (a triangle, a light band, the word "Error"): "No vamos con ninguna [...] Solo quiero que parpadee el texto cuando un error. Nada más eso."
- T7: the line of the Client ID is no longer beside its row, so its words name it: "Log out to change your Client ID."
- T7, the verifier's two findings, fixed: "A side is playing." and the waits Spotify asks for blinked, and nothing failed there. Nor does "You are logged out." after the listener's own log out.
- T7, advisories fixed: a row of the display keeps focus when an error comes or goes; the line of "What's new" is there before it speaks; three missing tests.
- T7, left as it is: an error that still stands may blink again when its panel is shown again.
- For step 8 or 9: the release has to be tagged `v1.1.0`, or "Full notes on GitHub" opens a page that is not there.
- For step 9: the news are for 1.1.0, so the release has to carry exactly that version.
