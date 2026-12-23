# Ideas for version 2

These ideas are parked until version 1 ships. They are not commitments. Each one
needs its own exploration and design before anyone builds it. The version each
one belongs to is in [`roadmap.md`](roadmap.md).

## Translation (i18n)

- All user-facing text lives in the React UI (`ui/`). The Rust crates and
  `src-tauri` have no user-facing strings today, so a Rust i18n crate
  (`rust-i18n`, for example) would translate the wrong layer.
- Do translation on the UI side.
- Translated text changes width. The text-metrics and plate-font checks
  (`pnpm -C ui metrics:check`, `font:check`) assume known strings, so each
  language needs a layout pass. Treat translation as design work as well as
  engineering work.

## Turntable sounds

- Add very quiet, subtle sounds like the ones a real turntable makes: buttons,
  raising and lowering the tonearm lever, knobs, and similar controls.
- Open questions: a global on/off switch and its own volume, independent of the
  music volume. Do not play the sounds over music. Respect the OS's
  reduced-motion and reduced-sound preferences where they exist.
- Every sound should match an animation that already exists, so sound and motion
  stay in sync.

## Spotify Developer setup inside Settings

- When Elepé becomes distributable, each user registers their own Spotify app.
  Reference: Spotifast (MIT).
- The flow to copy: the user creates an app in the Spotify Developer Dashboard
  with the Web API enabled and the redirect URI the app expects, then pastes
  the Client ID into Settings and signs in.
- Settings should guide this step by step: a link to the dashboard, the exact
  redirect URI with a copy button, a Client ID field, and a clear error when the
  ID is wrong.
- Constraint: the account that registers the app needs Premium. Check Spotify's
  current development-mode user limits before promising anything.

## Playback without the official Spotify app running

- Today Elepé plays through the Web API on a Spotify Connect device, so an
  official Spotify client must be running somewhere (desktop, phone, etc.).
- Spotifast embeds its own player with librespot (an open-source Spotify Connect
  and playback library in Rust), so the official app is not needed. Playback
  still requires Premium.
- Open questions before choosing this path: how librespot fits Spotify's
  Developer Terms, its maintenance status, and the extra binary size. Keep the
  current Spotify Connect path as a fallback.

## A hint after a stuck end

- With Spotify's crossfade on, the player can get stuck at the end of a side
  instead of stopping. Elepé pauses it, but Spotify then leaves the side's last
  track out of recently played, so it is missing from the History panel. So far
  this was seen only on tracks that do not follow each other on their album, so
  check first that it happens on a real side.
- Elepé cannot read the setting, but it does see the stuck end. A hint could
  appear only after one, once, in the deck's own words (for example on the
  display at runout), suggesting turning crossfade off: a record does not
  crossfade either.
- It fits with "Spotify Developer setup inside Settings" above, which could say
  it once up front.
- Needs new display text, a field over IPC, a mockup and art approval.

## Refresh History when an import lands

- The History panel reads its list at launch and when the turntable goes back to
  idle. Spotify's recently played is imported at launch and every 15 minutes, so
  a side's last track can be in the database and still be missing from the panel
  until the next of those moments.
- An event after each import that added plays would let the panel read again.

## Sides from the real vinyl edition

- Version 1 cuts the sides itself, following the discs Spotify reports. When an
  album has a vinyl edition, the real cut points could replace ours.
- [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API) lists vinyl editions
  with side positions (A1, B1, and so on) and needs no account. Discogs has
  similar data behind its own terms and credentials; it has not been tried.
- Coverage is uneven. In a small test on 2026-12-16, two classic albums had their
  sides, one album had a vinyl edition without side letters, and four recent Latin
  urban albums had no vinyl edition listed.
- It should be an extra source, never a requirement: opt-in, because it sends album
  names to a third party, cached, limited to one request per second, and used only
  when the edition has the same tracks in the same order as the Spotify album.
  Otherwise the version 1 rule stays.

## Hidden tracks, beyond leaving them out

Version 1 leaves a track the listener hid in Spotify out of the record (change
`hidden-track-filter`). These follow-ups were left out of that change on purpose.

- **Greyed hidden tracks.** Show a hidden track greyed on the sleeve and in the
  groove list instead of dropping it, so the record still looks like the album.
  It needs a new migration, a DTO field, regenerated bindings and an approved
  design.
- **A "the needle did not land" fault.** When the landing check gives up and
  never sees the right track, say so instead of failing quietly. It touches the
  turntable machine, the IPC bindings and the UI text.
- **Refresh the shelf without restarting.** Today the shelf refreshes when the
  app opens, and the retry key only appears after a failed refresh that can be
  retried. An album saved or removed in Spotify while Elepé is open shows only
  after a restart. A refresh key, or a refresh when the window regains focus,
  would fix that. It needs a place on the device and must respect the background
  request pace.

## Hints from the Windows media session instead of reads

Change `player-read-pace` asks Spotify every 30 seconds while a side plays, so a
pause or a skip made in Spotify can take that long to show. Windows could say when
to look, without a request to Spotify.

- **What there is.** `GlobalSystemMediaTransportControlsSessionManager` raises
  `PlaybackInfoChanged`, `TimelinePropertiesChanged` and `MediaPropertiesChanged`
  (Windows 10 1809 and later, capability `globalMediaControl`).
- **Limits.** It sees only players on this computer, it was not seen to give a
  Spotify URI, so it cannot tell an item that is off the side, and how often
  Spotify updates it is unknown.
- **Shape.** Only a "read now" hint, never the state of the player: a new adapter
  behind a new port, outside `elepe-core`. It is large, Windows only and unproven.

## UI script errors in the log

- The [local log](development.md#the-log) holds what the Rust side sees. An
  error that happens only in the scripts of the interface, such as one thrown
  while rendering, leaves no line, so a report of a blank or frozen screen has
  nothing to show.
- The interface could hand such an error to one command that writes a line.
  Only a kind from a short fixed list could be written: a script error's message
  and stack can quote titles, artists and paths, and the log holds none of them.
- It would be a new way into the log from the webview, so it needs a limit on
  how often it writes and its own cases in the leak test.
